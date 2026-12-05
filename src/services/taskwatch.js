const fs = require('fs');
const path = require('path');
const os = require('os');

// Watches WorkBuddy's local session transcripts to detect when a task we sent
// has finished.
//
// How it works
// ------------
// WorkBuddy writes one JSONL transcript per session under
//   ~/.workbuddy-ai/projects/<encoded-cwd>/<sessionId>.jsonl
// A finished turn appends an `acp-terminal-state` record with a `stopReason`:
//   end_turn   -> completed normally
//   error      -> failed
//   cancelled  -> stopped by the user
// The first user message of a session carries our prompt inside a
// <user_query>…</user_query> block, which is how a session is matched to the
// text Laowuu sent.
//
// This is a local file convention, not a supported API. It is read-only and
// degrades quietly: if the layout changes, we simply never report completion
// rather than reporting something wrong.

const PROJECTS_DIR = path.join(os.homedir(), '.workbuddy-ai', 'projects');
const POLL_MS = 2000;
const MAX_WAIT_MS = 30 * 60 * 1000; // give up after 30 minutes
const MAX_TAIL_BYTES = 4 * 1024 * 1024;

const STOP_LABELS = {
  end_turn: 'finished',
  error: 'failed',
  cancelled: 'cancelled',
};

function available() {
  try {
    return fs.existsSync(PROJECTS_DIR);
  } catch (e) {
    return false;
  }
}

// All transcript files, newest first.
function listTranscripts() {
  const out = [];
  let dirs = [];
  try {
    dirs = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    const full = path.join(PROJECTS_DIR, dir.name);
    let files = [];
    try {
      files = fs.readdirSync(full);
    } catch (e) {
      continue;
    }
    for (const f of files) {
      if (!f.endsWith('.jsonl')) continue;
      const p = path.join(full, f);
      let st;
      try {
        st = fs.statSync(p);
      } catch (e) {
        continue;
      }
      if (!st.isFile() || st.size === 0) continue;
      out.push({ path: p, mtimeMs: st.mtimeMs, size: st.size });
    }
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function readLines(file) {
  let raw;
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_TAIL_BYTES) {
      // Read the tail: the terminal state is what we care about, and huge
      // transcripts are not worth parsing in full on every poll.
      const fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(MAX_TAIL_BYTES);
      fs.readSync(fd, buf, 0, MAX_TAIL_BYTES, st.size - MAX_TAIL_BYTES);
      fs.closeSync(fd);
      raw = buf.toString('utf8');
      // Drop a partial first line.
      const nl = raw.indexOf('\n');
      if (nl >= 0) raw = raw.slice(nl + 1);
    } else {
      raw = fs.readFileSync(file, 'utf8');
    }
  } catch (e) {
    return [];
  }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch (e) {
      /* skip partial/corrupt line */
    }
  }
  return out;
}

function userQueryText(entry) {
  const content = entry && entry.content;
  if (!Array.isArray(content)) return '';
  const joined = content
    .filter((c) => c && c.type === 'input_text')
    .map((c) => c.text || '')
    .join(' ');
  const m = /<user_query>([\s\S]*?)<\/user_query>/.exec(joined);
  return m ? m[1].trim() : '';
}

function assistantText(entry) {
  const content = entry && entry.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((c) => c && c.type === 'output_text')
    .map((c) => c.text || '')
    .join(' ')
    .trim();
}

function normalise(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Finds a session whose first user message matches the text we sent.
function findSessionForText(text, notBeforeMs) {
  const want = normalise(text);
  if (!want) return null;
  for (const file of listTranscripts()) {
    if (file.mtimeMs < notBeforeMs) continue;
    const entries = readLines(file.path);
    for (const e of entries) {
      if (e.type !== 'message' || e.role !== 'user') continue;
      const q = userQueryText(e);
      if (!q) continue;
      if (normalise(q) === want) return { path: file.path, entries };
      break; // only the first user message can be our prompt
    }
  }
  return null;
}

// Watches for the session that received `text` to reach a terminal state.
// Resolves with { status, stopReason, reply, sessionPath } or null on timeout.
function watch({ text, sinceMs, onProgress, pollMs = POLL_MS, maxWaitMs = MAX_WAIT_MS }) {
  return new Promise((resolve) => {
    if (!available()) {
      resolve(null);
      return;
    }
    const started = Date.now();
    let sessionPath = null;
    let lastSize = 0;
    let timer = null;
    let finished = false;

    const done = (result) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const tick = () => {
      if (finished) return;
      if (Date.now() - started > maxWaitMs) {
        done(null);
        return;
      }

      try {
        if (!sessionPath) {
          const found = findSessionForText(text, sinceMs);
          if (found) {
            sessionPath = found.path;
            // Force a parse of what already exists: the session may already
            // contain its terminal state (fast tasks, or a late watcher).
            lastSize = -1;
            if (onProgress) onProgress({ stage: 'session-found', path: sessionPath });
          }
        }
        if (sessionPath) {
          let size = 0;
          try {
            size = fs.statSync(sessionPath).size;
          } catch (e) {
            size = 0;
          }
          // Only re-parse when the file actually grew.
          if (size !== lastSize) {
            lastSize = size;
            const entries = readLines(sessionPath);
            let lastReply = '';
            for (const e of entries) {
              if (e.type === 'message' && e.role === 'assistant') {
                const t = assistantText(e);
                if (t) lastReply = t;
              }
              if (e.type === 'acp-terminal-state') {
                const reason = e.stopReason || 'end_turn';
                done({
                  status: STOP_LABELS[reason] || 'finished',
                  stopReason: reason,
                  reply: lastReply,
                  sessionPath,
                });
                return;
              }
            }
          }
        }
      } catch (e) {
        /* keep polling; a transient read error is not a failure */
      }

      timer = setTimeout(tick, pollMs);
    };

    // Give WorkBuddy a moment to create the session before the first scan.
    timer = setTimeout(tick, 1200);
  });
}

module.exports = { available, watch, listTranscripts, PROJECTS_DIR };
