const pet = document.getElementById('pet');
const badge = document.getElementById('badge');

const query = new URLSearchParams(location.search);
const preview = query.has('preview');
const guest = query.has('guest');
const bridge = window.laowuu || { walk() {}, say() {}, drag() {}, savePosition() {}, openPanel() {}, onBubbleText() {},
  voiceStart() {}, voiceStop() {}, voiceCancel() {} };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const portrait = document.querySelector('#portrait');
const draw = createPetMotion(document.querySelector('#fur'));
const poses = new Map();
let coat = 'tabby';
function setCoat(value) {
  coat = value === 'siamese' ? value : 'tabby';
  for (const pose of ['idle', 'curious', 'paw', 'blink', 'scratch', 'crouch']) {
    const key = coat + '/' + pose;
    if (poses.has(key)) continue;
    const image = new Image();
    image.src = 'assets/poses/' + key + '.webp';
    poses.set(key, image);
  }
}
setCoat(query.get('coat'));
let restRight = query.get('right') === '1';
let meetingRight = null;
let walkRight = null;
function updateFacing() {
  pet.classList.toggle('right', meetingRight ?? walkRight ?? restRight);
}
updateFacing();
if (guest) pet.classList.add('hissing');

let dragging = false;
let moved = false;
let lastX = 0;
let lastY = 0;
let downX = 0, downY = 0;
let clickTimer = null;

/* ---------- Hold to talk ---------- */

const HOLD_MS = 350;        // press this long without moving to start listening
const DRAG_THRESHOLD = 4;   // px of movement that turns a press into a drag

let pressing = false;
let holdTimer = null;
let listening = false;
let spokeThisPress = false;
// True from the moment we ask main to listen until we tell it to stop. Kept
// separate from `listening` because main can end a session on its own (an
// error, or a permission timeout) while the button is still held — and the
// release must still be delivered, or the helper is left running.
let sessionOpen = false;

function startListening() {
  if (listening) return;
  listening = true;
  sessionOpen = true;
  spokeThisPress = true;
  pet.classList.add('listening');
  bridge.voiceStart();
}

function stopListening() {
  if (!sessionOpen) return;
  sessionOpen = false;
  listening = false;
  pet.classList.remove('listening');
  bridge.voiceStop();
}

function cancelListening() {
  if (!sessionOpen) return;
  sessionOpen = false;
  listening = false;
  pet.classList.remove('listening');
  bridge.voiceCancel();
}

/* ---------- Dragging ---------- */

pet.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.ctrlKey) return;
  pressing = true;
  dragging = false;
  moved = false;
  spokeThisPress = false;
  lastX = e.screenX;
  lastY = e.screenY;
  downX = lastX; downY = lastY;
  clearTimeout(holdTimer);
  if (bridge.supportsVoice) {
    holdTimer = setTimeout(() => {
      // Still holding and not dragging → start listening.
      if (pressing && !moved) startListening();
    }, HOLD_MS);
  }
});

window.addEventListener('mousemove', (e) => {
  if (!pressing) return;
  const dx = e.screenX - lastX;
  const dy = e.screenY - lastY;
  lastX = e.screenX;
  lastY = e.screenY;

  if (listening) return; // holding still to talk; ignore jitter

  if (!moved && Math.hypot(e.screenX - downX, e.screenY - downY) >= DRAG_THRESHOLD) {
    moved = true;
    dragging = true;
    pet.classList.add('dragging');
    clearTimeout(holdTimer);
  }
  if (dragging) bridge.drag(dx, dy);
});

window.addEventListener('mouseup', () => {
  if (!pressing) return;
  pressing = false;
  clearTimeout(holdTimer);
  pet.classList.remove('dragging');

  // Always deliver the release if a session was opened, even if main already
  // reported it as finished.
  if (sessionOpen) {
    stopListening();
    return;
  }
  if (dragging) {
    dragging = false;
    bridge.savePosition();
  }
});

/* ---------- Clicks: single = panel, double = scratch ---------- */

pet.addEventListener('click', (e) => {
  if (e.button !== 0 || e.ctrlKey) return;
  // A press that turned into hold-to-talk or a drag is not a click.
  if (moved || spokeThisPress) return;
  if (clickTimer) {
    clearTimeout(clickTimer);
    clickTimer = null;
    scratch();
    return;
  }
  clickTimer = setTimeout(() => {
    clickTimer = null;
    if (!moved) bridge.openPanel();
  }, 230);
});

/* ---------- Animations ---------- */

let action = '';
let actionTimer;
function act(name, duration) {
  if (dragging || listening || guest) return false;
  clearTimeout(actionTimer);
  if (action) pet.classList.remove(action);
  walkRight = null;
  updateFacing();
  action = name;
  pet.classList.add(name);
  actionTimer = setTimeout(() => {
    pet.classList.remove(name);
    action = '';
    walkRight = null;
    updateFacing();
  }, duration);
  return true;
}
function scratch() { act('scratching', 1600); }
function walk(dx = 64) {
  if (reduced.matches || !act('walking', 900)) return;
  walkRight = dx > 0;
  updateFacing();
  bridge.walk(dx);
}
function nap() { act('sleepy', 5400); }
function hiss() { act('hissing', 1600); }
function react(type) {
  if (type === 'done') act('done', 1000);
  else if (type === 'command') act('perk', 650);
  else act('alert', 1000);
}
function perform(name) {
  if (name === 'walk') walk(Math.random() < .5 ? -64 : 64);
  else if (name === 'scratch') scratch();
  else if (name === 'nap') nap();
  else if (name === 'hiss') hiss();
}
window.laowuuPet = { walk, scratch, nap, hiss, perk: () => react('command'), alertShake: () => react('notification') };
bridge.onPlay?.(perform);
bridge.onFx?.(event => react(event.type));

let cue = null;
bridge.onSoundClip?.(clip => {
  cue?.pause();
  cue = null;
  if (!clip) return;
  const audio = new Audio('../assets/sounds/' + encodeURIComponent(clip.filename));
  cue = audio;
  audio.volume = clip.volume;
  const finish = () => {
    if (cue !== audio) return;
    cue = null;
    bridge.soundEnded(clip.id);
  };
  audio.addEventListener('ended', finish, { once: true });
  audio.addEventListener('error', finish, { once: true });
  audio.play().catch(finish);
});
bridge.onBubbleText(() => {});
bridge.onCoat?.(event => {
  if (event.coat) setCoat(event.coat);
  if (typeof event.restRight === 'boolean') restRight = event.restRight;
  if (typeof event.walkRight === 'boolean' && action === 'walking') walkRight = event.walkRight;
  if ('meetingRight' in event) {
    meetingRight = event.meetingRight;
    if (meetingRight !== null) act('hissing', 2600);
  }
  updateFacing();
});
if (preview) window.addEventListener('message', event => {
  if (event.source !== parent) return;
  if (event.data === 'switch') setCoat(coat === 'tabby' ? 'siamese' : 'tabby');
  else if (event.data === 'left' || event.data === 'right') walk(event.data === 'left' ? -64 : 64);
  else if (event.data === 'done') react('done');
  else perform(event.data);
});

// Localized motion leaves the muzzle and the four points of contact intact.
let blink = performance.now() + 2700;
function frame() {
  if (document.hidden) return;
  const time = performance.now();
  const is = name => pet.classList.contains(name);
  if (time > blink + 160) blink = time + 2800 + Math.random() * 3200;
  let pose = 'idle';
  if (is('scratching')) pose = 'scratch';
  else if (is('sleepy')) pose = 'crouch';
  else if (is('done')) pose = 'paw';
  else if (is('swallowing') || (!reduced.matches && time >= blink && !(coat === 'siamese' && is('walking')))) pose = 'blink';
  else if (is('listening') || is('hungry') || is('alert') || is('perk')) pose = 'curious';
  const image = poses.get(coat + '/' + pose);
  if (!image.complete || !image.naturalWidth) return;
  if (portrait.src !== image.src) portrait.src = image.src;
  const gait = !reduced.matches && is('walking');
  const arch = gait || is('hissing') || is('alert');
  draw(image, [time * .017, Number(gait), Number(arch), Number(!reduced.matches && is('scratching')),
    reduced.matches ? 0 : Math.sin(time * .002), Number(coat === 'siamese')]);
}
setInterval(frame, 1000 / 24);
frame();

/* ---------- Voice session state from main ---------- */

if (typeof bridge.onVoiceState === 'function') {
  bridge.onVoiceState((state) => {
    // Main ended the session (error, timeout or cancel) while we still held.
    // Drop the visual state, but keep sessionOpen so the release is still
    // delivered and the helper is not left running.
    if (!state.listening && listening) {
      listening = false;
      pet.classList.remove('listening');
    }
  });
}

/* ---------- Ambient behavior ---------- */

window.setBadge = (count) => {
  if (!count || count <= 0) {
    badge.classList.add('hidden');
  } else {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.remove('hidden');
  }
};

function scheduleIdle() {
  if (guest || preview) return;
  setTimeout(() => {
    if (!reduced.matches && !action && !pressing && !document.hidden && !pet.matches(':hover')) {
      const choices = ['walk', 'walk', 'scratch', 'nap', 'hiss'];
      perform(choices[Math.floor(Math.random() * choices.length)]);
    }
    scheduleIdle();
  }, 22000 + Math.random() * 18000);
}
scheduleIdle();

/* ---------- Feed the cat: drop files to swallow them ---------- */

let dragDepth = 0;

function droppedPaths(e) {
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
  return files
    .map((file) => {
      if (window.laowuu && typeof bridge.pathForFile === 'function') {
        const resolved = bridge.pathForFile(file);
        if (resolved) return resolved;
      }
      return file.path || '';
    })
    .filter(Boolean);
}

// Never let a dropped file navigate the pet window.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

pet.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth += 1;
  pet.classList.add('hungry');
});

pet.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  if (!pet.classList.contains('hungry')) pet.classList.add('hungry');
});

pet.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) pet.classList.remove('hungry');
});

pet.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  dragDepth = 0;
  pet.classList.remove('hungry');

  const paths = droppedPaths(e);
  if (!paths.length) {
    bridge.say('Nothing edible there.', 3000);
    return;
  }

  pet.classList.add('swallowing');
  setTimeout(() => pet.classList.remove('swallowing'), 1000);

  try {
    await bridge.swallowFiles(paths);
  } catch (err) {
    bridge.say('Could not swallow that: ' + err.message, 5000);
  }
});
