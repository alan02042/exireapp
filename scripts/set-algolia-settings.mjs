// scripts/set-algolia-settings.mjs
const APP_ID = process.env.ALGOLIA_APP_ID;
const ADMIN_API_KEY = process.env.ALGOLIA_ADMIN_API_KEY;
const INDEXES = ['exire_users', 'exire_groups'];
const VALUE = 5;

if (!APP_ID || !ADMIN_API_KEY || /^(xxx|yyy)$/i.test(APP_ID) || /^(xxx|yyy)$/i.test(ADMIN_API_KEY)) {
  console.error('Set real ALGOLIA_APP_ID and ALGOLIA_ADMIN_API_KEY env vars before running.');
  process.exit(1);
}

const HOSTS = [
  `https://${APP_ID}-dsn.algolia.net/1`,
  `https://${APP_ID}.algolia.net/1`,
];

async function putSettings(base, indexName, body) {
  const url = `${base}/indexes/${encodeURIComponent(indexName)}/settings`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      'X-Algolia-Application-Id': APP_ID,
      'X-Algolia-API-Key': ADMIN_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`PUT failed ${res.status} ${res.statusText}: ${await res.text()}`);
}

async function getSettings(base, indexName) {
  const url = `${base}/indexes/${encodeURIComponent(indexName)}/settings`;
  const res = await fetch(url, {
    headers: {
      'X-Algolia-Application-Id': APP_ID,
      'X-Algolia-API-Key': ADMIN_API_KEY,
    },
  });
  if (!res.ok) throw new Error(`GET failed ${res.status} ${res.statusText}: ${await res.text()}`);
  return res.json();
}

async function setHitsPerPage(indexName, value) {
  let lastErr;
  for (const base of HOSTS) {
    try {
      // classic shape first, then nested fallback
      try { await putSettings(base, indexName, { hitsPerPage: value }); }
      catch { await putSettings(base, indexName, { pagination: { hitsPerPage: value } }); }
      const settings = await getSettings(base, indexName);
      const effective = settings.hitsPerPage ?? settings.pagination?.hitsPerPage;
      console.log(`✅ ${indexName}: hitsPerPage = ${effective} (via ${new URL(base).host})`);
      return;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

for (const name of INDEXES) {
  // If your actual index names differ, update this list
  await setHitsPerPage(name, VALUE);
}
console.log('Done.');
