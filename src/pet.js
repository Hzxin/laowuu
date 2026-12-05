const pet = document.getElementById('pet');
const badge = document.getElementById('badge');

let dragging = false;
let moved = false;
let lastX = 0;
let lastY = 0;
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
  window.laowuu.voiceStart();
}

function stopListening() {
  if (!sessionOpen) return;
  sessionOpen = false;
  listening = false;
  pet.classList.remove('listening');
  window.laowuu.voiceStop();
}

function cancelListening() {
  if (!sessionOpen) return;
  sessionOpen = false;
  listening = false;
  pet.classList.remove('listening');
  window.laowuu.voiceCancel();
}

/* ---------- Dragging ---------- */

pet.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  pressing = true;
  dragging = false;
  moved = false;
  spokeThisPress = false;
  lastX = e.screenX;
  lastY = e.screenY;
  pet.classList.add('dragging');
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    // Still holding and not dragging → start listening.
    if (pressing && !moved) startListening();
  }, HOLD_MS);
});

window.addEventListener('mousemove', (e) => {
  if (!pressing) return;
  const dx = e.screenX - lastX;
  const dy = e.screenY - lastY;
  lastX = e.screenX;
  lastY = e.screenY;

  if (listening) return; // holding still to talk; ignore jitter

  if (!moved && Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD) {
    moved = true;
    dragging = true;
    clearTimeout(holdTimer);
  }
  if (dragging) window.laowuu.drag(dx, dy);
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
    window.laowuu.savePosition();
  }
});

/* ---------- Clicks: single = panel, double = scratch ---------- */

pet.addEventListener('click', () => {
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
    if (!moved) window.laowuu.openPanel();
  }, 230);
});

pet.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (typeof window.laowuu.contextMenu === 'function') {
    window.laowuu.contextMenu();
  } else {
    window.laowuu.say('Rawr. Right-click is for losers. Use the panel.', 4000);
  }
});

/* ---------- Animations ---------- */

function scratch(duration = 1400) {
  if (dragging || listening || pet.classList.contains('scratching')) return;
  pet.classList.add('scratching');
  setTimeout(() => pet.classList.remove('scratching'), duration);
}

function walk(dx = 64) {
  if (dragging || listening || pet.classList.contains('walking')) return;
  pet.classList.add('walking');
  if (typeof window.laowuu.walk === 'function') window.laowuu.walk(dx);
  setTimeout(() => pet.classList.remove('walking'), 1300);
}

function nap(duration = 9000) {
  if (dragging || listening) return;
  pet.classList.add('sleepy');
  setTimeout(() => pet.classList.remove('sleepy'), duration);
}

// Small helper for previews and external triggers.
window.laowuuPet = { walk, scratch, nap };

/* ---------- Incoming actions (tray + right-click menu) ---------- */

if (typeof window.laowuu.onPlay === 'function') {
  window.laowuu.onPlay((action) => {
    if (action === 'walk') walk(Math.random() < 0.5 ? -70 : 70);
    if (action === 'scratch') scratch();
    if (action === 'nap') nap();
  });
}

window.laowuu.onBubbleText(() => {}); // keeps the channel warm

/* ---------- Sound + animation triggers (main process) ---------- */

function perk() {
  if (dragging || listening) return;
  pet.classList.remove('perk');
  void pet.offsetWidth; // restart the animation
  pet.classList.add('perk');
  setTimeout(() => pet.classList.remove('perk'), 900);
}

function alertShake() {
  if (dragging || listening) return;
  pet.classList.remove('alert');
  void pet.offsetWidth;
  pet.classList.add('alert');
  setTimeout(() => pet.classList.remove('alert'), 1200);
}

window.laowuuPet = { ...(window.laowuuPet || {}), perk, alertShake };

if (typeof window.laowuu.onFx === 'function') {
  window.laowuu.onFx((fx) => {
    if (fx.type === 'command') perk();
    else if (fx.type === 'notification') alertShake();
  });
}

/* ---------- Voice session state from main ---------- */

if (typeof window.laowuu.onVoiceState === 'function') {
  window.laowuu.onVoiceState((state) => {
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

// Occasionally look sleepy.
setInterval(() => {
  if (Math.random() < 0.25) {
    pet.classList.add('sleepy');
    setTimeout(() => pet.classList.remove('sleepy'), 4500);
  }
}, 22000);

// Occasionally take a few steps in either direction.
function scheduleWalk() {
  setTimeout(() => {
    if (!dragging && !document.hidden) {
      walk(Math.random() < 0.5 ? -64 : 64);
    }
    scheduleWalk();
  }, 18000 + Math.random() * 18000);
}
scheduleWalk();

// Occasionally scratch the floor.
function scheduleScratch() {
  setTimeout(() => {
    if (!dragging && !document.hidden) scratch(1400);
    scheduleScratch();
  }, 60000 + Math.random() * 40000);
}
scheduleScratch();

/* ---------- Feed the cat: drop files to swallow them ---------- */

let dragDepth = 0;

function droppedPaths(e) {
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
  return files
    .map((file) => {
      if (window.laowuu && typeof window.laowuu.pathForFile === 'function') {
        const resolved = window.laowuu.pathForFile(file);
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
    window.laowuu.say('Nothing edible there.', 3000);
    return;
  }

  pet.classList.add('swallowing');
  setTimeout(() => pet.classList.remove('swallowing'), 1000);

  try {
    await window.laowuu.swallowFiles(paths);
  } catch (err) {
    window.laowuu.say('Could not swallow that: ' + err.message, 5000);
  }
});
