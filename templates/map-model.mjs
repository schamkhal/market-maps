// Pure, DOM-free helpers shared by the map (inlined into the page), the
// profile renderer, the build, and the node:test suite.

// Focus categories come from market.categories in the dataset. `all` is the
// only built-in entry; configureCategories() fills in the rest at startup, and
// the market's own allDescription, when it has one, describes the "all" tab.
const ALL_DESCRIPTION = 'Compare every company across the full landscape.';
export const CATEGORIES = {
  all: { name: 'All companies', color: '#30634b', description: ALL_DESCRIPTION },
};
export function configureCategories(list = [], allDescription = null) {
  for (const key of Object.keys(CATEGORIES)) if (key !== 'all') delete CATEGORIES[key];
  CATEGORIES.all.description = allDescription || ALL_DESCRIPTION;
  for (const { id, name, color, description } of list) CATEGORIES[id] = { name, color, description };
  return CATEGORIES;
}
export const OWNERSHIP = { independent: 'Independent', platform: 'Platform product', acquired: 'Acquired' };
export const CONFIDENCE = { reported: 'Reported', estimated: 'Estimate', rumored: 'Rumored', manual: 'Entered manually', undisclosed: 'Unknown' };
// What each confidence level means, in one sentence, for the "Why this figure?" note.
export const CONFIDENCE_MEANING = {
  reported: 'Stated in the cited reporting or company announcement.',
  estimated: 'An estimate published by the cited source, not a disclosed price.',
  rumored: 'Reported as under discussion; not confirmed by the company.',
  manual: 'Entered manually from a source that is not public.',
  undisclosed: 'No figure has been disclosed publicly.',
};

// Axes are data too (market.axes). AXES.x is the horizontal key, AXES.y the
// vertical choices in order, AXES.all every scored key; AXIS_NAMES holds the
// compact label for each. configureAxes() replaces these defaults at startup.
export const AXIS_NAMES = {};
export const AXES = { x: '', y: [], all: [], defs: {} };
export function configureAxes(axes) {
  const defs = [axes?.x, axes?.y, axes?.yAlt].filter(Boolean);
  for (const key of Object.keys(AXIS_NAMES)) delete AXIS_NAMES[key];
  for (const def of defs) AXIS_NAMES[def.key] = def.short || def.label;
  AXES.x = axes?.x?.key ?? '';
  AXES.y = [axes?.y?.key, axes?.yAlt?.key].filter(Boolean);
  AXES.all = defs.map(def => def.key);
  AXES.defs = Object.fromEntries(defs.map(def => [def.key, def]));
  return AXES;
}
configureAxes({
  x: { key: 'autonomy', label: 'Autonomy' },
  y: { key: 'breadth', label: 'Context breadth' },
  yAlt: { key: 'distribution', label: 'Distribution surface', short: 'Distribution' },
});

export const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Only web links are ever rendered as links; the schema enforces the same rule,
// this is the second lock for anything that reaches the page another way.
export const safeUrl = url => /^https?:\/\//i.test(String(url ?? '').trim()) ? String(url).trim() : null;
export const date = value => value ? new Date(value + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date unknown';
// minimumFractionDigits keeps ICU from padding compact values ("$30.00M").
// Figures round to one decimal place everywhere: $53.6M, $2.6B, $6B.
export const money = value => value == null ? 'Unknown' : new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1,
}).format(value);

// The label a crowded chart can afford: "Comet", not "Comet (Perplexity)".
export const labelFor = company => company.shortName || company.name;
// Parenthetical qualifiers and punctuation are not initials: "Comet (Perplexity)" → C,
// "Wajo / Fo" → WF, "Ohai.ai" → O, "Alexa+" → A.
export function initials(company) {
  const words = String(company.name ?? '').replace(/\([^)]*\)/g, ' ').split(/[\s/+&]+/)
    .map(word => word.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  return words.slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?';
}

export function valueConfidence(company) {
  if (company.cls === 'platform' || company.valuation == null) return 'undisclosed';
  return company.valConf || company.conf || 'undisclosed';
}
// Total funding carries its own provenance. null means none was recorded: the
// figure is shown, but never with a confidence it has not earned.
export function raisedConfidence(company) {
  if (company.cls === 'platform' || company.raised == null) return 'undisclosed';
  return company.raisedConf || null;
}
// Map labels show the plain figure. Estimates and rumored figures say what they
// are in their tooltips, list rows and profiles; a figure entered manually says
// so on its profile only.
// An announced acquisition price is not a round valuation, and says so wherever it appears.
export const isDealPrice = company => company.valBasis === 'acquisition';
// Platform products are labelled with their consumer brand, never a parent financial.
export const platformLabel = company => company.brand?.trim() || company.company?.trim() || 'Platform product';
// On the chart a label is just the figure; tooltips and accessible names
// (`verbose`) add "raised" to funding and "deal" to an acquisition price, so
// neither is mistaken for a round valuation.
export function valueLabel(company, size = 'valuation', { verbose = false } = {}) {
  if (company.cls === 'platform') return platformLabel(company);
  // An undisclosed figure has no text anywhere on the map: the empty circle
  // says it, and the legend names it.
  if (company[size] == null) return '';
  const value = money(company[size]);
  if (size === 'raised') return value + (verbose ? ' raised' : '');
  if (!verbose) return value;
  // An acquired company's figure says what it is: the deal price, or the
  // last private valuation from before the deal.
  if (isDealPrice(company)) return value + ' deal';
  return value + (company.cls === 'acquired' ? ' before acquisition' : '');
}
// Only a caveat earns a word beside a figure: an estimate or a rumour says so;
// a reported or manual figure is shown plain (its profile still says which).
export const isCaveat = level => level === 'estimated' || level === 'rumored';

// A rubric reads "0 = …; 25 = …; 100 = …". Split it into its anchored steps,
// each with a capitalised description; a rubric without anchors returns [].
export function rubricSteps(rubric) {
  return [...String(rubric ?? '').matchAll(/(\d+)\s*=\s*(.+?)(?=;\s*\d+\s*=|$)/gs)]
    .map(([, score, text]) => ({ score: Number(score), text: text.trim().replace(/^./, first => first.toUpperCase()) }));
}

export function tooltipLines(company, size = 'valuation') {
  const category = CATEGORIES[company.cat]?.name ?? '';
  if (company.cls === 'platform') return [category, valueLabel(company, size)];
  const level = size === 'valuation' && company.valuation != null ? valueConfidence(company)
    : size === 'raised' && company.raised != null ? raisedConfidence(company) : null;
  const figure = valueLabel(company, size, { verbose: true });
  return [category + ' · ' + OWNERSHIP[company.cls], ...(figure ? [figure + (isCaveat(level) ? ' · ' + CONFIDENCE[level] : '')] : [])];
}

// Bubble geometry. Width grows with the fourth root of the figure above a
// floor, so area grows roughly with its square root: each tenfold step makes a
// bubble about two and a half to three times larger in area (more at the top).
// Leaders read clearly larger than mid-sized companies, unlike a log scale,
// without the giants a linear scale would draw. The scale is fixed for the
// whole dataset (a filter never rescales it). Figures at or under SIZE_FLOOR
// draw at MIN_RADIUS, never smaller than a hollow "undisclosed" mark; the
// legend says so.
export const MAX_RADIUS = 22;      // the dataset's largest figure, on a 1,160px chart
export const MIN_RADIUS = 5;
export const UNDISCLOSED_RADIUS = 4;
export const SIZE_FLOOR = 1e7;     // $10M
export const SIZE_POWER = .25;     // 1 would be linear width; lower compresses the range
// Where a figure sits between the floor (0) and the dataset's largest (1).
export function sizeStep(value, maximum) {
  const top = maximum ** SIZE_POWER, bottom = SIZE_FLOOR ** SIZE_POWER;
  if (!(top > bottom)) return 1;
  return Math.min(1, Math.max(0, (Math.max(value, SIZE_FLOOR) ** SIZE_POWER - bottom) / (top - bottom)));
}
export function bubbleRadius(company, size, maximum, maxRadius = MAX_RADIUS) {
  const scale = maxRadius / MAX_RADIUS;
  // Platform squares are a fixed size that grows with the chart: easy to spot
  // on a desktop map, and no bigger than today's on a phone, where room is short.
  if (company.cls === 'platform') return 8.5 * scale;
  if (company[size] == null || company[size] <= 0 || maximum <= 0) return UNDISCLOSED_RADIUS;
  // Narrow charts shrink the range faster than the chart itself (to about a
  // third on a phone, where the largest mark is about 11px), so phones keep
  // room for labels; wide charts stop at MAX_RADIUS.
  return MIN_RADIUS + (MAX_RADIUS - MIN_RADIUS) * Math.min(1, scale) ** 1.8 * sizeStep(company[size], maximum);
}

// An acquired company keeps its circle, sized by its figure, inside a thin
// ring. The layout treats the ring as part of the mark.
export const RING_GAP = 3;
export const markRadius = (company, size, maximum, maxRadius = MAX_RADIUS) =>
  bubbleRadius(company, size, maximum, maxRadius) + (company.cls === 'acquired' ? RING_GAP + 1 : 0);

// The legend's reference sizes: one per tenfold step, from the floor up to
// the dataset's largest figure.
// Companies with identical scores land on the same spot, where the smaller
// mark would vanish under the larger. Tied marks are spread evenly around the
// shared point, just far enough apart to tell apart. Scores never change to
// fix the layout; this is the only adjustment, and it is a few pixels.
export function separateTies(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    const key = `${Math.round(node.x)}|${Math.round(node.y)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const cx = group[0].x, cy = group[0].y;
    // Two marks d places apart on a circle of radius ρ sit 2ρ·sin(πd/k) apart;
    // that must clear both marks (rings included), so a small mark tied with
    // a big one sits just beside it rather than a big bubble's width away.
    let spread = 0;
    group.forEach((a, i) => group.forEach((b, j) => {
      if (j > i) spread = Math.max(spread, (a.r + b.r + 2) / (2 * Math.sin(Math.PI * (j - i) / group.length)));
    }));
    const at = (node, i, turn) => {
      const angle = Math.PI + turn + 2 * Math.PI * i / group.length;
      return { x: +(cx + spread * Math.cos(angle)).toFixed(2), y: +(cy + spread * Math.sin(angle)).toFixed(2) };
    };
    // A tie right next to another company's mark would set its marks on top
    // of that one. Only then is the circle turned, to the turn that clears
    // the neighbours most; every other tie keeps the usual turn.
    const others = nodes.filter(node => !group.includes(node));
    const clearance = turn => Math.min(Infinity, ...group.flatMap((node, i) => {
      const p = at(node, i, turn);
      return others.map(o => Math.hypot(o.x - p.x, o.y - p.y) - o.r - node.r);
    }));
    let best = 0, room = clearance(0);
    for (let k = 1; k < 16 && clearance(0) < 3; k++) {
      const turn = k * Math.PI / 8, gap = clearance(turn);
      if (gap > room + 1) { best = turn; room = gap; }
    }
    group.forEach((node, i) => Object.assign(node, at(node, i, best)));
  }
  return nodes;
}

export function legendReferences(maximum) {
  if (!(maximum > 0)) return [];
  const refs = [];
  for (let value = SIZE_FLOOR; value <= maximum * 1.0001; value *= 10) refs.push(value);
  return refs.length ? refs : [maximum];
}

// Headline numbers for the hero. Rounds are each company's latest round only,
// so the sum is a floor on capital raised, never a double count. For an
// acquired company the latest event is the acquisition, not a funding round,
// and a platform's "round" belongs to its parent — so only independents count.
export function heroStats(companies, asOf) {
  const end = new Date(asOf + 'T00:00:00');
  const year = end.getFullYear();
  const funded = companies.filter(c => c.cls === 'independent' && c.lastDate);
  const thisYear = funded.filter(c => new Date(c.lastDate + 'T00:00:00').getFullYear() === year);
  const recent = funded.filter(c => { const days = (end - new Date(c.lastDate + 'T00:00:00')) / 864e5; return days >= 0 && days <= 90; });
  return {
    tracked: companies.length,
    year,
    raisedThisYear: thisYear.reduce((sum, c) => sum + (c.lastAmount || 0), 0),
    roundsThisYear: thisYear.filter(c => c.lastAmount).length,
    recentRounds: recent.length,
    platforms: companies.filter(c => c.cls === 'platform').length,
  };
}

// Bubbles always show a figure; an old link asking for another size falls back to the default.
export const SIZES = ['valuation', 'raised'];
// What the bubbles show before a reader picks: valuation unless the market says
// otherwise (early-stage maps, where few valuations are public, use funding).
export const DEFAULTS = { size: 'valuation' };
export function configureDefaults({ size } = {}) {
  DEFAULTS.size = SIZES.includes(size) ? size : 'valuation';
  return DEFAULTS;
}
export const sortKeys = () => [...AXES.all, 'valuation', 'raised', 'name'];
// The map is the default view on every screen; the list is one tap away.
export function readState(search) {
  const params = new URLSearchParams(search);
  const valid = (key, choices, fallback) => choices.includes(params.get(key)) ? params.get(key) : fallback;
  return {
    category: valid('cat', Object.keys(CATEGORIES), 'all'),
    ownership: valid('owner', ['all', ...Object.keys(OWNERSHIP)], 'all'),
    query: params.get('q') || '',
    view: valid('view', ['map', 'table'], 'map'),
    axis: valid('axis', AXES.y, AXES.y[0]),
    size: valid('size', SIZES, DEFAULTS.size),
    sort: valid('sort', sortKeys(), AXES.x),
    selected: params.get('company') || null,
  };
}
export function stateQuery(state) {
  const params = new URLSearchParams();
  // Explicitly serialize the view so a link behaves the same on every screen size.
  params.set('view', state.view);
  if (state.category !== 'all') params.set('cat', state.category);
  if (state.ownership !== 'all') params.set('owner', state.ownership);
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.axis !== AXES.y[0]) params.set('axis', state.axis);
  if (state.size !== DEFAULTS.size) params.set('size', state.size);
  if (state.sort !== AXES.x) params.set('sort', state.sort);
  if (state.selected) params.set('company', state.selected);
  return params.toString();
}
export function filterCompanies(companies, state, category = state.category) {
  const terms = state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return companies.filter(company => {
    const text = [company.name, company.shortName, company.company, company.brand, company.desc, ...(company.aliases || []), CATEGORIES[company.cat]?.name].join(' ').toLowerCase();
    return (category === 'all' || company.cat === category)
      && (state.ownership === 'all' || state.ownership === company.cls)
      && terms.every(term => text.includes(term));
  });
}
export function sortCompanies(companies, sort) {
  // A platform has no financial figure of its own, so it sorts after every
  // stated or undisclosed one rather than borrowing its parent's.
  const financial = sort === 'valuation' || sort === 'raised';
  const rank = c => financial && c.cls === 'platform' ? -2 : c[sort] == null ? -1 : 0;
  return [...companies].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    return rank(b) - rank(a) || (rank(a) === 0 ? b[sort] - a[sort] : 0) || a.name.localeCompare(b.name);
  });
}
// Only `news` feeds the news section. Verification visits live in `checks` and never appear here.
export function researchArticles(companies, limit = 6) {
  const grouped = new Map();
  for (const company of companies) for (const article of company.news || []) {
    let key;
    try { const url = new URL(article.u); url.hash = ''; for (const k of [...url.searchParams.keys()]) if (k.startsWith('utm_')) url.searchParams.delete(k); key = url.href.replace(/\/$/, ''); }
    catch { continue; }
    if (!grouped.has(key)) grouped.set(key, { ...article, companies: [] });
    const item = grouped.get(key);
    if (!item.companies.some(c => c.id === company.id)) item.companies.push({ id: company.id, name: company.name, shortName: company.shortName });
  }
  const sorted = [...grouped.values()].sort((a, b) => (b.d || '').localeCompare(a.d || '') || a.t.localeCompare(b.t));
  const covered = new Set();
  const varied = sorted.filter(article => {
    if (article.companies.every(c => covered.has(c.id))) return false;
    article.companies.forEach(c => covered.add(c.id));
    return true;
  });
  return varied.slice(0, limit);
}
