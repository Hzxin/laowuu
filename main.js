const { app, BrowserWindow, ipcMain, Tray, Menu, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const config = require('./src/services/config');
const auth = require('./src/services/auth');
const gmail = require('./src/services/gmail');
const calendar = require('./src/services/calendar');
const voice = require('./src/services/voice');
const workbuddy = require('./src/services/workbuddy');
const sound = require('./src/services/sound');
const notify = require('./src/services/notify');
const swallow = require('./src/services/swallow');
const jobsheet = require('./src/services/jobsheet');
const github = require('./src/services/github');
const { catLine } = require('./src/services/cat-line');
const taskwatch = require('./src/services/taskwatch');

const supportsVoice = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
const recycleLocation = isWindows ? 'Recycle Bin' : 'Trash';

let petWindow = null;
let panelWindow = null;
let bubbleWindow = null;
let tray = null;
let walkTimer = null;
let quitting = false;
let guestWindow = null;
let homeX = null;
let isDev = process.argv.includes('--dev');
// --tab=<name> opens the panel straight onto a tab (inbox | calendar | jobsheet | voice | settings)
const openTabArg = (process.argv.find((a) => a.startsWith('--tab=')) || '').slice(6);

function sizePercent(value) {
  return Number.isFinite(value) ? Math.min(220, Math.max(50, Math.round(value))) : 100;
}
function petSize(percent) {
  return { width: Math.round(200 * percent / 100), height: Math.round(172 * percent / 100) };
}
function resizePet(percent) {
  if (!petWindow || guestWindow) return;
  clearInterval(walkTimer);
  const old = petWindow.getBounds();
  const area = screen.getDisplayMatching(old).workArea;
  const size = petSize(percent);
  const x = Math.max(area.x, Math.min(area.x + area.width - size.width, old.x + Math.floor(old.width / 2) - Math.floor(size.width / 2)));
  const y = Math.max(area.y, Math.min(area.y + area.height - size.height, old.y + old.height - size.height));
  petWindow.setBounds({x, y, ...size});
  homeX = x;
  if (bubbleWindow?.isVisible()) positionBubble();
}

const READY_TIMEOUT_MS = 20000;
const HISTORY_LIMIT = 20;

let voiceSession = null;
let voiceStopping = null;
let readyTimer = null;

function createPetWindow() {
  petWindow = new BrowserWindow({
    ...petSize(sizePercent(config.get('petSizePercent'))),
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      ...(isWindows && { autoplayPolicy: 'no-user-gesture-required' }),
    },
  });

  if (isWindows) sound.setRenderer((clip) => {
    if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('sound:clip', clip);
  });
  petWindow.setAlwaysOnTop(true, 'floating', 1);
  petWindow.webContents.on('context-menu', (event, point) => {
    event.preventDefault();
    showCatMenu(petWindow, point.x, point.y);
  });
  petWindow.loadFile(path.join(__dirname, 'src/pet.html'), { query: { coat: config.get('petCoat') || 'tabby', right: config.get('petRestFacingRight') ? '1' : '0' } });

  if (isDev) petWindow.webContents.openDevTools({ mode: 'detach' });

  // remember last position
  const saved = config.get('petPosition');
  if (saved && typeof saved.x === 'number') {
    petWindow.setPosition(saved.x, saved.y);
  } else {
    const display = screen.getPrimaryDisplay().workArea;
    petWindow.setPosition(display.x + display.width - petWindow.getSize()[0] - 30, display.y + display.height - petWindow.getSize()[1] - 30);
  }

  petWindow.on('closed', () => {
    petWindow = null;
    if (isWindows) sound.stop();
  });
}

function createPanelWindow() {
  if (panelWindow) return;
  panelWindow = new BrowserWindow({
    width: 720,
    height: 650,
    minWidth: 420,
    minHeight: 460,
    transparent: false,
    frame: false,
    backgroundColor: '#f9f5ee',
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  panelWindow.setAlwaysOnTop(true, 'floating', 2);
  panelWindow.webContents.on('context-menu', (event, point) => {
    event.preventDefault();
    if (point.isEditable || point.selectionText) {
      const flags = point.editFlags;
      const roles = point.isEditable ? ['cut', 'copy', 'paste', 'selectAll'] : ['copy'];
      const menu = Menu.buildFromTemplate(roles.map(role => ({
        role, enabled: flags['can' + role[0].toUpperCase() + role.slice(1)],
      })));
      menu.popup({ window: panelWindow, x: point.x, y: point.y });
    } else {
      showCatMenu(panelWindow, point.x, point.y);
    }
  });
  panelWindow.loadFile(path.join(__dirname, 'src/panel.html'));
  panelWindow.hide();

  if (isDev) panelWindow.webContents.openDevTools({ mode: 'detach' });

  panelWindow.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    panelWindow.hide();
  });
  panelWindow.on('closed', () => { panelWindow = null; });
}

function createBubbleWindow() {
  if (bubbleWindow) return;
  bubbleWindow = new BrowserWindow({
    width: 340,
    height: 150,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  bubbleWindow.setAlwaysOnTop(true, 'floating', 3);
  bubbleWindow.loadFile(path.join(__dirname, 'src/bubble.html'));
  bubbleWindow.setIgnoreMouseEvents(true);
  bubbleWindow.hide();
  bubbleWindow.on('closed', () => { bubbleWindow = null; });
}

function showBubble(text, duration = 6000) {
  if (!bubbleWindow) createBubbleWindow();
  if (!petWindow || !bubbleWindow) return;
  positionBubble();
  bubbleWindow.showInactive();
  bubbleWindow.webContents.send('bubble:text', text);
  clearTimeout(showBubble._timer);
  if (duration > 0) showBubble._timer = setTimeout(() => bubbleWindow?.hide(), duration);
}

function positionBubble() {
  const [px, py] = petWindow.getPosition();
  const [width, height] = petWindow.getSize();
  const display = screen.getDisplayNearestPoint({ x: px, y: py }).workArea;
  let bx = px + width / 2 - 170;
  bx = Math.max(display.x + 8, Math.min(bx, display.x + display.width - 348));
  let by = py - bubbleWindow.getSize()[1];
  const below = by < display.y + 8;
  if (below) by = py + height + 4;
  bubbleWindow.webContents.send('bubble:side', below);
  bubbleWindow.setPosition(Math.round(bx), Math.round(by));
}

function walkPet(dx) {
  if (!petWindow || petWindow.isDestroyed() || guestWindow || !Number.isFinite(dx) || !dx) return;
  const [x, y] = petWindow.getPosition();
  const display = screen.getDisplayNearestPoint({ x, y }).workArea;
  if (homeX === null) homeX = x;
  const minX = Math.max(display.x + 8, homeX - 64);
  const maxX = Math.min(display.x + display.width - petWindow.getSize()[0] - 8, homeX + 64);
  let target = Math.max(minX, Math.min(maxX, Math.round(x + dx)));
  if (Math.abs(target - x) < 12) target = Math.max(minX, Math.min(maxX, Math.round(x - dx)));
  petWindow.webContents.send('pet:coat', { walkRight: target > x });
  if (target === x) return;

  clearInterval(walkTimer);
  const start = x;
  const steps = 12;
  let i = 0;
  walkTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed()) {
      clearInterval(walkTimer);
      walkTimer = null;
      return;
    }
    i += 1;
    petWindow.setPosition(Math.round(start + (target - start) * (i / steps)), y);
    if (i >= steps) {
      clearInterval(walkTimer);
      walkTimer = null;
    }
  }, 75);
}

async function switchCat() {
  if (!petWindow || guestWindow) return;
  clearInterval(walkTimer);
  const host = petWindow;
  const next = config.get('petCoat') === 'siamese' ? 'tabby' : 'siamese';
  const [x, y] = host.getPosition();
  const display = screen.getDisplayMatching(host.getBounds()).workArea;
  const [width, height] = host.getSize();
  const left = x - display.x, right = display.x + display.width - x - width;
  const fromRight = (next === 'siamese' ? right : left) >= width ? next === 'siamese' : right > left;
  const direction = fromRight ? 1 : -1;
  const arrival = fromRight ? display.x + display.width : display.x - width;
  const meeting = x + direction * (width - 14);
  const guest = new BrowserWindow({ width, height, x: arrival, y,
    transparent: true, frame: false, resizable: false, show: false, hasShadow: false,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, webPreferences: { sandbox: true } });
  guestWindow = guest;
  guest.setIgnoreMouseEvents(true);
  guest.setAlwaysOnTop(true, 'floating', 2);
  function finish() {
    if (!host.isDestroyed()) {
      host.setOpacity(1);
      host.webContents.send('pet:coat', { coat: next });
    }
    config.set('petCoat', next);
  }
  try {
    sound.play('meet');
    if (await host.webContents.executeJavaScript("matchMedia('(prefers-reduced-motion: reduce)').matches")) {
      finish(); return;
    }
    await guest.loadFile(path.join(__dirname, 'src/pet.html'), { query: { guest: '1', coat: next, right: fromRight ? '0' : '1' } });
    if (host.isDestroyed() || guest.isDestroyed()) return;
    host.webContents.send('pet:coat', { meetingRight: fromRight });
    guest.showInactive();
    const start = performance.now();
    while (!host.isDestroyed() && !guest.isDestroyed()) {
      const t = (performance.now() - start) / 1000;
      const approach = Math.min(t / 1.0, 1), cross = Math.max(0, Math.min((t - 2.5) / 1.1, 1));
      const ease = amount => amount * amount * (3 - 2 * amount);
      const target = arrival + (meeting - arrival) * ease(approach) + (x - meeting) * ease(cross);
      guest.setPosition(Math.round(target), y);
      host.setOpacity(1 - ease(cross));
      if (cross >= 1) break;
      await new Promise(resolve => setTimeout(resolve, 33));
    }
    if (!guest.isDestroyed()) finish();
  } catch {
    if (!host.isDestroyed()) showBubble('Could not switch cats. Try again.', 3000);
  } finally {
    if (!guest.isDestroyed()) guest.destroy();
    if (!host.isDestroyed()) {
      host.setOpacity(1);
      host.webContents.send('pet:coat', { meetingRight: null });
    }
    guestWindow = null;
    const percent = sizePercent(config.get('petSizePercent'));
    if (petWindow && petWindow.getSize()[0] !== petSize(percent).width) resizePet(percent);
  }
}

// Ask the pet renderer to play a named action.
function petAction(action) {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:play', action);
}

// Right-click on the cat: a plain list of everything Laowuu can do.
function turnAround() {
  const restRight = !config.get('petRestFacingRight');
  config.set('petRestFacingRight', restRight);
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:coat', { restRight });
}

function buildPetMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open panel', click: () => openPanel() },
    { label: isWindows ? 'Open a task in WorkBuddy…' : 'Send a task…', click: () => openPanel('send') },
    { label: "Today's jobsheet", click: () => openPanel('jobsheet') },
    {
      label: 'Check mail & calendar now',
      click: async () => {
        try {
          const items = await notify.poll();
          items.forEach(announce);
          if (!items.length) showBubble(catLine('Patrol complete. No new alerts this round.', '巡完了！这轮没有新提醒。'), 4000);
        } catch (e) {
          showBubble('Could not check: ' + e.message, 6000);
        }
      },
    },
    { type: 'separator' },
    { label: config.get('petCoat') === 'siamese' ? 'Switch to LaoWu' : 'Switch to Siamese', click: switchCat },
    { label: config.get('petRestFacingRight') ? 'Face left' : 'Face right', click: turnAround },
    { label: 'Play', submenu: [
      { label: 'Say hello', click: () => showBubble('Meow. What do you need?') },
      { label: 'Bristle', click: () => petAction('hiss') },
      { label: 'Take a walk', click: () => petAction('walk') },
      { label: 'Scratch', click: () => petAction('scratch') },
      { label: 'Nap', click: () => petAction('nap') },
    ] },
    { type: 'separator' },
    { label: 'Quit Laowuu', click: () => app.quit() },
  ]);
}

function showCatMenu(owner, x, y) {
  if (!owner || owner.isDestroyed()) return;
  owner.focus();
  buildPetMenu().popup({ window: owner, x: Math.round(x), y: Math.round(y) });
}

function createTray() {
  const iconPath = path.join(__dirname, 'src/assets/pet-icon.png');
  try {
    tray = new Tray(iconPath);
  } catch (e) {
    console.warn('Tray icon failed:', e.message);
    return;
  }
  tray.setToolTip('Laowuu - your grumpy desktop cat');
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open Laowuu panel', click: () => togglePanel() },
    { label: 'Open today\'s jobsheet', click: () => openPanel('jobsheet') },
    { label: 'Say hello', click: () => showBubble('Meow. What do you need?') },
    { label: 'Switch cat', click: switchCat },
    { label: 'Turn around', click: turnAround },
    { label: 'Bristle', click: () => petAction('hiss') },
    { label: 'Take a walk', click: () => {
      if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:play', 'walk');
    } },
    { label: 'Scratch', click: () => {
      if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:play', 'scratch');
    } },
    { type: 'separator' },
    { label: 'Quit Laowuu', click: () => app.quit() },
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => togglePanel());
}

function togglePanel() {
  if (!panelWindow) createPanelWindow();
  if (!panelWindow || !petWindow) return;
  if (panelWindow.isVisible()) {
    panelWindow.hide();
    return;
  }
  const [px, py] = petWindow.getPosition();
  const display = screen.getDisplayNearestPoint({ x: px, y: py }).workArea;
  let x = px + petWindow.getSize()[0] + 12;
  const [width, height] = panelWindow.getSize();
  if (x + width > display.x + display.width) x = px - width - 12;
  x = Math.max(display.x + 8, x);
  let y = py - 80;
  y = Math.max(display.y + 8, Math.min(y, display.y + display.height - height - 8));
  panelWindow.setPosition(Math.round(x), Math.round(y));
  panelWindow.show();
  panelWindow.focus();
  panelWindow.webContents.send('panel:refresh');
}

// Always show the panel, optionally switching to a named tab.
function openPanel(tab) {
  if (!panelWindow || !panelWindow.isVisible()) togglePanel();
  if (!panelWindow) { console.log('[panel] open failed: no window'); return; }
  panelWindow.focus();
  if (tab) {
    // If the window was just created, the renderer has not registered its
    // 'panel:tab' listener yet and the message would be dropped.
    if (panelWindow.webContents.isLoading()) {
      panelWindow.webContents.once('did-finish-load', () => {
        panelWindow.webContents.send('panel:tab', tab);
      });
    } else {
      panelWindow.webContents.send('panel:tab', tab);
    }
  }
  console.log(`[panel] opened${tab ? ` on tab=${tab}` : ''} visible=${panelWindow.isVisible()} bounds=${JSON.stringify(panelWindow.getBounds())}`);
}

function broadcast(channel, payload) {
  for (const win of [petWindow, panelWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

// ---------- Sound + animation triggers ----------

function fx(type) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet:fx', { type });
  }
}

// Plays a clip from a sound set and fires the matching animation.
function playFx(set) {
  sound.play(set);
  fx(set === 'commandLoud' ? 'command' : set);
}

function announce(n) {
  if (n.expiresAt != null && Date.now() >= n.expiresAt) return;
  playFx(n.kind === 'gmail' ? 'mail' : n.kind === 'task' && n.status === 'finished' ? 'done' : 'notification');
  showBubble(n.text, 8000);
  broadcast('notify:new', n);
}

let pollTimer = null;
let localReminderTimer = null;

function startPolling() {
  const minutes = Math.max(1, Number(config.get('refreshMinutes')) || 10);
  clearInterval(pollTimer);
  clearInterval(localReminderTimer);
  localReminderTimer = setInterval(() => notify.pollLocalReminders().forEach(announce), 30_000);
  pollTimer = setInterval(() => {
    notify.poll()
      .then((items) => items.forEach(announce))
      .catch((e) => console.warn('Notification poll failed:', e.message));
  }, minutes * 60 * 1000);
}

// ---------- Voice (hold the cat to talk) ----------

function pushHistory(entry) {
  const history = config.get('voiceHistory') || [];
  history.unshift(entry);
  config.set('voiceHistory', history.slice(0, HISTORY_LIMIT));
}

function voiceErrorMessage(raw) {
  const parts = String(raw || '').split(':');
  const code = parts[0];
  const detail = parts.slice(1).join(':');
  const buffers = /buffers=(\d+)/.exec(detail);
  if (buffers && Number(buffers[1]) === 0) {
    return 'No audio reached the microphone. Check that Laowuu has Microphone permission.';
  }
  switch (code) {
    case 'no_speech':
      return "Didn't catch anything. Hold a little longer and speak up.";
    case 'recognition_timeout':
      return 'That recording ran too long and was stopped. Try a shorter sentence.';
    case 'mic_permission_denied':
      return 'Microphone access is off. Enable Laowuu in System Settings → Privacy & Security → Microphone.';
    case 'speech_permission_denied':
      return 'Speech recognition is off. Enable Laowuu in System Settings → Privacy & Security → Speech Recognition.';
    case 'speech_permission_restricted':
      return 'Speech recognition is restricted on this Mac.';
    case 'accessibility_denied':
    case 'hotkey_tap_failed':
      return 'The hotkey needs Accessibility permission. Enable Laowuu in System Settings → Privacy & Security → Accessibility.';
    case 'unknown_hotkey':
      return 'That key is not supported. Pick an F1–F12 key.';
    case 'no_input_device':
      return 'No microphone found.';
    case 'recognizer_not_available':
    case 'recognizer_unavailable':
      return 'Speech recognition is unavailable for this language.';
    case 'recognition_failed': {
      const clean = detail.replace(/buffers=\d+/, '').trim();
      const base = `Speech recognition failed${clean ? ` — ${clean}` : ''}.`;
      return `${base} Turn on "Use cloud recognition" in the Voice tab, or download the on-device model in System Settings → Keyboard → Dictation.`;
    }
    default:
      return `Voice capture failed (${raw}).`;
  }
}

function endVoice() {
  clearTimeout(readyTimer);
  readyTimer = null;
  voiceSession = null;
  broadcast('voice:state', { listening: false });
}

function startVoice() {
  if (!supportsVoice) return { ok: false, error: 'unsupported_platform' };
  // A previous press may still be flushing its transcript. Killing it here is
  // what threw away earlier captures, so wait for it to finish instead.
  if (voiceStopping) {
    console.log('[voice] previous session still flushing; waiting');
    return voiceStopping.then(() => startVoice());
  }
  // Truly stale session (helper wedged): cancel and start clean.
  if (voiceSession) {
    console.log('[voice] clearing stale session before start');
    try { voiceSession.cancel(); } catch (e) { /* already gone */ }
    endVoice();
  }
  if (!voice.available()) {
    showBubble('Speech helper is missing. Run npm run build:voice.', 7000);
    return { ok: false, error: 'helper_missing' };
  }

  try {
    voiceSession = voice.start({
      locale: config.get('voiceLocale') || 'en-US',
      cloud: !!config.get('voiceCloud'),
      onReady: () => {
        clearTimeout(readyTimer);
        readyTimer = null;
        console.log('[voice] helper ready');
        broadcast('voice:state', { listening: true, ready: true });
        showBubble(catLine('My ears are up. Release me to finish.', '耳朵竖好了！说完松爪。'), 0);
      },
      onInterim: (text) => {
        if (!text) return;
        broadcast('voice:interim', { text });
        showBubble(text.slice(-150), 0);
      },
      onError: (code) => {
        console.log(`[voice] error: ${code}`);
        showBubble(voiceErrorMessage(code), 8000);
        // The session is over: tear it down, otherwise voiceSession stays set
        // and every later press is refused with "Already listening".
        if (voiceSession) {
          try { voiceSession.cancel(); } catch (e) { /* already gone */ }
        }
        endVoice();
        broadcast('voice:state', { listening: false, error: code });
      },
    });
  } catch (e) {
    voiceSession = null;
    showBubble(e.message, 7000);
    return { ok: false, error: e.message };
  }

  broadcast('voice:state', { listening: true, ready: false });

  // If macOS never answers the permission prompt, don't hang forever.
  readyTimer = setTimeout(() => {
    if (voiceSession && !voiceSession.isReady()) {
      voiceSession.cancel();
      endVoice();
      showBubble('Still waiting on permission. Check System Settings → Privacy & Security.', 9000);
    }
  }, READY_TIMEOUT_MS);

  return { ok: true };
}

async function stopVoice() {
  if (!voiceSession) return { ok: false };
  const session = voiceSession;
  // Detach immediately so the release is never lost, then flush.
  voiceSession = null;
  clearTimeout(readyTimer);
  readyTimer = null;
  broadcast('voice:state', { listening: false });
  console.log('[voice] stop requested');

  const run = (async () => {
    session.stop();
    // Never let a wedged helper hold the UI hostage.
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ text: '', error: 'stop_timeout', timedOut: true }), 18000));
    const result = await Promise.race([session.done, timeout]);
    if (result.timedOut) {
      console.log('[voice] helper did not finish after stop; forcing exit');
      try { session.cancel(); } catch (e) { /* already gone */ }
    }
    console.log(`[voice] session ended: text=${(result.text || '').length} chars error=${result.error || 'none'}`);

    if (result.error && !result.text) {
      broadcast('voice:state', { listening: false, error: result.error });
      showBubble(voiceErrorMessage(result.error), 8000);
      return { ok: false, error: result.error };
    }
    if (!result.text) {
      broadcast('voice:state', { listening: false });
      showBubble(catLine('My ears missed that. Hold me and try again?', '没听清！按住我，再说一次？'), 4000);
      return { ok: false, error: 'empty' };
    }

    const text = result.text;
    playFx('command'); // Laowuu heard you.
    if (config.get('voiceAutoSend') !== false) {
      return sendToWorkBuddy(text, 'voice');
    }

    pushHistory({ text, at: new Date().toISOString(), status: 'review', source: 'voice' });
    broadcast('voice:review', { text });
    showBubble(catLine('Draft caught! Check Tasks, then press Send.', '爪子接住了！去 Tasks 看一眼，再发送。'), 5000);
    openPanel('send');
    return { ok: true, text, review: true };
  })();

  voiceStopping = run;
  try {
    return await run;
  } finally {
    if (voiceStopping === run) voiceStopping = null;
  }
}

function cancelVoice() {
  if (!voiceSession) return { ok: false };
  voiceSession.cancel();
  endVoice();
  showBubble('Cancelled.', 2500);
  return { ok: true };
}

async function sendToWorkBuddy(text, source = 'manual') {
  const clean = String(text || '').trim();
  if (!clean) return { ok: false, error: 'Nothing to send' };
  if (source === 'manual') playFx('command');
  // Timestamp before sending, so we only consider sessions created by this send.
  const sinceMs = Date.now() - 5000;
  try {
    const result = await workbuddy.send(clean, { restoreFocus: config.get('restoreFocus') !== false });
    if (result.status === 'draft') {
      pushHistory({ text: clean, at: new Date().toISOString(), status: 'draft', source });
      watchTaskCompletion(clean, sinceMs);
      return result;
    }
    console.log(`[send] delivered to WorkBuddy (${source}, ${clean.length} chars)`);
    pushHistory({ text: clean, at: new Date().toISOString(), status: 'sent', source });
    const title = clean.slice(0, 48);
    showBubble(catLine(`Delivered! WorkBuddy has “${title}”.`, `收到啦！「${title}」交给 WorkBuddy 了。`), 6000);
    watchTaskCompletion(clean, sinceMs);
    return { ok: true, text: clean };
  } catch (e) {
    console.log(`[send] failed (${source}): ${e.message}`);
    pushHistory({ text: clean, at: new Date().toISOString(), status: 'failed', error: e.message, source });
    showBubble(e.message.slice(0, 170), 10000);
    return { ok: false, error: e.message };
  }
}

// ---------- Task completion watch ----------

// After a send, watch WorkBuddy's local session transcripts and tell the user
// when the task reaches a terminal state. Best-effort: if the transcript
// layout ever changes, this quietly does nothing rather than misreporting.
function watchTaskCompletion(text, sinceMs) {
  if (config.get('notifyTaskDone') === false) return;
  if (!taskwatch.available()) {
    console.log('[watch] transcripts not found; task notifications off');
    return;
  }
  const label = text.length > 50 ? `${text.slice(0, 50)}…` : text;
  console.log(`[watch] watching for completion of "${label}"`);
  taskwatch
    .watch({ text, sinceMs })
    .then((result) => {
      if (!result) {
        console.log('[watch] gave up (timeout or no matching session)');
        return;
      }
      console.log(`[watch] task ${result.status} (${result.stopReason})`);
      const snippet = (result.reply || '').replace(/\s+/g, ' ').trim();
      const tail = snippet ? ` — "${snippet.slice(0, 90)}${snippet.length > 90 ? '…' : ''}"` : '';
      const headline = result.status === 'finished'
        ? 'Task finished'
        : result.status === 'failed'
          ? 'Task failed'
          : 'Task cancelled';
      const outcome = result.status === 'finished' ? '办妥了' : result.status === 'failed' ? '没办成' : '已取消';
      const report = catLine(`Paw report! ${headline}: ${label}${tail}`, `本喵来报！「${label}」${outcome}。${snippet.slice(0, 60)}`);
      announce({ kind: 'task', text: report, status: result.status, prompt: text });
      pushHistory({ text, at: new Date().toISOString(), status: result.status, source: 'task' });
    })
    .catch((e) => console.log(`[watch] error: ${e.message}`));
}

// ---------- Global hotkey (hold a key anywhere to talk) ----------

let hotkeyProc = null;

function stopHotkeyWatcher() {
  if (hotkeyProc) {
    hotkeyProc.stop();
    hotkeyProc = null;
  }
}

function startHotkeyWatcher() {
  stopHotkeyWatcher();
  if (!supportsVoice || !config.get('hotkeyEnabled') || !voice.available()) return;
  const key = config.get('hotkeyKey') || 'f5';
  try {
    hotkeyProc = voice.startHotkey({
      key,
      locale: config.get('voiceLocale') || 'en-US',
      cloud: !!config.get('voiceCloud'),
      onReady: () => {
        console.log(`[hotkey] watching ${key}`);
        broadcast('hotkey:state', { ready: true, key });
      },
      onKeyDown: () => {
        console.log('[hotkey] key down');
        if (voiceSession) cancelVoice(); // pet hold-to-talk was in progress
        broadcast('voice:state', { listening: true, ready: true });
        showBubble(catLine('Listening. Release the key when you finish.', '我听着呢！说完松开按键。'), 0);
      },
      onInterim: (text) => {
        if (!text) return;
        broadcast('voice:interim', { text });
        showBubble(text.slice(-150), 0);
      },
      onKeyUp: () => {
        console.log('[hotkey] key up');
        broadcast('voice:state', { listening: false });
      },
      onFinal: (text) => {
        console.log(`[voice] final transcript: ${text.length} chars`);
        if (!text) return;
        playFx('command');
        sendToWorkBuddy(text, 'voice');
      },
      onError: (code) => {
        console.log(`[hotkey] error: ${code}`);
        broadcast('voice:state', { listening: false, error: code });
        broadcast('hotkey:state', { ready: false, key, error: code });
        showBubble(voiceErrorMessage(code), 9000);
      },
    });
  } catch (e) {
    showBubble(e.message, 7000);
  }
}

// ---------- IPC ----------

ipcMain.on('pet:drag', (_e, { dx, dy }) => {
  if (!petWindow || guestWindow) return;
  clearInterval(walkTimer);
  const [x, y] = petWindow.getPosition();
  petWindow.setPosition(Math.round(x + dx), Math.round(y + dy));
});

ipcMain.on('pet:save-position', () => {
  if (!petWindow) return;
  const [x, y] = petWindow.getPosition();
  homeX = x;
  config.set('petPosition', { x, y });
});

ipcMain.on('pet:open-panel', () => togglePanel());
ipcMain.on('pet:say', (_e, { text, duration }) => showBubble(text, duration));
ipcMain.on('pet:walk', (_e, dx) => walkPet(Number(dx) || 0));
ipcMain.on('panel:cat-menu', (event, x, y) => {
  if (event.sender === panelWindow?.webContents && Number.isFinite(x) && Number.isFinite(y)) {
    showCatMenu(panelWindow, x, y);
  }
});

// Feed the cat: move dropped files to the system's recoverable trash.
ipcMain.handle('file:swallow', async (_e, paths) => {
  const result = await swallow.swallow(paths);
  const names = result.swallowed.map((r) => r.name);
  if (names.length === 1) {
    sound.play('command');
    showBubble(`Gulp. Swallowed ${names[0]}. It is in the ${recycleLocation}.`, 5000);
  } else if (names.length > 1) {
    sound.play('command');
    showBubble(`Gulp. Swallowed ${names.length} files. They are in the ${recycleLocation}.`, 5000);
  } else if (result.refused.length) {
    showBubble(`Refused: ${result.refused[0].reason}`, 5000);
  } else {
    showBubble('Nothing edible there.', 3000);
  }
  return result;
});

ipcMain.on('panel:minimize', () => { if (panelWindow) panelWindow.hide(); });
ipcMain.on('panel:close', () => { if (panelWindow) panelWindow.hide(); });
ipcMain.on('panel:open-external', (_e, url) => shell.openExternal(url));

ipcMain.on('pet:resize', (event, value, save) => {
  if (event.sender !== panelWindow?.webContents || !Number.isFinite(value)) return;
  const percent = sizePercent(value);
  resizePet(percent);
  if (save) config.set('petSizePercent', percent);
});

ipcMain.handle('config:get', () => config.all());
ipcMain.handle('config:set', (_e, patch) => {
  config.setMany(patch);
  return config.all();
});

ipcMain.handle('auth:start', async () => {
  const cfg = config.all();
  if (!cfg.googleClientId || !cfg.googleClientSecret) {
    throw new Error('Google Client ID and Secret are not configured. Open Settings to add them.');
  }
  const result = await auth.startOAuth({
    clientId: cfg.googleClientId,
    clientSecret: cfg.googleClientSecret,
  });
  config.set('googleTokens', result.tokens);
  return { connected: true, email: result.email };
});

ipcMain.handle('auth:status', () => {
  const tokens = config.get('googleTokens');
  return { connected: !!(tokens && tokens.access_token) };
});

ipcMain.handle('auth:disconnect', () => {
  config.set('googleTokens', null);
  return { connected: false };
});

ipcMain.handle('gmail:unread', async (_e, max) => {
  return gmail.getUnread({ max: max || 8, config: config.all(), showBubble });
});

ipcMain.handle('calendar:events', async (_e, max) => {
  return calendar.getEvents({ max: max || 8, config: config.all(), showBubble });
});

ipcMain.handle('calendar:range', async (_e, range) => {
  return calendar.getEventsInRange({ from: range.from, to: range.to, config: config.all() });
});

ipcMain.handle('calendar:add', async (_e, ev) => {
  try {
    const item = calendar.addLocalEvent(config.get('localCalendarFile'), ev);
    return { ok: true, item };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('calendar:delete', async (_e, id) => {
  try {
    calendar.deleteLocalEvent(config.get('localCalendarFile'), id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---------- GitHub ----------

ipcMain.handle('github:status', () => ({
  connected: !!config.get('githubToken'),
  login: config.get('githubLogin') || '',
}));

ipcMain.handle('github:connect', async (_e, token) => {
  const clean = String(token || '').trim();
  if (!clean) return { ok: false, error: 'Paste a GitHub token first.' };
  try {
    const me = await github.verify(clean);
    config.setMany({ githubToken: clean, githubLogin: me.login });
    playFx('command');
    showBubble(`GitHub connected as ${me.login}.`, 5000);
    return { ok: true, ...me };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('github:disconnect', () => {
  config.setMany({ githubToken: '', githubLogin: '' });
  return { ok: true, connected: false };
});

ipcMain.handle('github:feed', async (_e, days) => {
  const token = config.get('githubToken');
  const login = config.get('githubLogin');
  if (!token || !login) return { ok: false, error: 'Not connected' };
  try {
    const data = await github.feed({ token, login, days: Number(days) || config.get('githubDays') || 7 });
    return { ok: true, ...data };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---------- Jobsheet (CSV) ----------

function jobsheetError(e) {
  return { ok: false, error: e.message };
}

ipcMain.handle('jobsheet:read', (_e, date) => {
  try {
    return { ok: true, ...jobsheet.read(date) };
  } catch (e) {
    return jobsheetError(e);
  }
});

ipcMain.handle('jobsheet:add', (_e, { date, job, hours }) => {
  try {
    const sheet = jobsheet.addRow(date, { job, hours });
    sound.play('command');
    const title = String(job).slice(0, 32);
    showBubble(catLine(`Paw-stamped! ${title}, ${hours}h. ${sheet.date} total: ${sheet.total}h.`, `爪印盖好！「${title}」${hours} 小时，${sheet.date} 共 ${sheet.total} 小时。`), 6500);
    return { ok: true, ...sheet };
  } catch (e) {
    return jobsheetError(e);
  }
});

ipcMain.handle('jobsheet:update', (_e, { date, index, job, hours }) => {
  try {
    return { ok: true, ...jobsheet.updateRow(date, index, { job, hours }) };
  } catch (e) {
    return jobsheetError(e);
  }
});

ipcMain.handle('jobsheet:delete', (_e, { date, index }) => {
  try {
    return { ok: true, ...jobsheet.deleteRow(date, index) };
  } catch (e) {
    return jobsheetError(e);
  }
});

ipcMain.handle('jobsheet:backup', (_e, date) => {
  try {
    const file = jobsheet.backup(date);
    showBubble(`Backed up to ${path.basename(file)}`, 4500);
    return { ok: true, file };
  } catch (e) {
    return jobsheetError(e);
  }
});

ipcMain.on('jobsheet:reveal', (_e, date) => {
  const file = jobsheet.fileFor(date || jobsheet.todayKey());
  if (fs.existsSync(file)) shell.showItemInFolder(file);
  else shell.openPath(jobsheet.DIR);
});

ipcMain.handle('voice:start', () => startVoice());
ipcMain.handle('voice:stop', () => stopVoice());
ipcMain.handle('voice:cancel', () => cancelVoice());
ipcMain.handle('voice:status', async () => {
  if (!supportsVoice) return { supported: false };
  const perms = await voice.status();
  const accessibility = await workbuddy.accessibilityEnabled();
  return { supported: true, ...perms, accessibility };
});
ipcMain.handle('voice:history', () => config.get('voiceHistory') || []);
ipcMain.handle('voice:clear-history', () => { config.set('voiceHistory', []); return []; });

ipcMain.handle('workbuddy:send', (_e, text) => sendToWorkBuddy(text, 'manual'));
ipcMain.on('workbuddy:open-privacy', (_e, name) => {
  if (supportsVoice) workbuddy.openPrivacyPane(name);
});

ipcMain.on('sound:ended', (event, id) => {
  if (isWindows && event.sender === petWindow?.webContents) sound.finishRenderer(id);
});

ipcMain.handle('sound:test', (_e, set) => {
  const allowed = ['command', 'commandLoud', 'mail', 'notification', 'done', 'meet'];
  if (!allowed.includes(set)) return { ok: false };
  sound.play(set, true);
  fx(set === 'commandLoud' ? 'command' : set);
  return { ok: true, available: sound.available() };
});
ipcMain.handle('sound:mute', (_e, muted) => {
  sound.setMuted(muted);
  config.set('soundMuted', !!muted);
  if (muted) sound.stop();
  return { muted: sound.isMuted() };
});
ipcMain.handle('sound:volume', (_e, value) => {
  const v = sound.setVolume(value);
  config.set('soundVolume', v);
  return { volume: v };
});
ipcMain.handle('notify:poll', async () => {
  const items = await notify.poll();
  items.forEach(announce);
  return items;
});

ipcMain.handle('hotkey:set', (_e, patch) => {
  if (!supportsVoice) return { enabled: false, key: config.get('hotkeyKey') || 'f5', running: false };
  config.setMany({
    hotkeyEnabled: !!patch.enabled,
    hotkeyKey: patch.key || 'f5',
  });
  startHotkeyWatcher();
  return { enabled: !!config.get('hotkeyEnabled'), key: config.get('hotkeyKey') };
});

ipcMain.handle('hotkey:status', () => ({
  enabled: supportsVoice && !!config.get('hotkeyEnabled'),
  key: config.get('hotkeyKey') || 'f5',
  running: !!hotkeyProc,
}));

// ---------- Lifecycle ----------

app.whenReady().then(() => {
  sound.setMuted(!!config.get('soundMuted'));
  sound.setVolume(config.get('soundVolume') ?? 0.6);
  createPetWindow();
  createPanelWindow();
  createBubbleWindow();
  createTray();
  startPolling();
  startHotkeyWatcher();
  setTimeout(() => showBubble(supportsVoice
    ? catLine('One tap for my panel. Hold a paw to dictate a task.', '点我开面板，按住我说任务。本喵听着呢！')
    : catLine('Click me to open the panel.', '点我打开面板。'), 5500), 1200);
  const startupTab = openTabArg || config.get('startupTab');
  if (startupTab) {
    setTimeout(() => openPanel(startupTab), 1500);
    if (!openTabArg) config.set('startupTab', ''); // one-shot, don't nag on every launch
  }
  // Establish the notification baseline shortly after launch.
  setTimeout(() => {
    notify.poll()
      .then((items) => items.forEach(announce))
      .catch((e) => console.warn('Initial poll failed:', e.message));
  }, 8000);
});

app.on('window-all-closed', (e) => {
  // keep the pet alive in the tray
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (!petWindow) createPetWindow();
});

app.on('before-quit', () => {
  quitting = true;
  clearInterval(walkTimer);
  walkTimer = null;
  clearInterval(pollTimer);
  pollTimer = null;
  clearInterval(localReminderTimer);
  stopHotkeyWatcher();
  sound.stop();
  if (petWindow) {
    const [x, y] = petWindow.getPosition();
    config.set('petPosition', { x, y });
  }
  if (voiceSession) voiceSession.cancel();
});
