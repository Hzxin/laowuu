const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('WorkBuddy only delivers current reminders and upcoming events', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'laowuu-reminders-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const config = require('../src/services/config');
  const calendar = require('../src/services/calendar');
  const gmail = require('../src/services/gmail');
  const notify = require('../src/services/notify');
  const file = config.get('localCalendarFile');
  const reminders = path.join(home, '.laowuu', 'reminders.json');
  let now = Date.parse('2026-12-05T21:36:00+08:00');
  t.mock.method(Date, 'now', () => now);
  const at = offset => new Date(now + offset).toISOString();

  // Saturday and the marked December holiday, with no hours recorded.
  assert.deepEqual(await notify.poll(), []);
  now = Date.parse('2026-12-25T17:30:00+08:00');
  assert.deepEqual(await notify.poll(), []);

  fs.writeFileSync(file, JSON.stringify([
    { title: 'Ended', start: at(-3600000), end: at(-1800000) },
    { title: 'Started', start: at(0) },
    { title: 'Upcoming', start: at(600000) },
  ]));
  const next = await calendar.getEvents({ max: 1, config: config.all() });
  assert.deepEqual(next.events.map(e => e.title), ['Upcoming']);
  const batches = await Promise.all([notify.poll(), notify.poll()]);
  assert.deepEqual(batches.flat().map(n => n.kind), ['calendar']);
  assert.deepEqual(await notify.poll(), []);

  fs.writeFileSync(file, JSON.stringify([{ title: 'Expires during lookup', start: at(30000) }]));
  const slow = t.mock.method(gmail, 'getUnread', async () => {
    now += 60000;
    return { connected: false };
  });
  assert.deepEqual(await notify.poll(), []);
  slow.mock.restore();

  const due = { at: at(-15000), text: 'Stretch' };
  fs.writeFileSync(reminders, JSON.stringify([due, due, { at: at(-3600000), text: 'Expired' }]));
  assert.deepEqual(notify.pollLocalReminders().map(n => n.kind), ['reminder']);
  assert.deepEqual(await notify.poll(), []);
  now += 60000;
  assert.deepEqual(notify.pollLocalReminders(), []);
  config.set('notifyState', { seen: true });
  assert.deepEqual(await notify.poll(), []);
});
