# KnowToEat

A map of NYC restaurants that say in public where their food comes from, so you can check before you eat.

    npm run dev        # http://localhost:5173, pages only, no install needed
    npm run dev:full   # http://localhost:8787, with the submission form and a local test database

`site/` is the website (static files). The pages in `site/restaurant`, `site/supplier` and `site/neighborhood`, plus `restaurants`, `suppliers`, `how-we-check`, `why-sysco` and the sitemap, are written by `scripts/4-pages.mjs`. Edit that file, not the pages, then `npm run build`. `worker/` is a small Cloudflare Worker for the visitor's rough location and the form.

## Publishing

Live at https://knowtoeat.com (Cloudflare Worker `knowtoeat`, database `knowtoeat`).

- `npm run deploy` rebuilds the pages and publishes any change to the site or data
- `npx wrangler@4 d1 migrations apply DB --remote` is only needed after adding a file to `migrations/`
- `npm run deploy:www` publishes the www forwarding (Worker `knowtoeat-www`), only needed if `worker/www.mjs` changes
- `npx wrangler@4 login` if the tool says you are signed out

## Handling submissions

Each one is emailed to the address in the `ALERT_TO` secret (change it with `npx wrangler@4 secret put ALERT_TO`; the new address
must first be verified under Email Routing in Cloudflare). If an alert fails, the submission is still saved.

Nothing goes live by itself. For each one from `npm run submissions`:

1. Contact the restaurant using the phone number or email on its own website or the city register, not the one in the form. Anyone can fill in the form.
2. Add it to `data/reviewed.json` with `"tier": "declared"`, its suppliers, and today's date in `checked`. `src` can be its website or left out.
3. `npm run data:build`, then `npm run deploy`.
4. Mark it done: `npx wrangler@4 d1 execute DB --remote --command "UPDATE submissions SET status = 'listed' WHERE id = 1"` (or `rejected`).

Submissions hold people's names and contact details, so delete the ones you no longer need.

## What a listing means

| Label | Rule |
|---|---|
| Names its suppliers | The restaurant's own site names two or more suppliers, none owned by Sysco |
| Says it buys local | It describes local sourcing but names one supplier or none |
| Told us it's Sysco-free | The restaurant submitted itself and we confirmed who sent it |
| Not checked | Anything else found through search. Not evidence either way |

No listing proves a restaurant never buys from Sysco. Large chains are left out. A meat brand on a menu
(Creekstone, Niman Ranch) doesn't count as a supplier, because distributors resell those brands.

## Updating the data

`data/reviewed.json`, `data/osm-nyc.json` and the scan files are not in this repo. `npm run build` works without them, `npm run data:build` needs `reviewed.json`.

1. `npm run data:discover`: NYC restaurants with a website, from OpenStreetMap
2. `npm run data:scan`: reads those sites for supplier statements. Resumable, respects robots.txt, backs off on rate limits
3. Read the candidates yourself and add the good ones to `data/reviewed.json`
4. `npm run data:build`: checks them against NYC's restaurant register and writes `site/data/nyc.json`, then rebuilds the pages

If a restaurant spells a farm differently from others, add the spelling to `SAME` in `scripts/4-pages.mjs` so they share a supplier page.

Step 3 is manual on purpose: scan hits include "Chicken Bacon Ranch" and stock website-template text.
`data/sysco-owned.json` lists companies Sysco owns. The build fails if a listed supplier is one of them.

## Outside services

Checked 2026-12-28.

| Service | Used for | Terms |
|---|---|---|
| Cloudflare | Hosting, rough location | Free plan: page files unlimited. Database: 100,000 rows written a day |
| OpenFreeMap | Map | Free, commercial use allowed, no view limit, no uptime promise. Credit must stay on the map |
| GeoJS | Location, only if Cloudflare can't tell | No fixed limit, "excessive" use can be blocked. Commercial use isn't mentioned |
| NYC Open Data | Search and grades | No key, so heavy use from one IP address can be slowed. No clear reuse licence found on the pages checked |
