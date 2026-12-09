const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

function load(file, platform, dependencies, globals = {}) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve(file), 'utf8'), {
    ...globals,
    module,
    process: { platform, argv: [] },
    require(name) {
      if (!(name in dependencies)) throw new Error('Unexpected dependency: ' + name);
      return dependencies[name];
    },
    URLSearchParams,
    setTimeout: (callback) => callback(),
  }, { filename: file });
  return module.exports;
}

function workbuddy(platform, { openExternal } = {}) {
  const events = [];
  const service = load('../src/services/workbuddy', platform, {
    electron: { shell: { openExternal: openExternal || (async url => events.push(url)) } },
    child_process: {
      execFile(binary, args, _options, done) {
        assert.equal(platform, 'darwin', 'Windows must never launch AppleScript');
        events.push([binary, ...args]);
        done(null, '');
      },
    },
  });
  return { service, events };
}

test('Windows hands off a Unicode draft without synthesizing Return', async () => {
  const { service, events } = workbuddy('win32');
  const prompt = '整理 Q4 & budget + notes';
  const result = await service.send(prompt);
  assert.equal(result.status, 'draft');
  assert.equal(events.length, 1);
  const url = new URL(events[0]);
  assert.equal(url.protocol, 'workbuddy-ai:');
  assert.equal(url.searchParams.get('prompt'), prompt);
});

test('Windows rejects blank and oversized drafts without opening WorkBuddy', async () => {
  const { service, events } = workbuddy('win32');
  await assert.rejects(service.send('  '), /Nothing to send/);
  await assert.rejects(service.send('猫'.repeat(300)), /too long/);
  assert.equal(events.length, 0);
});

test('Windows reports an unopened protocol dispatch as a failed handoff', async () => {
  const { service } = workbuddy('win32', {
    openExternal: async () => { throw new Error('No handler'); },
  });
  await assert.rejects(service.send('Plan next week'), /open WorkBuddy/i);
});

test('macOS still submits the prompt with Return', async () => {
  const { service, events } = workbuddy('darwin');
  const result = await service.send('Plan next week', { restoreFocus: false });
  assert.equal(result.ok, true);
  assert.match(events[0], /^workbuddy-ai:/);
  assert.equal(events[1][0], '/usr/bin/osascript');
  assert.match(events[1][2], /key code 36/);
});

function appIPC(platform) {
  const handlers = new Map();
  const listeners = new Map();
  const ipcMain = {
    handle: (name, handler) => handlers.set(name, handler),
    on: (name, handler) => listeners.set(name, handler),
  };
  const voiceCalls = [];
  let privacyCalls = 0;
  const app = { on() {}, whenReady: () => ({ then() {} }) };
  load('../main', platform, {
    electron: { app, ipcMain },
    path: require('node:path'),
    fs,
    './src/services/config': {
      get(key) { return key === 'hotkeyEnabled' ? true : undefined; },
      setMany() {},
    },
    './src/services/auth': {},
    './src/services/gmail': {},
    './src/services/calendar': {},
    './src/services/voice': {
      available: () => { voiceCalls.push('available'); return true; },
      status: async () => { voiceCalls.push('status'); return { mic: 'authorized' }; },
      startHotkey: () => { voiceCalls.push('hotkey'); return {}; },
    },
    './src/services/workbuddy': {
      accessibilityEnabled: async () => true,
      openPrivacyPane: () => { privacyCalls++; },
    },
    './src/services/sound': {},
    './src/services/notify': {},
    './src/services/swallow': {},
    './src/services/jobsheet': {},
    './src/services/github': {},
    './src/services/cat-line': {},
    './src/services/taskwatch': {},
  });
  return { handlers, listeners, voiceCalls, get privacyCalls() { return privacyCalls; } };
}

test('Windows IPC disables voice and hotkeys despite an enabled saved hotkey', async () => {
  const api = appIPC('win32');
  assert.equal((await api.handlers.get('voice:status')()).supported, false);
  assert.equal(api.handlers.get('voice:start')().error, 'unsupported_platform');
  assert.equal(api.handlers.get('hotkey:set')(null, { enabled: true }).enabled, false);
  assert.equal(api.handlers.get('hotkey:status')().running, false);
  api.listeners.get('workbuddy:open-privacy')(null, 'microphone');
  assert.deepEqual(api.voiceCalls, []);
  assert.equal(api.privacyCalls, 0);
});

test('macOS IPC still queries voice status and starts the hotkey watcher', async () => {
  const api = appIPC('darwin');
  assert.equal((await api.handlers.get('voice:status')()).mic, 'authorized');
  assert.equal(api.handlers.get('hotkey:set')(null, { enabled: true }).enabled, true);
  assert.equal(api.handlers.get('hotkey:status')().running, true);
  assert.deepEqual(api.voiceCalls, ['status', 'available', 'hotkey']);
});

test('Windows cues queue and mute without spawning afplay', () => {
  const clips = [];
  const sound = load('../src/services/sound', 'win32', {
    child_process: { spawn() { assert.fail('A Windows cue launched afplay'); } },
    path: require('node:path'),
    fs: { existsSync: (filename) => filename.endsWith('.wav') },
  }, { __dirname: '/app/src/services' });
  sound.setRenderer(clip => clips.push(clip));

  sound.play('command');
  sound.play('mail');
  assert.equal(clips.length, 1);
  assert.equal(clips[0].filename, 'command.wav');
  sound.finishRenderer(clips[0].id);
  assert.equal(clips[1].filename, 'mail.wav');

  sound.play('meet', true);
  assert.equal(clips[2], null);
  assert.equal(clips[3].filename, 'meet.wav');
  sound.finishRenderer(clips[1].id);
  sound.setMuted(true);
  sound.play('command');
  assert.equal(clips.length, 5);
  assert.equal(clips[4], null);
});
