const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const DIR = path.join(__dirname, '..', '..', 'assets', 'sounds');

// Which clips belong to which trigger. Swap filenames here to change the voice.
// Measured with afconvert + RMS analysis:
//   v2_awu_01  rms -12.3dB  (loudest, longest "a wu" — the aggressive one)
//   v2_awu_02  rms -15.7dB
//   v2_awu_03  rms -16.3dB
//   v2_awu_04  rms -15.6dB
//   v2_awu_05  rms -17.2dB  peak -3.1dB  (gentlest of the "awu" calls)
//   v2_awu_06  rms -16.8dB  peak -2.4dB
//   sfx_cat_received  rms -27.0dB  peak -13.5dB  (very soft, short)
const SETS = {
  // Played when Laowuu receives a command. Defaults to the gentle calls so it
  // is not jarring; the loud originals stay available as 'commandLoud'.
  command: [
    'v2_awu_05_38.0-38.8.mp4',
    'v2_awu_06_40.4-41.3.mp4',
    'v2_awu_03_32.3-33.3.mp4',
  ],
  // The original, louder "a wu / lao wu" calls.
  commandLoud: [
    'v2_awu_01_23.2-24.6.mp4',
    'v2_awu_02_29.3-31.3.mp4',
    'v2_awu_04_35.6-36.8.mp4',
  ],
  // "那个那个那个" — played for notifications.
  notification: ['v1_nagege_tight_04.0-07.0.mp4'],
  mail: ['sfx_cat_notification.mp4'],
  meet: ['sfx_cat_meet.mp4'],
  // Played when a task you sent to WorkBuddy comes back.
  done: ['sfx_cat_received.mp4'],
  // Spare clips, available if you want extra triggers later.
  extra: [
    'v1_nagege_safe_03.8-07.2.mp4',
    'sfx_cat_meet.mp4',
    'sfx_cat_notification.mp4',
  ],
};

let muted = false;
let current = null;
let volume = 0.6;
let sendClip = null;
let rendererId = 0;

function setRenderer(send) { sendClip = send; }
function finishRenderer(id) {
  if (Number.isInteger(id) && current?.id === id) current.finish();
}

const pending = [];
let previous = '';
function filesFor(set) {
  if (!Object.hasOwn(SETS, set)) return [];
  const custom = SETS[set].filter(file => fs.existsSync(path.join(DIR, file)));
  if (custom.length) return custom;
  return fs.existsSync(path.join(DIR, set + '.wav')) ? [set + '.wav'] : [];
}
function play(set, preview = false) {
  if (muted || volume <= 0) return;
  if (preview) stop();
  if (current) {
    if (!pending.includes(set) && pending.length < 6) pending.push(set);
    return;
  }
  const files = filesFor(set);
  if (!files.length) return;
  const choices = files.length > 1 ? files.filter(file => file !== previous) : files;
  previous = choices[Math.floor(Math.random() * choices.length)];
  const playback = { finish, kill: null };
  current = playback;
  function finish() {
    if (current !== playback) return;
    current = null;
    if (pending.length) play(pending.shift());
  }

  if (sendClip) {
    playback.id = ++rendererId;
    playback.kill = () => sendClip(null);
    sendClip({ id: playback.id, filename: previous, volume });
    return;
  }

  const child = spawn('/usr/bin/afplay', ['-v', String(volume), path.join(DIR, previous)], { stdio: 'ignore' });
  playback.kill = () => child.kill();
  child.once('close', finish);
  child.once('error', finish);
  return child;
}
function stop() {
  pending.length = 0;
  if (current) current.kill();
  current = null;
}
function setMuted(value) { muted = !!value; if (muted) stop(); }
function isMuted() { return muted; }
function setVolume(value) {
  const v = Number(value);
  volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.6;
  if (volume === 0) stop();
  return volume;
}
function getVolume() { return volume; }

function available() {
  return filesFor('command').length > 0 && filesFor('notification').length > 0;
}

module.exports = {
  play, stop, setMuted, isMuted, setVolume, getVolume,
  available, filesFor, SETS, DIR, setRenderer, finishRenderer,
};
