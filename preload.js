const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('laowuu', {
  // pet
  drag: (dx, dy) => ipcRenderer.send('pet:drag', { dx, dy }),
  savePosition: () => ipcRenderer.send('pet:save-position'),
  openPanel: () => ipcRenderer.send('pet:open-panel'),
  say: (text, duration) => ipcRenderer.send('pet:say', { text, duration }),
  walk: (dx) => ipcRenderer.send('pet:walk', dx),
  resizeCat: (value, save) => ipcRenderer.send('pet:resize', value, save),
  showCatMenu: (x, y) => ipcRenderer.send('panel:cat-menu', x, y),
  onPlay: (cb) => ipcRenderer.on('pet:play', (_e, action) => cb(action)),
  onFx: (cb) => ipcRenderer.on('pet:fx', (_e, fx) => cb(fx)),

  // drag & drop feeding
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file) || ''; } catch (e) { return (file && file.path) || ''; }
  },
  swallowFiles: (paths) => ipcRenderer.invoke('file:swallow', paths),

  // voice — hold the cat to talk
  supportsVoice: process.platform === 'darwin',
  opensTaskDraft: process.platform === 'win32',
  voiceStart: () => ipcRenderer.invoke('voice:start'),
  voiceStop: () => ipcRenderer.invoke('voice:stop'),
  voiceCancel: () => ipcRenderer.invoke('voice:cancel'),
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
  voiceHistory: () => ipcRenderer.invoke('voice:history'),
  clearVoiceHistory: () => ipcRenderer.invoke('voice:clear-history'),
  onVoiceState: (cb) => ipcRenderer.on('voice:state', (_e, state) => cb(state)),
  onVoiceInterim: (cb) => ipcRenderer.on('voice:interim', (_e, payload) => cb(payload)),
  onVoiceReview: (cb) => ipcRenderer.on('voice:review', (_e, payload) => cb(payload)),

  // workbuddy handoff
  sendToWorkBuddy: (text) => ipcRenderer.invoke('workbuddy:send', text),
  openPrivacy: (name) => ipcRenderer.send('workbuddy:open-privacy', name),

  onCoat: (callback) => ipcRenderer.on('pet:coat', (_event, state) => callback(state)),
  // sounds + notifications
  onSoundClip: (cb) => ipcRenderer.on('sound:clip', (_e, clip) => cb(clip)),
  soundEnded: (id) => ipcRenderer.send('sound:ended', id),
  testSound: (set) => ipcRenderer.invoke('sound:test', set),
  setMuted: (muted) => ipcRenderer.invoke('sound:mute', muted),
  setVolume: (value) => ipcRenderer.invoke('sound:volume', value),
  pollNow: () => ipcRenderer.invoke('notify:poll'),
  onNotify: (cb) => ipcRenderer.on('notify:new', (_e, n) => cb(n)),

  // global hotkey
  setHotkey: (patch) => ipcRenderer.invoke('hotkey:set', patch),
  hotkeyStatus: () => ipcRenderer.invoke('hotkey:status'),
  onHotkeyState: (cb) => ipcRenderer.on('hotkey:state', (_e, state) => cb(state)),

  // panel
  minimize: () => ipcRenderer.send('panel:minimize'),
  closePanel: () => ipcRenderer.send('panel:close'),
  openExternal: (url) => ipcRenderer.send('panel:open-external', url),
  onRefresh: (cb) => ipcRenderer.on('panel:refresh', cb),
  onOpenTab: (cb) => ipcRenderer.on('panel:tab', (_e, name) => cb(name)),

  // config
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),

  // auth
  startAuth: () => ipcRenderer.invoke('auth:start'),
  authStatus: () => ipcRenderer.invoke('auth:status'),
  disconnect: () => ipcRenderer.invoke('auth:disconnect'),

  // integrations
  getUnread: (max) => ipcRenderer.invoke('gmail:unread', max),
  getEvents: (max) => ipcRenderer.invoke('calendar:events', max),
  getEventsInRange: (from, to) => ipcRenderer.invoke('calendar:range', { from, to }),
  addEvent: (ev) => ipcRenderer.invoke('calendar:add', ev),
  deleteEvent: (id) => ipcRenderer.invoke('calendar:delete', id),

  // github
  githubStatus: () => ipcRenderer.invoke('github:status'),
  connectGitHub: (token) => ipcRenderer.invoke('github:connect', token),
  disconnectGitHub: () => ipcRenderer.invoke('github:disconnect'),
  githubFeed: (days) => ipcRenderer.invoke('github:feed', days),

  // jobsheet (CSV)
  getJobsheet: (date) => ipcRenderer.invoke('jobsheet:read', date),
  addJob: (payload) => ipcRenderer.invoke('jobsheet:add', payload),
  updateJob: (payload) => ipcRenderer.invoke('jobsheet:update', payload),
  deleteJob: (payload) => ipcRenderer.invoke('jobsheet:delete', payload),
  backupJobsheet: (date) => ipcRenderer.invoke('jobsheet:backup', date),
  revealJobsheet: (date) => ipcRenderer.send('jobsheet:reveal', date),

  // bubble
  onBubbleSide: cb => ipcRenderer.on('bubble:side', (_e, below) => cb(below)),
  onBubbleText: (cb) => ipcRenderer.on('bubble:text', (_e, text) => cb(text)),
});
