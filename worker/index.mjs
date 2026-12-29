// Cloudflare Worker: serves site/ plus two small API routes.
//   GET  /api/where   rough location from the visitor's IP, worked out by Cloudflare. Nothing is stored.
//   POST /api/submit  a restaurant saying it doesn't buy from Sysco. Saved for review, never published automatically.
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const FIELDS = { restaurant: [2, 120], address: [5, 200], website: [0, 200], person: [2, 100], role: [2, 80], email: [5, 200], phone: [0, 40], suppliers: [3, 2000] };
const DAILY_CAP = 200; // stops a flood of junk from filling the database

// Email the site owner. A failed alert must never lose a submission, so problems are only logged.
async function alertOwner(env, v) {
  if (!env.EMAIL || !env.ALERT_TO) return;
  const line = s => s.replace(/\s+/g, ' ');
  try {
    await env.EMAIL.send({
      from: 'submissions@alerts.knowtoeat.com', to: env.ALERT_TO, subject: `New submission: ${line(v.restaurant)}`,
      text: `${line(v.restaurant)}\n${line(v.address)}\n${v.website || 'No website given'}\n\nSays it buys from:\n${v.suppliers}\n\nSent by ${line(v.person)}, ${line(v.role)}\n${v.email}\n${v.phone || 'No phone given'}\n\nNothing is on the map yet. Before listing it, contact the restaurant using details from its own website, not the ones above.\nTo see every new submission: npm run submissions`,
    });
  } catch (e) { console.error('alert failed', e.code, e.message); }
}

async function submit(req, env, ctx) {
  if (new URL(req.url).protocol === 'http:' && new URL(req.url).hostname === 'knowtoeat.com') return json({ error: 'Please use https://knowtoeat.com' }, 403);
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return json({ error: 'Please use the form on our site.' }, 403);
  if (!/^application\/json/.test(req.headers.get('content-type') ?? '')) return json({ error: 'Please use the form on our site.' }, 415);
  if (+req.headers.get('content-length') > 12000) return json({ error: 'That’s too long.' }, 413);
  const raw = await req.text(); if (raw.length > 12000) return json({ error: 'That’s too long.' }, 413);
  let b; try { b = JSON.parse(raw); } catch { b = null; }
  if (!b || typeof b !== 'object') return json({ error: 'We couldn’t read that. Try again.' }, 400);
  if (b.company_fax) return json({ ok: true }); // hidden field only bots fill in
  const v = {}, bad = [];
  for (const [k, [min, max]] of Object.entries(FIELDS)) {
    v[k] = typeof b[k] === 'string' ? b[k].trim() : '';
    if (v[k].length < min || v[k].length > max) bad.push(k);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) && !bad.includes('email')) bad.push('email');
  if (b.confirm !== true) bad.push('confirm');
  if (bad.length) return json({ error: 'Some answers are missing or too long.', fields: bad }, 400);
  const { n } = await env.DB.prepare("SELECT count(*) AS n FROM submissions WHERE created_at > datetime('now', '-1 day')").first();
  if (n >= DAILY_CAP) return json({ error: 'We’ve had a lot of submissions today. Please try again tomorrow.' }, 429);
  const keys = Object.keys(FIELDS);
  await env.DB.prepare(`INSERT INTO submissions (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).bind(...keys.map(k => v[k])).run();
  ctx.waitUntil(alertOwner(env, v));
  return json({ ok: true });
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    try {
      if (pathname === '/api/where' && req.method === 'GET') { const c = req.cf ?? {}; return json({ latitude: c.latitude ?? null, longitude: c.longitude ?? null, city: c.city ?? null, country: c.country ?? null }); }
      if (pathname === '/api/submit') return req.method === 'POST' ? await submit(req, env, ctx) : json({ error: 'Not found' }, 404);
      if (pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    } catch (e) { console.error(e); return json({ error: 'Something went wrong on our side. Please try again.' }, 500); }
    return env.ASSETS.fetch(req);
  },
};
