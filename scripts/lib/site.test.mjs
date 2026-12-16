import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSite, loadTemplates, loadLogos, orderMarkets, toPagePayload } from './site.mjs';
import { loadPreviews, previewHashes } from './previews.mjs';
import { RESERVED_AXIS_KEYS, axisKeys } from './validate-market.mjs';
import { raisedInLastYear, recentRounds } from './funding.mjs';
import { layoutAt, verticalAxes } from './label-pins.mjs';
import { markAt, hitRadius } from '../../templates/label-layout.mjs';
import { configureCategories, SIZES } from '../../templates/map-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const templates = loadTemplates(ROOT);
const load = file => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/markets', file), 'utf8'));
const dataset = load('personal-ai-agents.json');
const worldModels = load('world-models.json');
// A third, smaller market, as a new data file would add one.
const third = structuredClone(dataset);
Object.assign(third.market, { id: 'third-map', name: 'Third map', edition: 3, featured: false });
third.companies = third.companies.slice(0, 2);
const published = [dataset, worldModels];
const all = [dataset, worldModels, third];
// Every map on disk, for the checks that hold for each map: a new data file is
// covered without anyone adding it here.
const everyMap = fs.readdirSync(path.join(ROOT, 'data/markets')).filter(f => f.endsWith('.json')).sort().map(load);

// A map page's data and settings, from the JSON block the build writes into it.
const pageJSON = html => JSON.parse(html.match(/<script type="application\/json" id="mapData">(.*?)<\/script>/)[1]);
const siteJSON = html => pageJSON(html).site;
// The file a page's <script src> or stylesheet <link> names, resolved against the page.
const linked = (files, page, pattern) => {
  const href = files.get(page).match(pattern)[1];
  return href.startsWith('/') ? href.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(page), href));
};
// A map page as the browser runs it: its HTML, the shared script and the stylesheet.
const asRun = (files, page) => files.get(page) + files.get(linked(files, page, /<script src="([^"]*map\.[0-9a-f]+\.js)" defer>/)) + files.get(linked(files, page, /<link rel="stylesheet" href="([^"]*site\.[0-9a-f]+\.css)">/));
const sharedFile = (files, name) => [...files.keys()].find(file => new RegExp(`^assets/build/${name}\\.[0-9a-f]{10}\\.(js|css)$`).test(file));
// Every internal href/src in every page must name a file the build emitted.
function brokenLinks(files, relative) {
  const broken = [];
  const resolve = (from, href) => {
    const clean = href.split('#')[0].split('?')[0];
    if (!clean) return null;
    let target = clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(from), clean);
    target = path.posix.normalize(target);
    if (target === '.' || target === '' || target.endsWith('/')) target = path.posix.join(target === '.' ? '' : target, 'index.html');
    return target;
  };
  for (const [file, html] of files) {
    if (!file.endsWith('.html')) continue;
    // Attributes only: template literals inside the inlined scripts are not links.
    const markup = html.replace(/<script[\s\S]*?<\/script>/g, '');
    const hrefs = [...markup.matchAll(/\s(?:href|src)="([^"]*)"/g)].map(m => m[1])
      .filter(h => !/^(https?:|mailto:|#|data:)/.test(h));
    if (html.includes('const SITE =')) {
      const site = siteJSON(html);
      hrefs.push(site.home, ...site.maps.map(m => m.href));
    }
    const refresh = html.match(/http-equiv="refresh" content="0; url=([^"]+)"/);
    if (refresh) hrefs.push(refresh[1].replace(/&amp;/g, '&'));
    for (const href of hrefs) {
      if (relative && href.startsWith('/')) broken.push(`${file}: root-relative link ${href} in a relative build`);
      const target = resolve(file, href);
      if (target && !files.has(target)) broken.push(`${file} → ${href}`);
    }
  }
  return broken;
}

test('every internal link resolves, in both link modes and with several markets', () => {
  for (const relative of [true, false]) {
    const { files } = buildSite(all, { templates, relative });
    assert.deepEqual(brokenLinks(files, relative), [], relative ? 'relative build' : 'root-relative build');
  }
});

test('every page carries the company search, and every result leads to a map that has the company', () => {
  const total = all.reduce((n, m) => n + m.companies.length, 0);
  for (const relative of [true, false]) {
    const { files } = buildSite(all, { templates, relative });
    const script = files.get(sharedFile(files, 'search'));
    assert.ok(script, 'the search script is built');
    assert.doesNotMatch(script, /^\s*(import|export)\s/m, 'a classic script, so file:// builds run it');
    assert.doesNotThrow(() => new Function(script), 'it parses as a classic script');
    const index = JSON.parse(script.match(/startSearch\((\{.*\})\);\n\}\)\(\);\n$/)[1]);
    assert.equal(index.items.length, total, 'every company on every map');
    const resolve = (from, href) => {
      const clean = href.split('?')[0];
      const target = clean.startsWith('/') ? clean.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(from), clean));
      return target === '' || target.endsWith('/') ? target + 'index.html' : target;
    };
    const pages = [...files.keys()].filter(file => file.endsWith('.html') && !/^[^/]+\/[^/]+\/index\.html$/.test(file));
    assert.ok(pages.length >= all.length + 1);
    for (const file of pages) {
      const html = files.get(file);
      const mount = html.match(/<div class="site-search" data-site-search data-root="([^"]*)" data-file="([^"]*)">/);
      assert.ok(mount, `${file} has the search box`);
      assert.equal(resolve(file, html.match(/<script src="([^"]*)" defer><\/script>/)[1]), sharedFile(files, 'search'), file);
      for (const item of index.items) {
        const map = index.maps[item.m];
        assert.ok(files.has(resolve(file, `${mount[1]}${map.id}/${mount[2]}`)), `${file} → ${map.id}`);
        assert.ok(all.find(m => m.market.id === map.id).companies.some(c => c.id === item.id), `${item.id} is on ${map.id}`);
      }
    }
  }
});
test('the hub owns the root and every market gets its own map', () => {
  const { files, pageCount } = buildSite([third, worldModels, dataset], { templates, relative: true });
  const hub = files.get('index.html');
  assert.ok(!hub.includes('const SITE ='), 'the root is the hub, not a map');
  // Newest edition first, each card linking to its map.
  const cards = [...hub.matchAll(/<h3><a href="([^"]+)">([^<]+)<\/a><\/h3>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(cards, [['third-map/index.html', 'Third map'], ['world-models/index.html', 'World Models (Global)'], ['personal-ai-agents/index.html', 'Personal AI Agents (USA)']]);
  assert.match(hub, /<p class="eyebrow">Independent research<\/p>/, 'the label above the title carries no count');
  // The wordmark already says "AI Market maps"; the page title is for screen readers only.
  assert.match(hub, /<h1 id="hubTitle" class="visually-hidden">AI Market maps<\/h1>/);
  // The cards follow the introduction directly: no stats block, no visible section heading.
  assert.doesNotMatch(hub, /snapshot|companies tracked|Each map places one market/);
  // Its footer keeps the disclaimer only, without the "AI Market maps" label.
  assert.match(hub, /<footer class="site-footer"><span>Educational use only · not investment advice<\/span><\/footer>/);
  for (const doc of all) {
    const site = siteJSON(files.get(`${doc.market.id}/index.html`));
    assert.equal(site.marketId, doc.market.id);
    assert.deepEqual(site.maps.map(m => m.id), ['personal-ai-agents', 'world-models', 'third-map'], 'the switcher lists maps in edition order');
    assert.equal(site.home, '../index.html');
  }
  assert.equal(pageCount, all.reduce((sum, d) => sum + d.companies.length, 0));
  // A company's own address forwards to its profile in the map's drawer.
  const id = worldModels.companies[0].id;
  const forward = files.get(`world-models/${id}/index.html`);
  assert.ok(forward.includes(`<meta http-equiv="refresh" content="0; url=../../world-models/index.html?company=${id}">`));
  assert.ok(forward.includes(`<a href="../../world-models/index.html?company=${id}">`));
  assert.match(forward, /<meta name="robots" content="noindex">/);
  const production = buildSite(all, { templates, siteUrl: 'https://maps.test' }).files;
  assert.ok(production.get(`world-models/${id}/index.html`).includes(`content="0; url=/world-models/?company=${id}"`));
  const sitemap = production.get('sitemap.xml');
  for (const loc of ['https://maps.test/', 'https://maps.test/personal-ai-agents/', 'https://maps.test/world-models/']) {
    assert.ok(sitemap.includes(`<loc>${loc}</loc>`), loc);
  }
  assert.ok(!sitemap.includes(`world-models/${id}/`), 'forwards stay out of the sitemap');
});

test('the hub previews each map with one mark per company', () => {
  const hub = buildSite(published, { templates, relative: true }).files.get('index.html');
  const previews = [...hub.matchAll(/<div class="map-card-preview">([\s\S]*?)<\/svg><\/div>/g)].map(m => m[1]);
  assert.equal(previews.length, 2);
  // World Models is the newer map, so its card comes first.
  assert.deepEqual(previews.map(svg => (svg.match(/class="preview-mark/g) || []).length), [worldModels.companies.length, dataset.companies.length]);
  assert.match(previews[0], /INTERACTIVITY →/);
  // The badge shares the newest card's title row, so every card's title starts at the same height.
  assert.match(hub, /<div class="map-card-heading"><h3><a href="world-models\/index\.html">World Models \(Global\)<\/a><\/h3><span class="map-card-new">Latest<\/span><\/div>/);
  assert.match(hub, /<div class="map-card-heading"><h3><a href="personal-ai-agents\/index\.html">Personal AI Agents \(USA\)<\/a><\/h3><\/div>/);
  // The hub's masthead is the wordmark alone: no "Maps" link to the page itself.
  assert.doesNotMatch(hub, /<nav aria-label="Main navigation">/);
});

test('links from before the hub still open the map that used to live at the root', () => {
  // The featured flag decides, whatever the file order or edition.
  assert.equal(orderMarkets([third, worldModels, dataset])[0].market.id, 'personal-ai-agents');
  const unflagged = structuredClone(dataset);
  delete unflagged.market.featured;
  assert.equal(orderMarkets([third, worldModels, unflagged])[0].market.id, 'personal-ai-agents', 'without a flag, the lowest edition');

  const forwardScript = relative => buildSite(all, { templates, relative }).files.get('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  const visit = (script, search, hash = '') => {
    let target = null;
    new Function('location', script)({ search, hash, replace: url => { target = url; } });
    return target;
  };
  const production = forwardScript(false), relative = forwardScript(true);
  assert.equal(visit(production, '?view=map&company=hark'), '/personal-ai-agents/?view=map&company=hark');
  assert.equal(visit(production, '?sort=breadth', '#research'), '/personal-ai-agents/?sort=breadth#research');
  assert.equal(visit(production, '', '#methodology'), '/personal-ai-agents/#methodology');
  assert.equal(visit(relative, '?company=hark'), 'personal-ai-agents/index.html?company=hark');
  assert.equal(visit(production, ''), null, 'the hub itself stays put');
  assert.equal(visit(production, '?utm_source=newsletter'), null, 'unrelated parameters stay on the hub');
  assert.equal(visit(production, '', '#maps'), null);
});

test('the page payload never collides with an axis name', () => {
  for (const doc of everyMap) {
    const axes = axisKeys(doc.market);
    for (const row of toPagePayload(doc)) {
      for (const key of Object.keys(row)) if (!axes.includes(key)) assert.ok(RESERVED_AXIS_KEYS.includes(key), `payload field "${key}" must be listed in RESERVED_AXIS_KEYS`);
    }
  }
});

test('verification checks stay in the data and never reach the page', () => {
  for (const doc of everyMap) {
    assert.ok(doc.companies.some(c => c.checks?.length), 'the fixture data should carry checks');
    for (const row of toPagePayload(doc)) assert.equal(row.checks, undefined, `${row.id} ships its checks to the browser`);
  }
});

test('every map page runs one shared script, built from map.js and the modules it imports', () => {
  for (const relative of [true, false]) {
    const { files } = buildSite(everyMap, { templates, relative });
    const app = sharedFile(files, 'map'), css = sharedFile(files, 'site');
    assert.ok(app && css, 'the script and the stylesheet are built under assets/build/');
    for (const doc of everyMap) {
      const page = `${doc.market.id}/index.html`;
      assert.equal(linked(files, page, /<script src="([^"]*map\.[0-9a-f]+\.js)" defer><\/script>/), app, `${page} runs the shared script`);
      assert.equal(linked(files, page, /<link rel="stylesheet" href="([^"]*site\.[0-9a-f]+\.css)">/), css, `${page} uses the shared stylesheet`);
      assert.doesNotMatch(files.get(page), /<script type="module">|<style>[^<]{200}/, `${page} carries no code or styles of its own`);
      assert.ok(Array.isArray(pageJSON(files.get(page)).data), `${page} carries its data`);
    }
    // A classic script (so the relative build runs from file://) that parses on its own.
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'market-maps-')), 'map.cjs');
    fs.writeFileSync(file, files.get(app));
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
    assert.doesNotMatch(files.get(app), /^\s*(import|export)\s/m);
  }
});

test('the shared files are named by their content, and browsers may keep them', () => {
  const one = buildSite(published, { templates }).files, two = buildSite(all, { templates }).files;
  assert.equal(sharedFile(one, 'map'), sharedFile(two, 'map'), 'new data alone does not rename the script');
  assert.equal(sharedFile(one, 'site'), sharedFile(two, 'site'));
  assert.notEqual(sharedFile(one, 'search'), sharedFile(two, 'search'), 'the search script carries the index, so new companies rename it');
  const changed = buildSite(published, { templates: { ...templates, styles: templates.styles + '\n/* changed */' } }).files;
  assert.notEqual(sharedFile(changed, 'site'), sharedFile(one, 'site'), 'a changed stylesheet gets a new name');
  assert.equal(one.get('_headers'), undefined, 'no long cache: a file missing for a moment during a deploy must not be kept');
});

test('the title, tagline and byline are in the page before any script runs', () => {
  const doc = structuredClone(worldModels);
  doc.market.author = 'A. <Writer>';
  const files = buildSite([doc], { templates }).files, page = files.get(`${doc.market.id}/index.html`);
  assert.ok(page.includes(`<h1 id="pageTitle">${doc.market.name.replace(/&/g, '&amp;')}</h1>`));
  assert.ok(page.includes(`<p class="lede" id="tagline">${doc.market.tagline}</p>`));
  assert.ok(page.includes('<p class="byline" id="byline">By <strong>A. &lt;Writer&gt;</strong></p>'));
  delete doc.market.tagline; delete doc.market.author;
  const bare = buildSite([doc], { templates }).files.get(`${doc.market.id}/index.html`);
  assert.doesNotMatch(bare, /id="tagline"|id="byline"/, 'with none, the empty lines are left out');
});

test('each map carries its own copy, so no map borrows another one\'s words', () => {
  const { files } = buildSite(published, { templates, relative: true });
  const agents = files.get('personal-ai-agents/index.html'), world = files.get('world-models/index.html');
  assert.equal(siteJSON(agents).allDescription, 'Compare autonomy, context, and reach across the full landscape.');
  assert.equal(siteJSON(world).allDescription, worldModels.market.allDescription);
  // The title is in the HTML before any script runs.
  assert.match(agents, /<h1 id="pageTitle">Personal AI Agents \(USA\)<\/h1>/);
  assert.match(world, /<h1 id="pageTitle">World Models \(Global\)<\/h1>/);
  // The other map is named only in the map switcher's list.
  assert.doesNotMatch(world.replace(/"maps":\[.*?\]/, ''), /Personal AI Agents/);
  // Map pages carry no footer label: neither the brand nor the scope.
  for (const html of [agents, world]) assert.doesNotMatch(html, /footerScope|scopeLabel|footerBrand|<footer/);
});

test('production builds carry a 404 page that lists every map; relative builds do not', () => {
  const production = buildSite(published, { templates, relative: false }).files;
  const notFound = production.get('404.html');
  assert.match(notFound, /Page not found/);
  assert.match(notFound, /href="\/personal-ai-agents\/">Personal AI Agents \(USA\)</);
  assert.match(notFound, /href="\/world-models\/">World Models \(Global\)</);
  assert.match(notFound, /href="\/">See all maps/);
  assert.ok(![...production.keys()].some(file => file.startsWith('changelog/')), 'the site has no changelog');
  // Sources may link to another site's changelog (Google's Gemini API release notes
  // live at /docs/changelog); only the site's own pages and words are checked.
  assert.doesNotMatch([...production.values()].join('').replace(/https?:\/\/[^\s"'<>)]+/g, ''), /[Cc]hangelog/);
  assert.ok(!buildSite(published, { templates, relative: true }).files.has('404.html'));
  assert.doesNotMatch(production.get('sitemap.xml'), /404/);
});

test('pages carry their own titles', () => {
  const { files } = buildSite(published, { templates, relative: true });
  assert.match(files.get('personal-ai-agents/index.html'), /<title>Personal AI Agents \(USA\) Market Map<\/title>/);
  assert.match(files.get('world-models/index.html'), /<title>World Models \(Global\) Market Map<\/title>/);
  assert.match(files.get('index.html'), /<title>AI Market Maps<\/title>/);
  assert.match(files.get('index.html'), /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com/);
  assert.doesNotMatch(files.get(sharedFile(files, 'site')), /@import/);
});

test('every company has a logo, and every logo the pages link to is emitted', () => {
  // A company added without one shows its initials until `node scripts/fetch-logos.mjs` fetches it.
  const logos = loadLogos(ROOT);
  for (const doc of everyMap) for (const c of doc.companies) assert.ok(logos[doc.market.id]?.[c.id]?.light, `${doc.market.id}/${c.id} has no logo in data/logos`);
  for (const relative of [false, true]) {
    const { files } = buildSite(everyMap, { templates, logos, relative });
    for (const doc of everyMap) {
      const page = files.get(`${doc.market.id}/index.html`);
      const { data } = pageJSON(page);
      for (const c of data) for (const href of [c.logo, c.logoDark].filter(Boolean)) {
        const target = href.startsWith('/') ? href.slice(1) : path.posix.normalize(path.posix.join(doc.market.id, href));
        assert.ok(files.has(target) && Buffer.isBuffer(files.get(target)), `${doc.market.id}/${c.id}: ${href}`);
      }
      assert.equal(data.filter(c => c.logo).length, doc.companies.length);
    }
  }
});

test('shared links preview as an image, and every page names the site icon', () => {
  const previews = loadPreviews(ROOT);
  const { files } = buildSite(published, { templates, siteUrl: 'https://maps.test', previews });
  const ogImage = html => (html.match(/<meta property="og:image" content="([^"]+)">/) || [])[1];
  const pages = {
    'index.html': 'index', '404.html': 'index',
    'personal-ai-agents/index.html': 'personal-ai-agents', 'world-models/index.html': 'world-models',
    'personal-ai-agents/hark/index.html': 'personal-ai-agents', 'world-models/world-labs/index.html': 'world-models',
  };
  for (const [page, image] of Object.entries(pages)) {
    const html = files.get(page);
    assert.equal(ogImage(html), `https://maps.test/assets/previews/${image}.png`, page);
    assert.match(html, /<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="627">/, page);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/, page);
    assert.ok(Buffer.isBuffer(files.get(`assets/previews/${image}.png`)), `${image}.png is emitted`);
    assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/, page);
    assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/, page);
  }
  for (const icon of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) assert.ok(files.has(icon), icon);
  // A company link previews as its map, with the company's own title.
  assert.match(files.get('personal-ai-agents/hark/index.html'), /<meta property="og:title" content="Hark — Personal AI Agents \(USA\)">/);
  // Every icon and image link resolves in both link modes.
  for (const relative of [true, false]) assert.deepEqual(brokenLinks(buildSite(all, { templates, relative, previews }).files, relative), []);
  // Without preview images a page still builds, with a plain summary card.
  assert.match(buildSite(published, { templates }).files.get('index.html'), /<meta name="twitter:card" content="summary">/);
});

test('each preview image records what it was made from', () => {
  const hashes = previewHashes(ROOT);
  // One image per market file on disk, so adding a map adds an image.
  const onDisk = fs.readdirSync(path.join(ROOT, 'data/markets')).filter(f => f.endsWith('.json')).map(f => load(f).market.id);
  assert.deepEqual(Object.keys(hashes).sort(), ['brand', 'index', ...onDisk].sort());
  assert.deepEqual(previewHashes(ROOT), hashes, 'the same inputs give the same hashes');
});
test('front-page previews spread tied scores apart, so no mark hides another', async () => {
  const { mapPreview } = await import('./hub.mjs');
  const fsm = await import('node:fs');
  for (const f of fsm.readdirSync(new URL('../../data/markets/', import.meta.url)).filter(f => f.endsWith('.json'))) {
    const doc = JSON.parse(fsm.readFileSync(new URL(`../../data/markets/${f}`, import.meta.url), 'utf8'));
    const svg = mapPreview(doc);
    const spots = [...svg.matchAll(/<(?:circle class="preview-mark[^"]*" cx="([\d.]+)" cy="([\d.]+)"|rect class="preview-mark square" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)")/g)]
      .map(m => m[1] != null ? `${m[1]}|${m[2]}` : `${(+m[3] + +m[5] / 2).toFixed(1)}|${(+m[4] + +m[5] / 2).toFixed(1)}`);
    assert.equal(new Set(spots).size, spots.length, `${f}: two preview marks share a centre`);
  }
});

test('each map shows money publicly raised in the last 12 months, and no score log or reading notes', () => {
  const { files } = buildSite(everyMap, { templates, relative: true });
  for (const doc of everyMap) {
    const page = asRun(files, `${doc.market.id}/index.html`), site = siteJSON(page);
    assert.equal(site.raisedLastYear.totalUsd, raisedInLastYear(doc).totalUsd);
    assert.equal(site.recentRounds, recentRounds(doc));
    assert.ok(site.raisedLastYear.totalUsd > 0 && site.raisedLastYear.since, 'the figure and the first day of its window travel to the page');
    assert.equal(site.scoreLog, undefined, 'the score log stays in the data');
    assert.ok(site.judgedExcluded.every(item => item.rounds === undefined), 'departed companies\' rounds stay behind the total');
    assert.ok(site.judgedExcluded.every(item => item.record === undefined && item.removedOn === undefined && item.outcome === undefined), 'a departed company\'s saved record stays in the data');
    assert.doesNotMatch(page, /How have scores changed|scoreLogPanel|researchSummary|Positions reflect editorial judgment|latest rounds announced/);
    assert.match(page, /'publicly raised in the last 12 months'/);
    assert.doesNotMatch(page, /statsNote|Adds up every funding round/, 'no note sits under the hero figures');
  }
});

test('phones get the company list and a pointer to the map on a computer', () => {
  const { files } = buildSite(everyMap, { templates, relative: true });
  for (const doc of everyMap) {
    const page = asRun(files, `${doc.market.id}/index.html`);
    assert.match(page, /<p class="desktop-note">The interactive map needs a wider screen\. Open this page on a computer to see it\.<\/p>/);
    assert.match(page, /const currentView = \(\) => mobile\.matches \? 'table' : state\.view;/, 'phones always show the list');
    assert.match(page, /@media\(max-width:700px\)\{[^@]*\.view-switch\{display:none\}/, 'phones have no Map / List switch');
  }
});

// The test above compares the page with the function that made it; this one
// pins the hero figures of a small map to numbers worked out by hand.
test('the hero figures of a fixed map match totals worked out by hand', () => {
  const fixture = structuredClone(third);
  fixture.market.asOf = '2026-12-01';
  fixture.market.judgedExcluded = [];   // departed companies' rounds would count too
  const [a, b] = fixture.companies;
  const round = (series, date, amountUsd, confidence = 'reported') => ({ series, date, amountUsd, confidence, leads: [], source: { url: 'https://example.com/r', publisher: 'Example', date } });
  Object.assign(a, { class: 'independent', lastRound: round('Series A', '2026-11-20', 20e6), earlierRounds: [round('Seed', '2026-10-01', 5e6), round('Pre-seed', '2025-11-01', 1e6)] });
  // Inside the year but not the 90 days; an undisclosed size counts as a round, not as money.
  Object.assign(b, { class: 'independent', lastRound: { ...round('Seed', '2026-11-25', null, 'undisclosed') }, earlierRounds: [round('Pre-seed', '2026-03-01', 2.5e6)] });
  const site = siteJSON(buildSite([fixture], { templates, relative: true }).files.get('third-map/index.html'));
  assert.equal(site.raisedLastYear.totalUsd, 27.5e6, '$20M + $5M + $2.5M; the 2025 pre-seed is outside the year');
  assert.equal(site.raisedLastYear.rounds, 3);
  assert.equal(site.raisedLastYear.companies, 2);
  assert.equal(site.recentRounds, 3, 'Series A, Seed (Oct 1) and the undisclosed seed fall in the 90 days');
});

// SITE-1: each mark's hit area used to be drawn with the mark, in company
// order, so a later neighbour's enlarged hit area covered an earlier mark's
// centre (Aemon opened Synthetic Sciences). Hit areas now sit beneath every
// mark and label, and each mark's own shape is repeated above the labels.
test('the centre of every mark opens that mark, on every map, axis, bubble size and width', () => {
  const wrong = [];
  for (const doc of everyMap) {
    configureCategories(doc.market.categories, doc.market.allDescription);
    for (const axis of verticalAxes(doc.market)) for (const size of SIZES) for (const width of [1440, 1024, 768]) {
      const { nodes } = layoutAt(doc, axis, size, width);
      for (const node of nodes) {
        const opened = markAt(nodes, node.x, node.y);
        if (opened !== node) wrong.push(`${doc.market.id} ${axis} × ${size} at ${width}px: ${node.id} opens ${opened?.id}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});
test('where only hit areas reach, the nearest mark wins', () => {
  const a = { id: 'a', x: 100, y: 100, r: 3, dot: 3 }, b = { id: 'b', x: 116, y: 100, r: 3, dot: 3 };
  assert.equal(hitRadius(a), 12);
  assert.equal(markAt([a, b], 106, 100).id, 'a', 'inside both hit areas, nearer a');
  assert.equal(markAt([a, b], 110, 100).id, 'b', 'inside both hit areas, nearer b');
  assert.equal(markAt([a, b], 100, 113), null, 'outside every hit area');
  // A drawn mark wins over a nearer hit area, and a small mark inside a
  // bigger bubble keeps its own centre, whichever comes first in the list.
  const big = { id: 'big', x: 100, y: 100, r: 30, dot: 30 }, small = { id: 'small', x: 125, y: 100, r: 2, dot: 2 };
  assert.equal(markAt([small, big], 124, 100).id, 'small', 'small sits above big though big comes later');
  assert.equal(markAt([big, small], 124, 100).id, 'small');
  assert.equal(markAt([small, big], 110, 100).id, 'big', 'elsewhere in the bubble, big');
  const twin = { id: 'twin', x: 101, y: 100, r: 30, dot: 30 };
  assert.equal(markAt([big, twin], 100, 100).id, 'twin', 'marks of one size: later over earlier');
  const square = { id: 'sq', x: 50, y: 50, r: 6, dot: 6, square: true };
  assert.equal(markAt([square], 55.5, 55.5).id, 'sq', 'a platform square counts to its corners');
});
