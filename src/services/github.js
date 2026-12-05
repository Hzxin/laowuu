const API = 'https://api.github.com';
const UA = 'laowuu-desktop-pet';

// Headers every call needs. The version header pins the REST API shape.
function headers(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': UA,
  };
}

function friendly(status, body) {
  if (status === 401) return 'That token was rejected. It may be wrong, revoked or expired.';
  if (status === 403) {
    if (/rate limit/i.test(body || '')) return 'GitHub rate limit reached. Try again in a few minutes.';
    return 'The token lacks permission for this. A classic token needs the "repo" and "read:user" scopes.';
  }
  if (status === 404) return 'Not found — the token probably cannot see that repository.';
  return `GitHub returned ${status}${body ? `: ${String(body).slice(0, 140)}` : ''}`;
}

async function get(path, token) {
  if (!token) throw new Error('No GitHub token saved. Add one above first.');
  let res;
  try {
    res = await fetch(`${API}${path}`, { headers: headers(token) });
  } catch (e) {
    throw new Error(`Could not reach GitHub: ${e.message}`);
  }
  if (!res.ok) {
    let body = '';
    try { body = await res.text(); } catch (_) { /* ignore */ }
    throw new Error(friendly(res.status, body));
  }
  return res.json();
}

// Who the token belongs to. Also the cheapest way to check a token works.
async function verify(token) {
  const me = await get('/user', token);
  return {
    login: me.login,
    name: me.name || '',
    avatar: me.avatar_url || '',
    htmlUrl: me.html_url || '',
    publicRepos: me.public_repos ?? null,
  };
}

const dayKey = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function firstLine(message) {
  return String(message || '').split('\n')[0].trim();
}

// Commits authored by the user on the default branch of any repo they can see.
async function fetchCommits(token, login, since) {
  const q = `author:${login} committer-date:>=${since}`;
  const data = await get(`/search/commits?q=${encodeURIComponent(q)}&sort=committer-date&order=desc&per_page=50`, token);
  return (data.items || []).map((c) => ({
    type: 'commit',
    sha: (c.sha || '').slice(0, 7),
    title: firstLine(c.commit && c.commit.message) || '(no message)',
    repo: (c.repository && c.repository.full_name) || '',
    url: c.html_url || '',
    at: (c.commit && c.commit.author && c.commit.author.date) || '',
    day: dayKey((c.commit && c.commit.author && c.commit.author.date) || ''),
  }));
}

// PRs the user opened, plus PRs they reviewed.
async function fetchPulls(token, login, since) {
  const queries = [
    { q: `author:${login} is:pr updated:>=${since}`, role: 'authored' },
    { q: `reviewed-by:${login} is:pr updated:>=${since}`, role: 'reviewed' },
  ];

  const seen = new Map();
  for (const { q, role } of queries) {
    const data = await get(`/search/issues?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=50`, token);
    for (const pr of data.items || []) {
      if (seen.has(pr.html_url)) continue;
      const repo = String(pr.repository_url || '').replace('https://api.github.com/repos/', '');
      seen.set(pr.html_url, {
        type: 'pr',
        number: pr.number,
        title: pr.title || '(untitled)',
        repo,
        url: pr.html_url || '',
        state: pr.state || '',
        role,
        at: pr.updated_at || pr.created_at || '',
        day: dayKey(pr.updated_at || pr.created_at || ''),
      });
    }
  }
  return [...seen.values()];
}

// Everything in the last `days`, newest first, grouped by local day.
async function feed({ token, login, days = 7 }) {
  const since = dayKey(new Date(Date.now() - (days - 1) * 86400000));
  const [commits, pulls] = await Promise.all([
    fetchCommits(token, login, since),
    fetchPulls(token, login, since),
  ]);

  const all = [...commits, ...pulls].filter((i) => i.day).sort((a, b) => new Date(b.at) - new Date(a.at));
  const byDay = new Map();
  for (const item of all) {
    if (!byDay.has(item.day)) byDay.set(item.day, []);
    byDay.get(item.day).push(item);
  }

  return {
    login,
    since,
    days,
    totalCommits: commits.length,
    totalPulls: pulls.length,
    groups: [...byDay.entries()].map(([day, items]) => ({ day, items })),
  };
}

module.exports = { verify, feed, API };
