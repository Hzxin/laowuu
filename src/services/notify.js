const fs = require('fs');
const path = require('path');
const os = require('os');

const config = require('./config');
const { catLine } = require('./cat-line');
const gmail = require('./gmail');
const calendar = require('./calendar');

const REMINDERS_FILE = path.join(os.homedir(), '.laowuu', 'reminders.json');
const SOON_MS = 15 * 60 * 1000;
const KEEP = 60;
const REMINDER_WINDOW_MS = 60_000;

// Reminders are plain JSON:
//   [{ "text": "Call the vet", "at": "2026-12-06T09:30" }]
function readReminders(file) {
  try {
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const items = Array.isArray(data) ? data : (data.reminders || []);
    return items.filter((r) => r && r.text && r.at);
  } catch (e) {
    console.warn('Reminders read failed:', e.message);
    return [];
  }
}

function loadState() {
  const s = config.get('notifyState');
  return {
    unreadIds: (s && s.unreadIds) || [],
    announcedEvents: (s && s.announcedEvents) || [],
    seen: !!(s && s.seen),
  };
}

function saveState(state) {
  config.set('notifyState', {
    ...config.get('notifyState'),
    unreadIds: state.unreadIds.slice(0, KEEP),
    announcedEvents: state.announcedEvents.slice(-KEEP),
    seen: true,
  });
}

// Checks Gmail, the calendar and the reminders file, and returns the
// notifications that should be announced. The first run only records a
// baseline so you don't get a burst of old items.
async function pollOnce() {
  const cfg = config.all();
  const state = loadState();
  const first = !state.seen;
  const out = [];

  try {
    const mail = await gmail.getUnread({ max: 10, config: cfg });
    if (mail.connected && !mail.error) {
      const known = new Set(state.unreadIds);
      const fresh = mail.messages.filter((m) => !known.has(m.id));
      if (!first && fresh.length) {
        const subject = fresh[0].subject || '(no subject)';
        out.push({
          kind: 'gmail',
          text: catLine(`Mail patrol! ${fresh.length} new. Latest: ${subject.slice(0, 52)}`,
            `信箱我巡过了！新到 ${fresh.length} 封，最新是「${subject.slice(0, 40)}」。`),
        });
      }
      state.unreadIds = mail.messages.map((m) => m.id);
    }
  } catch (e) {
    console.warn('Gmail poll failed:', e.message);
  }

  try {
    const cal = await calendar.getEvents({ max: 12, config: cfg });
    const now = Date.now();
    for (const ev of cal.events) {
      const start = calendar.eventStart(ev)?.getTime();
      if (!Number.isFinite(start)) continue;
      const delta = start - now;
      if (delta <= 0 || delta > SOON_MS) continue;
      const key = `${ev.id}@${ev.start}`;
      if (state.announcedEvents.includes(key)) continue;
      state.announcedEvents.push(key);
      if (!first) {
        const mins = Math.max(1, Math.round(delta / 60000));
        const title = (ev.title || 'Calendar event').slice(0, 48);
        const at = new Date(start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        out.push({ kind: 'calendar', expiresAt: start, text: catLine(`Ears up! ${title} at ${at}, in ${mins} min.`,
          `耳朵竖起来！${at} 的「${title}」，还有 ${mins} 分钟。`) });
      }
    }
  } catch (e) {
    console.warn('Calendar poll failed:', e.message);
  }

  out.push(...pollLocalReminders());
  saveState(state);
  return out;
}

// A manual check can coincide with the timer. Deliver each batch to one caller.
let inFlight;
function poll() {
  if (inFlight) return inFlight.then(() => []);
  inFlight = pollOnce().finally(() => { inFlight = null; });
  return inFlight;
}

function pollLocalReminders() {
  const state = config.get('notifyState') || {};
  const previous = new Set(state.firedReminders || []);
  const current = new Set();
  const out = [];
  const now = Date.now();
  for (const r of readReminders(config.get('remindersFile') || REMINDERS_FILE)) {
    const at = Date.parse(r.at);
    const expiresAt = at + REMINDER_WINDOW_MS;
    if (!Number.isFinite(at) || now < at || now >= expiresAt) continue;
    const key = `${r.at}|${r.text}`;
    if (current.has(key)) continue;
    current.add(key);
    if (!state.seen || previous.has(key)) continue;
    const label = String(r.text).slice(0, 70);
    out.push({ kind: 'reminder', expiresAt, text: catLine(`Paw tap! ${label}`, `爪子敲敲！${label}`) });
  }
  if (previous.size !== current.size || [...current].some(key => !previous.has(key))) {
    config.set('notifyState', { ...state, firedReminders: [...current] });
  }
  return out;
}

module.exports = { poll, pollLocalReminders, readReminders, REMINDERS_FILE };
