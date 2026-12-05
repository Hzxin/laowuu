const http = require('http');
const { shell } = require('electron');
const { google } = require('googleapis');

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
];

function makeClient(clientId, clientSecret, redirectUri) {
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

function startOAuth({ clientId, clientSecret }) {
  return new Promise((resolve, reject) => {
    let server;
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (server) server.close();
      if (err) reject(err); else resolve(value);
    };

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/callback') {
        res.writeHead(404); res.end('Not found'); return;
      }
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      if (error || !code) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Authorization failed: ${error || 'no code'}. You can close this window.`);
        finish(new Error(`Authorization failed: ${error || 'no code'}`));
        return;
      }
      try {
        const redirectUri = `http://localhost:${server.address().port}/callback`;
        const client = makeClient(clientId, clientSecret, redirectUri);
        const { tokens } = await client.getToken(code);
        client.setCredentials(tokens);
        const userInfo = await google.oauth2({ version: 'v2', auth: client }).userinfo.get();
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>Laowuu is connected. You can close this window and return to the app.</h2>');
        finish(null, { tokens, email: userInfo.data.email });
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Token exchange failed: ${e.message}. Close this window and try again.`);
        finish(e);
      }
    });

    server.on('error', (e) => finish(e));

    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      const redirectUri = `http://localhost:${port}/callback`;
      const client = makeClient(clientId, clientSecret, redirectUri);
      const url = client.generateAuthUrl({
        access_type: 'offline',
        scope: SCOPES,
        prompt: 'consent',
      });
      shell.openExternal(url);
      setTimeout(() => {
        if (!settled) finish(new Error('Authorization timed out (5 minutes).'));
      }, 5 * 60 * 1000).unref();
    });
  });
}

function getClient(cfg) {
  if (!cfg.googleTokens || !cfg.googleTokens.access_token) return null;
  if (!cfg.googleClientId || !cfg.googleClientSecret) return null;
  const client = makeClient(cfg.googleClientId, cfg.googleClientSecret, 'http://localhost/callback');
  client.setCredentials(cfg.googleTokens);
  return client;
}

module.exports = { startOAuth, getClient, SCOPES };
