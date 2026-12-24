import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { labelMoney } from './map-model.mjs';
import { CATEGORIES, configureCategories, configureAxes, AXES, AXIS_NAMES, bubbleRadius, legendReferences, MIN_RADIUS, MAX_RADIUS, UNDISCLOSED_RADIUS, SIZE_FLOOR, valueLabel, valueConfidence, raisedConfidence, tooltipLines, readState, stateQuery, configureDefaults, filterCompanies, sortCompanies, researchArticles, researchFeed, money, totalMoney, initials, labelFor, heroStats, safeUrl, rubricSteps, isCaveat, markRadius, RING_GAP, separateTies, figure, spokenFigure, legendCaption, sortLabel } from './map-model.mjs';

// The same categories the dataset declares, so tests read like the live map.
const dataset = JSON.parse(fs.readFileSync(new URL('../data/markets/personal-ai-agents.json', import.meta.url), 'utf8'));
configureCategories(dataset.market.categories);
configureAxes(dataset.market.axes);

test('categories come from the dataset, with "all" kept first', () => {
  assert.deepEqual(Object.keys(CATEGORIES), ['all', ...dataset.market.categories.map(c => c.id)]);
  assert.equal(CATEGORIES.executive.name, 'Personal assistants');
  configureCategories([{ id: 'x', name: 'X', color: '#000000', description: 'Only X here.' }]);
  assert.deepEqual(Object.keys(CATEGORIES), ['all', 'x']);
  configureCategories(dataset.market.categories);
});
test('the 12-month total: whole millions under $1B, two decimals to $10B, one above', () => {
  assert.equal(totalMoney(386.2e6), '$386M');
  assert.equal(totalMoney(42.5e6), '$43M');
  assert.equal(totalMoney(2.3749e9), '$2.37B');
  assert.equal(totalMoney(2.5e9), '$2.50B');
  assert.equal(totalMoney(9.4e9), '$9.40B');
  assert.equal(totalMoney(12.46e9), '$12.5B');
  assert.equal(totalMoney(10e9), '$10.0B');
});

test('money rounds to one decimal place and never pads with zeros', () => {
  assert.equal(money(30e6), '$30M');
  assert.equal(money(5.2e6), '$5.2M');
  assert.equal(money(99.8e6), '$99.8M');
  assert.equal(money(2.5e9), '$2.5B');
  assert.equal(money(6e9), '$6B');
  assert.equal(money(53.62e6), '$53.6M');
  assert.equal(money(14.38e6), '$14.4M');
  assert.equal(money(59.72e6), '$59.7M');
  assert.equal(money(1.23e9), '$1.2B');
  assert.equal(money(null), 'Unknown');
});
test('bubble area grows about 2.5–3× per tenfold step, so leaders read clearly larger', () => {
  const r = v => bubbleRadius({ valuation: v }, 'valuation', 1e10);
  assert.equal(r(1e10), MAX_RADIUS);
  assert.equal(r(SIZE_FLOOR), MIN_RADIUS);
  const ratios = [r(1e8) / r(1e7), r(1e9) / r(1e8), r(1e10) / r(1e9)].map(k => k * k);
  for (const k of ratios) assert.ok(k > 2.3 && k < 3.2, `area ratio per tenfold: ${ratios.map(x => x.toFixed(2))}`);
  assert.ok(ratios[0] < ratios[1] && ratios[1] < ratios[2], 'each tenfold step a little bigger than the last');
  assert.ok(r(5e9) > r(1e9) && r(5e9) < r(1e10));
  // Far from linear: a $10B company is not drawn ten times the area of a $1B one.
  assert.ok((r(1e10) / r(1e9)) ** 2 < 4);
});
test('a disclosed figure never draws smaller than an undisclosed mark', () => {
  const tiny = bubbleRadius({ cls: 'independent', valuation: 2e6 }, 'valuation', 6e9);
  const unknown = bubbleRadius({ cls: 'independent', valuation: null }, 'valuation', 6e9);
  assert.equal(unknown, UNDISCLOSED_RADIUS);
  assert.equal(tiny, MIN_RADIUS, 'at or under the floor, a figure draws at the minimum');
  assert.ok(tiny > unknown);
  // A narrow chart shrinks the range but keeps the floor.
  assert.ok(bubbleRadius({ valuation: 1e10 }, 'valuation', 1e10, MAX_RADIUS * .55) < MAX_RADIUS);
  assert.equal(bubbleRadius({ valuation: 1e6 }, 'valuation', 1e10, MAX_RADIUS * .55), MIN_RADIUS);
});
test('legend references are the tenfold steps from the floor to the largest figure', () => {
  assert.deepEqual(legendReferences(1e10), [1e7, 1e8, 1e9, 1e10]);
  assert.deepEqual(legendReferences(8.2e9), [1e7, 1e8, 1e9]);
  assert.deepEqual(legendReferences(5e6), [5e6]);
  assert.deepEqual(legendReferences(0), []);
});
test('initials ignore parentheticals and punctuation', () => {
  const cases = [['Comet (Perplexity)', 'C'], ['Claude (Cowork)', 'C'], ['Wajo / Fo', 'WF'], ['Ohai.ai', 'O'], ['Alexa+', 'A'], ['Superhuman Mail', 'SM'], ['Hark', 'H']];
  for (const [name, expected] of cases) assert.equal(initials({ name }), expected, name);
  assert.equal(initials({ name: '()' }), '?');
});
test('map labels prefer a short name when the dataset gives one', () => {
  assert.equal(labelFor({ name: 'Comet (Perplexity)', shortName: 'Comet' }), 'Comet');
  assert.equal(labelFor({ name: 'Hark', shortName: null }), 'Hark');
});
test('undisclosed independent values are never labeled as platform products', () => {
  assert.equal(valueLabel({ cls: 'independent', valuation: null }), '', 'the empty circle says it on the chart');
  assert.equal(valueLabel({ cls: 'independent', valuation: null }, 'valuation', { verbose: true }), '', 'nor is it a word in the tooltip');
  assert.equal(valueLabel({ cls: 'platform', valuation: null }), 'Platform product');
});
test('platform labels use the dataset brand in every bubble-size mode, never parent financials', () => {
  const platforms = dataset.companies.filter(c => c.class === 'platform');
  assert.ok(platforms.length > 0);
  for (const c of platforms) {
    for (const size of ['valuation', 'raised']) {
      assert.equal(valueLabel({ cls: 'platform', company: c.company, brand: c.brand, valuation: 1e12, raised: 1e9 }, size), c.brand);
    }
  }
  assert.equal(valueLabel({ cls: 'platform', company: 'Alphabet', brand: 'Google' }), 'Google');
  assert.equal(valueLabel({ cls: 'platform', company: '  OpenAI  ' }), 'OpenAI');
  assert.equal(valueLabel({ cls: 'platform', company: '  ' }), 'Platform product');
});
test('valuation confidence overrides round confidence; an estimate is plain', () => {
  const c = { cls: 'independent', valuation: 30e6, conf: 'reported', valConf: 'manual' };
  assert.equal(valueConfidence(c), 'manual');
  assert.equal(valueLabel(c), '$30M', 'a manual figure reads as a plain figure on the map');
  assert.equal(valueLabel({ ...c, valConf: 'estimated' }), '$30M', 'estimates are unmarked on the chart');
  assert.deepEqual(tooltipLines({ ...c, cat: 'executive', valConf: 'estimated' })[1], '$30M', 'no "Estimate" label (owner, December 15, 2026)');
  assert.equal(valueConfidence({ ...c, valuation: null }), 'undisclosed');
});
test('platform tooltips show the brand once and never repeat the generic ownership label', () => {
  for (const [brand, cat, category] of [['Google', 'workflow', 'Work & productivity'], ['Meta', 'executive', 'Personal assistants']]) {
    for (const size of ['valuation', 'raised']) {
      assert.deepEqual(tooltipLines({ cls: 'platform', cat, brand }, size), [category, brand]);
    }
  }
  assert.deepEqual(tooltipLines({ cls: 'platform', cat: 'workflow' }), ['Work & productivity', 'Platform product']);
});
test('non-platform tooltips retain ownership, financial values, and confidence', () => {
  const company = { cls: 'independent', cat: 'executive', valuation: 30e6, raised: 5.2e6, conf: 'reported', valConf: 'manual' };
  assert.deepEqual(tooltipLines(company), ['Personal assistants · Independent', '$30M'], 'the manual note lives on the profile');
  assert.deepEqual(tooltipLines(company, 'raised'), ['Personal assistants · Independent', '$5.2M raised']);
  // An undisclosed figure leaves its line out: the hollow mark already says it.
  assert.deepEqual(tooltipLines({ ...company, cls: 'acquired', valuation: null }), ['Personal assistants · Acquired']);
  assert.deepEqual(tooltipLines({ ...company, raised: null }, 'raised'), ['Personal assistants · Independent']);
});
test('hero stats count products and platforms, and take the recent rounds worked out at build time', () => {
  const rows = [
    { cls: 'independent', lastDate: '2026-09-01', lastAmount: 10 },
    { cls: 'independent', lastDate: '2026-02-01', lastAmount: 5 },
    { cls: 'independent', lastDate: null, lastAmount: null },
    { cls: 'platform', lastDate: '2026-09-10', lastAmount: 1e9 },
    { cls: 'acquired', lastSeries: 'Acquired', lastDate: '2026-09-02', lastAmount: null },
  ];
  assert.deepEqual(heroStats(rows, { recentRounds: 3 }), { tracked: 5, recentRounds: 3, platforms: 1 });
});
test('explicit views and all chart options survive a link opened on another device', () => {
  const state = readState('?view=table&cat=workflow&owner=independent&q=calendar&axis=breadth&size=raised&sort=valuation&company=motion');
  assert.deepEqual(readState('?' + stateQuery(state)), state);
  assert.equal(readState('?' + stateQuery(state)).view, 'table', 'a shared list link stays a list');
  // With no view in the link, every screen, phones included, opens the map.
  assert.equal(readState('').view, 'map');
});
test('invalid URL settings recover to visible defaults', () => {
  const state = readState('?view=bad&axis=constructor&size=bad&cat=bad&owner=bad&sort=bad');
  assert.deepEqual([state.view, state.axis, state.size, state.category, state.ownership, state.sort], ['map', 'distribution', 'valuation', 'all', 'all', 'autonomy']);
  // A category retired from the dataset falls back to "all" rather than an empty view.
  assert.equal(readState('?cat=knowledge').category, 'all');
  // So does the retired equal-size option: old links open on the map's default figure.
  assert.equal(readState('?size=equal').size, 'valuation');
});
test('a market can size bubbles by funding by default, and links only record a change from it', () => {
  configureDefaults({ size: 'raised' });
  try {
    assert.equal(readState('').size, 'raised');
    assert.equal(readState('?size=bad').size, 'raised');
    assert.ok(!stateQuery(readState('')).includes('size='), 'the default is not written into links');
    assert.match(stateQuery({ ...readState(''), size: 'valuation' }), /size=valuation/);
  } finally {
    configureDefaults({});
  }
  assert.equal(readState('').size, 'valuation', 'without a setting, valuation stays the default');
});
test('search supports aliases, brands and short names, combined with ownership and category', () => {
  const c = { id: 'c', name: 'Agent', company: 'Agent Co', brand: 'Brandly', shortName: 'Ag', desc: 'Memory and calendar', aliases: ['Old Name'], cls: 'independent', cat: 'workflow' };
  const state = { ...readState(''), category: 'workflow', ownership: 'independent', query: 'old calendar' };
  assert.deepEqual(filterCompanies([c], state), [c]);
  assert.deepEqual(filterCompanies([c], { ...state, query: 'brandly' }), [c]);
  assert.deepEqual(filterCompanies([c], { ...state, ownership: 'platform' }), []);
});
test('valuation sorting puts unknown and platform figures after stated values', () => {
  const rows = [{ id: 'unknown', name: 'A', valuation: null }, { id: 'small', name: 'B', valuation: 10 }, { id: 'large', name: 'C', valuation: 100 }, { id: 'platform', name: 'D', cls: 'platform', valuation: null }];
  assert.deepEqual(sortCompanies(rows, 'valuation').map(c => c.id), ['large', 'small', 'unknown', 'platform']);
});
test('research merges shared URLs and selects recent unique-company coverage', () => {
  const story = (u, d, t = 'Story') => ({ u, d, t, p: 'Source' });
  const companies = [
    { id: 'a', name: 'A', news: [story('https://example.org/older', '2026-01-01'), story('https://example.org/shared/', '2026-09-12')] },
    { id: 'b', name: 'B', news: [story('https://example.org/shared/?utm_source=test', '2026-09-12')] },
    { id: 'c', name: 'C', news: [story('https://example.org/other', '2026-09-10')] },
  ];
  const articles = researchArticles(companies);
  assert.equal(articles.length, 2);
  assert.deepEqual(articles[0].companies.map(c => c.id), ['a', 'b']);
  assert.equal(articles[0].d, '2026-09-12');
});
test('the news section opens on six articles and expands to the four weeks before the snapshot', () => {
  const story = (u, d) => ({ u, d, t: u, p: 'Source' });
  const companies = [
    { id: 'a', name: 'A', news: [story('https://example.org/a-new', '2026-12-05'), story('https://example.org/a-later', '2026-12-01')] },
    { id: 'b', name: 'B', news: [story('https://example.org/b', '2026-11-20')] },
    { id: 'c', name: 'C', news: [story('https://example.org/c-old', '2026-10-01')] },
    { id: 'd', name: 'D', news: [story('https://example.org/d-edge', '2026-11-08'), story('https://example.org/d-out', '2026-11-07')] },
  ];
  const feed = researchFeed(companies, { asOf: '2026-12-06', limit: 2 });
  assert.deepEqual(feed.top.map(a => a.u), ['https://example.org/a-new', 'https://example.org/b'], 'one company per article first');
  assert.deepEqual(feed.more.map(a => a.u), ['https://example.org/a-later', 'https://example.org/d-edge'], 'the rest of the four weeks, newest first');
  assert.equal(feed.since, '2026-11-08');
  assert.deepEqual(feed.expanded.map(a => a.u), ['https://example.org/a-new', 'https://example.org/a-later', 'https://example.org/b', 'https://example.org/d-edge'], 'expanded, all read newest first');
  assert.deepEqual(researchFeed(companies, { limit: 2 }).more, [], 'no snapshot date, nothing to expand');
  assert.deepEqual(researchArticles(companies, 2), feed.top, 'the opening articles are unchanged');
});
test('verification checks never reach the research feed', () => {
  const companies = [{ id: 'a', name: 'A', news: [{ u: 'https://example.org/story', d: '2026-09-01', t: 'Story', p: 'Source' }], checks: [{ u: 'https://a.example/', d: '2026-09-26', t: 'Product availability', p: 'A' }] }];
  assert.deepEqual(researchArticles(companies).map(a => a.t), ['Story']);
});
test('the dataset keeps verification visits out of news', () => {
  const CHECK = /\bchecked\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4}\s*$/;
  for (const c of dataset.companies) for (const n of c.news ?? []) assert.ok(!CHECK.test(n.title), `${c.id}: ${n.title}`);
});
test('axes come from the dataset: labels, defaults and URL state follow market.axes', () => {
  assert.equal(AXES.x, 'autonomy');
  assert.deepEqual(AXES.y, ['distribution', 'breadth'], 'map 01 opens on distribution');
  assert.equal(AXIS_NAMES.distribution, 'Distribution', 'a short label wins over the long one');
  configureAxes({
    x: { key: 'speed', label: 'Speed' },
    y: { key: 'reach', label: 'Reach' },
  });
  const state = readState('?axis=breadth&sort=autonomy');
  assert.equal(state.axis, 'reach', 'an axis the market does not define falls back');
  assert.equal(state.sort, 'speed');
  assert.equal(stateQuery(state), 'view=map', 'defaults stay out of the URL');
  assert.equal(readState('?sort=reach').sort, 'reach');
  configureAxes(dataset.market.axes);
});
test('total funding carries its own provenance on the map', () => {
  const wajo = { cls: 'independent', cat: 'executive', raised: 10e6, raisedConf: 'manual', valuation: 40e6, valConf: 'manual' };
  assert.equal(valueLabel(wajo, 'raised'), '$10M', 'chart labels drop "raised" and any manual marker');
  assert.deepEqual(tooltipLines(wajo, 'raised'), ['Personal assistants · Independent', '$10M raised']);
  // No recorded provenance: the figure shows, with no confidence it has not earned.
  const plain = { ...wajo, raisedConf: null };
  assert.equal(raisedConfidence(plain), null);
  assert.equal(valueLabel(plain, 'raised'), '$10M');
  assert.equal(valueLabel(plain, 'raised', { verbose: true }), '$10M raised');
  assert.equal(raisedConfidence({ cls: 'platform', raised: 1e9 }), 'undisclosed');
  // The dataset's hand-entered total reaches the page labelled as such.
  const wajoData = dataset.companies.find(c => c.id === 'wajo');
  assert.equal(wajoData.metrics.totalRaisedConfidence, 'manual');
});
test('funding sorts like valuation: platforms after every stated or unknown figure', () => {
  const rows = [{ id: 'p', name: 'P', cls: 'platform', raised: 9e9 }, { id: 'u', name: 'U', raised: null }, { id: 'a', name: 'A', raised: 5 }, { id: 'b', name: 'B', raised: 50 }];
  assert.deepEqual(sortCompanies(rows, 'raised').map(c => c.id), ['b', 'a', 'u', 'p']);
});
test('only web links are ever rendered as links', () => {
  assert.equal(safeUrl('https://example.org/a'), 'https://example.org/a');
  assert.equal(safeUrl(' http://example.org '), 'http://example.org');
  for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', '//evil.test', '', null]) assert.equal(safeUrl(bad), null, String(bad));
});
test('an acquisition price is plain on the chart and a deal in its tooltip', () => {
  const company = { cls: 'independent', cat: 'executive', valuation: 8.2e9, conf: 'reported', valConf: 'reported', valBasis: 'acquisition' };
  assert.equal(valueLabel(company), '$8.2B');
  assert.equal(valueLabel(company, 'valuation', { verbose: true }), '$8.2B deal');
  assert.deepEqual(tooltipLines(company), ['Personal assistants · Independent', '$8.2B deal']);
  // A reported or estimated figure is plain; a rumour still says so.
  assert.equal(tooltipLines({ ...company, valBasis: undefined, valConf: 'estimated' })[1], '$8.2B');
  assert.equal(tooltipLines({ ...company, valBasis: undefined, valConf: 'rumored' })[1], '$8.2B · Rumored');
  // Funding labels are not about the deal.
  assert.equal(valueLabel({ ...company, raised: 1.25e9 }, 'raised'), '$1.3B');
  assert.equal(valueLabel({ ...company, valBasis: undefined }), '$8.2B');
});

test('a rubric splits into its anchored steps, one row each', () => {
  const steps = rubricSteps('0 = two surfaces, such as mail and calendar; 50 = all of one part of life: work (mail, calendar) or home; 100 = whole life');
  assert.deepEqual(steps, [
    { score: 0, text: 'Two surfaces, such as mail and calendar' },
    { score: 50, text: 'All of one part of life: work (mail, calendar) or home' },
    { score: 100, text: 'Whole life' },
  ]);
  assert.deepEqual(rubricSteps('Scored by hand'), [], 'a rubric without anchors stays a sentence');
  // Every axis on every map is spelled out in five steps, or in six where five
  // left too many companies on the same step.
  const five = '0,25,50,75,100', six = '0,20,40,60,80,100';
  const worldModels = JSON.parse(fs.readFileSync(new URL('../data/markets/world-models.json', import.meta.url), 'utf8'));
  for (const doc of [dataset, worldModels]) for (const axis of [doc.market.axes.x, doc.market.axes.y, doc.market.axes.yAlt]) {
    const steps = rubricSteps(axis.rubric).map(step => step.score).join();
    assert.ok(steps === five || steps === six, `${doc.market.id} ${axis.key}: ${steps}`);
  }
  assert.equal(rubricSteps(dataset.market.axes.x.rubric).length, 6, 'Personal AI Agents autonomy has six steps');
});
test('only a rumour earns a word beside a figure', () => {
  assert.deepEqual(['reported', 'estimated', 'rumored', 'manual', 'undisclosed', null].map(isCaveat), [false, false, true, false, false, false]);
});

test('an acquired company says what its figure is, and its ring takes room on the chart', () => {
  const poke = { cls: 'acquired', cat: 'executive', valuation: 3e8, raised: 2.5e7, conf: 'reported', valConf: 'reported' };
  assert.equal(valueLabel(poke), '$300M', 'the chart label stays plain');
  assert.equal(valueLabel(poke, 'valuation', { verbose: true }), '$300M before acquisition');
  assert.equal(valueLabel({ ...poke, valuation: 8.2e9, valBasis: 'acquisition' }, 'valuation', { verbose: true }), '$8.2B deal');
  assert.equal(valueLabel(poke, 'raised', { verbose: true }), '$25M raised');
  assert.deepEqual(tooltipLines(poke), ['Personal assistants · Acquired', '$300M before acquisition']);
  assert.equal(markRadius(poke, 'valuation', 1e10), bubbleRadius(poke, 'valuation', 1e10) + RING_GAP + 1);
  assert.equal(markRadius({ ...poke, cls: 'independent' }, 'valuation', 1e10), bubbleRadius(poke, 'valuation', 1e10));
});

test('a tied pair on the top or bottom edge sits side by side; on the left or right edge, in a corner or inside, upright', () => {
  const pair = (xScore, yScore) => {
    const nodes = [{ id: 'b', x: 100, y: 200, r: 6, xScore, yScore }, { id: 'a', x: 100, y: 200, r: 9, xScore, yScore }];
    separateTies(nodes);
    const [b, a] = nodes;
    return { a: [a.x, a.y], b: [b.x, b.y] };
  };
  // Top or bottom edge: side by side, the first by id on the left, both on the edge.
  for (const y of [0, 100]) assert.deepEqual(pair(60, y), { a: [91.5, 200], b: [108.5, 200] }, `y ${y}`);
  // Left or right edge, a corner, inside the plot, or no scores given: upright, the first by id on top.
  for (const [x, y] of [[0, 75], [100, 40], [0, 100], [100, 0], [60, 50], [undefined, undefined]]) {
    assert.deepEqual(pair(x, y), { a: [100, 191.5], b: [100, 208.5] }, `x ${x}, y ${y}`);
  }
  // Three or more tied are spread apart, whatever the edge.
  const three = ['a', 'b', 'c'].map(id => ({ id, x: 100, y: 200, r: 5, xScore: 50, yScore: 100 }));
  separateTies(three);
  assert.equal(new Set(three.map(n => `${n.x}|${n.y}`)).size, 3);
});

test('three or more tied on an edge go round a half circle into the plot, a quarter circle in a corner, never outside it', () => {
  // The plot's point (100, 200); x grows to the right, y downward.
  const tie = (xScore, yScore, radii = [5, 5, 5]) => {
    const nodes = radii.map((r, i) => ({ id: 'abcd'[i], x: 100, y: 200, r, xScore, yScore }));
    separateTies(nodes);
    return nodes;
  };
  const clears = nodes => nodes.every((a, i) => nodes.every((b, j) => j <= i || Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 2 - .02));
  const near = (value, expected) => Math.abs(value - expected) < .02;
  // Left edge (Drylab, Orbital Industries and Owkin on AI Scientists' range
  // view): the first by id on the edge above the point, the second inside,
  // the last on the edge below. None is left of the edge.
  const [a, b, c] = tie(0, 50);
  assert.ok(near(a.x, 100) && a.y < 200, 'first: on the edge, above');
  assert.ok(b.x > 100 && near(b.y, 200), 'second: inside, level with the point');
  assert.ok(near(c.x, 100) && c.y > 200, 'last: on the edge, below');
  assert.ok(clears([a, b, c]));
  // Four of mixed sizes on the right edge: above, upper left, lower left, below.
  const right = tie(100, 40, [4, 9, 6, 5]);
  assert.ok(right.every(node => node.x <= 100.02), 'none right of the edge');
  assert.ok(near(right[0].x, 100) && near(right[3].x, 100), 'the first and last on the edge');
  assert.ok(right[0].y < right[1].y && right[1].y < right[2].y && right[2].y < right[3].y, 'top to bottom in id order');
  assert.ok(clears(right));
  // Top and bottom edges: left to right, the middle one inside.
  for (const [yScore, inside] of [[100, 1], [0, -1]]) {
    const row = tie(60, yScore);
    assert.ok(row.every(node => (node.y - 200) * inside >= -.02), `y ${yScore}: none outside`);
    assert.ok(row[0].x < row[1].x && row[1].x < row[2].x && near(row[0].y, 200) && near(row[2].y, 200), `y ${yScore}: left to right, ends on the edge`);
    assert.ok(clears(row));
  }
  // A corner: a quarter circle, both ends on its two edges.
  const corner = tie(0, 0);
  assert.ok(corner.every(node => node.x >= 99.98 && node.y <= 200.02), 'none outside the corner');
  assert.ok(near(corner[0].x, 100) && corner[0].y < 200, 'first: up the left edge');
  assert.ok(near(corner[2].y, 200) && corner[2].x > 100, 'last: along the bottom edge');
  assert.ok(clears(corner));
  // Off the edges a tie still goes round a full circle, starting on the left.
  const middle = tie(50, 50);
  assert.ok(middle[0].x < 100 && near(middle[0].y, 200));
});

test('companies with identical scores are drawn apart, a pair one above the other, never one hidden under the other', () => {
  const nodes = [
    { id: 'b', x: 100, y: 200, r: 6 }, { id: 'a', x: 100, y: 200, r: 9 },
    { id: 'c', x: 300, y: 120, r: 5 },
  ];
  separateTies(nodes);
  const [b, a, c] = nodes;
  // The lone mark does not move.
  assert.deepEqual([c.x, c.y], [300, 120]);
  // The tied pair sits upright, either side of the shared point, the first by
  // id on top, just far enough apart that each mark clears the other by a
  // pixel on each side.
  assert.equal(a.x, 100); assert.equal(b.x, 100);
  assert.equal(a.y, 191.5); assert.equal(b.y, 208.5);
  assert.equal(Math.hypot(a.x - b.x, a.y - b.y), a.r + b.r + 2);
  // Three tied marks spread round a circle; every pair clears (positions are
  // rounded to the hundredth of a pixel).
  const three = [0, 1, 2].map(i => ({ id: 'n' + i, x: 50, y: 50, r: 5 }));
  separateTies(three);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(Math.hypot(three[i].x - three[j].x, three[i].y - three[j].y) >= 12 - .02);
  // Four marks of mixed sizes: every pair clears, the small ones sit close in.
  const four = [9, 4, 4, 4].map((r, i) => ({ id: 'm' + i, x: 0, y: 0, r }));
  separateTies(four);
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(Math.hypot(four[i].x - four[j].x, four[i].y - four[j].y) >= four[i].r + four[j].r + 2 - .02);
  assert.ok(Math.hypot(four[0].x, four[0].y) < (9 + 1) / Math.sin(Math.PI / 4) - 1, 'closer than a ring sized for the biggest mark');
});

test('a tie beside another company\'s mark clears it: a pair stays upright, a larger tie turns its circle', () => {
  // A neighbour right above the point: the pair's top mark would sit on it.
  const nodes = [{ id: 'a', x: 100, y: 200, r: 6 }, { id: 'b', x: 100, y: 200, r: 6 }, { id: 'n', x: 100, y: 189, r: 5 }];
  separateTies(nodes);
  const [a, b, n] = nodes;
  assert.deepEqual([n.x, n.y], [100, 189], 'the neighbour does not move');
  for (const mark of [a, b]) assert.ok(Math.hypot(mark.x - n.x, mark.y - n.y) >= mark.r + n.r, `${mark.id} clears the neighbour`);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 2 - .06, 'the pair still clears itself (to the step\'s tolerance)');
  assert.ok(a.y < b.y && Math.abs(a.x - b.x) < Math.abs(a.y - b.y), 'still one above the other');
  // A pair with room around it sits straight up and down.
  const open = [{ id: 'a', x: 100, y: 200, r: 6 }, { id: 'b', x: 100, y: 200, r: 6 }, { id: 'n', x: 160, y: 200, r: 5 }];
  separateTies(open);
  assert.deepEqual([open[0].x, open[1].x], [100, 100]);
  // Three tied marks beside a neighbour: the usual circle would set the first on it.
  const three = [{ id: 'a', x: 100, y: 200, r: 6 }, { id: 'b', x: 100, y: 200, r: 6 }, { id: 'c', x: 100, y: 200, r: 6 }, { id: 'n', x: 88, y: 200, r: 5 }];
  separateTies(three);
  assert.deepEqual([three[3].x, three[3].y], [88, 200]);
  for (const mark of three.slice(0, 3)) assert.ok(Math.hypot(mark.x - 88, mark.y - 200) >= mark.r + 5, `${mark.id} clears the neighbour`);
});

test('a small mark tied with bigger ones is never sealed in, so its leader can get out', () => {
  // Machenta on Robot Foundation Models at 1040px, December 2026: four tied at
  // one point, three tied a score step above and a platform square below.
  const crowd = () => [
    ['generalist-ai', 185, 11.4], ['dyna-robotics', 185, 8.66], ['x-square-robot', 203.25, 11.25], ['spirit-ai', 185, 10.39],
    ['rhoda-ai', 203.25, 10.28], ['gemini-robotics', 221.5, 7.62], ['machenta', 203.25, 4], ['xiaomi-robotics', 203.25, 7.62],
  ].map(([id, y, r]) => ({ id, x: 435.6, y, r }));
  const wayOut = (node, nodes) => Array.from({ length: 360 }, (_, i) => i * Math.PI / 180).some(angle => nodes.every(other => {
    if (other === node) return true;
    const dx = other.x - node.x, dy = other.y - node.y, along = Math.min(70, Math.max(0, dx * Math.cos(angle) + dy * Math.sin(angle)));
    return Math.hypot(dx - along * Math.cos(angle), dy - along * Math.sin(angle)) >= other.r + 2;
  }));
  const nodes = crowd();
  separateTies(nodes);
  for (const node of nodes) assert.ok(wayOut(node, nodes), `${node.id} has a way out`);
  assert.ok(nodes.every((a, i) => nodes.every((b, j) => j <= i || Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 2 - .1)), 'every mark clears every other');
  assert.deepEqual([nodes[5].x, nodes[5].y], [435.6, 221.5], 'the untied mark does not move');
  const again = crowd();
  separateTies(again);
  assert.deepEqual(again, nodes, 'the same every time');
});

test('two ties one score step apart never leave a mark on top of another', () => {
  // Four marks tied at one point and two tied just below it, with an untied
  // big bubble underneath: the AI Scientists access view in November 2026.
  const crowd = () => [
    ...['chemify', 'labgenius', 'medra', 'radical'].map((id, i) => ({ id, x: 962, y: 374, r: [13.5, 11.4, 10.8, 10.9][i] })),
    { id: 'chemix', x: 962, y: 397, r: 6.9 }, { id: 'intology', x: 962, y: 397, r: 5 },
    { id: 'periodic', x: 962, y: 419, r: 18.2 },
  ];
  const clears = (nodes, gap) => nodes.every((a, i) => nodes.every((b, j) => j <= i
    || Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + gap - .1));
  const wide = crowd();
  separateTies(wide);
  assert.ok(clears(wide, 2), 'every mark clears every other');
  assert.deepEqual([wide[6].x, wide[6].y], [962, 419], 'the untied mark does not move');
  // On a phone the tied marks keep a wider gap, room for a leader line, and
  // the two ties share one circle with each mark on its own side of it.
  const phone = crowd().map(node => ({ ...node, r: Math.min(node.r, 5) }));
  separateTies(phone, { shareCircles: true });
  assert.ok(clears(phone.filter(node => node.id !== 'periodic'), 8), 'tied marks keep the phone gap');
  assert.ok(clears(phone, 2));
  const centre = phone.slice(0, 6).reduce((sum, node) => sum + node.y, 0) / 6;
  for (const node of phone.slice(4, 6)) assert.ok(node.y > centre, `${node.id} stays below the shared centre`);
});

test('a lower-bound figure reads as one everywhere: "$50M+"', () => {
  const orbital = { cls: 'independent', cat: 'executive', raised: 50e6, raisedConf: 'minimum', valuation: null };
  assert.equal(figure(orbital, 'raised'), '$50M+');
  assert.equal(valueLabel(orbital, 'raised'), '$50M+');
  assert.equal(valueLabel(orbital, 'raised', { verbose: true }), '$50M+ raised');
  assert.deepEqual(tooltipLines(orbital, 'raised').slice(1), ['$50M+ raised'], 'the plus says it; no extra caveat word');
  assert.equal(isCaveat('minimum'), false);
  assert.equal(figure({ ...orbital, raisedConf: 'reported' }, 'raised'), '$50M');
  assert.equal(figure({ cls: 'independent', valuation: 2e9, valConf: 'minimum' }, 'valuation'), '$2B+');
});

test('the figure under a name: whole numbers below $1B, one decimal from $1B; tooltips keep their precision', () => {
  const cases = { 500000: '$500K', 2500000: '$3M', 5310000: '$5M', 286000000: '$286M', 999400000: '$999M', 999600000: '$1B',
    1e9: '$1B', 1250000000: '$1.3B', 8200000000: '$8.2B', 10e9: '$10B', 12440000000: '$12.4B' };
  for (const [value, text] of Object.entries(cases)) assert.equal(labelMoney(Number(value)), text, value);
  const friend = { cls: 'independent', valuation: 29310000, valConf: 'manual', raised: 9710000, raisedConf: 'manual' };
  assert.equal(valueLabel(friend, 'valuation'), '$29M');
  assert.equal(valueLabel(friend, 'raised'), '$10M');
  assert.equal(valueLabel(friend, 'raised', { verbose: true }), '$9.7M raised');
  assert.equal(valueLabel({ ...friend, raisedConf: 'minimum' }, 'raised'), '$9M+', 'a lower bound keeps its plus and rounds down');
});
test('a lower bound under a name never rounds up', () => {
  // CODE-4: Ralio's $2.5M+ read "$3M+" and Spirit AI's $1.45B+ "$1.5B+".
  const minimum = { 2500000: '$2M+', 1450000000: '$1.4B+', 1648000000: '$1.6B+', 2300000000: '$2.3B+', 999600000: '$999M+', 500000: '$500K+', 1e9: '$1B+', 5e6: '$5M+' };
  for (const [value, text] of Object.entries(minimum)) {
    assert.equal(valueLabel({ cls: 'independent', valuation: Number(value), valConf: 'minimum' }, 'valuation'), text, value);
  }
  // A reported figure keeps the owner's rounding, and tooltips their own precision.
  assert.equal(valueLabel({ cls: 'independent', valuation: 2500000, valConf: 'reported' }, 'valuation'), '$3M');
  assert.equal(valueLabel({ cls: 'independent', valuation: 2500000, valConf: 'minimum' }, 'valuation', { verbose: true }), '$2.5M+');
  assert.equal(labelMoney(2500000), '$3M');
});

// SITE-3: the label stays plain, but a screen reader hears the caveat.
test('a rumored figure says so in the mark\'s accessible name', () => {
  const rumored = { cls: 'independent', valuation: 7.5e9, valConf: 'rumored', raised: 300e6, raisedConf: 'reported' };
  assert.equal(spokenFigure(rumored, 'valuation'), '$7.5B, rumored');
  assert.equal(valueLabel(rumored, 'valuation'), '$7.5B', 'the map label stays plain');
  assert.equal(spokenFigure(rumored, 'raised'), '$300M raised');
  assert.equal(spokenFigure({ ...rumored, valConf: 'estimated' }, 'valuation'), '$7.5B', 'an estimate is plain');
  assert.equal(spokenFigure({ ...rumored, valConf: 'manual' }, 'valuation'), '$7.5B', 'a manual figure is labelled on its profile only');
  assert.equal(spokenFigure({ ...rumored, valuation: null }, 'valuation'), null);
  const page = fs.readFileSync(new URL('./map.js', import.meta.url), 'utf8');
  assert.match(page, /aria-label="[^"]*\$\{esc\(spokenFigure\(c, state\.size\)/, 'the mark uses it');
  assert.match(fs.readFileSync(new URL('./map.html', import.meta.url), 'utf8'), /say so in tooltips, the list and every profile/);
});

// SITE-5: "Each step is 10×" was printed beside a single $10M circle.
test('the legend speaks of tenfold steps only when it shows two or more circles', () => {
  assert.deepEqual(legendReferences(5e7), [1e7]);
  assert.equal(legendCaption(legendReferences(5e7)), '$10M or less drawn at minimum size');
  assert.equal(legendCaption(legendReferences(3e9)), 'Each step is 10× · $10M or less drawn at minimum size');
  assert.doesNotMatch(fs.readFileSync(new URL('./map.js', import.meta.url), 'utf8'), /<small>Each step is 10×/);
});

// SITE-7: the Focus column showed a coloured dot, with the category name only for screen readers.
test('the list writes each company\'s category beside its dot', () => {
  const page = fs.readFileSync(new URL('./map.js', import.meta.url), 'utf8');
  const cell = page.match(/const focusCell = c => `(.*)`;/)[1];
  assert.match(cell, /<span class="focus-name">\$\{esc\(CATEGORIES\[c\.cat\]\.name\)\}<\/span>/);
  assert.doesNotMatch(cell, /visually-hidden/);
});

// SITE-9: a second click on a column header used to do nothing.
test('a sort can be turned round, and the link keeps it', () => {
  const rows = [
    { name: 'Alpha', cls: 'independent', valuation: 5e9 }, { name: 'Beta', cls: 'independent', valuation: 1e9 },
    { name: 'Gamma', cls: 'independent', valuation: null }, { name: 'Delta', cls: 'platform', valuation: null },
  ];
  assert.deepEqual(sortCompanies(rows, 'valuation').map(c => c.name), ['Alpha', 'Beta', 'Gamma', 'Delta']);
  assert.deepEqual(sortCompanies(rows, 'valuation', true).map(c => c.name), ['Beta', 'Alpha', 'Gamma', 'Delta'], 'no figure stays last');
  assert.deepEqual(sortCompanies(rows, 'name', true).map(c => c.name), ['Gamma', 'Delta', 'Beta', 'Alpha']);
  assert.equal(sortLabel('valuation', true), 'Valuation: low to high');
  assert.equal(sortLabel('name'), 'Company: A–Z');
  const state = readState('?sort=valuation&order=reverse');
  assert.equal(state.reverse, true);
  assert.match(stateQuery(state), /order=reverse/);
  assert.equal(readState('?sort=valuation').reverse, false);
});
