// Step 1: every NYC restaurant/cafe in OpenStreetMap that lists a website.
// Output: data/osm-nyc.json   (OpenStreetMap data, ODbL)
import fs from 'node:fs';
const UA = 'Mozilla/5.0 (compatible; restaurant-sourcing-research/0.1)';
const q = `[out:json][timeout:180];
area["wikidata"="Q60"]["boundary"="administrative"]->.a;
nwr(area.a)["amenity"~"^(restaurant|cafe|fast_food|bar|pub|ice_cream)$"]["name"][~"^(website|contact:website)$"~"."];
out center tags;`;
const hosts = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
let data;
for (const h of hosts) {
  try {
    const r = await fetch(h, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(200000) });
    if (!r.ok) { console.log(h, r.status); continue; }
    data = await r.json();
    if (data.elements?.length) break;
  } catch (e) { console.log(h, e.name, e.cause?.code ?? ''); }
}
if (!data?.elements?.length) throw new Error('No Overpass server answered');
const out = data.elements.map(e => ({
  osm: `${e.type}/${e.id}`, name: e.tags.name, amenity: e.tags.amenity, cuisine: e.tags.cuisine ?? '',
  lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon,
  num: e.tags['addr:housenumber'] ?? '', street: e.tags['addr:street'] ?? '', zip: e.tags['addr:postcode'] ?? '',
  site: e.tags.website ?? e.tags['contact:website'],
}));
fs.writeFileSync('data/osm-nyc.json', JSON.stringify(out));
console.log(out.length, 'places,', new Set(out.map(o => o.site.replace(/^https?:\/\/(www\.)?/, '').split('/')[0].toLowerCase())).size, 'distinct sites');
