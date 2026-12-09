const { shell } = require('electron');
const { execFile } = require('child_process');

// WorkBuddy exposes a task deep link that opens a new task with the prompt
// already in the input box. This replaces the old clipboard + Cmd-V dance:
// nothing is written to the clipboard, so whatever you had copied is left
// alone, and no paste is needed.
//
// Verified against WorkBuddy 5.12.3:
//   workbuddy-ai://task?action=start&prompt=<urlencoded>   -> prefills
// The link prefills only; it does not submit. One Return keypress sends it,
// which is the only part that still needs Accessibility.
const SCHEME = 'workbuddy-ai://';
const TASK_HOST = 'task';
const SETTLE_MS = 1600;
const MAX_PROMPT = 8000; // the app truncates beyond this
const WINDOWS_URL_LIMIT = 2081; // Electron's Windows shell limit

const PRIVACY_PANES = {
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  speech: 'x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
};

function osascript(script, timeout = 15000) {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', ['-e', script], { timeout }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || err.message || 'osascript failed').trim()));
        return;
      }
      resolve((stdout || '').trim());
    });
  });
}

function friendlyError(msg) {
  if (/assistive access|-25211|not allowed/i.test(msg)) {
    return 'Laowuu needs Accessibility permission to paste into WorkBuddy. Open System Settings → Privacy & Security → Accessibility and enable Laowuu (and Electron if it is listed).';
  }
  return msg;
}

async function accessibilityEnabled() {
  try {
    const out = await osascript('tell application "System Events" to return UI elements enabled', 8000);
    return out === 'true';
  } catch (e) {
    return false;
  }
}

function openPrivacyPane(name) {
  const url = PRIVACY_PANES[name];
  if (url) shell.openExternal(url);
}

function escapeAppleScript(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// Which app the user is currently looking at, so we can hand focus back.
async function frontmostApp() {
  try {
    const out = await osascript(
      'tell application "System Events" to get name of first process whose frontmost is true',
      5000,
    );
    return out || null;
  } catch (e) {
    return null;
  }
}

// Builds the task deep link for a prompt.
function taskUrl(text) {
  const clipped = String(text).slice(0, MAX_PROMPT);
  const params = new URLSearchParams({ action: 'start', prompt: clipped });
  return `${SCHEME}${TASK_HOST}?${params.toString()}`;
}

async function send(text, { settleMs = SETTLE_MS, restoreFocus = true } = {}) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('Nothing to send');

  const url = taskUrl(clean);
  if (process.platform === 'win32') {
    if (url.length > WINDOWS_URL_LIMIT) {
      throw new Error('This task is too long to open in WorkBuddy. Copy it into WorkBuddy instead.');
    }
    try {
      await shell.openExternal(url);
    } catch {
      throw new Error('Could not open WorkBuddy. Check that WorkBuddy is installed, or copy the task into it.');
    }
    return { ok: true, status: 'draft' };
  }

  const previous = restoreFocus ? await frontmostApp() : null;

  await shell.openExternal(url);
  await new Promise((r) => setTimeout(r, settleMs));

  // The link prefills the input; Return submits it.
  const script = [
    'tell application "System Events"',
    '  key code 36',
    'end tell',
  ].join('\n');

  try {
    await osascript(script);
  } catch (e) {
    throw new Error(friendlyError(e.message));
  }

  // Give the send a moment to land, then put the user back where they were.
  if (previous && !/^WorkBuddy|^Electron|^Laowuu/i.test(previous)) {
    await new Promise((r) => setTimeout(r, 350));
    osascript(
      `tell application "System Events" to tell process "${escapeAppleScript(previous)}" to set frontmost to true`,
      5000,
    ).catch(() => {});
  }

  return { ok: true, text: clean, restoredTo: previous };
}

module.exports = { send, accessibilityEnabled, openPrivacyPane, taskUrl, DEEPLINK: `${SCHEME}home` };
