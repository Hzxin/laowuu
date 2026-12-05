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
    firedReminders: (s && s.firedReminders) || [],
    seen: !!(s && s.seen),
  };
}

function saveState(state) {
  config.set('notifyState', {
    unreadIds: state.unreadIds.slice(0, KEEP),
    announcedEvents: state.announcedEvents.slice(-KEEP),
    firedReminders: state.firedReminders.slice(-KEEP),
    seen: true,
  });
}

// Checks Gmail, the calendar and the reminders file, and returns the
// notifications that should be announced. The first run only records a
// baseline so you don't get a burst of old items.
async function poll() {
  const cfg = config.all();
  const state = loadState();
  const first = !state.seen;
  const out = [];
  const now = Date.now();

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
    for (const ev of cal.events) {
      if (!ev.start) continue;
      const start = new Date(ev.start).getTime();
      if (Number.isNaN(start)) continue;
      const delta = start - now;
      if (delta <= 0 || delta > SOON_MS) continue;
      const key = `${ev.id}@${ev.start}`;
      if (state.announcedEvents.includes(key)) continue;
      state.announcedEvents.push(key);
      if (!first) {
        const mins = Math.max(1, Math.round(delta / 60000));
        const title = (ev.title || 'Calendar event').slice(0, 48);
        const at = new Date(start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        out.push({ kind: 'calendar', text: catLine(`Ears up! ${title} at ${at}, in ${mins} min.`,
          `耳朵竖起来！${at} 的「${title}」，还有 ${mins} 分钟。`) });
      }
    }
  } catch (e) {
    console.warn('Calendar poll failed:', e.message);
  }

  try {
    const reminders = readReminders(cfg.remindersFile || REMINDERS_FILE);
    for (const r of reminders) {
      const at = new Date(r.at).getTime();
      if (Number.isNaN(at)) continue;
      if (at > now || now - at > 24 * 3600 * 1000) continue;
      const key = `${r.at}|${r.text}`;
      if (state.firedReminders.includes(key)) continue;
      state.firedReminders.push(key);
      if (!first) out.push({ kind: 'reminder', text: catLine(`Paw tap! ${String(r.text).slice(0, 70)}`, `爪子敲敲！${String(r.text).slice(0, 60)}`) });
    }
  } catch (e) {
    console.warn('Reminder poll failed:', e.message);
  }

  saveState(state);
  return out;
}

module.exports = { poll, readReminders, REMINDERS_FILE };
