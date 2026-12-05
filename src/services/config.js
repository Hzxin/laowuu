const fs = require('fs');
const path = require('path');
const os = require('os');

const DIR = path.join(os.homedir(), '.laowuu');
const FILE = path.join(DIR, 'config.json');

const DEFAULTS = {
  googleClientId: '',
  googleClientSecret: '',
  googleTokens: null,
  petPosition: null,
  refreshMinutes: 10,
  localCalendarFile: path.join(DIR, 'calendar.json'),
  voiceLocale: 'en-US',
  voiceCloud: false,
  voiceAutoSend: true,
  voiceHistory: [],
  hotkeyEnabled: true,
  hotkeyKey: 'f5',
  restoreFocus: true,
  soundMuted: false,
  soundVolume: 0.6,
  githubToken: '',
  githubLogin: '',
  githubDays: 7,
  notifyTaskDone: true,
  // One-shot: if set, the panel opens on this tab at launch and the key is cleared.
  startupTab: '',
};

function ensureDir() {
  if (!fs.existsSync(DIR)) fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
}

function load() {
  ensureDir();
  try {
    if (!fs.existsSync(FILE)) return { ...DEFAULTS };
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { ...DEFAULTS, ...raw };
  } catch (e) {
    console.warn('Config load failed, using defaults:', e.message);
    return { ...DEFAULTS };
  }
}

let cache = load();

function flush() {
  ensureDir();
  try {
    fs.writeFileSync(FILE, JSON.stringify(cache, null, 2), { mode: 0o600 });
  } catch (e) {
    console.error('Config save failed:', e.message);
  }
}

module.exports = {
  all: () => ({ ...cache }),
  get: (key) => cache[key],
  set: (key, value) => { cache[key] = value; flush(); },
  setMany: (patch) => { cache = { ...cache, ...patch }; flush(); },
  path: FILE,
  dir: DIR,
};
