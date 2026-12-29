import * as maplibregl from './vendor/maplibre-gl.mjs';
import { norm, slug } from './slug.js';

const NYC = { lat: 40.7265, lon: -73.9815, box: [40.49, -74.27, 40.92, -73.68] };
const CITY_API = 'https://data.cityofnewyork.us/resource/43nn-pn8j.json';
const ASK = 'Hi! Do you order any food from Sysco or Restaurant Depot? If not, who are your main suppliers?';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = { save: icon('<path d="M6 3.5h12V21l-6-4.5L6 21z"/>'), back: icon('<path d="M15 5l-7 7 7 7"/>') };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const title = s => String(s ?? '').toLowerCase().replace(/(^|[\s(/&.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
const miles = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 3958.8; };
const inNYC = p => p.lat > NYC.box[0] && p.lon > NYC.box[1] && p.lat < NYC.box[2] && p.lon < NYC.box[3];
const day = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

let data = { places: [] }, here = null, saved = new Set(store.get('saved', []));
let f = { q: '', tier: '', boro: '', cuisine: '' }, others = [], othersState = '', selected = null;
const extra = new Map(); // restaurants looked up live from the city register

/* ---------- map ---------- */
const styleURL = () => `https://tiles.openfreemap.org/styles/${document.documentElement.dataset.theme === 'dark' ? 'dark' : 'positron'}`;
let map, meMarker; const pins = new Map();
try {
  map = new maplibregl.Map({ container: 'map', style: styleURL(), center: [NYC.lon, NYC.lat], zoom: 11.3, attributionControl: { compact: true }, cooperativeGestures: matchMedia('(max-width:760px)').matches });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
} catch (e) { console.error(e); $('#map').textContent = 'The map needs WebGL, which this browser has turned off. The list still works.'; }

// The stock dark style is very dim; lift its labels so streets are readable.
map?.on('style.load', () => {
  if (document.documentElement.dataset.theme !== 'dark') return;
  for (const l of map.getStyle().layers) if (l.type === 'symbol' && l.layout?.['text-field']) { map.setPaintProperty(l.id, 'text-color', '#b4b4b4'); map.setPaintProperty(l.id, 'text-halo-color', '#0f0f0f'); }
  else if (l.type === 'line' && /highway|road|street/i.test(l.id) && !/casing|outline/i.test(l.id)) map.setPaintProperty(l.id, 'line-color', '#3a3a3a');
});
map?.on('styleimagemissing', () => {});

function drawPins(list) {
  if (!map) return;
  const want = new Set(list.map(p => p.id));
  for (const [id, m] of pins) if (!want.has(id)) { m.remove(); pins.delete(id); }
  for (const p of list) {
    if (!pins.has(p.id)) {
      const b = document.createElement('button');
      b.setAttribute('aria-label', p.name); b.title = p.name;
      b.onclick = e => { e.stopPropagation(); location.hash = '#/p/' + p.id; };
      pins.set(p.id, new maplibregl.Marker({ element: b }).setLngLat([p.lon, p.lat]).addTo(map));
    }
    const el = pins.get(p.id).getElement();
    el.classList.add('pin'); el.classList.toggle('local', p.tier === 'local'); el.classList.toggle('declared', p.tier === 'declared'); el.classList.toggle('none', !p.tier); el.classList.toggle('sel', p.id === selected);
  }
}

/* ---------- where are you ---------- */
function setHere(p, label) {
  here = p; $('#where').textContent = label;
  if (map && p) {
    const el = document.createElement('div'); el.className = 'me'; el.title = 'You are around here';
    meMarker?.remove(); meMarker = new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map);
    if (!selected) map.jumpTo({ center: [p.lon, p.lat], zoom: p.exact ? 14 : 12 });
  }
  route();
}
async function locateByIP() {
  for (const u of ['/api/where', 'https://get.geojs.io/v1/ip/geo.json']) { // our own host first, GeoJS if it can't say
    try {
      const j = await (await fetch(u, { signal: AbortSignal.timeout(5000) })).json();
      const p = { lat: +j.latitude, lon: +j.longitude };
      if (!j.latitude || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      if (here?.exact) return;
      if (inNYC(p)) return setHere(p, `Near ${j.city || 'you'}, from your IP`);
      $('#where').textContent = `You look to be in ${j.city || j.country || 'another city'}. Showing New York City.`; return;
    } catch {}
  }
  if (!here) $('#where').textContent = 'Couldn’t place you. Showing all of NYC.';
}
$('#precise').onclick = () => {
  if (!navigator.geolocation) { $('#where').textContent = 'This browser can’t share its location.'; return; }
  $('#where').textContent = 'Getting your location…';
  navigator.geolocation.getCurrentPosition(g => {
    const p = { lat: g.coords.latitude, lon: g.coords.longitude, exact: true };
    if (inNYC(p)) { setHere(p, 'Using your exact location'); $('#precise').hidden = true; }
    else $('#where').textContent = 'You’re outside NYC, the only city covered so far.';
  }, () => { $('#where').textContent = 'Location wasn’t shared. Sorted by your rough area.'; }, { timeout: 10000 });
};

/* ---------- list ---------- */
const badge = p => p.tier === 'named' ? '<span class="badge">Names its suppliers</span>' : p.tier === 'local' ? '<span class="badge local">Says it buys local</span>' : p.tier === 'declared' ? '<span class="badge declared">Told us it’s Sysco-free</span>' : '<span class="badge none">Not checked</span>';
const dist = p => here ? `${miles(here, p) < 10 ? miles(here, p).toFixed(1) : Math.round(miles(here, p))} mi` : '';
const metaLine = (p, full) => [p.cuisine, p.tier || full ? p.hood || p.boro : `${p.addr}, ${p.boro}`, dist(p)].filter(Boolean).map(esc).join(' • ');
const saveBtn = p => `<button class="save" data-save="${esc(p.id)}" aria-pressed="${saved.has(p.id)}" aria-label="Save ${esc(p.name)}">${I.save}</button>`;
const card = p => `<div class="card${p.id === selected ? ' sel' : ''}"><h2><a href="#/p/${esc(p.id)}">${esc(p.name)}</a></h2>${p.tier ? saveBtn(p) : ''}
  <div class="meta">${metaLine(p)}</div>
  ${p.suppliers?.length ? `<div class="sup">Buys from ${esc(p.suppliers.slice(0, 3).map(s => s.n).join(', '))}${p.suppliers.length > 3 ? ` and ${p.suppliers.length - 3} more` : ''}</div>` : ''}
  <div class="sup">${badge(p)}</div></div>`;
const sorted = l => [...l].sort((a, b) => here ? miles(here, a) - miles(here, b) : (a.tier === 'named' ? 0 : 1) - (b.tier === 'named' ? 0 : 1) || a.name.localeCompare(b.name));
function matches() {
  const q = norm(f.q);
  return sorted(data.places.filter(p => (!f.tier || p.tier === f.tier) && (!f.boro || p.boro === f.boro) && (!f.cuisine || p.cuisine === f.cuisine)
    && (!q || norm([p.name, p.cuisine, p.hood, p.boro, ...p.suppliers.map(s => s.n)].join(' ')).includes(q))));
}
const opts = (k, all) => `<option value="">${all}</option>` + [...new Set(data.places.map(p => p[k]))].filter(Boolean).sort().map(v => `<option${f[k] === v ? ' selected' : ''}>${esc(v)}</option>`).join('');

function showList() {
  selected = null; const list = matches(); drawPins([...list, ...others]);
  $('#pane').innerHTML = `<h1>${f.q ? `Results for “${esc(f.q)}”` : 'See where NYC restaurants say their food comes from, before you pick where to eat'}</h1>
    <p class="sub">${list.length ? `${list.length} ${list.length === 1 ? 'place says' : 'places say'} where the food comes from, with no sign of Sysco${here ? ', nearest first' : ''}. None can be guaranteed Sysco-free.` : 'We only list places that say in public where their food comes from.'} <a href="/why-sysco">Why Sysco?</a></p>
    <div class="chips"><button class="chip" data-tier="named" aria-pressed="${f.tier === 'named'}">Names suppliers</button>
      <select class="chip" id="boro" aria-label="Borough">${opts('boro', 'All boroughs')}</select>
      <select class="chip" id="cuisine" aria-label="Cuisine">${opts('cuisine', 'All cuisines')}</select></div>
    ${list.map(card).join('') || '<p class="empty">Nothing on our list matches.</p>'}
    ${f.q ? `<h2 class="group">Other NYC restaurants</h2><p class="sub">From the city’s register. We have no supplier information on these, which isn’t evidence either way.</p>
      ${othersState === 'loading' ? '<p class="empty">Searching the city register…</p>' : othersState === 'error' ? '<p class="empty">The city register didn’t answer. Try again in a minute.</p>' : others.map(card).join('') || '<p class="empty">No others found. Restaurants can be registered under a different legal name.</p>'}` : ''}`;
}
function showSaved() {
  selected = null; const list = sorted(data.places.filter(p => saved.has(p.id))); drawPins(list);
  $('#pane').innerHTML = `<h1>Saved</h1><p class="sub">Kept in this browser only.</p>${list.map(card).join('') || '<p class="empty">Nothing saved yet. Tap the bookmark on any restaurant to keep it here.</p>'}`;
}
function showPlace(p) {
  selected = p.id; drawPins(data.places.includes(p) ? data.places : [...data.places, p]);
  const go = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${p.name}, ${p.addr}, ${p.boro}, NY ${p.zip}`)}`;
  $('#pane').innerHTML = `<button class="back" id="back">${I.back}Back</button>
    <h1>${esc(p.name)}</h1><p class="sub">${metaLine(p, true)}<br>${esc(p.addr)}, ${esc(p.boro)} ${esc(p.zip)}</p>${badge(p)}
    ${p.tier ? `<div class="box"><h2>${p.suppliers.length ? 'Who they say they buy from' : 'What they say'}</h2>
      ${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
      ${p.suppliers.length ? `<ul class="list">${p.suppliers.map(s => `<li>${esc(s.n)}${s.what ? ` <span>${esc(s.what)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      <p>${p.src ? `<a class="more" href="${esc(p.src)}" target="_blank" rel="noopener">${p.tier === 'declared' ? 'Their site' : 'Read it on their site'}</a> ` : ''}<span class="meta">${p.tier === 'declared' ? 'Confirmed with them' : 'Checked'} ${day(p.checked)}</span></p></div>
      <p class="sub">${p.tier === 'named' ? 'A supplier list may not cover everything in the kitchen, so other items could still come from a big distributor.' : p.tier === 'declared' ? 'The restaurant told us this itself. We confirmed who sent it, but we can’t see its invoices.' : 'This is a general claim with few or no names behind it. Worth asking about.'}</p>`
      : `<div class="box"><h2>No supplier information yet</h2><p>We haven’t found anything about where this restaurant buys its food. That doesn’t mean it uses Sysco. The quickest way to know is to ask.</p></div>`}
    <div class="acts"><a class="btn main" href="${esc(go)}" target="_blank" rel="noopener">Directions</a>
      ${p.phone ? `<a class="btn" href="tel:${esc(p.phone)}">Call</a>` : ''}<button class="btn" id="ask">Copy a question to ask</button>
      ${p.tier ? `<button class="btn" data-save="${esc(p.id)}" aria-pressed="${saved.has(p.id)}">${saved.has(p.id) ? 'Saved' : 'Save'}</button><a class="btn" href="/restaurant/${slug(p.name)}">Full page</a>` : ''}</div>
    ${p.grade ? `<div class="box grade"><span class="letter ${esc(p.grade)}" aria-hidden="true">${esc(p.grade)}</span><p><strong>Health grade ${esc(p.grade)}</strong><br>From NYC Health on ${day(p.gradeDate)}</p></div>` : ''}`;
  $('#pane').scrollTop = 0;
  $('#back').onclick = () => { location.hash = '#/'; };
  $('#ask').onclick = async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(ASK); b.textContent = 'Copied'; } catch { b.replaceWith(Object.assign(document.createElement('p'), { textContent: ASK })); } };
  map?.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 500 });
}

/* ---------- restaurants submitting themselves ---------- */
const field = (k, label, attrs = '', hint = '') => `<label for="s-${k}">${label}${/required/.test(attrs) ? '' : ' <span>(optional)</span>'}</label>${hint ? `<p class="hint" id="h-${k}">${hint}</p>` : ''}<input id="s-${k}" name="${k}" ${attrs}${hint ? ` aria-describedby="h-${k}"` : ''}>`;
function showSubmit() {
  $('#about').innerHTML = `<div class="body"><h1>Is your restaurant Sysco-free?</h1>
    <p>If you run an NYC restaurant that doesn’t buy from Sysco, tell us and we’ll add you to the map for free. We check every submission before it goes up.</p>
    <form id="sf" class="form">
      ${field('restaurant', 'Restaurant name', 'required minlength="2" maxlength="120" autocomplete="organization"')}
      ${field('address', 'Address', 'required minlength="5" maxlength="200" autocomplete="street-address"')}
      ${field('website', 'Website', 'maxlength="200" inputmode="url" autocomplete="url"')}
      <label for="s-suppliers">Who do you buy from?</label><p class="hint" id="h-suppliers">List your main suppliers. We’ll show these on your page.</p>
      <textarea id="s-suppliers" name="suppliers" rows="5" required minlength="3" maxlength="2000" aria-describedby="h-suppliers"></textarea>
      <h2>So we can confirm it’s you</h2>
      <p class="hint">We never show these on the site.</p>
      ${field('person', 'Your name', 'required minlength="2" maxlength="100" autocomplete="name"')}
      ${field('role', 'Your role', 'required minlength="2" maxlength="80" autocomplete="organization-title"', 'Owner, chef or manager, for example')}
      ${field('email', 'Email', 'type="email" required maxlength="200" autocomplete="email"', 'Use your restaurant’s address if you have one')}
      ${field('phone', 'Phone', 'type="tel" maxlength="40" autocomplete="tel"')}
      <div class="trap" aria-hidden="true"><label for="s-company_fax">Leave this empty</label><input id="s-company_fax" name="company_fax" tabindex="-1" autocomplete="off"></div>
      <label class="check"><input type="checkbox" name="confirm" required><span>We don’t buy from Sysco or the companies it owns, including Restaurant Depot, FreshPoint, Buckhead, Greco and Sons and European Imports.</span></label>
      <p id="sf-msg" role="alert"></p>
      <button class="btn main">Submit for review</button>
    </form></div>`;
  $('#sf').onsubmit = async e => {
    e.preventDefault(); const form = e.currentTarget, btn = form.querySelector('button'), msg = $('#sf-msg');
    const body = Object.fromEntries(new FormData(form)); body.confirm = form.elements.confirm.checked;
    btn.disabled = true; btn.textContent = 'Sending…'; msg.textContent = '';
    try {
      const r = await fetch('/api/submit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { $('#about').innerHTML = '<div class="body"><h1 tabindex="-1" id="sent">Thanks, we’ve got it</h1><p>We’ll contact you to confirm before your restaurant goes on the map.</p><p><a href="#/">Back to the map</a></p></div>'; scrollTo(0, 0); $('#sent').focus(); return; }
      msg.textContent = j.error || 'That didn’t go through. Your answers are still here, so try again in a minute.';
      if (j.fields) form.elements[j.fields[0]]?.focus();
    } catch { msg.textContent = 'That didn’t go through. Your answers are still here, so try again in a minute.'; }
    btn.disabled = false; btn.textContent = 'Submit for review';
  };
}

/* ---------- search the city register ---------- */
let ticket = 0;
async function searchCity(q) {
  const mine = ++ticket; others = []; othersState = 'loading';
  const like = q.toUpperCase().replace(/’/g, "'").replace(/[%_\\]/g, ' ').replace(/'/g, "''");
  const u = new URL(CITY_API);
  u.search = new URLSearchParams({ $select: 'camis,dba,boro,building,street,zipcode,phone,cuisine_description,latitude,longitude,max(inspection_date) as last', $where: `upper(dba) like '%${like}%' and latitude is not null`, $group: 'camis,dba,boro,building,street,zipcode,phone,cuisine_description,latitude,longitude', $limit: '40' });
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(r.status);
    const rows = await r.json(); if (mine !== ticket) return;
    const known = new Set(data.places.map(p => p.id));
    others = sorted(rows.filter(x => !known.has(x.camis) && +x.latitude).map(x => ({ id: x.camis, name: title(x.dba), cuisine: x.cuisine_description, boro: x.boro, addr: `${x.building} ${title(x.street).replace(/\s+/g, ' ')}`, zip: x.zipcode ?? '', phone: x.phone, lat: +x.latitude, lon: +x.longitude, suppliers: [] }))).slice(0, 15);
    others.forEach(p => extra.set(p.id, p)); othersState = '';
  } catch { if (mine !== ticket) return; othersState = 'error'; }
  if (f.q && !selected && !/^#\/(saved|submit|p\/)/.test(location.hash)) showList();
}
let timer;
const doSearch = now => {
  f.q = $('#q').value.trim(); clearTimeout(timer); ticket++; others = [];
  const go = f.q.length >= 3; othersState = go ? 'loading' : '';
  if (location.hash && location.hash !== '#/') location.hash = '#/'; else route();
  if (go) timer = setTimeout(searchCity, now ? 0 : 400, f.q);
};
$('#q').oninput = () => doSearch(false);
$('#search').onsubmit = e => { e.preventDefault(); doSearch(true); $('#q').blur(); };

/* ---------- shell ---------- */
document.addEventListener('click', e => {
  const s = e.target.closest('[data-save]'), t = e.target.closest('[data-tier]');
  if (s) { const id = s.dataset.save; saved.has(id) ? saved.delete(id) : saved.add(id); store.set('saved', [...saved]); s.setAttribute('aria-pressed', saved.has(id)); if (s.classList.contains('btn')) s.textContent = saved.has(id) ? 'Saved' : 'Save'; else if (location.hash === '#/saved') showSaved(); }
  if (t) { f.tier = f.tier ? '' : t.dataset.tier; showList(); }
});
$('#pane').addEventListener('change', e => { if (e.target.id in f) { f[e.target.id] = e.target.value; showList(); } });
$('#menu').onclick = () => { const slim = document.body.classList.toggle('slim'); $('#menu').setAttribute('aria-expanded', !slim); map?.resize(); };
$('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.theme = t; } catch {} map?.setStyle(styleURL()); };
$('#intro-ok').onclick = () => { store.set('introSeen', true); $('#intro').hidden = true; };
$('.brand').onclick = () => { $('#q').value = ''; f = { q: '', tier: '', boro: '', cuisine: '' }; if (!location.hash || location.hash === '#/') route(); };

function route() {
  const h = location.hash || '#/', id = h.startsWith('#/p/') ? decodeURIComponent(h.slice(4)) : '';
  if (h === '#/about' || h === '#/why') return location.replace(h === '#/why' ? '/why-sysco' : '/how-we-check'); // old links
  const submit = h === '#/submit'; if (submit) $('#intro').hidden = true; else $('#intro').hidden = store.get('introSeen', false); $('#finder').hidden = submit; $('#about').hidden = !submit;
  document.querySelectorAll('[data-nav]').forEach(a => { const on = a.dataset.nav === (submit ? 'submit' : h === '#/saved' ? 'saved' : 'home'); a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  if (submit) { showSubmit(); $('#about').scrollTop = 0; scrollTo(0, 0); return; }
  map?.resize();
  const p = id && (data.places.find(x => x.id === id) || extra.get(id));
  if (p) return showPlace(p);
  h === '#/saved' ? showSaved() : showList();
}
addEventListener('hashchange', route);

try { const r = await fetch('data/nyc.json'); if (!r.ok) throw new Error(r.status); data = await r.json(); const q = new URLSearchParams(location.search).get('q'); if (location.search) history.replaceState(null, '', '/' + location.hash); if (q) { $('#q').value = q; doSearch(true); } else route(); }
catch (e) { console.error(e); $('#pane').innerHTML = '<p class="empty">The restaurant list didn’t load. Refresh to try again.</p>'; }
if (data.places.length) locateByIP();
