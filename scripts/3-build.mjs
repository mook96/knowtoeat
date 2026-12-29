// Step 3: join the human-reviewed list (data/reviewed.json) to NYC's official restaurant register.
// Anything the city doesn't list at that address is left out, so closed places drop off. Output: site/data/nyc.json
import fs from 'node:fs';
const API = 'https://data.cityofnewyork.us/resource/43nn-pn8j.json';
const reviewed = JSON.parse(fs.readFileSync('data/reviewed.json', 'utf8'));
const ask = async w => { const u = new URL(API); u.search = new URLSearchParams({ $where: w, $order: 'inspection_date DESC', $limit: '400' }); const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${await r.text()}`); return r.json(); };
const lit = s => `'${String(s).replace(/'/g, "''")}'`;
for (const e of reviewed) if (!['named', 'local', 'declared'].includes(e.tier) || (!e.src && e.tier !== 'declared')) throw new Error(`${e.name}: needs a known tier and a source link`);
const places = [], missing = [], notes = [];
let dataDate = '';
const escRe = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, '\\$&');
const owned = JSON.parse(fs.readFileSync('data/sysco-owned.json', 'utf8')).names.map(n => new RegExp(`(^|[^a-z])${escRe(n)}([^a-z]|$)`));
for (const e of reviewed) for (const s of e.suppliers ?? []) if (owned.some(r => r.test(s.n.toLowerCase()))) throw new Error(`${e.name} lists ${s.n}, which Sysco owns. Remove the entry.`);
await Promise.all(reviewed.flatMap(e => e.at.map(async loc => {
  const rows = loc.lat && !loc.camis ? [] : await ask(loc.camis ? `camis=${lit(loc.camis)}` : `zipcode=${lit(loc.zip)} and upper(dba) like ${lit('%' + (loc.dba ?? e.dba).toUpperCase() + '%')}${loc.no ? ` and building=${lit(loc.no)}` : ''}`);
  if (loc.lat) { // register has no entry (state-licensed shops) or a wrong address: use the reviewed location
    const g = rows.find(x => /^[ABC]$/.test(x.grade ?? ''));
    places.push({ id: loc.camis ?? 'x-' + e.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + loc.zip, name: e.name, cuisine: e.cuisine, boro: loc.boro, hood: loc.hood ?? '', addr: loc.addr, zip: loc.zip, lat: loc.lat, lon: loc.lon, phone: rows[0]?.phone ?? '', grade: g?.grade ?? '', gradeDate: (g?.grade_date ?? '').slice(0, 10), tier: e.tier, suppliers: e.suppliers ?? [], summary: e.summary ?? '', src: e.src ?? '', checked: e.checked }); return;
  }
  const ids = [...new Set(rows.map(r => r.camis))];
  if (!ids.length) { missing.push(`${e.name} (${loc.no ?? ''} ${loc.zip})`); return; }
  if (ids.length > 1) notes.push(`${e.name}: ${ids.map(i => { const r = rows.find(x => x.camis === i); return `${i} ${r.dba} ${r.building} ${r.street}`; }).join(' | ')}`);
  const r = rows[0], g = rows.find(x => x.camis === r.camis && /^[ABC]$/.test(x.grade ?? ''));
  if (!+r.latitude) { missing.push(`${e.name}: no coordinates`); return; }
  if (/closed/i.test(r.action ?? '') && !/re-?opened/i.test(r.action)) notes.push(`${e.name}: latest action "${r.action}" ${r.inspection_date}`);
  dataDate = r.record_date > dataDate ? r.record_date : dataDate;
  const street = r.street.toLowerCase().replace(/\s+/g, ' ').replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
  places.push({ id: r.camis, name: e.name, cuisine: e.cuisine ?? r.cuisine_description, boro: r.boro, hood: loc.hood ?? '', addr: `${r.building} ${street}`, zip: r.zipcode, lat: +(+r.latitude).toFixed(6), lon: +(+r.longitude).toFixed(6), phone: r.phone ?? '', grade: g?.grade ?? '', gradeDate: (g?.grade_date ?? g?.inspection_date ?? '').slice(0, 10), tier: e.tier, suppliers: e.suppliers ?? [], summary: e.summary ?? '', src: e.src ?? '', checked: e.checked });
})));
places.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
const seen = new Set(), out = places.filter(p => !seen.has(p.id) && seen.add(p.id));
fs.writeFileSync('site/data/nyc.json', JSON.stringify({ city: 'New York City', cityDataDate: dataDate.slice(0, 10), places: out }, null, 1));
console.log(out.length, 'places |', out.filter(p => p.tier === 'named').length, 'name suppliers');
if (missing.length) console.log('NOT IN CITY REGISTER, left out:\n ' + missing.join('\n '));
if (notes.length) console.log('CHECK:\n ' + notes.join('\n '));
