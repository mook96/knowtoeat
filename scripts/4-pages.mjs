// Step 4: turn site/data/nyc.json into real pages that search engines and AI tools can read, plus the sitemap. No network needed.
// The header, menu and <head> come from site/index.html, so change them there.
import fs from 'node:fs'; import { norm, slug } from '../site/slug.js';
const SITE = 'https://knowtoeat.com', NOTE = 'No restaurant can be guaranteed Sysco-free.';
const { places } = JSON.parse(fs.readFileSync('site/data/nyc.json', 'utf8'));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const day = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const group = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); } return m; };
const uniq = a => [...new Set(a)], and = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// One farm, several spellings on restaurant sites: spelling in the data -> name used on supplier pages
const SAME = { 'Snowdance': 'Snowdance Farm', 'Snowdance Farms': 'Snowdance Farm', 'Lucky Dog Organic': 'Lucky Dog Farm', 'HOG Farm': 'H.O.G. Farm', 'Lancaster Farm Fresh': 'Lancaster Farm Fresh Co-Op', 'FingerLakes Farms': 'Finger Lakes Farms', 'Finger Lakes Farms / Grassland Farms': 'Finger Lakes Farms', 'Happy Valley Meats': 'Happy Valley Meat Co.' };
const farm = s => SAME[s.n] ?? s.n;

// One page per restaurant, covering all its locations, so branches don't become near-identical pages
const eats = [...group(places, p => p.name)].map(([name, at]) => ({ ...at[0], name, at, slug: slug(name), hoods: uniq(at.map(p => p.hood || p.boro)), checked: at.map(p => p.checked).sort().at(-1) })).sort((a, b) => norm(a.name).localeCompare(norm(b.name)));
// Farms and neighborhoods only get a page when there is something to compare
const farms = [...group(eats.flatMap(e => uniq(e.suppliers.map(farm)).map(n => ({ n, e }))), x => x.n)].map(([name, xs]) => ({ name, slug: slug(name), eats: xs.map(x => x.e) })).filter(f => f.eats.length >= 2).sort((a, b) => b.eats.length - a.eats.length || a.name.localeCompare(b.name));
const hoods = [...group(places.filter(p => p.hood), p => p.hood)].map(([name, at]) => ({ name, boro: at[0].boro, slug: slug(name), eats: eats.filter(e => at.some(p => p.name === e.name)) })).filter(h => h.eats.length >= 3).sort((a, b) => a.name.localeCompare(b.name));
for (const l of [eats, farms, hoods]) if (uniq(l.map(x => x.slug)).length !== l.length || l.some(x => !x.slug)) throw new Error('Two pages would share one address');
const farmPage = new Map(farms.map(f => [f.name, `/supplier/${f.slug}`])), hoodPage = new Map(hoods.map(h => [h.name, `/neighborhood/${h.slug}`]));
const link = (href, t) => href ? `<a href="${href}">${esc(t)}</a>` : esc(t);

const swap = (t, re, v) => { if (!re.test(t)) throw new Error('site/index.html lost ' + re); return t.replace(re, v); };
const LIST = /<!--list-->[\s\S]*<!--\/list-->/, home = swap(fs.readFileSync('site/index.html', 'utf8'), LIST, '<!--list--><!--/list-->');
const ld = o => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...o }).replace(/</g, '\\u003c')}</script>\n`;
const crumbs = (...c) => ld({ '@type': 'BreadcrumbList', itemListElement: [['KnowToEat', '/'], ...c].map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + u })) });
const urls = [];
function page(url, title, desc, body, { head = '', nav = 'all', mod } = {}) {
  title = esc(title); desc = esc(desc); let t = home;
  t = swap(t, /<title>[^<]*/, () => '<title>' + title); t = swap(t, /(<meta name="description" content=")[^"]*/, (_, a) => a + desc);
  t = swap(t, /(property="og:title" content=")[^"]*/, (_, a) => a + title); t = swap(t, /(property="og:description" content=")[^"]*/, (_, a) => a + desc);
  t = swap(t, /(property="og:url" content=")[^"]*/, (_, a) => a + SITE + url); t = swap(t, /(rel="canonical" href=")[^"]*/, (_, a) => a + SITE + url);
  t = swap(t, /<link rel="stylesheet" href="\/vendor[^>]*>\n/, ''); t = swap(t, /<script type="application\/ld\+json">.*<\/script>\n/, () => head);
  t = swap(t, /<main>[\s\S]*<\/main>/, () => `<main>\n<article class="body">${body}</article>\n</main>`); t = swap(t, /<script type="module" src="\/app\.js">/, '<script type="module" src="/page.js">');
  t = swap(t, new RegExp(`data-nav="${nav}"`), `data-nav="${nav}" class="on"`);
  fs.writeFileSync(`site${url}.html`, t); urls.push([url, mod]);
}
for (const d of ['restaurant', 'supplier', 'neighborhood']) { fs.rmSync('site/' + d, { recursive: true, force: true }); fs.mkdirSync('site/' + d); }

const LABEL = { named: 'Names its suppliers', local: 'Says it buys local', declared: 'Told us it’s Sysco-free' };
const badge = e => `<span class="badge${e.tier === 'named' ? '' : ' ' + e.tier}">${LABEL[e.tier]}</span>`;
const says = e => e.suppliers.length ? `Buys from ${esc(and(e.suppliers.slice(0, 3).map(s => s.n)))}${e.suppliers.length > 3 ? `, plus ${e.suppliers.length - 3} more` : ''}.` : esc(e.summary);
const row = e => `<li><a href="/restaurant/${e.slug}"><b>${esc(e.name)}</b></a> <span>${esc(e.cuisine)} • ${esc(e.hoods.length > 2 ? count(e.at.length, 'location') : e.hoods.join(', '))}</span><br>${says(e)}</li>`;
const rows = l => `<ul class="list">${[...l].sort((a, b) => (a.tier !== 'named') - (b.tier !== 'named')).map(row).join('')}</ul>`;
const latest = l => l.map(e => e.checked).sort().at(-1);

for (const e of eats) {
  const url = `/restaurant/${e.slug}`, where = e.at.length > 2 ? 'NYC' : e.hoods.join(' and '), src = e.tier === 'declared' ? 'Their site' : 'Read it on their site';
  const near = eats.filter(x => x !== e && x.hoods.some(h => e.hoods.includes(h))).slice(0, 5);
  const shop = /butcher|market/i.test(e.cuisine) ? 'LocalBusiness' : /bakery/i.test(e.cuisine) ? 'Bakery' : 'Restaurant';
  const names = e.suppliers.map(s => s.n), who = `${e.name} (${where})`;
  const desc = names.length > 1 ? `${who} says it buys from ${names.length > 4 ? names.slice(0, 4).join(', ') + ' and others' : and(names)}. See the full list and the source.` : `${who}: ${e.summary}`;
  page(url, `${e.name}, ${where}: where its food comes from | KnowToEat`, desc, `<p class="sub"><a href="/restaurants">All restaurants</a></p>
<h1>Where ${esc(e.name)} says its food comes from</h1><p class="sub">${esc(e.cuisine)} • ${e.hoods.map(h => link(hoodPage.get(h), h)).join(', ')}</p><p>${badge(e)}</p>
${e.summary ? `<p>${esc(e.summary)}</p>` : ''}${names.length ? `<h2>Who it says it buys from</h2><ul class="list">${e.suppliers.map(s => `<li>${link(farmPage.get(farm(s)), s.n)}${s.what ? ` <span>${esc(s.what)}</span>` : ''}</li>`).join('')}</ul>` : ''}
<p>${e.src ? `<a href="${esc(e.src)}" target="_blank" rel="noopener">${src}</a>. ` : ''}${e.tier === 'declared' ? 'Confirmed with them' : 'Checked'} <time datetime="${e.checked}">${day(e.checked)}</time>.</p>
<h2>Is ${esc(e.name)} Sysco-free?</h2><p>${e.tier === 'declared' ? 'The restaurant told us it is. We confirmed who sent the message, but we can’t see its invoices.' : `We can’t say for sure. We found no mention of Sysco on its site, but ${e.tier === 'named' ? 'a supplier list may not cover everything in the kitchen' : 'this is a general claim with few or no names behind it'}. If it matters to you, ask them.`} <a href="/how-we-check">How we check</a></p>
<h2>${e.at.length > 1 ? 'Locations' : 'Location'}</h2><ul class="list">${e.at.map(p => `<li>${esc(p.addr)}, ${esc(p.boro)}, NY ${esc(p.zip)} <span>${esc(p.hood)}</span><br><a href="/#/p/${esc(p.id)}">See it on the map</a>${p.grade ? ` <span>Health grade ${esc(p.grade)}, ${day(p.gradeDate)}</span>` : ''}</li>`).join('')}</ul>
${near.length ? `<h2>Nearby on our list</h2><ul class="list">${near.map(row).join('')}</ul>` : ''}`,
  { mod: e.checked, head: crumbs(['Restaurants', '/restaurants'], [e.name, url]) + e.at.map(p => ld({ '@type': shop, name: e.name, ...(shop === 'LocalBusiness' ? {} : { servesCuisine: e.cuisine }), address: { '@type': 'PostalAddress', streetAddress: p.addr, addressLocality: p.boro === 'Manhattan' ? 'New York' : p.boro, addressRegion: 'NY', postalCode: p.zip, addressCountry: 'US' }, geo: { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lon }, ...(p.phone ? { telephone: '+1' + p.phone } : {}) })).join('') });
}
for (const f of farms) page(`/supplier/${f.slug}`, `NYC restaurants that buy from ${f.name} | KnowToEat`, `${and(f.eats.map(e => e.name))} say in public that they buy from ${f.name}. See what else they buy and where we read it.`,
  `<p class="sub"><a href="/suppliers">All suppliers</a></p><h1>NYC restaurants and shops that buy from ${esc(f.name)}</h1><p>${f.eats.length} places on our list name ${esc(f.name)} as a supplier on their own websites. Others may buy from it without saying so.</p>
<ul class="list">${f.eats.map(e => { const s = e.suppliers.filter(s => farm(s) === f.name), what = and(uniq(s.map(x => x.what).filter(Boolean))); return `<li><a href="/restaurant/${e.slug}"><b>${esc(e.name)}</b></a> <span>${esc(e.cuisine)} • ${esc(e.hoods.join(', '))}</span><br>${what ? `For ${esc(what)}. ` : ''}<a href="${esc(e.src)}" target="_blank" rel="noopener">Source</a> <span>checked ${day(e.checked)}</span></li>`; }).join('')}</ul>`,
  { mod: latest(f.eats), head: crumbs(['Suppliers', '/suppliers'], [f.name, `/supplier/${f.slug}`]) });
for (const h of hoods) page(`/neighborhood/${h.slug}`, `${h.name} restaurants that say where their food comes from | KnowToEat`, `${h.eats.length} places in ${h.name}, ${h.boro} that name their suppliers or say they buy local: ${and(h.eats.map(e => e.name))}.`,
  `<p class="sub"><a href="/restaurants">All restaurants</a></p><h1>${esc(h.name)} restaurants that say where their food comes from</h1><p>${h.eats.length} places in ${esc(h.name)}, ${esc(h.boro)} name their suppliers or say they buy local, with no mention of Sysco on their sites. ${NOTE}</p>${rows(h.eats)}`,
  { mod: latest(h.eats), head: crumbs(['Restaurants', '/restaurants'], [h.name, `/neighborhood/${h.slug}`]) });

const named = eats.filter(e => e.tier === 'named'), local = eats.filter(e => e.tier === 'local'), told = eats.filter(e => e.tier === 'declared');
const hoodLinks = `<p>${hoods.map(h => link(hoodPage.get(h.name), h.name)).join(' • ')}</p>`;
page('/restaurants', 'NYC restaurants that name their farms and suppliers | KnowToEat', `${eats.length} New York City restaurants and food shops that say in public where their food comes from. ${named.length} name their suppliers.`,
  `<h1>NYC restaurants that say where their food comes from</h1><p>${eats.length} restaurants and food shops, ${places.length} locations. We found no mention of Sysco on their sites. ${NOTE}</p><h2>By neighborhood</h2>${hoodLinks}
<h2>Names its suppliers</h2><ul class="list">${named.map(row).join('')}</ul>${told.length ? `<h2>Told us it’s Sysco-free</h2><ul class="list">${told.map(row).join('')}</ul>` : ''}<h2>Says it buys local</h2><ul class="list">${local.map(row).join('')}</ul>`, { mod: latest(eats), head: crumbs(['Restaurants', '/restaurants']) });
page('/suppliers', 'Farms and suppliers NYC restaurants buy from | KnowToEat', `Farms and producers that more than one NYC restaurant names as a supplier, including ${and(farms.slice(0, 4).map(f => f.name))}.`,
  `<h1>Farms and suppliers NYC restaurants buy from</h1><p>These are named by more than one restaurant or food shop on our list.</p><ul class="list">${farms.map(f => `<li><a href="/supplier/${f.slug}"><b>${esc(f.name)}</b></a><br>${esc(and(f.eats.map(e => e.name)))}</li>`).join('')}</ul>`, { mod: latest(eats), head: crumbs(['Suppliers', '/suppliers']) });

const ext = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
page('/how-we-check', 'How we check where restaurants buy their food | KnowToEat', 'What each label means, where the data comes from, and what we can’t know about who buys from Sysco.', `<h1>How we check</h1>
<h2>What we can check</h2><p>Nobody publishes a list of who buys from Sysco. Sysco doesn’t release its customers and restaurants don’t have to say. So this site shows what can be checked: restaurants that say in public where their food comes from. <a href="/why-sysco">Why Sysco?</a></p>
<h2>What the labels mean</h2>
<p><b>Names its suppliers</b> (${named.length} restaurants). The restaurant’s own website names specific farms, butchers, fishmongers or producers, and mentions neither Sysco nor Restaurant Depot.</p>
<p><b>Says it buys local</b> (${local.length} restaurants). It describes buying from local farms or markets but names few or no suppliers.</p>
<p><b>Told us it’s Sysco-free</b> (${told.length} restaurants). The restaurant <a href="/#/submit">submitted itself</a>, and we confirmed the message came from the restaurant.</p>
<p><b>Not checked.</b> Any other NYC restaurant you search for. It may or may not use Sysco.</p>
<p>None of these is a guarantee. A kitchen can buy vegetables from a farm and fryer oil from a national distributor. If it matters to you, ask.</p>
<h2>Where the data comes from</h2><p>Supplier claims come from each restaurant’s website, linked on its page with the date we read it. Addresses, coordinates and health grades come from ${ext('https://data.cityofnewyork.us/Health/DOHMH-New-York-City-Restaurant-Inspection-Results/43nn-pn8j', 'NYC Open Data')}. Restaurants were found through ${ext('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}, © OpenStreetMap contributors.</p>
<h2>Your location</h2><p>To centre the map, we use the rough location of your IP address, worked out by Cloudflare, which hosts this site. If that fails, your browser asks GeoJS, which then sees your IP. We don’t store it. Exact location is used only if you press the button, and stays in your browser.</p>
<h2>Visitor stats</h2><p>We use Cloudflare Web Analytics to count visits and see which pages are popular and how fast they load.</p>
<h2 id="who">Who runs this site</h2><p>KnowToEat is run by Mike Usmv, a web developer with 10 years of experience and a keen interest in nutrition and fitness, mainly Olympic weightlifting. Mike also runs ${ext('https://helptogym.com/about', 'HelpToGym')}, which shows how to do each lift in 3D.</p>
<p>Seen a mistake, or know a restaurant we should look at? Message Mike on ${ext('https://x.com/Mikeusmv', 'X, @Mikeusmv')}.</p>
<p>KnowToEat isn’t connected to Sysco or to any restaurant listed.</p>`, { nav: 'about', head: crumbs(['How we check', '/how-we-check']) });
page('/why-sysco', 'Why check if a restaurant uses Sysco? | KnowToEat', 'What Sysco is, why Restaurant Depot now counts as Sysco, and how to find out if a restaurant buys from it.', `<h1>Why Sysco?</h1>
<p>Sysco delivers food to restaurants, hospitals, schools and hotels. It ${ext('https://investors.sysco.com/', 'describes itself')} as the global leader in the business, with about 670,000 customer locations and more than $84 billion in sales in its 2026 fiscal year.</p>
<p>A menu won’t tell you whether a kitchen orders from a distributor that size or from a farm upstate. Buying from Sysco doesn’t make a restaurant bad. But if you’d rather your money went to places that buy from smaller farms and producers, this site helps you find them before you choose where to eat.</p>
<h2>Restaurant Depot counts as Sysco</h2><p>Sysco announced on December 16, 2026 that it had ${ext('https://www.restaurantbusinessonline.com/financing/sysco-completes-its-purchase-restaurant-depot', 'completed its purchase of Restaurant Depot')}, the warehouse store where many small restaurants shop.</p>
<h2>How can you tell if a restaurant uses Sysco?</h2><p>There is no public list of Sysco’s customers. Look for named farms and suppliers on the restaurant’s website, or ask: “Do you order any food from Sysco or Restaurant Depot? If not, who are your main suppliers?”</p>
<p><a href="/restaurants">See NYC restaurants that say where their food comes from</a>, or read <a href="/how-we-check">how we check</a>.</p>`, { nav: 'about', head: crumbs(['Why Sysco?', '/why-sysco']) });

// The map page shows this list until the map loads, and to anything that doesn't run scripts
fs.writeFileSync('site/index.html', home.replace('<!--list--><!--/list-->', () => `<!--list--><h1>See where NYC restaurants say their food comes from, before you pick where to eat</h1><p class="sub">${eats.length} restaurants and food shops. ${NOTE} <a href="/why-sysco">Why Sysco?</a></p><ul class="list">${eats.map(row).join('')}</ul><p class="sub"><a href="/restaurants">All restaurants</a> • <a href="/suppliers">Suppliers</a></p><!--/list-->`));
fs.writeFileSync('site/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[['/', latest(eats)], ...urls].map(([u, d]) => `<url><loc>${SITE}${u}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync('site/robots.txt', `User-agent: *\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\n`);

// Every internal link has to lead somewhere
const files = ['/index', ...urls.map(u => u[0])];
for (const u of files) for (const [, h] of fs.readFileSync(`site${u}.html`, 'utf8').matchAll(/href="(\/[^"#]*)/g)) if (h !== '/' && !fs.existsSync('site' + h) && !fs.existsSync(`site${h}.html`)) throw new Error(`${u} links to ${h}, which doesn't exist`);
console.log(`${urls.length + 1} pages: ${eats.length} restaurants, ${farms.length} suppliers, ${hoods.length} neighborhoods`);
