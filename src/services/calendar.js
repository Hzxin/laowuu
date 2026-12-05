const fs = require('fs');
const os = require('os');
const path = require('path');
const { google } = require('googleapis');
const auth = require('./auth');
const config = require('./config');

const DEFAULT_LOCAL_FILE = path.join(os.homedir(), '.laowuu', 'calendar.json');

// A date-only string ("2026-12-06") must be read as local midnight, otherwise
// the timezone offset pushes it onto the wrong day.
function localMidnight(dateStr) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function readLocalCalendar(file) {
  try {
    if (!file || !fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const items = Array.isArray(data) ? data : (data.events || []);
    return items.map((e, i) => ({
      id: `local-${i}`,
      title: e.title || e.summary || '(untitled)',
      start: e.date ? `${e.date}T${e.time || '00:00'}` : (e.start || ''),
      end: e.endTime && e.date ? `${e.date}T${e.endTime}` : (e.end || ''),
      allDay: e.date ? !e.time : !e.start,
      location: e.location || '',
      notes: e.notes || e.description || '',
      source: 'local',
      url: e.url || '',
    })).filter((e) => e.start);
  } catch (e) {
    console.warn('Local calendar read failed:', e.message);
    return [];
  }
}

function eventStart(ev) {
  if (!ev.start) return null;
  if (ev.allDay) return localMidnight(ev.start);
  const d = new Date(ev.start);
  return Number.isNaN(d.getTime()) ? null : d;
}

function eventEnd(ev) {
  if (!ev.end) return null;
  if (ev.allDay) {
    const d = localMidnight(ev.end);
    // Google all-day end dates are exclusive; local ones are the same day.
    if (d && ev.source === 'google') d.setDate(d.getDate() - 1);
    return d;
  }
  const d = new Date(ev.end);
  return Number.isNaN(d.getTime()) ? null : d;
}

function mapGoogleEvent(e) {
  return {
    id: e.id,
    title: e.summary || '(no title)',
    start: e.start.dateTime || e.start.date || '',
    end: (e.end && (e.end.dateTime || e.end.date)) || '',
    allDay: !e.start.dateTime,
    location: e.location || '',
    notes: e.description || '',
    source: 'google',
    url: e.htmlLink || '',
  };
}

function attachTokenRefresh(client) {
  client.on('tokens', (tokens) => {
    const current = config.get('googleTokens') || {};
    config.set('googleTokens', { ...current, ...tokens });
  });
}

async function fetchGoogle(client, params) {
  const cal = google.calendar({ version: 'v3', auth: client });
  const res = await cal.events.list({ calendarId: 'primary', singleEvents: true, orderBy: 'startTime', ...params });
  return (res.data.items || []).map(mapGoogleEvent);
}

// Upcoming events — used by the bubble and the notification poller.
async function getEvents({ max = 8, config: cfg, showBubble } = {}) {
  const local = readLocalCalendar(cfg.localCalendarFile);
  const client = auth.getClient(cfg);
  let googleEvents = [];
  let connected = !!client;
  let error = null;

  if (client) {
    attachTokenRefresh(client);
    try {
      googleEvents = await fetchGoogle(client, {
        timeMin: new Date().toISOString(),
        maxResults: max,
      });
    } catch (e) {
      console.error('Calendar error:', e.message);
      error = e.message;
    }
  }

  const all = [...googleEvents, ...local]
    .filter((e) => !e.start || new Date(e.start).getTime() >= Date.now() - 86400000)
    .sort((a, b) => new Date(a.start) - new Date(b.start))
    .slice(0, max);

  if (showBubble) {
    const next = all[0];
    if (!next) showBubble('Nothing on the calendar. Finally, some peace.', 5000);
    else showBubble('Next: ' + next.title.slice(0, 48), 5000);
  }

  return { connected, events: all, error, localCalendarFile: cfg.localCalendarFile };
}

// Every event overlapping [from, to) — used by the month grid.
async function getEventsInRange({ from, to, config: cfg } = {}) {
  const rangeStart = new Date(from);
  const rangeEnd = new Date(to);
  const local = readLocalCalendar(cfg.localCalendarFile);
  const client = auth.getClient(cfg);
  let googleEvents = [];
  const connected = !!client;
  let error = null;

  if (client) {
    attachTokenRefresh(client);
    try {
      googleEvents = await fetchGoogle(client, {
        timeMin: rangeStart.toISOString(),
        timeMax: rangeEnd.toISOString(),
        maxResults: 250,
      });
    } catch (e) {
      console.error('Calendar range error:', e.message);
      error = e.message;
    }
  }

  const all = [...googleEvents, ...local]
    .filter((ev) => {
      const s = eventStart(ev);
      if (!s) return false;
      const e = eventEnd(ev) || s;
      return s < rangeEnd && e >= rangeStart;
    })
    .sort((a, b) => {
      if (!!a.allDay !== !!b.allDay) return a.allDay ? -1 : 1;
      return (eventStart(a) || 0) - (eventStart(b) || 0);
    });

  return { connected, events: all, error, localCalendarFile: cfg.localCalendarFile };
}

function readLocalFile(file) {
  const target = file || DEFAULT_LOCAL_FILE;
  try {
    if (!fs.existsSync(target)) return { target, data: [] };
    const data = JSON.parse(fs.readFileSync(target, 'utf8'));
    return { target, data };
  } catch (e) {
    throw new Error(`Could not read ${target}: ${e.message}`);
  }
}

function writeLocalFile(target, data) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

// Appends an event to the local JSON file, keeping whatever shape it already has.
function addLocalEvent(file, ev) {
  const { target, data } = readLocalFile(file);
  const item = {
    title: String(ev.title || '').trim() || '(untitled)',
    date: ev.date,
    ...(ev.time ? { time: ev.time } : {}),
    ...(ev.endTime ? { endTime: ev.endTime } : {}),
    ...(ev.location ? { location: ev.location } : {}),
    ...(ev.notes ? { notes: ev.notes } : {}),
  };
  if (Array.isArray(data)) {
    data.push(item);
    writeLocalFile(target, data);
  } else {
    const events = data.events || [];
    events.push(item);
    writeLocalFile(target, { ...data, events });
  }
  return item;
}

// Removes a local event by its `local-<index>` id.
function deleteLocalEvent(file, id) {
  const match = /^local-(\d+)$/.exec(String(id || ''));
  if (!match) throw new Error('Only local events can be deleted here.');
  const index = Number(match[1]);
  const { target, data } = readLocalFile(file);
  const items = Array.isArray(data) ? data : (data.events || []);
  if (index < 0 || index >= items.length) throw new Error('Event not found.');
  const [removed] = items.splice(index, 1);
  writeLocalFile(target, Array.isArray(data) ? items : { ...data, events: items });
  return removed;
}

module.exports = {
  getEvents,
  getEventsInRange,
  readLocalCalendar,
  addLocalEvent,
  deleteLocalEvent,
  DEFAULT_LOCAL_FILE,
};
