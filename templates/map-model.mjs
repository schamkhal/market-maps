// Pure, DOM-free helpers shared by the map (its shared script), the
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
export const CONFIDENCE = { reported: 'Reported', minimum: 'At least', estimated: 'Estimate', rumored: 'Rumored', manual: 'Entered manually', undisclosed: 'Unknown' };
// What each confidence level means, in one sentence, for the "Why this figure?" note.
export const CONFIDENCE_MEANING = {
  reported: 'Stated in the cited reporting or company announcement.',
  minimum: 'A lower bound: the cited source shows at least this much, and the full figure is higher or not itemised.',
  estimated: 'An estimate published by the cited source, not a disclosed price.',
  rumored: 'Reported as under discussion; not confirmed by the company.',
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
// The 12-month total in the hero has its own precision, set by the owner: whole
// millions under $1B ($386M), two decimals from $1B to $10B ($2.37B), one above ($12.4B).
export function totalMoney(value) {
  if (value == null) return money(value);
  const digits = value >= 10e9 ? 1 : value >= 1e9 ? 2 : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(value);
}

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
// A lower bound reads as one wherever the figure appears: "$50M+". The
// formatter is told it is a lower bound, so it can round down rather than up.
export function figure(company, size = 'valuation', format = money) {
  const value = company[size];
  if (value == null) return money(value);
  const level = size === 'raised' ? raisedConfidence(company) : valueConfidence(company);
  const minimum = level === 'minimum';
  return format(value, minimum) + (minimum ? '+' : '');
}
// Cuts a figure down to the label's precision: whole thousands or millions
// below $1B, tenths of a billion from $1B. (The small epsilon keeps 2.3e9 / 1e8,
// which is 22.999…, from dropping to 22.)
function floorToLabel(value) {
  const step = value >= 1e9 ? 1e8 : value >= 1e6 ? 1e6 : value >= 1e3 ? 1e3 : 1;
  return Math.floor(value / step + 1e-9) * step;
}
// The figure under a name on the map has its own precision, set by the owner:
// whole numbers below $1B ($5M, $286M, $500K), one decimal from $1B ($1.3B,
// $10B: a trailing .0 is dropped). Tooltips, the list and profiles keep money().
// A lower bound (`floor`) never rounds up: $2.5M+ reads "$2M+", $1.45B+ "$1.4B+".
export function labelMoney(value, floor = false) {
  if (value == null) return money(value);
  const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 0 });
  // A figure that rounds up to $1,000M reads as $1B.
  const shown = floor ? floorToLabel(value) : value < 1e9 && Math.round(value / 1e6) >= 1000 ? 1e9 : value;
  return shown < 1e9 ? whole.format(shown)
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(shown);
}
// Map labels show the plain figure. A rumored figure says so in its tooltip,
// list row and profile; a figure entered manually says so on its profile only.
// A lower bound carries its "+" everywhere and no word. (Owner, December 15, 2026:
// no "Reported", "At least" or "Estimate" labels.)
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
  const value = figure(company, size, verbose ? value => money(value) : labelMoney);
  if (size === 'raised') return value + (verbose ? ' raised' : '');
  if (!verbose) return value;
  // An acquired company's figure says what it is: the deal price, or the
  // last private valuation from before the deal.
  if (isDealPrice(company)) return value + ' deal';
  return value + (company.cls === 'acquired' ? ' before acquisition' : '');
}
// Only a rumour earns a word beside a figure; every other figure is shown plain
// (a manual one is labelled on its profile).
export const isCaveat = level => level === 'rumored';

// A rubric reads "0 = …; 25 = …; 100 = …". Split it into its anchored steps,
// each with a capitalised description; a rubric without anchors returns [].
export function rubricSteps(rubric) {
  return [...String(rubric ?? '').matchAll(/(\d+)\s*=\s*(.+?)(?=;\s*\d+\s*=|$)/gs)]
    .map(([, score, text]) => ({ score: Number(score), text: text.trim().replace(/^./, first => first.toUpperCase()) }));
}

// The figure in a mark's accessible name: the map's label stays plain, but a
// screen reader hears what the tooltip shows, "Rumored" included.
export function spokenFigure(company, size = 'valuation') {
  const figure = valueLabel(company, size, { verbose: true });
  if (!figure) return null;
  if (company.cls === 'platform') return figure;
  const level = size === 'valuation' ? valueConfidence(company) : raisedConfidence(company);
  return figure + (isCaveat(level) ? `, ${CONFIDENCE[level].toLowerCase()}` : '');
}
export function tooltipLines(company, size = 'valuation') {
  const category = CATEGORIES[company.cat]?.name ?? '';
  if (company.cls === 'platform') return [category, valueLabel(company, size)];
  const level = size === 'valuation' && company.valuation != null ? valueConfidence(company)
    : size === 'raised' && company.raised != null ? raisedConfidence(company) : null;
  const figure = valueLabel(company, size, { verbose: true });
  return [category + ' · ' + OWNERSHIP[company.cls], ...(figure ? [figure + (isCaveat(level) ? ' · ' + CONFIDENCE[level] : '')] : [])];
}

// Bubble geometry. Width grows with the fourth root of the figure, rising
// linearly in that root from MIN_RADIUS at the floor to MAX_RADIUS at the
// dataset's largest figure. How much area a tenfold step adds therefore
// depends on that largest figure: about 2.5–3 times when it is near $10B,
// and up to 9–13 times on a funding view whose largest figure is a few
// hundred million.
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
// shared point, just far enough apart to tell apart; two tied marks sit one
// above the other, the first by id on top, except on the plot's top or bottom
// edge (0 or 100 on the vertical axis), where they sit side by side, the first
// by id on the left, so both stay on the edge (the owner's rule). A pair in a
// corner stays upright. Three or more tied on an edge go round a half circle
// that opens into the plot, a quarter circle in a corner, so none is drawn
// outside it (see `arcOf`). Marks carry their scores as `xScore` and `yScore`;
// without them a pair stays upright and a larger tie goes round a full
// circle. Scores never change to fix the layout; this is the only
// adjustment, and it is a few pixels (a
// little more where two ties sit one score step apart, see below).
export function separateTies(nodes, { shareCircles = false } = {}) {
  const home = nodes.map(({ x, y }) => ({ x, y }));
  spreadTies(nodes, { shareCircles });
  if (shareCircles) return nodes;
  // A small mark tied with bigger ones can end up sealed in by its neighbours
  // on every side, where no leader line gets out and its name would be left
  // off (Machenta on Robot Foundation Models, December 2026). Only then is its
  // circle turned, by the smallest turn that leaves fewer marks sealed in.
  let sealed = nodes.filter(node => sealedIn(node, nodes));
  for (const { id } of sealed) {
    if (!sealed.some(node => node.id === id)) continue;
    let best = { sealed, spots: nodes.map(({ x, y }) => ({ x, y })) };
    for (const k of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8]) {
      nodes.forEach((node, i) => Object.assign(node, home[i]));
      spreadTies(nodes, { shareCircles, turned: { id, by: k * Math.PI / 8 } });
      const now = nodes.filter(node => sealedIn(node, nodes));
      if (now.length < best.sealed.length) best = { sealed: now, spots: nodes.map(({ x, y }) => ({ x, y })) };
      if (!now.length) break;
    }
    nodes.forEach((node, i) => Object.assign(node, best.spots[i]));
    if (best.sealed.length < sealed.length) { sealed = best.sealed; break; }
  }
  return nodes;
}
// Whether no straight line out of a mark, in any direction, clears the marks
// around it. (A mark inside a bigger bubble may cross that one, as its leader
// may: see `insideBubble` in label-layout.mjs.)
const WAY_OUT = 70, CLEAR = 2;
function sealedIn(node, nodes) {
  const near = nodes.filter(other => other !== node && Math.hypot(other.x - node.x, other.y - node.y) >= other.r
    && Math.hypot(other.x - node.x, other.y - node.y) < WAY_OUT + other.r + CLEAR);
  if (near.length < 3) return false;
  for (let i = 0; i < 120; i++) {
    const ux = Math.cos(i * Math.PI / 60), uy = Math.sin(i * Math.PI / 60);
    if (near.every(other => {
      const dx = other.x - node.x, dy = other.y - node.y, along = Math.min(WAY_OUT, Math.max(0, dx * ux + dy * uy));
      return Math.hypot(dx - along * ux, dy - along * uy) >= other.r + CLEAR;
    })) return false;
  }
  return true;
}
function spreadTies(nodes, { shareCircles, turned = null }) {
  const groups = new Map();
  for (const node of nodes) {
    const key = `${Math.round(node.x)}|${Math.round(node.y)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  }
  // On a phone-width chart, tied marks keep a wider gap, wide enough for
  // another mark's leader line to pass between them.
  const room = shareCircles ? 8 : 2;
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const onEdge = score => score === 0 || score === 100;
  const sideBySide = group => group.every(node => onEdge(node.yScore)) && !group.every(node => onEdge(node.xScore));
  const ties = [...groups.values()].filter(group => group.length > 1).map(group => group.sort(byId));
  // Two marks d places apart on a circle of radius ρ, a step of θ between
  // neighbours (2π/k round a full circle), sit 2ρ·sin(θd/2) apart; that must
  // clear both marks (rings included), so a small mark tied with a big one
  // sits just beside it rather than a big bubble's width away.
  const spreadOf = (group, step = 2 * Math.PI / group.length) => {
    let spread = 0;
    group.forEach((a, i) => group.forEach((b, j) => {
      if (j > i) spread = Math.max(spread, (a.r + b.r + room) / (2 * Math.sin(step * (j - i) / 2)));
    }));
    return spread;
  };
  // Three or more tied on the plot's edge (0 or 100 on either axis) would go
  // round a full circle, and the circle's outer half would sit outside the
  // plot, over the axis numbers (Drylab, Orbital Industries and Owkin on AI
  // Scientists' range view, December 2026). They go round the half circle that
  // opens into the plot instead, a quarter circle in a corner: the first and
  // last sit on the edge, half in and half out like any single mark scored 0
  // or 100, and the rest inside. The first by id takes the higher end, or the
  // left end when both are level, as a pair puts its first on top or on the
  // left. Returns [first angle, sweep] (y grows downward, so -π/2 is up), or
  // null off the edges.
  const arcOf = group => {
    const { xScore: x, yScore: y } = group[0];
    if (!group.every(node => node.xScore === x && node.yScore === y)) return null;
    const side = x === 0 ? 'left' : x === 100 ? 'right' : '', end = y === 0 ? 'bottom' : y === 100 ? 'top' : '';
    const half = Math.PI, quarter = Math.PI / 2;
    return {
      left: [-quarter, half], right: [-quarter, -half], bottom: [-half, half], top: [half, -half],
      'left bottom': [-quarter, quarter], 'left top': [0, quarter], 'right bottom': [-quarter, -quarter], 'right top': [half, -quarter],
    }[[side, end].filter(Boolean).join(' ')] ?? null;
  };
  // On a phone-width chart (`shareCircles`), two ties one score step apart can
  // sit so close that their circles cross, and one tie's marks would land
  // inside the other's, where no label can reach them. They share one circle
  // instead, each mark keeping its side of the shared centre. Wide charts have
  // room to step the marks apart (below) and keep each tie's own circle.
  const clusters = ties.map(group => [group]);
  for (let joined = shareCircles; joined;) {
    joined = false;
    for (let i = 0; i < clusters.length && !joined; i++) for (let j = i + 1; j < clusters.length && !joined; j++) {
      if (clusters[i].some(a => clusters[j].some(b => Math.hypot(a[0].x - b[0].x, a[0].y - b[0].y) < spreadOf(a) + spreadOf(b)))) {
        clusters[i].push(...clusters.splice(j, 1)[0]);
        joined = true;
      }
    }
  }
  for (const cluster of clusters) {
    let group = cluster.flat(), cx = group[0].x, cy = group[0].y;
    if (cluster.length > 1) {
      cx = group.reduce((sum, node) => sum + node.x, 0) / group.length;
      cy = group.reduce((sum, node) => sum + node.y, 0) / group.length;
      const angle = node => Math.atan2(node.y - cy, node.x - cx);
      group = [...group].sort((a, b) => angle(a) - angle(b) || byId(a, b));
    }
    const arc = cluster.length === 1 && group.length > 2 ? arcOf(group) : null;
    const spread = arc ? spreadOf(group, Math.abs(arc[1]) / (group.length - 1)) : spreadOf(group), home = group.map(node => ({ x: node.x, y: node.y }));
    // A pair starts upright (the first mark straight above the point), or side
    // by side on the top or bottom edge; larger ties start from the left and go
    // round, or along their arc on an edge.
    const start = group.length === 2 && cluster.length === 1 && !sideBySide(group) ? -Math.PI / 2 : Math.PI;
    const at = (node, i, turn) => {
      const angle = arc ? arc[0] + arc[1] * i / (group.length - 1) : start + turn + 2 * Math.PI * i / group.length;
      return { x: +(cx + spread * Math.cos(angle)).toFixed(2), y: +(cy + spread * Math.sin(angle)).toFixed(2) };
    };
    let best = 0;
    if (cluster.length > 1) {
      // A shared circle is turned so its marks stay as near their own scores as they can.
      const drift = turn => group.reduce((sum, node, i) => { const p = at(node, i, turn); return sum + (p.x - home[i].x) ** 2 + (p.y - home[i].y) ** 2; }, 0);
      let least = drift(0);
      for (let k = 1; k < 64; k++) { const turn = k * Math.PI / 32, value = drift(turn); if (value < least - 1e-6) { best = turn; least = value; } }
    } else if (group.length > 2 && !arc) {
      // A tie right next to another company's mark would set its marks on top
      // of that one. Only then is the circle turned, to the turn that clears
      // the neighbours most; every other tie keeps the usual turn. (A pair
      // stays upright, and an arc on the edge keeps its place; the step below
      // clears any neighbour.)
      const others = nodes.filter(node => !group.includes(node));
      const clearance = turn => Math.min(Infinity, ...group.flatMap((node, i) => {
        const p = at(node, i, turn);
        return others.map(o => Math.hypot(o.x - p.x, o.y - p.y) - o.r - node.r);
      }));
      let room = clearance(0);
      for (let k = 1; k < 16 && clearance(0) < 3; k++) {
        const turn = k * Math.PI / 8, gap = clearance(turn);
        if (gap > room + 1) { best = turn; room = gap; }
      }
      if (turned && group.some(node => node.id === turned.id)) best += turned.by;
    }
    group.forEach((node, i) => Object.assign(node, at(node, i, best)));
  }
  // Turning cannot always clear: two ties one score step apart, or a tie
  // between big neighbours, can still leave marks on top of one another, and a
  // mark buried in others has nowhere to put its label. Then the tied marks,
  // already drawn off their exact spot, step apart a little further until
  // each clears every mark it touches. Untied marks never move.
  const tied = new Set(ties.flat());
  // Marks of two different ties keep a gap wide enough for a leader line to
  // pass between them, as on phones: a pair stands upright, so a tie one score
  // step above or below another can otherwise close the way out of both.
  const tieOf = new Map(ties.flatMap((group, i) => group.map(node => [node, i])));
  const gapBetween = (a, b) => tieOf.has(a) && tieOf.has(b) && tieOf.get(a) !== tieOf.get(b) ? Math.max(room, 8) : room;
  const overlap = (a, b) => a.r + b.r + gapBetween(a, b) - Math.hypot(a.x - b.x, a.y - b.y);
  const clash = () => nodes.some((a, i) => tied.has(a) && nodes.some((b, j) => j !== i && overlap(a, b) > .05));
  for (let step = 0; step < 120 && clash(); step++) {
    nodes.forEach((a, i) => nodes.forEach((b, j) => {
      if (j <= i || !(tied.has(a) || tied.has(b))) return;
      const gap = overlap(a, b);
      if (gap <= .05) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      // Marks at the very same spot part upright, the lower id on top.
      const ux = d > .01 ? (a.x - b.x) / d : 0, uy = d > .01 ? (a.y - b.y) / d : (a.id < b.id ? -1 : 1);
      // Half of the overlap per step keeps the crowd from overshooting.
      const shareA = tied.has(a) ? (tied.has(b) ? .25 : .5) : 0, shareB = tied.has(b) ? (tied.has(a) ? .25 : .5) : 0;
      a.x += ux * gap * shareA; a.y += uy * gap * shareA;
      b.x -= ux * gap * shareB; b.y -= uy * gap * shareB;
    }));
  }
  for (const node of tied) { node.x = +node.x.toFixed(2); node.y = +node.y.toFixed(2); }
  return nodes;
}

export function legendReferences(maximum) {
  if (!(maximum > 0)) return [];
  const refs = [];
  for (let value = SIZE_FLOOR; value <= maximum * 1.0001; value *= 10) refs.push(value);
  return refs.length ? refs : [maximum];
}
// The small print under "Bubble size". The step note needs two circles to
// describe: a map whose largest figure is under $100M shows only one.
export const legendCaption = refs => (refs.length >= 2 ? 'Each step is 10× · ' : '') + `${money(SIZE_FLOOR)} or less drawn at minimum size`;

// Headline counts for the hero. Money raised in the last 12 months and the
// rounds of the last 90 days are worked out at build time from every recorded
// round, earlier ones included (scripts/lib/funding.mjs), and arrive in `site`.
export function heroStats(companies, site = {}) {
  return {
    tracked: companies.length,
    recentRounds: site.recentRounds ?? 0,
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
    reverse: params.get('order') === 'reverse',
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
  if (state.reverse) params.set('order', 'reverse');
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
// Each column has its natural order (scores and money high to low, names A–Z);
// `reverse` turns it round. Companies with no figure stay at the end either way.
export function sortCompanies(companies, sort, reverse = false) {
  // A platform has no financial figure of its own, so it sorts after every
  // stated or undisclosed one rather than borrowing its parent's.
  const financial = sort === 'valuation' || sort === 'raised';
  const rank = c => financial && c.cls === 'platform' ? -2 : c[sort] == null ? -1 : 0;
  const flip = reverse ? -1 : 1;
  return [...companies].sort((a, b) => {
    if (sort === 'name') return flip * a.name.localeCompare(b.name);
    return rank(b) - rank(a) || (rank(a) === 0 ? flip * (b[sort] - a[sort]) : 0) || a.name.localeCompare(b.name);
  });
}
// The words for a sort order, as the "Sort by" menu shows them.
export const sortLabel = (key, reverse = false) => key === 'name' ? (reverse ? 'Company: Z–A' : 'Company: A–Z')
  : `${key === 'valuation' ? 'Valuation' : key === 'raised' ? 'Total funding' : AXIS_NAMES[key]}: ${reverse ? 'low to high' : 'high to low'}`;
// Only `news` feeds the news section. Verification visits live in `checks` and never appear here.
export function researchArticles(companies, limit = 6) {
  return researchFeed(companies, { limit }).top;
}
// The news section opens on `limit` articles, newest first, each naming a company
// the newer ones did not. It can expand to every other article dated within `days`
// before the map's snapshot date (`asOf`).
export function researchFeed(companies, { limit = 6, asOf = null, days = 28 } = {}) {
  const sorted = groupedArticles(companies);
  const covered = new Set();
  const top = sorted.filter(article => {
    if (article.companies.every(c => covered.has(c.id))) return false;
    article.companies.forEach(c => covered.add(c.id));
    return true;
  }).slice(0, limit);
  let since = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf || '')) {
    const start = new Date(asOf + 'T00:00:00Z');
    start.setUTCDate(start.getUTCDate() - days);
    since = start.toISOString().slice(0, 10);
  }
  const more = since ? sorted.filter(article => !top.includes(article) && (article.d || '') >= since) : [];
  // Expanded, the opening articles and the rest of the four weeks read newest first together.
  const expanded = sorted.filter(article => top.includes(article) || more.includes(article));
  return { top, more, expanded, since };
}
// Articles merged by URL across companies, newest first.
function groupedArticles(companies) {
  const grouped = new Map();
  for (const company of companies) for (const article of company.news || []) {
    let key;
    try { const url = new URL(article.u); url.hash = ''; for (const k of [...url.searchParams.keys()]) if (k.startsWith('utm_')) url.searchParams.delete(k); key = url.href.replace(/\/$/, ''); }
    catch { continue; }
    if (!grouped.has(key)) grouped.set(key, { ...article, companies: [] });
    const item = grouped.get(key);
    if (!item.companies.some(c => c.id === company.id)) item.companies.push({ id: company.id, name: company.name, shortName: company.shortName });
  }
  return [...grouped.values()].sort((a, b) => (b.d || '').localeCompare(a.d || '') || a.t.localeCompare(b.t));
}
