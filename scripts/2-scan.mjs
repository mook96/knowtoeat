// Step 2: read each restaurant's own website and keep the sentences about where food comes from.
// Honours robots.txt. Output: data/scan-<shard>.jsonl, one site per line (machine candidates; NOT publishable until reviewed).
// Resumable: sites already in the file are skipped, so just run it again if it stops.
import fs from 'node:fs';
import dns from 'node:dns/promises';
const UA = 'Mozilla/5.0 (compatible; restaurant-sourcing-research/0.1)';
const places = JSON.parse(fs.readFileSync('data/osm-nyc.json', 'utf8'));
const byHost = new Map();
for (const p of places) {
  let u; try { u = new URL(/^https?:/.test(p.site) ? p.site : 'https://' + p.site); } catch { continue; }
  const h = u.hostname.replace(/^www\./, '').toLowerCase();
  if (/facebook|instagram|yelp|toasttab|grubhub|doordash|ubereats|linktr|google|seamless|business\.site|clover|menupages|squareup|tripadvisor|order\.online|resy|opentable/.test(h)) continue;
  if (!/restaurant|cafe|fast_food/.test(p.amenity)) continue;
  if (!byHost.has(h)) byHost.set(h, { host: h, url: u.href, places: [] });
  byHost.get(h).places.push(p);
}
const readCapped = async (r, max = 1_500_000) => {
  const d = new TextDecoder(); let s = '';
  for await (const c of r.body) { s += d.decode(c, { stream: true }); if (s.length > max) break; }
  return s;
};
const sleep = ms => new Promise(f => setTimeout(f, ms));
// Many sites share a hosting platform (Squarespace, Wix...). Each platform gets its own pace, and its own pause when it says 429.
const resolver = new dns.Resolver({ timeout: 3000, tries: 2 }), nets = new Map();
const net = h => { if (!nets.has(h)) nets.set(h, resolver.resolve4(h).then(a => a.sort()[0].split('.').slice(0, 2).join('.'), () => 'none ' + h)); return nets.get(h); };
const lanes = new Map(), GAP = 350;
const get = async (u, ms = 12000, retry = true) => {
  const k = await net(new URL(u).hostname);
  if (!lanes.has(k)) lanes.set(k, { next: 0, wait: 20000 });
  const lane = lanes.get(k);
  while (Date.now() < lane.next) await sleep(lane.next - Date.now());
  lane.next = Date.now() + GAP;
  try {
    const r = await fetch(u, { headers: { 'user-agent': UA, accept: 'text/html,*/*' }, signal: AbortSignal.timeout(ms) });
    if (r.status === 429) {
      lane.next = Math.max(lane.next, Date.now() + Math.min((+r.headers.get('retry-after') || 0) * 1000 || lane.wait, 120000));
      if (retry) { await r.body?.cancel(); return get(u, ms, false); }
    }
    if (!/html|text\/plain/.test(r.headers.get('content-type') ?? '')) return { url: r.url, status: r.status, body: '' };
    return { url: r.url, status: r.status, body: await readCapped(r) };
  } catch (e) { return { url: u, status: 0, body: '' }; }
};
const disallowed = txt => { // rules in the "*" group
  const rules = []; let on = false, lastUA = false;
  for (const l of txt.split(/\r?\n/)) {
    const m = l.replace(/#.*/, '').match(/^\s*(user-agent|disallow)\s*:\s*(.*?)\s*$/i); if (!m) continue;
    if (/user-agent/i.test(m[1])) { on = (lastUA && on) || m[2] === '*'; lastUA = true; }
    else { lastUA = false; if (on && m[2]) rules.push(m[2]); }
  }
  // robots patterns: * is a wildcard, a trailing $ anchors the end
  return rules.map(r => new RegExp('^' + r.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$(?!$)/g, '\\$')));
};
export const toText = h => h.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/li|\/h\d|\/div|\/td)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&nbsp;|&#160;/g, ' ').replace(/&#8217;|&rsquo;|&#x27;|&#0?39;|’/g, "'").replace(/&mdash;|&#8212;/g, '—').replace(/[ \t]+/g, ' ');
const NAMED = /\b((?:[A-Z][\w'&.-]+ ){1,4}(?:Farms?|Farmstead|Creamery|Ranch|Dairy|Mills?|Fisheries|Orchards?|Meats|Provisions|Seafood|Grange|Greenmarket|Co-?[Oo]p))\b/g;
const TOPIC = /\bour (farm|purveyor|supplier|producer|fisher|sourc|partner farm)|purveyors?\b|suppliers?\b|sourc(e|ed|ing) (from|our|all|ingredient|local|direct)|direct(ly)? from (the )?(farm|fisher|local)|local farm|farmers? (we|and|who)|greenmarket|farmers'? market|farm.to.table|whole.animal|day.?boat/i;
const PATH = /about|story|sourc|farm|purvey|supplier|mission|philosoph|sustain|values|partner|ingredient|producer/i;
const scan = async s => {
  const root = new URL(s.url).origin;
  const rb = await get(root + '/robots.txt', 8000);
  const rules = rb.status === 200 ? disallowed(rb.body) : [];
  const ok = u => { const x = new URL(u), p = x.pathname + x.search; return !rules.some(r => r.test(p)); };
  if (!ok(s.url)) return { host: s.host, skipped: 'robots' };
  const home = await get(s.url); if (home.status !== 200 || !home.body) return { host: s.host, skipped: 'http ' + home.status };
  const base = new URL(home.url), links = new Set();
  for (const m of home.body.matchAll(/href=["']([^"'#?]+)/gi)) { try { const x = new URL(m[1], base); if (x.hostname === base.hostname && PATH.test(x.pathname) && !/\.\w{2,4}$/.test(x.pathname) && ok(x.href)) links.add(x.origin + x.pathname); } catch {} }
  links.delete(home.url);
  const rank = l => /sourc|farm|purvey|supplier|producer/i.test(l) ? 0 : /about|story|sustain/i.test(l) ? 1 : 2;
  const pages = [home]; for (const l of [...links].sort((a, b) => rank(a) - rank(b)).slice(0, 4)) pages.push(await get(l));
  const hits = [], named = new Set(), seen = new Set(); let sysco = [];
  for (const p of pages) for (const line of toText(p.body).split(/\n|(?<=[.!?])\s+(?=[A-Z])/)) {
    const t = line.trim(); if (t.length < 12 || t.length > 2000 || seen.has(t)) continue; seen.add(t);
    if (/\bsysco\b|restaurant depot/i.test(t)) sysco.push({ url: p.url, t: t.slice(0, 400) });
    const n = [...t.matchAll(NAMED)].map(m => m[1]); n.forEach(x => named.add(x));
    if (n.length || TOPIC.test(t)) hits.push({ url: p.url, t: t.slice(0, 500) });
  }
  return { host: s.host, url: home.url, named: [...named], hits: hits.slice(0, 40), sysco };
};
const [shard, of] = (process.env.SHARD ?? '0/1').split('/').map(Number); // e.g. SHARD=1/4 to split the work
const OUT = `data/scan-${shard}.jsonl`;
const done = new Set(fs.readdirSync('data').filter(f => /^scan.*\.jsonl$/.test(f)).flatMap(f => fs.readFileSync('data/' + f, 'utf8').split('\n').flatMap(l => { try { const r = JSON.parse(l); return (r.skipped === 'robots' && !r.v2) || r.skipped === 'http 429' ? [] : [r.host]; } catch { return []; } })));
const list = [...byHost.values()].filter((s, k) => k % of === shard && s.places.length <= 8 && !done.has(s.host)); let i = 0, n = 0;
console.log(done.size, 'already read,', list.length, 'to go');
// One queue per platform, so a slow or blocked platform never holds up the rest.
const queues = new Map();
await Promise.all(Array.from({ length: 40 }, async () => { while (i < list.length) { const s = list[i++], k = await net(s.host); (queues.get(k) ?? queues.set(k, []).get(k)).push(s); } }));
const big = [...queues.values()].filter(q => q.length > 25), small = [...queues.values()].filter(q => q.length <= 25).flat();
const work = async q => {
  while (q.length) {
    const s = q.shift(); let r;
    try { r = await Promise.race([scan(s), new Promise(f => setTimeout(f, 180000, { host: s.host, skipped: 'timeout' }).unref())]); } catch (e) { r = { host: s.host, skipped: e.name }; }
    fs.appendFileSync(OUT, JSON.stringify({ ...r, v2: true, places: s.places }) + '\n');
    if (++n % 200 === 0) console.log(n, Math.round(process.memoryUsage().rss / 1e6) + 'MB');
  }
};
console.log('platform queues:', big.map(q => q.length).join(', '), '| other sites:', small.length);
await Promise.all([...big.flatMap(q => [work(q), work(q), work(q)]), ...Array.from({ length: 14 }, () => work(small))]);
console.log('done'); process.exit(0);
