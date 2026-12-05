const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const BIN = path.join(__dirname, '..', '..', 'native', 'LaowuuListen.app', 'Contents', 'MacOS', 'laowuu-listen');

function available() {
  return fs.existsSync(BIN);
}

// Reads permission status without triggering any TCC prompt.
function status() {
  return new Promise((resolve) => {
    if (!available()) {
      resolve({ available: false, speech: 'missing', mic: 'missing' });
      return;
    }
    execFile(BIN, ['--status'], { timeout: 6000 }, (err, stdout) => {
      if (err) {
        resolve({ available: true, speech: 'unknown', mic: 'unknown', error: err.message });
        return;
      }
      const m = /STATUS:speech=([A-Za-z]+);mic=([A-Za-z]+)(?:;onDevice=([A-Za-z]+))?(?:;recognizer=([A-Za-z]+))?/.exec(stdout || '');
      if (!m) {
        resolve({ available: true, speech: 'unknown', mic: 'unknown' });
        return;
      }
      resolve({
        available: true,
        speech: m[1],
        mic: m[2],
        onDevice: m[3] || 'unknown',
        recognizer: m[4] || 'unknown',
      });
    });
  });
}

let active = null;

function isListening() {
  return !!active;
}

function start({ locale = 'en-US', cloud = false, onReady, onInterim, onError } = {}) {
  if (active) throw new Error('Already listening');
  if (!available()) throw new Error('Speech helper is missing. Run npm run build:voice.');

  const args = ['--locale', locale];
  if (cloud) args.push('--cloud');

  const child = spawn(BIN, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  let finalText = '';
  let error = null;
  let ready = false;

  const handleLine = (line) => {
    if (line.startsWith('READY')) {
      ready = true;
      if (onReady) onReady();
    } else if (line.startsWith('INTERIM:')) {
      if (onInterim) onInterim(line.slice(8));
    } else if (line.startsWith('FINAL:')) {
      finalText = line.slice(6);
    } else if (line.startsWith('ERROR:')) {
      error = line.slice(6);
      if (onError) onError(error);
    }
  };

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) handleLine(line);
    }
  });
  // Surface helper diagnostics (TCC aborts, recognizer errors) instead of
  // swallowing them — this is what made the earlier failure invisible.
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text) console.log(`[helper stderr] ${text.slice(0, 400)}`);
  });

  const done = new Promise((resolve) => {
    const settle = (result) => {
      if (active && active.child === child) active = null;
      resolve({ text: (finalText || '').trim(), error, ready, ...result });
    };
    child.on('close', (code, signal) => settle({ code, signal }));
    child.on('error', (e) => settle({ error: e.message, code: null, signal: null }));
  });

  const session = {
    child,
    done,
    isReady: () => ready,
    // Ask the helper to flush a final transcript and exit. Sent over stdin
    // because signals could be ignored and leave the mic open; SIGTERM is kept
    // as a backup, with SIGKILL as the last resort.
    stop: () => {
      try { child.stdin.write('STOP\n'); } catch (e) { /* already gone */ }
      setTimeout(() => {
        try { child.kill('SIGTERM'); } catch (e) { /* already gone */ }
      }, 1500);
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch (e) { /* already gone */ }
      }, 16000);
    },
    // Abandon without waiting for a transcript.
    cancel: () => {
      try { child.stdin.write('CANCEL\n'); } catch (e) { /* already gone */ }
      try { child.kill('SIGKILL'); } catch (e) { /* already gone */ }
    },
  };
  active = session;
  return session;
}

// Long-running watcher: records while a key is held, from anywhere on the Mac.
function startHotkey({ key = 'f5', locale = 'en-US', cloud = false, onReady, onKeyDown, onKeyUp, onInterim, onFinal, onError } = {}) {
  if (!available()) throw new Error('Speech helper is missing. Run npm run build:voice.');

  const args = ['--hotkey', key, '--locale', locale];
  if (cloud) args.push('--cloud');

  const child = spawn(BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let buffer = '';
  let finalText = '';
  let error = null;

  const handleLine = (line) => {
    if (line.startsWith('HOTKEY_READY')) {
      if (onReady) onReady();
    } else if (line === 'KEYDOWN') {
      error = null;
      finalText = '';
      if (onKeyDown) onKeyDown();
    } else if (line === 'KEYUP') {
      if (onKeyUp) onKeyUp();
    } else if (line.startsWith('INTERIM:')) {
      if (onInterim) onInterim(line.slice(8));
    } else if (line.startsWith('FINAL:')) {
      finalText = line.slice(6);
      if (onFinal) onFinal(finalText.trim(), null);
    } else if (line.startsWith('ERROR:')) {
      error = line.slice(6);
      if (onError) onError(error);
    }
  };

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) handleLine(line);
    }
  });
  child.stderr.on('data', () => {});

  return {
    child,
    stop: () => { try { child.kill('SIGTERM'); } catch (e) { /* already gone */ } },
  };
}

module.exports = { start, startHotkey, status, available, isListening, BIN };
