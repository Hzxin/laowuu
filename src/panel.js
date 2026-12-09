const $ = (id) => document.getElementById(id);
const api = window.laowuu;
if (!api.supportsVoice) {
  document.querySelectorAll('[data-macos]').forEach(element => element.classList.add('hidden'));
  document.querySelector('[data-go="voice"]').textContent = 'Sound';
  $('voiceHeading').textContent = 'Sound';
}
if (api.opensTaskDraft) {
  $('sendManual').textContent = 'Open in WorkBuddy';
  $('sendShortcut').textContent = 'Ctrl + Enter to open. Submit the draft in WorkBuddy.';
}
let cfg = {};
let toastTimer = null;

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function fmtDate(s) {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d)) return s;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Tabs ----------
let activeTab = 'inbox';
function activateTab(name) {
  const view = $('view-' + name);
  if (!view) return;
  activeTab = name;
  const group = name === 'github' ? 'jobsheet' : name === 'voice' ? 'settings' : name;
  for (const button of document.querySelectorAll('[data-tab], .subnav [data-go]')) {
    const selected = button.dataset.tab === group || button.dataset.go === name;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('workPages').classList.toggle('hidden', group !== 'jobsheet');
  $('settingsPages').classList.toggle('hidden', group !== 'settings');
  document.querySelectorAll('.view').forEach(item => item.classList.toggle('active', item === view));
  document.querySelector('main').scrollTop = 0;
  refreshActiveView();
}

function refreshActiveView() {
  if (activeTab === 'inbox') refreshInbox();
  if (activeTab === 'calendar') refreshCalendar();
  if (activeTab === 'jobsheet') refreshJobsheet();
  if (activeTab === 'github') refreshGithub();
  if (activeTab === 'voice' && api.supportsVoice) refreshPermissions();
  if (activeTab === 'send') renderHistory();
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-tab], [data-go]');
  if (button) activateTab(button.dataset.tab || button.dataset.go);
});
api.onOpenTab(activateTab);
$('catMenu').addEventListener('click', () => {
  const rect = $('catMenu').getBoundingClientRect();
  api.showCatMenu(rect.left, rect.bottom);
});
$('closeBtn').addEventListener('click', () => api.closePanel());

// ---------- Config ----------
const sizeSlider = $('petSize');
function applySize(save) {
  $('petSizeValue').value = sizeSlider.value + '%';
  api.resizeCat(sizeSlider.valueAsNumber, save);
}
sizeSlider.addEventListener('input', () => applySize(false));
sizeSlider.addEventListener('change', () => applySize(true));
async function loadConfig() {
  cfg = await api.getConfig();
  sizeSlider.value = cfg.petSizePercent ?? 100;
  $('petSizeValue').value = sizeSlider.value + '%';
  $('dialogueLanguage').value = cfg.catDialogueLanguage || '';
  $('panelDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  $('catMenu').querySelector('img').src = 'assets/poses/' + (cfg.petCoat === 'siamese' ? 'siamese' : 'tabby') + '/idle.webp';
  $('clientId').value = cfg.googleClientId || '';
  $('clientSecret').value = cfg.googleClientSecret || '';
  $('refreshMinutes').value = cfg.refreshMinutes || 10;
  $('voiceLocale').value = cfg.voiceLocale || 'en-US';
  $('localCalendarFile').value = cfg.localCalendarFile || '';
  $('localCalPath').textContent = cfg.localCalendarFile || '~/.laowuu/calendar.json';
  $('autoSend').checked = cfg.voiceAutoSend !== false;
  $('voiceCloud').checked = !!cfg.voiceCloud;
  $('soundMuted').checked = !!cfg.soundMuted;
  $('notifyTaskDone').checked = cfg.notifyTaskDone !== false;
  const vol = Math.round((cfg.soundVolume ?? 0.6) * 100);
  $('soundVolume').value = vol;
  $('soundVolumeOut').textContent = `${vol}%`;
  $('hotkeyEnabled').checked = !!cfg.hotkeyEnabled;
  $('hotkeyKey').value = cfg.hotkeyKey || 'f5';
  $('restoreFocus').checked = cfg.restoreFocus !== false;
  $('hotkeyStatus').textContent = cfg.hotkeyEnabled
    ? `Watching ${String(cfg.hotkeyKey || 'f5').toUpperCase()}. Hold it to talk, release to send.`
    : 'Hotkey off. You can still hold the cat.';
  await updateAuthStatus();
}

$('saveSettings').addEventListener('click', async () => {
  await api.setConfig({
    googleClientId: $('clientId').value.trim(),
    googleClientSecret: $('clientSecret').value.trim(),
  });
  toast('Google credentials saved');
});

$('savePrefs').addEventListener('click', async () => {
  await api.setConfig({
    refreshMinutes: Number($('refreshMinutes').value) || 10,
    voiceLocale: $('voiceLocale').value.trim() || 'en-US',
    localCalendarFile: $('localCalendarFile').value.trim(),
    voiceAutoSend: $('autoSend').checked,
    voiceCloud: $('voiceCloud').checked,
  });
  toast('Preferences saved');
});

$('autoSend').addEventListener('change', () => api.setConfig({ voiceAutoSend: $('autoSend').checked }));
$('voiceCloud').addEventListener('change', () => api.setConfig({ voiceCloud: $('voiceCloud').checked }));
$('restoreFocus').addEventListener('change', () => api.setConfig({ restoreFocus: $('restoreFocus').checked }));

// ---------- Hotkey ----------
function hotkeyLabel(key) {
  return String(key || 'f5').toUpperCase();
}

async function applyHotkey() {
  const key = $('hotkeyKey').value;
  const enabled = $('hotkeyEnabled').checked;
  const res = await api.setHotkey({ enabled, key });
  $('hotkeyStatus').textContent = res.enabled
    ? `Watching ${hotkeyLabel(res.key)}. Hold it to talk, release to send.`
    : 'Hotkey off. You can still hold the cat.';
}

$('hotkeyEnabled').addEventListener('change', applyHotkey);
$('hotkeyKey').addEventListener('change', applyHotkey);

api.onHotkeyState((state) => {
  if (state.error) {
    $('hotkeyStatus').textContent = `Hotkey problem: ${state.error}`;
  } else if (state.ready) {
    $('hotkeyStatus').textContent = `Watching ${hotkeyLabel(state.key)}. Hold it to talk, release to send.`;
  }
});

async function updateAuthStatus() {
  const { connected } = await api.authStatus();
  const pill = $('googleStatus');
  pill.textContent = connected ? 'Connected' : 'Not connected';
  pill.classList.toggle('on', connected);
  $('disconnectGoogle').classList.toggle('hidden', !connected);
}

$('connectGoogle').addEventListener('click', async () => {
  await api.setConfig({
    googleClientId: $('clientId').value.trim(),
    googleClientSecret: $('clientSecret').value.trim(),
  });
  toast('Opening browser for Google sign-in...');
  try {
    const result = await api.startAuth();
    toast(`Connected as ${result.email}`);
    await updateAuthStatus();
    await refreshInbox();
    await refreshCalendar();
  } catch (e) {
    toast('Connection failed: ' + e.message);
  }
});

$('disconnectGoogle').addEventListener('click', async () => {
  await api.disconnect();
  await updateAuthStatus();
  toast('Disconnected');
});

$('setupGuide').addEventListener('click', () => {
  api.openExternal('https://console.cloud.google.com/apis/credentials');
});

// ---------- Inbox ----------
async function refreshInbox() {
  $('refreshInbox').disabled = true;
  $('inboxStatus').textContent = 'Checking...';
  try {
    const res = await api.getUnread(10);
    if (res.error) {
      $('inboxStatus').textContent = res.error;
      $('inboxList').innerHTML = '<div class="empty"><button class="btn" data-go="settings">Open connection settings</button></div>';
      return;
    }
    if (!res.connected) {
      $('inboxStatus').textContent = res.error || 'Not connected';
      $('inboxList').innerHTML = '<div class="empty"><button class="btn primary" data-go="settings">Connect Gmail</button></div>';
      return;
    }
    $('inboxStatus').textContent = `${res.messages.length} unread message${res.messages.length === 1 ? '' : 's'}`;
    renderInbox(res.messages);
  } catch (e) {
    $('inboxStatus').textContent = e.message;
    $('inboxList').replaceChildren();
  } finally {
    $('refreshInbox').disabled = false;
  }
}

function renderInbox(messages) {
  const list = $('inboxList');
  if (!messages.length) {
    list.innerHTML = '<div class="empty">You’re all caught up.</div>';
    return;
  }
  list.innerHTML = messages.map((m) => `
    <button class="item" data-url="${escapeHtml(m.url)}">
      <div class="item-head">
        <span class="item-title">${escapeHtml(m.subject)}</span>
        <span class="item-meta">${escapeHtml(fmtDate(m.date))}</span>
      </div>
      <div class="item-from">${escapeHtml(m.from)}</div>
      <div class="item-snippet">${escapeHtml(m.snippet)}</div>
    </button>`).join('');
  list.querySelectorAll('.item').forEach((el) => {
    el.addEventListener('click', () => { if (el.dataset.url) api.openExternal(el.dataset.url); });
  });
}

$('refreshInbox').addEventListener('click', refreshInbox);

// ---------- Calendar ----------
const pad2 = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);

function fmtTime(s) {
  const d = new Date(s);
  if (isNaN(d)) return '';
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

const calState = {
  month: new Date(),
  selected: dayKey(new Date()),
  view: 'month',
  events: [],
};

// Every day an event touches, so multi-day and all-day events span the grid.
function eventDayKeys(ev) {
  const s = ev.allDay ? parseKey(String(ev.start).slice(0, 10)) : new Date(ev.start);
  if (!s || isNaN(s)) return [];
  let e = null;
  if (ev.end) {
    e = ev.allDay ? parseKey(String(ev.end).slice(0, 10)) : new Date(ev.end);
    if (e && !isNaN(e) && ev.allDay && ev.source === 'google') e.setDate(e.getDate() - 1);
  }
  if (!e || isNaN(e) || e < s) e = new Date(s);
  const keys = [];
  const cur = new Date(s.getFullYear(), s.getMonth(), s.getDate());
  const last = new Date(e.getFullYear(), e.getMonth(), e.getDate());
  for (let guard = 0; cur <= last && guard < 120; guard++) {
    keys.push(dayKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

function eventsByDay() {
  const map = new Map();
  for (const ev of calState.events) {
    for (const k of eventDayKeys(ev)) {
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(ev);
    }
  }
  return map;
}

function inMonth(key) {
  const d = parseKey(key);
  return d.getMonth() === calState.month.getMonth() && d.getFullYear() === calState.month.getFullYear();
}

function chipHtml(ev) {
  const tip = ev.allDay ? `${ev.title} · all day` : `${ev.title} · ${fmtTime(ev.start)}`;
  const cls = ev.allDay ? 'allday' : ev.source;
  return `<div class="cal-chip ${cls}" title="${escapeHtml(tip)}">${escapeHtml(ev.title)}</div>`;
}

function eventItemHtml(ev) {
  const when = ev.allDay
    ? 'All day'
    : `${fmtTime(ev.start)}${ev.end ? ' – ' + fmtTime(ev.end) : ''}`;
  return `
    <div class="item" data-url="${escapeHtml(ev.url)}" data-id="${escapeHtml(ev.id)}">
      <div class="item-head">
        <span class="item-title"><span class="tag ${ev.source}">${ev.source}</span>${escapeHtml(ev.title)}</span>
        <span class="item-meta">${escapeHtml(when)}</span>
      </div>
      ${ev.location ? `<div class="item-from">${escapeHtml(ev.location)}</div>` : ''}
      ${ev.notes ? `<div class="item-snippet">${escapeHtml(ev.notes)}</div>` : ''}
      ${ev.source === 'local' ? `<button class="del-btn" data-del="${escapeHtml(ev.id)}">Remove</button>` : ''}
    </div>`;
}

function bindEventItems(root) {
  root.querySelectorAll('.item').forEach((el) => {
    el.addEventListener('click', () => { if (el.dataset.url) api.openExternal(el.dataset.url); });
  });
  root.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const res = await api.deleteEvent(btn.dataset.del);
      if (res.ok) { toast('Event removed'); refreshCalendar(); }
      else toast(res.error || 'Could not remove');
    });
  });
}

function renderGrid(map) {
  const start = gridStart(calState.month);
  const todayKey = dayKey(new Date());
  const lastDay = new Date(calState.month.getFullYear(), calState.month.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((monthStart(calState.month).getDay() + lastDay) / 7);
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(d);
    const evs = map.get(key) || [];
    const classes = ['cal-day'];
    if (d.getMonth() !== calState.month.getMonth()) classes.push('outside');
    if (key === todayKey) classes.push('today');
    if (key === calState.selected) classes.push('selected');
    cells.push(`
      <button type="button" class="${classes.join(' ')}" data-day="${key}" aria-label="${key}" aria-pressed="${key === calState.selected}">
        <div class="cal-daynum">${d.getDate()}</div>
        ${evs.slice(0, 2).map(chipHtml).join('')}
        ${evs.length > 2 ? `<div class="cal-more">+${evs.length - 2} more</div>` : ''}
      </button>`);
  }
  $('calGrid').innerHTML = cells.join('');
  $('calGrid').querySelectorAll('.cal-day').forEach((el) => {
    el.addEventListener('click', () => selectDay(el.dataset.day));
  });
}

function renderDay(map) {
  const evs = map.get(calState.selected) || [];
  const d = parseKey(calState.selected);
  $('dayTitle').textContent = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('dayCount').textContent = evs.length
    ? `${evs.length} event${evs.length === 1 ? '' : 's'}`
    : 'Nothing scheduled.';
  $('dayList').innerHTML = evs.length
    ? evs.map(eventItemHtml).join('')
    : '';
  bindEventItems($('dayList'));
}

function renderAgenda(map) {
  const keys = [...map.keys()].filter(inMonth).sort();
  if (!keys.length) {
    $('calendarList').innerHTML = '<div class="empty">No events this month.</div>';
    return;
  }
  $('calendarList').innerHTML = keys.map((k) => {
    const label = parseKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return `<div class="agenda-day">${escapeHtml(label)}</div>${map.get(k).map(eventItemHtml).join('')}`;
  }).join('');
  bindEventItems($('calendarList'));
}

function renderCalendar() {
  const map = eventsByDay();
  $('calTitle').textContent = calState.month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('calMonth').classList.toggle('hidden', calState.view !== 'month');
  $('dayPanel').classList.toggle('hidden', calState.view !== 'month');
  $('calAgenda').classList.toggle('hidden', calState.view !== 'agenda');
  renderGrid(map);
  renderDay(map);
  renderAgenda(map);
  const monthCount = [...map.keys()].filter(inMonth).length;
  $('calendarStatus').textContent = (monthCount
    ? `${monthCount} day${monthCount === 1 ? '' : 's'} with events this month`
    : 'No events this month') + (calState.suffix || '');
}

function gridStart(d) {
  const first = monthStart(d);
  return new Date(first.getFullYear(), first.getMonth(), first.getDate() - first.getDay());
}

async function refreshCalendar() {
  const start = gridStart(calState.month);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 42);
  $('refreshCalendar').disabled = true;
  try {
    const res = await api.getEventsInRange(start.toISOString(), end.toISOString());
    calState.events = res.events || [];
    calState.suffix = res.error ? ` · ${res.error}` : (res.connected ? ' · Google + local' : ' · local file only');
    renderCalendar();
  } catch (e) {
    $('calendarStatus').textContent = e.message;
  } finally {
    $('refreshCalendar').disabled = false;
  }
}

function selectDay(key) {
  calState.selected = key;
  const d = parseKey(key);
  if (d.getMonth() !== calState.month.getMonth() || d.getFullYear() !== calState.month.getFullYear()) {
    calState.month = monthStart(d);
    refreshCalendar();
    return;
  }
  renderCalendar();
}

function goMonth(delta) {
  const m = monthStart(calState.month);
  calState.month = new Date(m.getFullYear(), m.getMonth() + delta, 1);
  calState.selected = dayKey(calState.month);
  refreshCalendar();
}

$('calPrev').addEventListener('click', () => goMonth(-1));
$('calNext').addEventListener('click', () => goMonth(1));
$('calToday').addEventListener('click', () => {
  calState.month = new Date();
  calState.selected = dayKey(new Date());
  refreshCalendar();
});

document.querySelectorAll('[data-calview]').forEach((btn) => {
  btn.addEventListener('click', () => {
    calState.view = btn.dataset.calview;
    document.querySelectorAll('[data-calview]').forEach((b) => b.classList.toggle('active', b === btn));
    renderCalendar();
  });
});

// ---------- New event ----------
$('addEventToggle').addEventListener('click', () => {
  $('addEventForm').classList.toggle('hidden');
  if (!$('addEventForm').classList.contains('hidden')) $('evTitle').focus();
});
$('cancelEvent').addEventListener('click', () => $('addEventForm').classList.add('hidden'));
$('evAllDay').addEventListener('change', () => {
  $('evTime').disabled = $('evEndTime').disabled = $('evAllDay').checked;
});

$('addEventForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const allDay = $('evAllDay').checked;
  const ev = {
    title: $('evTitle').value.trim(),
    date: calState.selected,
    ...(allDay ? {} : { time: $('evTime').value || '09:00', endTime: $('evEndTime').value || '' }),
    location: $('evLocation').value.trim(),
    notes: $('evNotes').value.trim(),
  };
  if (!ev.title) { toast('Give it a title first'); return; }
  const res = await api.addEvent(ev);
  if (!res.ok) { toast(res.error || 'Could not save'); return; }
  toast('Event added');
  $('evTitle').value = '';
  $('evLocation').value = '';
  $('evNotes').value = '';
  $('addEventForm').classList.add('hidden');
  refreshCalendar();
});

$('refreshCalendar').addEventListener('click', refreshCalendar);
$('openCalFile').addEventListener('click', () => {
  api.openExternal('file://' + ($('localCalendarFile').value || cfg.localCalendarFile));
});

// ---------- GitHub ----------
function ghItemHtml(item) {
  const tag = item.type === 'pr'
    ? `<span class="tag gh-pr">PR #${item.number}</span>`
    : `<span class="tag gh-commit">${escapeHtml(item.sha)}</span>`;
  const role = item.type === 'pr' ? ` · ${escapeHtml(item.role)}` : '';
  const state = item.type === 'pr' && item.state ? ` · ${escapeHtml(item.state)}` : '';
  return `
    <button class="item" data-url="${escapeHtml(item.url)}">
      <div class="item-head">
        <span class="item-title">${tag}${escapeHtml(item.title)}</span>
        <span class="item-meta">${escapeHtml(fmtTime(item.at))}</span>
      </div>
      <div class="item-from">${escapeHtml(item.repo)}${role}${state}</div>
    </button>`;
}

function renderGithub(data) {
  const feed = $('ghFeed');
  if (!data.groups || !data.groups.length) {
    feed.innerHTML = `<div class="empty">No activity in this period.</div>`;
    return;
  }
  feed.innerHTML = data.groups.map((g) => {
    const label = parseKey(g.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return `<div class="agenda-day">${escapeHtml(label)}</div>${g.items.map(ghItemHtml).join('')}`;
  }).join('');
  feed.querySelectorAll('.item').forEach((el) => {
    el.addEventListener('click', () => { if (el.dataset.url) api.openExternal(el.dataset.url); });
  });
}

async function refreshGithub() {
  const status = await api.githubStatus();
  const pill = $('ghPill');
  pill.textContent = status.connected ? `Connected as ${status.login}` : 'Not connected';
  pill.classList.toggle('on', status.connected);
  $('ghStatus').textContent = status.connected ? `Connected as ${status.login}` : 'Not connected';
  $('ghConnectCard').classList.toggle('hidden', status.connected);
  $('disconnectGithub').classList.toggle('hidden', !status.connected);

  if (!status.connected) {
    $('ghFeed').innerHTML = '';
    return;
  }

  $('refreshGithub').disabled = true;
  $('ghStatus').textContent = 'Loading…';
  try {
    const res = await api.githubFeed(Number($('ghDays').value));
    if (!res.ok) {
      $('ghStatus').textContent = res.error;
      $('ghFeed').innerHTML = `<div class="empty">${escapeHtml(res.error)}</div>`;
      return;
    }
    $('ghStatus').textContent = `${res.totalCommits} commit${res.totalCommits === 1 ? '' : 's'} · ${res.totalPulls} pull request${res.totalPulls === 1 ? '' : 's'} since ${res.since}`;
    renderGithub(res);
  } catch (e) {
    $('ghStatus').textContent = e.message;
  } finally {
    $('refreshGithub').disabled = false;
  }
}

$('refreshGithub').addEventListener('click', refreshGithub);
$('ghDays').addEventListener('change', refreshGithub);

$('connectGithub').addEventListener('click', async () => {
  const token = $('ghToken').value.trim();
  if (!token) { toast('Paste a token first'); return; }
  $('connectGithub').disabled = true;
  try {
    const res = await api.connectGitHub(token);
    if (!res.ok) { toast(res.error || 'Could not connect'); return; }
    $('ghToken').value = '';
    toast(`Connected as ${res.login}`);
    refreshGithub();
  } finally {
    $('connectGithub').disabled = false;
  }
});

$('disconnectGithub').addEventListener('click', async () => {
  await api.disconnectGitHub();
  toast('GitHub disconnected');
  refreshGithub();
});

$('ghTokenLink').addEventListener('click', () => {
  api.openExternal('https://github.com/settings/tokens/new?scopes=repo,read:user&description=Laowuu%20desktop%20pet');
});

// ---------- Jobsheet (CSV) ----------
const jobState = { date: dayKey(new Date()), sheet: null };

function fmtHours(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return `${v}h`;
}

function shiftDay(key, delta) {
  const d = parseKey(key);
  d.setDate(d.getDate() + delta);
  return dayKey(d);
}

function jobRowHtml(row, index) {
  return `
    <div class="job-row" data-index="${index}">
      <input class="job-desc" aria-label="Job description" type="text" value="${escapeHtml(row.job)}" data-field="job">
      <input class="job-hours" aria-label="Hours" type="number" step="0.25" min="0" max="24" value="${Number(row.hours) || 0}" data-field="hours">
      <button class="del-btn" data-del-job="${index}" title="Remove this row">Remove</button>
    </div>`;
}

function renderJobsheet() {
  const sheet = jobState.sheet;
  if (!sheet) return;
  const d = parseKey(sheet.date);
  $('jobTitle').textContent = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  $('jobsheetPath').textContent = sheet.file || '~/.laowuu/jobsheet/YYYY-MM-DD.csv';

  const rows = sheet.rows || [];
  $('jobList').innerHTML = rows.length
    ? rows.map(jobRowHtml).join('')
    : '<div class="empty">Nothing logged for this day yet. Add a job above.</div>';

  $('jobTotal').textContent = fmtHours(sheet.total);
  $('jobsheetStatus').textContent = rows.length
    ? `${rows.length} job${rows.length === 1 ? '' : 's'} · ${fmtHours(sheet.total)} logged${sheet.exists ? '' : ' (new file)'}`
    : '0 hours logged';

  // Inline edits save on blur / Enter.
  $('jobList').querySelectorAll('.job-row').forEach((rowEl) => {
    const index = Number(rowEl.dataset.index);
    const current = rows[index] || {};
    const commit = async (field, value) => {
      if (String(value) === String(field === 'hours' ? current.hours : current.job)) return;
      const res = await api.updateJob({ date: jobState.date, index, [field]: value });
      if (!res.ok) { toast(res.error || 'Could not update'); refreshJobsheet(); return; }
      jobState.sheet = res;
      renderJobsheet();
      toast('Jobsheet updated');
    };
    rowEl.querySelectorAll('input').forEach((input) => {
      input.addEventListener('blur', () => commit(input.dataset.field, input.value.trim()));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    });
  });

  $('jobList').querySelectorAll('[data-del-job]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await api.deleteJob({ date: jobState.date, index: Number(btn.dataset.delJob) });
      if (!res.ok) { toast(res.error || 'Could not remove'); return; }
      jobState.sheet = res;
      renderJobsheet();
      toast('Row removed');
    });
  });
}

async function refreshJobsheet() {
  $('refreshJobsheet').disabled = true;
  try {
    const res = await api.getJobsheet(jobState.date);
    if (!res.ok) { $('jobsheetStatus').textContent = res.error; return; }
    jobState.sheet = res;
    renderJobsheet();
  } catch (e) {
    $('jobsheetStatus').textContent = e.message;
  } finally {
    $('refreshJobsheet').disabled = false;
  }
}

function gotoJobDay(key) {
  jobState.date = key;
  refreshJobsheet();
}

$('jobPrev').addEventListener('click', () => gotoJobDay(shiftDay(jobState.date, -1)));
$('jobNext').addEventListener('click', () => gotoJobDay(shiftDay(jobState.date, 1)));
$('jobToday').addEventListener('click', () => gotoJobDay(dayKey(new Date())));
$('refreshJobsheet').addEventListener('click', refreshJobsheet);

$('addJobForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const job = $('jobDesc').value.trim();
  const hours = Number($('jobHours').value);
  if (!job) { toast('Describe the job first'); return; }
  if (!Number.isFinite(hours) || hours < 0) { toast('Hours must be a positive number'); return; }
  $('saveJob').disabled = true;
  try {
    const res = await api.addJob({ date: jobState.date, job, hours });
    if (!res.ok) { toast(res.error || 'Could not save'); return; }
    jobState.sheet = res;
    renderJobsheet();
    $('jobDesc').value = '';
    $('jobHours').value = '1';
    $('jobDesc').focus();
    toast(`Logged ${fmtHours(hours)}`);
  } finally {
    $('saveJob').disabled = false;
  }
});

$('backupJobsheet').addEventListener('click', async () => {
  const res = await api.backupJobsheet(jobState.date);
  toast(res.ok ? `Backed up to ${res.file.split('/').pop()}` : (res.error || 'Backup failed'));
});

$('revealJobsheet').addEventListener('click', () => api.revealJobsheet(jobState.date));

// ---------- Voice ----------
function setPill(el, state, okText) {
  const map = {
    authorized: [okText || 'Granted', 'on'],
    denied: ['Denied', 'off'],
    restricted: ['Restricted', 'off'],
    notDetermined: ['Not asked yet', 'warn'],
    missing: ['Helper missing', 'off'],
    cloudonly: ['Cloud only', 'warn'],
    unknown: ['Unknown', 'warn'],
  };
  const [text, cls] = map[state] || map.unknown;
  el.textContent = text;
  el.classList.remove('on', 'off', 'warn');
  el.classList.add(cls);
}

async function refreshPermissions() {
  try {
    const s = await api.voiceStatus();
    setPill($('permMic'), s.mic);
    setPill($('permSpeech'), s.speech);
    setPill($('permAx'), s.accessibility ? 'authorized' : 'denied', 'Granted');
    if (s.onDevice === 'no') {
      setPill($('permSpeech'), 'cloudonly');
    }
  } catch (e) {
    $('permMic').textContent = 'error';
  }
}

$('recheckPerms').addEventListener('click', refreshPermissions);
document.querySelectorAll('[data-privacy]').forEach((btn) => {
  btn.addEventListener('click', () => api.openPrivacy(btn.dataset.privacy));
});

$('sendManual').addEventListener('click', async () => {
  const text = $('manualPrompt').value.trim();
  if (!text) { toast('Type a task first'); return; }
  $('sendManual').disabled = true;
  $('sendStatus').textContent = api.opensTaskDraft ? 'Opening…' : 'Sending…';
  try {
    const res = await api.sendToWorkBuddy(text);
    if (res.ok && res.status === 'draft') {
      $('sendStatus').textContent = 'Draft handed off. Submit it in WorkBuddy.';
    } else if (res.ok) {
      $('sendStatus').textContent = 'Sent';
      $('manualPrompt').value = '';
    } else {
      $('sendStatus').textContent = res.error || 'Failed';
    }
  } catch (e) {
    $('sendStatus').textContent = e.message;
  } finally {
    $('sendManual').disabled = false;
    renderHistory();
  }
});

// Cmd/Ctrl + Enter sends without reaching for the mouse.
$('manualPrompt').addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    $('sendManual').click();
  }
});

async function renderHistory() {
  const items = await api.voiceHistory();
  const markup = !items.length
    ? '<div class="empty">No recent tasks.</div>'
    : items.map((h) => `
    <div class="item static">
      <div class="item-head">
        <span class="item-title"><span class="tag ${h.status}">${escapeHtml(h.status)}</span>${escapeHtml(h.text)}</span>
        <span class="item-meta">${escapeHtml(fmtDate(h.at))}</span>
      </div>
      ${h.error ? `<div class="item-snippet">${escapeHtml(h.error)}</div>` : ''}
    </div>`).join('');
  // History appears in both the Send and Voice tabs.
  ['voiceHistory', 'sendHistory'].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = markup;
  });
}

// Both the Send and Voice tabs have a Clear button; wire every one of them.
document.querySelectorAll('[data-clear-history]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    await api.clearVoiceHistory();
    renderHistory();
  });
});

// ---------- Sounds + notifications ----------
document.querySelectorAll('[data-cue]').forEach(button => {
  button.addEventListener('click', () => api.testSound(button.dataset.cue));
});
$('soundMuted').addEventListener('change', async () => {
  await api.setMuted($('soundMuted').checked);
});
$('notifyTaskDone').addEventListener('change', () => {
  api.setConfig({ notifyTaskDone: $('notifyTaskDone').checked });
});
$('soundVolume').addEventListener('input', () => {
  $('soundVolumeOut').textContent = `${$('soundVolume').value}%`;
});
$('soundVolume').addEventListener('change', async () => {
  await api.setVolume(Number($('soundVolume').value) / 100);
});
$('checkNow').addEventListener('click', async () => {
  $('checkNow').disabled = true;
  try {
    const items = await api.pollNow();
    toast(items.length ? `${items.length} notification${items.length === 1 ? '' : 's'}` : 'Nothing new');
  } catch (e) {
    toast('Check failed: ' + e.message);
  } finally {
    $('checkNow').disabled = false;
  }
});

// A captured command waiting for review (auto-send is off).
api.onVoiceReview(({ text }) => {
  $('manualPrompt').value = text;
  activateTab('send');
  $('manualPrompt').focus();
  $('sendStatus').textContent = 'Review, then press Send';
  renderHistory();
});

api.onVoiceState(() => { renderHistory(); });

// ---------- Boot ----------
api.onRefresh(() => loadConfig().then(refreshActiveView));
loadConfig().then(refreshActiveView);
