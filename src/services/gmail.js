const fs = require('fs');
const os = require('os');
const path = require('path');
const { google } = require('googleapis');
const auth = require('./auth');
const config = require('./config');

const CACHE_FILE = path.join(os.homedir(), '.laowuu', 'gmail-cache.json');
const MAX_CACHE_AGE_MS = 2 * 60 * 60 * 1000;

function readWorkBuddyCache(max) {
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (!raw.connected || !Array.isArray(raw.messages)) return null;
    const fetchedAt = Date.parse(raw.fetchedAt || '');
    if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt > MAX_CACHE_AGE_MS) return null;
    return {
      connected: true,
      source: 'workbuddy',
      messages: raw.messages.slice(0, max).map((m) => ({
        id: m.id,
        from: m.from || '(unknown)',
        subject: m.subject || '(no subject)',
        date: m.date || '',
        snippet: m.snippet || '',
        url: m.url || `https://mail.google.com/mail/u/0/#inbox/${m.id}`,
      })),
    };
  } catch {
    return null;
  }
}

function announce(messages, showBubble) {
  if (!showBubble) return;
  const n = messages.length;
  showBubble(n === 0 ? 'Inbox zero. How boring.' : `${n} unread message${n === 1 ? '' : 's'}. The grumpy cat has spoken.`, 5000);
}

async function getUnread({ max = 8, config: cfg, showBubble } = {}) {
  const client = auth.getClient(cfg);
  if (!client) {
    const cached = readWorkBuddyCache(max);
    if (cached) {
      announce(cached.messages, showBubble);
      return cached;
    }
    return { connected: false, messages: [], error: 'WorkBuddy Gmail cache is missing or stale. Ask WorkBuddy to refresh Gmail.' };
  }

  client.on('tokens', (tokens) => {
    const current = config.get('googleTokens') || {};
    config.set('googleTokens', { ...current, ...tokens });
  });

  try {
    const gmailApi = google.gmail({ version: 'v1', auth: client });
    const list = await gmailApi.users.messages.list({
      userId: 'me',
      labelIds: ['UNREAD'],
      maxResults: max,
    });
    const messages = await Promise.all((list.data.messages || []).map(async (m) => {
      const detail = await gmailApi.users.messages.get({
        userId: 'me',
        id: m.id,
        format: 'metadata',
        metadataHeaders: ['From', 'Subject', 'Date'],
      });
      const headers = {};
      (detail.data.payload.headers || []).forEach((h) => { headers[h.name.toLowerCase()] = h.value; });
      return {
        id: m.id,
        from: headers.from || '(unknown)',
        subject: headers.subject || '(no subject)',
        date: headers.date || '',
        snippet: detail.data.snippet || '',
        url: `https://mail.google.com/mail/u/0/#inbox/${m.id}`,
      };
    }));

    announce(messages, showBubble);

    return { connected: true, messages };
  } catch (e) {
    console.error('Gmail error:', e.message);
    if (showBubble) showBubble('Gmail said: ' + e.message.slice(0, 90), 6000);
    return { connected: true, messages: [], error: e.message };
  }
}

module.exports = { getUnread };
