import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { configureCategories, markRadius, labelFor, valueLabel, MAX_RADIUS, separateTies } from './map-model.mjs';
import { placeLabels, chartFrame, quadrantLabels, leaderEnd, leaderShown, geometry, pinFor, pinBox, labelSize, labelInk, pinProblems, pinnedLabels, DESIGN_WIDTH, DESIGN_MIN, OFF_MAP } from './label-layout.mjs';
import { measureText } from '../scripts/lib/text-widths.mjs';

const { overlapArea, segmentsCross, segmentHitsBox, gapTo, insideBubble, hidesOwn } = geometry;
// Every published map keeps the same promises, so each data file is checked.
const MARKETS = new URL('../data/markets/', import.meta.url);
const markets = fs.readdirSync(MARKETS).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(new URL(f, MARKETS), 'utf8')));

// Character-width stand-ins for the page's fonts (DM Sans 600 12.5px, DM Mono 11px / 10.5px).
const measure = (text, cls) => text.length * (cls === 'map-label' ? 7.2 : cls === 'quadrant-label' ? 7.2 : 6.6);
// The owner's hand-placed labels are checked as npm run validate checks them,
// with text widths estimated from the fonts (measureText): the rough widths
// above run a little wide and would break positions that hold on the page.
const roughMeasure = measure;
const rowsOf = doc => doc.companies.map(c => ({
  id: c.id, name: c.name, shortName: c.shortName, company: c.company, brand: c.brand, cls: c.class,
  valuation: c.lastRound.postMoneyUsd, raised: c.metrics?.totalRaisedUsd ?? null,
  conf: c.lastRound.confidence, valConf: c.lastRound.postMoneyConfidence ?? c.lastRound.confidence,
  raisedConf: c.metrics?.totalRaisedConfidence ?? null,
  scores: Object.fromEntries(Object.entries(c.axes).map(([k, v]) => [k, v.score])),
}));
const verticalAxes = doc => [doc.market.axes.y.key, doc.market.axes.yAlt?.key].filter(Boolean);

function layout(doc, width, axis, size, pins = null, measure = roughMeasure) {
  configureCategories(doc.market.categories, doc.market.allDescription);
  const rows = rowsOf(doc), xKey = doc.market.axes.x.key;
  const frame = chartFrame(width, MAX_RADIUS, doc.companies.length);   // as the page does: the whole map's count
  const { W, H, m, compact, maxRadius } = frame;
  const max = Math.max(0, ...rows.filter(c => c.cls !== 'platform').map(c => c[size] || 0)) || 1;
  const nodes = rows.map(c => ({
    id: c.id, name: labelFor(c), value: valueLabel(c, size),
    x: m.l + c.scores[xKey] / 100 * (W - m.l - m.r),
    y: H - m.b - c.scores[axis] / 100 * (H - m.t - m.b), xScore: c.scores[xKey], yScore: c.scores[axis],
    r: markRadius(c, size, max, maxRadius),
  }));
  separateTies(nodes, { shareCircles: compact });   // as the page does: tied marks are drawn side by side
  const fixed = quadrantLabels({ names: doc.market.quadrants?.[axis], W, H, m, compact, measure }).map(q => q.box);
  const { pinned } = pinnedLabels({ nodes, pins, W, H, m, measure, fixed });
  return { frame, nodes, fixed, pinned, result: placeLabels({ nodes, W, H, m, compact, measure, fixed, pinned }) };
}
// What the page draws in a frame this wide: from DESIGN_MIN up, the design
// layout with the owner's labels placed by hand, scaled; below it, a layout
// of the frame's own width, every label placed automatically.
const siteLayout = (doc, width, axis, size) => width >= DESIGN_MIN
  ? layout(doc, DESIGN_WIDTH, axis, size, doc.market.labelPins?.[axis]?.[size] ?? null, doc.market.labelPins?.[axis]?.[size] ? measureText : roughMeasure)
  : layout(doc, width, axis, size);

function invariants({ frame, nodes, fixed, result }) {
  const { compact } = frame;
  const placed = nodes.filter(n => result.labels.get(n.id)).map(n => ({ node: n, box: result.labels.get(n.id).box }));
  const problems = [];
  const leader = ({ node, box }) => {
    const end = leaderEnd(node, box);
    return { end, long: Math.hypot(end.x - node.x, end.y - node.y) > node.r + 9 };
  };
  for (const a of placed) {
    const { end, long } = leader(a);
    for (const f of fixed) if (overlapArea(a.box, f) > 12) problems.push(`${a.node.id} overlaps a quadrant name`);
    // Its own mark may be grazed but never hidden, except by the spot on a big bubble.
    if (!a.box.onMark && hidesOwn(a.box, a.node)) problems.push(`${a.node.id}'s label hides its own mark`);
    for (const o of nodes) {
      if (o === a.node) continue;
      if (overlapArea(a.box, { x: o.x - o.r, y: o.y - o.r, w: 2 * o.r, h: 2 * o.r }) > 4) problems.push(`${a.node.id}'s label covers ${o.id}'s mark`);
      const mark = { x: o.x - o.r - 3, y: o.y - o.r - 3, w: 2 * o.r + 6, h: 2 * o.r + 6 };
      // A leader starting inside a bigger bubble has to leave it; it may cross no other.
      if (long && !insideBubble(a.node, o) && segmentHitsBox(a.node, end, mark)) problems.push(`${a.node.id}'s leader runs through ${o.id}'s mark`);
    }
    if (Math.hypot(end.x - a.node.x, end.y - a.node.y) > a.node.r + (compact ? 84 : 200)) problems.push(`${a.node.id}'s label is too far from its mark`);
    for (const b of placed) {
      if (b === a) continue;
      if (a.node.id < b.node.id && overlapArea(a.box, b.box) > 12) problems.push(`${a.node.id} and ${b.node.id} overlap`);
      if (long && segmentHitsBox(a.node, end, b.box)) problems.push(`${a.node.id}'s leader runs through ${b.node.id}'s label`);
      if (compact && a.node.id < b.node.id) {
        const other = leader(b);
        if (long && other.long && segmentsCross(a.node, end, b.node, other.end)) problems.push(`${a.node.id} and ${b.node.id} leaders cross`);
      }
    }
    // On phones a label with no leader must sit nearest its own mark; with a
    // leader, the line itself shows which mark it belongs to.
    if (compact && !leaderShown(a.node, a.box, compact)) {
      const own = gapTo(a.node, a.box);
      for (const o of nodes) if (o !== a.node && gapTo(o, a.box) < own - 2) problems.push(`${a.node.id}'s label sits nearer ${o.id}`);
    }
  }
  return problems;
}

for (const doc of markets) {
  const id = doc.market.id, count = doc.companies.length;
  for (const width of [1320, 1276, 1000, 900, 760, 700, 500, 400, 343, 333]) {
    for (const axis of verticalAxes(doc)) {
      for (const size of ['valuation', 'raised']) {
        test(`${id}: labels keep their promises at ${width}px · ${axis} · ${size}`, () => {
          const run = layout(doc, width, axis, size);
          assert.deepEqual(invariants(run), []);
          assert.equal(run.result.labels.size, count, 'every company is accounted for');
          assert.equal(run.result.hidden, [...run.result.labels.values()].filter(l => !l).length);
        });
      }
    }
  }

  test(`${id}: from 500px up, every company is named in every view`, () => {
    // Resizing the window or switching the bubble area must never drop a name.
    const missing = [];
    for (let width = 500; width <= 1400; width += 20) for (const axis of verticalAxes(doc)) for (const size of ['valuation', 'raised']) {
      if (width > DESIGN_MIN && width - 20 >= DESIGN_MIN) continue;   // the same design layout as the width before
      const { result } = siteLayout(doc, width, axis, size);
      for (const [company, label] of result.labels) if (!label) missing.push(`${width}px ${axis}/${size}: ${company}`);
    }
    assert.deepEqual(missing, []);
  });
  test(`${id}: on desktop every figure shows beside its name, around the labels placed by hand`, () => {
    // From a frame of DESIGN_MIN up, the page draws the design layout, scaled.
    // A label placed by hand shows what the owner chose, so only the others count.
    const missing = [];
    for (const axis of verticalAxes(doc)) for (const size of ['valuation', 'raised']) {
      const { nodes, pinned, result } = siteLayout(doc, DESIGN_WIDTH, axis, size);
      for (const node of nodes) if (node.value && !pinned.has(node.id) && !result.labels.get(node.id)?.full) missing.push(`${axis}/${size}: ${node.id}`);
    }
    assert.deepEqual(missing, []);
  });
  test(`${id}: on phones at most two names give way (three on the very narrowest charts, one in eight on the biggest maps), and only in the densest views`, () => {
    // 333px is the chart on a 375px-wide phone; 375px and 400px are wider phones.
    // Thirty marks on a 333px chart leave room for fewer names than twenty do.
    const narrowest = Math.max(3, Math.round(count / 8));
    for (const width of [333, 343, 375, 400]) for (const axis of verticalAxes(doc)) for (const size of ['valuation', 'raised']) {
      assert.ok(layout(doc, width, axis, size).result.hidden <= (width <= 343 ? narrowest : 2), `${width}px ${axis}/${size}`);
    }
  });
}

test('layout is deterministic', () => {
  const doc = markets[0];
  const a = layout(doc, 1000, doc.market.axes.y.key, 'valuation').result, b = layout(doc, 1000, doc.market.axes.y.key, 'valuation').result;
  assert.deepEqual([...a.labels], [...b.labels]);
});

// ── Labels placed by hand ─────────────────────────────────────────────────

test('a pin keeps its label beside its mark when the bubble grows or shrinks', () => {
  const node = { id: 'a', name: 'Acme', value: '$1B', x: 400, y: 300, r: 10 };
  const { w, h } = labelSize(node, 'stacked', measure), size = { w, h };
  const spots = {
    right: { x: 412, y: 290, ...size },                       // right, 2px out, centred 8px low
    above: { x: 380, y: 300 - 10 - 4 - size.h, ...size },     // above, centred-ish
    diagonal: { x: 300 - size.w, y: 320, ...size },           // below left
  };
  for (const [where, box] of Object.entries(spots)) {
    const pin = pinFor(node, box, 'stacked'), back = pinBox(node, pin, size);
    // Pins keep whole pixels, so the box comes back within half a pixel.
    assert.ok(Math.abs(back.x - box.x) <= .5 && Math.abs(back.y - box.y) <= .5 && back.w === box.w && back.h === box.h, `${where}: the pin gives back the box it was made from`);
    // The same pin on a bigger bubble: the label moves out by the growth on its anchored sides only.
    const grown = pinBox({ ...node, r: 16 }, pin, size), shift = 6;
    const dx = pin.x.startsWith('right') ? shift : pin.x.startsWith('left') ? -shift : 0;
    const dy = pin.y.startsWith('below') ? shift : pin.y.startsWith('above') ? -shift : 0;
    assert.deepEqual([grown.x - back.x, grown.y - back.y], [dx, dy], where);
  }
  assert.deepEqual(pinFor(node, spots.right, 'stacked'), { form: 'stacked', x: 'right 2', y: 'middle 8' });
});

// Pinned labels as pinProblems takes them: each box with its lines of text.
const pinsOf = (nodes, boxes, form = 'name') => new Map(Object.entries(boxes).map(([id, box]) => {
  const node = nodes.find(n => n.id === id);
  return [id, { box, ink: labelInk(box, labelSize(node, typeof form === 'string' ? form : form[id], measure)) }];
}));

test('a pin that covers a mark, runs into a pinned label, runs off the map or leads through a mark is refused', () => {
  const { W, H, m } = chartFrame(DESIGN_WIDTH, 22, 10);
  const a = { id: 'a', name: 'Alpha', value: '', x: 500, y: 250, r: 8 }, b = { id: 'b', name: 'Beta', value: '', x: 560, y: 250, r: 8 };
  const c = { id: 'c', name: 'Gamma', value: '', x: 700, y: 250, r: 30 };
  const nodes = [a, b, c], size = node => labelSize(node, 'name', measure);
  const check = boxes => pinProblems({ nodes, pins: pinsOf(nodes, boxes), W, H, m });
  // Beside its own mark, clear of the others: fine.
  assert.equal(check({ a: { x: 510, y: 230, ...size(a) } }).size, 0);
  // Over Beta's mark.
  assert.match(check({ a: { x: b.x - 10, y: 240, ...size(a) } }).get('a').join(), /covers Beta's mark/);
  // Two pinned labels whose text collides.
  assert.match(check({ a: { x: 510, y: 200, ...size(a) }, b: { x: 515, y: 205, ...size(b) } }).get('a').join(), /text runs into Beta's/);
  // Past the plot's edges, over the axes and into the margins: fine. Off the map's frame: refused.
  assert.equal(check({ a: { x: m.l - 60, y: 200, ...size(a) } }).size, 0);
  assert.equal(check({ a: { x: 510, y: H - m.b + 10, ...size(a) } }).size, 0);
  assert.match(check({ a: { x: -10, y: 200, ...size(a) } }).get('a').join(), /runs off the map/);
  assert.match(check({ a: { x: 510, y: H - 8, ...size(a) } }).get('a').join(), /runs off the map/);
  // Far right of Beta, so its leader runs through Beta's mark.
  assert.match(check({ a: { x: 600, y: 245, ...size(a) } }).get('a').join(), /leader crosses Beta's mark/);
  // Hiding its own small mark is refused; sitting on its own big bubble is allowed.
  assert.match(check({ a: { x: a.x - 10, y: a.y - 10, ...size(a) } }).get('a').join(), /covers its own mark/);
  assert.equal(check({ c: { x: c.x - size(c).w / 2, y: c.y - 10, ...size(c) } }).size, 0);
});

test('pinned labels may overlap where their boxes are empty, never where their text is', () => {
  const { W, H, m } = chartFrame(DESIGN_WIDTH, 22, 10);
  // A long name over a short figure leaves the box empty beside the figure.
  const a = { id: 'a', name: 'Alpha Payments Network', value: '$1M', x: 300, y: 250, r: 6 };
  const b = { id: 'b', name: 'Beta', value: '', x: 300, y: 320, r: 6 };
  const nodes = [a, b], form = { a: 'stacked', b: 'name' };
  const boxA = { x: 308, y: 232, ...labelSize(a, 'stacked', measure) };
  const valueEnd = boxA.x + 3 + measure(a.value, 'value-label');
  const check = boxB => pinProblems({ nodes, pins: pinsOf(nodes, { a: boxA, b: { ...boxB, ...labelSize(b, 'name', measure) } }, form), W, H, m });
  // Beta's name in the empty corner beside Alpha's figure: the boxes overlap, the text does not.
  const beside = { x: valueEnd + 6, y: boxA.y + 17 };
  assert.ok(geometry.overlapArea(boxA, { ...beside, ...labelSize(b, 'name', measure) }) > 100);
  assert.equal(check(beside).size, 0);
  // Moved up onto Alpha's name, it is refused.
  assert.match(check({ x: valueEnd + 6, y: boxA.y + 4 }).get('b').join(), /text runs into Alpha Payments Network's/);
  // Touching Alpha's figure, too.
  assert.match(check({ x: valueEnd - 4, y: boxA.y + 17 }).get('b').join(), /text runs into Alpha Payments Network's/);
});

const designLayout = (doc, axis, size) => layout(doc, DESIGN_WIDTH, axis, size);
test('pinned labels stay exactly where they were put, and every other label keeps clear of them', () => {
  for (const doc of markets) for (const axis of verticalAxes(doc)) {
    const { frame: { W, H, m, compact }, nodes, fixed, result } = designLayout(doc, axis, 'valuation');
    // Pin every other label where the placer put it; the rest are placed around them.
    const pins = {};
    nodes.forEach((node, i) => {
      const label = result.labels.get(node.id);
      if (label && i % 2 === 0) pins[node.id] = pinFor(node, label.box, label.full ? (label.inline ? 'inline' : 'stacked') : 'name');
    });
    const { pinned, broken } = pinnedLabels({ nodes, pins, W, H, m, measure, fixed });
    assert.deepEqual([...broken.keys()], [], `${doc.market.id}/${axis}: the placer's own spots hold as pins`);
    const placed = placeLabels({ nodes, W, H, m, compact, measure, fixed, pinned });
    for (const [id, label] of pinned) {
      const at = placed.labels.get(id).box;
      assert.ok(Math.abs(at.x - label.box.x) < 1e-9 && Math.abs(at.y - label.box.y) < 1e-9, `${doc.market.id}/${axis}: ${id} stays put`);
    }
    for (const [id, label] of placed.labels) {
      if (!label || pinned.has(id)) continue;
      const node = nodes.find(n => n.id === id), end = leaderEnd(node, label.box);
      for (const [pid, pin] of pinned) {
        assert.ok(overlapArea(label.box, pin.box) <= 12, `${doc.market.id}/${axis}: ${id} overlaps pinned ${pid}`);
        if (leaderShown(node, label.box, compact)) assert.ok(!segmentHitsBox(node, end, pin.box), `${doc.market.id}/${axis}: ${id}'s leader runs through pinned ${pid}`);
      }
    }
  }
});

test('a pin the owner saved anyway stays where it was put, unless it runs off the map', () => {
  const doc = markets.find(d => d.market.id === 'agentic-commerce') ?? markets[0], axis = verticalAxes(doc)[0];
  const { frame: { W, H, m }, nodes, fixed } = designLayout(doc, axis, 'valuation');
  const [first, second] = nodes;
  const size = labelSize(first, 'name', measure);
  // Right over the second company's mark: it breaks a rule, but it was saved anyway.
  const over = { ...pinFor(first, { x: second.x - size.w / 2, y: second.y - size.h / 2, ...size }, 'name'), keep: true };
  const kept = pinnedLabels({ nodes, pins: { [first.id]: over }, W, H, m, measure, fixed });
  assert.ok(kept.pinned.has(first.id), 'drawn where it was put');
  assert.ok(kept.broken.get(first.id).some(problem => problem.includes(second.name)), 'and still listed as breaking');
  // Off the map's frame the page would cut it off, so it goes to the placer.
  const off = { ...pinFor(first, { x: W - size.w / 2, y: first.y - size.h / 2, ...size }, 'name'), keep: true };
  const cut = pinnedLabels({ nodes, pins: { [first.id]: off }, W, H, m, measure, fixed });
  assert.ok(!cut.pinned.has(first.id) && cut.broken.get(first.id).includes(OFF_MAP));
});

test('a pin that breaks a rule is handed to the placer, unless the arranging tool asks to see it', () => {
  const doc = markets.find(d => d.market.id === 'agentic-commerce') ?? markets[0], axis = verticalAxes(doc)[0];
  const { frame: { W, H, m }, nodes, fixed } = designLayout(doc, axis, 'valuation');
  const [first, second] = nodes;
  // The first company's name pinned right over the second company's mark.
  const size = labelSize(first, 'name', measure);
  const pins = { [first.id]: pinFor(first, { x: second.x - size.w / 2, y: second.y - size.h / 2, ...size }, 'name') };
  const live = pinnedLabels({ nodes, pins, W, H, m, measure, fixed });
  assert.equal(live.pinned.size, 0);
  assert.ok(live.broken.has(first.id));
  const tool = pinnedLabels({ nodes, pins, W, H, m, measure, fixed, keepBroken: true });
  assert.ok(tool.pinned.has(first.id) && tool.broken.has(first.id));
});

test('the page and the pin checks lay out marks only through the shared view functions', () => {
  for (const file of ['../templates/map.js', '../scripts/lib/label-pins.mjs']) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(source.includes('viewNodes(') && source.includes('viewFrame('), `${file} uses viewFrame and viewNodes`);
    assert.ok(!/\b(chartFrame|markRadius|separateTies|quadrantLabels)\(/.test(source), `${file} lays out marks by itself`); // (the size key draws its own circles with bubbleRadius)
  }
});
