// Label placement for the map, DOM-free so it can be tested in node.
// The page measures text with its own SVG text engine and passes that in as
// `measure`; the tests pass a character-width approximation.
//
// Labels prefer to sit right beside their marks. A full label shows the
// value under the name or, where two lines do not fit, beside it on one line.
// A full label that would need a leader line gives way to a name-only one
// that does not; a label shown by name only may still win its value by
// moving a neighbour, as long as the neighbour keeps its own.
//
// Guarantees, checked by label-layout.test.mjs:
//  - a placed label never overlaps another label or a quadrant name (≤ 12px²);
//  - a placed label never covers another company's mark, nor the centre of
//    its own (except the last-resort spot on a big bubble);
//  - a leader line never runs through another mark or label (a mark inside a
//    bigger bubble may cross that bubble on its way out);
//  - a label stays within reach of its own mark (a leader shows the way);
//  - on phone-width charts, leaders never cross and no label sits nearer
//    another company's mark than its own. Wider charts may relax those two
//    rules rather than drop a label.
// Labels may use the empty margin above and to the right of the plot.
// A label that tries close positions first, then farther ones, and still
// cannot meet the rules is left off (`null`); its mark keeps its tooltip,
// accessible name and profile.

import { MAX_RADIUS, markRadius, bubbleRadius, labelFor, valueLabel, separateTies } from './map-model.mjs';

const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
// The leader runs from the mark's centre to the nearest point of its label box.
export const leaderEnd = (node, box) => ({ x: clamp(node.x, box.x, box.x + box.w), y: clamp(node.y, box.y, box.y + box.h) });
function segmentsCross(a1, a2, b1, b2) {
  const turn = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return turn(a1, a2, b1) * turn(a1, a2, b2) < 0 && turn(b1, b2, a1) * turn(b1, b2, a2) < 0;
}
// Does a leader line pass through a label box (not merely touch its edge)?
function segmentHitsBox(p, q, box) {
  const inside = t => { const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t; return x > box.x + 1 && x < box.x + box.w - 1 && y > box.y + 1 && y < box.y + box.h - 1; };
  for (let t = .05; t < 1; t += .1) if (inside(t)) return true;
  return false;
}
// The same test, answered at once when the line stays clear of the box's
// span: every point the test samples lies within the line's own span.
// (The margin covers rounding, so the answer never differs.)
function hitsBox(p, q, box) {
  if (Math.max(p.x, q.x) < box.x + 1 - 1e-6 || Math.min(p.x, q.x) > box.x + box.w - 1 + 1e-6
    || Math.max(p.y, q.y) < box.y + 1 - 1e-6 || Math.min(p.y, q.y) > box.y + box.h - 1 + 1e-6) return false;
  return segmentHitsBox(p, q, box);
}
const gapTo = (point, box) => { const end = leaderEnd(point, box); return Math.hypot(end.x - point.x, end.y - point.y) - point.r; };
// A small mark can sit inside a bigger company's bubble (two near-identical
// scores). Its leader has to cross that bubble to reach any label, so that one
// crossing is allowed: the leader starts inside it rather than passing through.
const insideBubble = (point, other) => Math.hypot(point.x - other.x, point.y - other.y) < other.r;
// A label hides its own mark when it covers the mark's centre.
const hidesOwn = (box, point) => point.x > box.x + 1 && point.x < box.x + box.w - 1 && point.y > box.y + 1 && point.y < box.y + box.h - 1;
export const geometry = { overlapArea, segmentsCross, segmentHitsBox, gapTo, insideBubble, hidesOwn };
// A leader is drawn once the label sits clearly away from its mark.
export const leaderShown = (node, box, compact) => gapTo(node, box) > (compact ? 9 : 17);

// Pointer targets. Small marks get a larger invisible hit area (at least
// HIT_MIN across the radius). The page draws every hit area beneath the
// marks and labels, and an invisible copy of each mark's own shape above the
// labels, so the mark drawn at a point always wins there. Where only hit
// areas reach, the nearest mark whose area holds the point wins.
export const HIT_MIN = 12;
export const hitRadius = node => Math.max(node.r, HIT_MIN);
const inMark = (node, x, y) => node.square
  ? Math.abs(x - node.x) <= node.dot && Math.abs(y - node.y) <= node.dot
  : Math.hypot(x - node.x, y - node.y) <= node.dot;
// The order of the invisible mark copies that take pointers, bottom to top:
// bigger marks first, so a small mark inside a bigger company's bubble keeps
// its own centre; marks of one size keep their order, later over earlier.
export const pointerOrder = nodes => [...nodes].sort((a, b) => b.dot - a.dot);
// The mark a pointer at (x, y) opens, or null.
export function markAt(nodes, x, y) {
  const stack = pointerOrder(nodes);
  for (let i = stack.length - 1; i >= 0; i--) if (inMark(stack[i], x, y)) return stack[i];
  let best = null, nearest = Infinity;
  for (const node of nodes) {
    const distance = Math.hypot(node.x - x, node.y - y);
    if (distance <= hitRadius(node) && distance < nearest) { best = node; nearest = distance; }
  }
  return best;
}
// Space between a name and its value when both share one line.
export const INLINE_GAP = 6;
// Desktop, last pass only: a label still showing just its name may take its
// figure at the end of a short leader, up to this far from its mark.
const SHORT_LEADER = 48;
// Small shifts a crowded label may try around each usual spot.
const SLIDES = [[0, 0], [0, -2], [0, 2], [0, -5], [0, 5], [-4, 0], [4, 0], [-10, 0], [10, 0]];

// Chart frame for a given pixel width: the map is drawn at the frame's real
// width, so it re-lays out rather than scrolling sideways.
// `count` is the number of companies on the map (not the filtered view, so a
// filter never changes the frame). On a narrow chart, a map of more than
// ROOMY companies is drawn a little taller, and one of more than CROWDED
// companies taller still: its marks spread over more height, and a crowded row
// has room above and below for every name.
export const ROOMY = 28, CROWDED = 30;
export function chartFrame(width, baseRadius = 40, count = 0) {
  const compact = width < 700, tall = compact && count > CROWDED, roomy = compact && !tall && count > ROOMY;
  const W = Math.max(300, Math.round(width));
  const H = compact ? Math.round(clamp(W * (tall ? 1.8 : roomy ? 1.5 : 1.4), 440, tall ? 760 : roomy ? 640 : 600))
    : Math.round(clamp(W * .46, 460, 560));
  const m = compact ? { l: 40, r: 14, t: 30, b: 62 } : { l: 74, r: 62, t: 39, b: 74 };
  const maxRadius = baseRadius * clamp(W / 1160, .55, 1.1);
  return { compact, W, H, m, maxRadius };
}

// Quadrant names sit in the plot's corners and occupy space labels must avoid.
export function quadrantLabels({ names, W, H, m, compact, measure }) {
  if (!names) return [];
  const inset = compact ? 6 : 10, size = compact ? 11 : 13;
  return [['topLeft', m.l + inset, m.t + inset + size, 'start'], ['topRight', W - m.r - inset, m.t + inset + size, 'end'], ['bottomLeft', m.l + inset, H - m.b - inset, 'start'], ['bottomRight', W - m.r - inset, H - m.b - inset, 'end']]
    .map(([key, x, y, anchor]) => {
      const text = String(names[key] ?? '').toUpperCase(), w = measure(text, 'quadrant-label');
      return { key, text, x, y, anchor, box: { x: anchor === 'end' ? x - w - 3 : x - 3, y: y - size, w: w + 6, h: size + 5 } };
    });
}

// ── Labels placed by hand ───────────────────────────────────────────────
// On desktop the map is laid out at one design width and scaled to the
// reader's frame, names included, so every reader sees the same arrangement.
// Below DESIGN_MIN (a frame of about 1,080px) the text would read too small,
// so the map is laid out afresh at the frame's own width, automatically.
//
// At the design width the owner may place any label by hand, in the local
// arranging tool (npm run admin). The placer arranges every other label
// around those pins. A pin is kept relative to its own mark, so the label
// moves with the mark when a score changes and stays clear of it when the
// bubble grows:
//   { form, x, y }
//   form  'stacked' (the figure under the name), 'inline' (beside it), 'name'
//   x     'right n'  the label starts n px right of the mark's right edge
//         'left n'   it ends n px left of the mark's left edge
//         'middle n' its centre sits n px right of the mark's centre
//   y     'below n', 'above n', 'middle n', likewise
// Pins hold for both bubble sizes, since a bubble's size never moves its centre.
export const DESIGN_WIDTH = 1320, DESIGN_MIN = 1080;
export const PIN_FORMS = ['stacked', 'inline', 'name'];

// A label's size in each form, as the placer sizes them on desktop. A company
// with no figure to show has only its name.
export function labelSize(node, form, measure) {
  const nameWidth = measure(node.name, 'map-label');
  if (!node.value || form === 'name') return { w: nameWidth + 4, h: 20, full: false, inline: false, nameWidth };
  const valueWidth = measure(node.value, 'value-label');
  return form === 'inline'
    ? { w: nameWidth + INLINE_GAP + valueWidth + 6, h: 20, full: true, inline: true, valueDx: 3 + nameWidth + INLINE_GAP, nameWidth, valueWidth }
    : { w: Math.max(nameWidth, valueWidth) + 6, h: 36, full: true, inline: false, nameWidth, valueWidth };
}
export const labelForm = label => label.full ? (label.inline ? 'inline' : 'stacked') : 'name';
// What a reader sees of a label: its lines of text, each drawn with a 2px
// halo in the page colour. The rest of its box, beside a short line and
// around the text, is empty, and a name placed by hand may overlap another
// label there. Each line is set as the page sets it (templates/map.js), its
// height measured from the page's fonts: a name reaches 10px above its
// baseline and 3px below (DM Sans 600 12.5px, $ and brackets included), a
// figure 9px and 2.6px (DM Mono 11px).
const NAME_UP = 10, NAME_DOWN = 3, VALUE_UP = 9, VALUE_DOWN = 2.6, HALO = 2;
export function labelInk(box, size) {
  const line = (x, baseline, w, up, down) => ({ x, y: baseline - up, w, h: up + down });
  if (!size.full) return [line(box.x + 2, box.y + box.h / 2 + 4, size.nameWidth, NAME_UP, NAME_DOWN)];
  if (size.inline) return [line(box.x + 3, box.y + box.h / 2 + 4, size.nameWidth, NAME_UP, NAME_DOWN), line(box.x + size.valueDx, box.y + box.h / 2 + 4, size.valueWidth, VALUE_UP, VALUE_DOWN)];
  return [line(box.x + 3, box.y + 15, size.nameWidth, NAME_UP, NAME_DOWN), line(box.x + 3, box.y + 30, size.valueWidth, VALUE_UP, VALUE_DOWN)];
}
const grow = (box, n) => ({ x: box.x - n, y: box.y - n, w: box.w + 2 * n, h: box.h + 2 * n });
// The pin for a label box beside a mark, and the box a pin gives.
export function pinFor(node, box, form) {
  const side = (start, length, centre, r, before, after) => start >= centre + r - .5 ? `${after} ${Math.round(start - centre - r) || 0}`
    : start + length <= centre - r + .5 ? `${before} ${Math.round(centre - r - start - length) || 0}`
    : `middle ${Math.round(start + length / 2 - centre) || 0}`;
  return { form, x: side(box.x, box.w, node.x, node.r, 'left', 'right'), y: side(box.y, box.h, node.y, node.r, 'above', 'below') };
}
export function pinBox(node, pin, size) {
  const at = (value, centre, r, length) => {
    const [side, n] = String(value).split(' '), gap = Number(n) || 0;
    return side === 'right' || side === 'below' ? centre + r + gap : side === 'left' || side === 'above' ? centre - r - gap - length : centre + gap - length / 2;
  };
  return { x: at(pin.x, node.x, node.r, size.w), y: at(pin.y, node.y, node.r, size.h), w: size.w, h: size.h };
}
// Marks as drawn: platform products are squares, every other mark a circle.
const squareOf = node => ({ x: node.x - node.r, y: node.y - node.r, w: 2 * node.r, h: 2 * node.r });
const boxCoversMark = (box, node) => node.square
  ? overlapArea(box, squareOf(node)) > 4
  : Math.hypot(node.x - clamp(node.x, box.x, box.x + box.w), node.y - clamp(node.y, box.y, box.y + box.h)) < node.r - 1;
const lineCrossesMark = (p, q, node) => {
  if (node.square) return hitsBox(p, q, squareOf(node));
  const dx = q.x - p.x, dy = q.y - p.y, t = clamp(((node.x - p.x) * dx + (node.y - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(p.x + t * dx - node.x, p.y + t * dy - node.y) < node.r;
};
// A label set on its own bubble, where the bubble is tall enough to hold its
// line (the placer's last-resort spot), sits there on purpose.
const onOwn = (box, node) => box.h + 4 <= 2 * node.r && Math.hypot(box.x + box.w / 2 - node.x, box.y + box.h / 2 - node.y) < node.r;

/**
 * What breaks each hand-placed label, judged by its text and halo rather
 * than its box: leaving the map's frame, hiding its own mark, covering
 * another company's mark, a leader through another mark or another pinned
 * label's text, text within 2px of another pinned label's text, or text over
 * a quadrant name. (Labels placed automatically move out of a pin's way, so
 * they are not counted.) A pin that breaks one is not drawn where it was put,
 * and its label is placed automatically, unless the owner saved it anyway
 * (`keep`): then it stays where it was put, unless it runs off the map.
 * @param pins    Map<id, { box, ink }> of the pinned labels (ink: labelInk)
 * @returns {Map<string, string[]>} problems by company, for pins that have any
 */
// The one rule a pin kept as placed still answers to: past the map's frame
// the page would cut its text off.
export const OFF_MAP = 'runs off the map, where it would be cut off';
export function pinProblems({ nodes, pins, W, H, m, fixed = [] }) {
  // A name placed by hand may run past the plot's edges, over the axes and
  // into the margins around it (the placer itself keeps out of the left and
  // bottom ones). Only the map's own frame bounds it: beyond that, the page
  // cuts it off at the sides and runs it into the controls above and the key
  // below.
  const byId = new Map(nodes.map(node => [node.id, node])), problems = new Map();
  for (const [id, { box, ink }] of pins) {
    const node = byId.get(id), list = [];
    if (!node) continue;
    const seen = ink.map(line => grow(line, HALO)), nameOf = otherId => byId.get(otherId)?.name ?? otherId;
    if (seen.some(b => b.x < -.5 || b.x + b.w > W + .5 || b.y < -.5 || b.y + b.h > H + .5)) list.push(OFF_MAP);
    if (seen.some(b => hidesOwn(b, node)) && !onOwn(box, node)) list.push('covers its own mark');
    for (const other of nodes) if (other !== node && seen.some(b => boxCoversMark(b, other))) list.push(`covers ${other.name}'s mark`);
    if (leaderShown(node, box, false)) {
      const end = leaderEnd(node, box);
      for (const other of nodes) if (other !== node && !insideBubble(node, other) && lineCrossesMark(node, end, other)) list.push(`its leader crosses ${other.name}'s mark`);
      for (const [otherId, other] of pins) if (otherId !== id && other.ink.some(line => hitsBox(node, end, grow(line, 1)))) list.push(`its leader runs through ${nameOf(otherId)}'s text`);
    }
    // Letters stay at least 2px apart, so neither halo cuts into the other's text.
    for (const [otherId, other] of pins) if (otherId !== id && ink.some(a => other.ink.some(b => overlapArea(grow(a, 1), grow(b, 1)) > .5))) list.push(`its text runs into ${nameOf(otherId)}'s`);
    if (seen.some(b => fixed.some(other => overlapArea(b, other) > 4))) list.push('runs into a quadrant name');
    if (list.length) problems.set(id, list);
  }
  return problems;
}

/**
 * What a reader may misread about a hand-placed label, among all the labels
 * drawn: a leader crossing another label's leader, or a label with no leader
 * sitting nearer another company's mark than its own. The arranging tool
 * shows these; they never stop a pin.
 * @param labels  Map<id, box> of every label drawn
 * @param ids     the pinned companies to look at
 */
export function pinWarnings({ nodes, labels, ids }) {
  const byId = new Map(nodes.map(node => [node.id, node])), warnings = new Map();
  for (const id of ids) {
    const node = byId.get(id), box = labels.get(id), list = [];
    if (!node || !box) continue;
    const end = leaderEnd(node, box);
    if (leaderShown(node, box, false)) {
      for (const [otherId, otherBox] of labels) {
        const other = byId.get(otherId);
        if (otherId !== id && other && leaderShown(other, otherBox, false) && segmentsCross(node, end, other, leaderEnd(other, otherBox))) list.push(`its leader crosses ${other.name}'s leader`);
      }
    } else {
      const own = gapTo(node, box), nearer = nodes.find(other => other !== node && gapTo(other, box) < own - 2);
      if (nearer) list.push(`with no leader, it sits nearer ${nearer.name}'s mark than its own`);
    }
    if (list.length) warnings.set(id, list);
  }
  return warnings;
}

/**
 * The hand-placed labels for one view, ready for the placer, and the pins
 * that break a rule there (a score that moved a mark into another's way,
 * say), which are left to the placer. A pin the owner saved although it broke
 * a rule (`keep: true`) stays where it was put, unless its text would run off
 * the map; it is still listed in `broken`.
 * @param pins        { [companyId]: pin } for this view's vertical axis
 * @param keepBroken  the arranging tool shows a broken pin where it was put
 *                    (and flags it) rather than handing it to the placer
 */
export function pinnedLabels({ nodes, pins, W, H, m, measure, fixed = [], keepBroken = false }) {
  const pinned = new Map(), broken = new Map();
  if (!pins) return { pinned, broken };
  for (const node of nodes) {
    const pin = pins[node.id];
    if (!pin) continue;
    const size = labelSize(node, pin.form, measure), box = pinBox(node, pin, size);
    pinned.set(node.id, { box, ink: labelInk(box, size), full: size.full, inline: size.inline, valueDx: size.valueDx, name: node.name, value: node.value, pinned: true });
  }
  for (const [id, problems] of pinProblems({ nodes, pins: pinned, W, H, m, fixed })) {
    if (!keepBroken && !(pins[id].keep && !problems.includes(OFF_MAP))) pinned.delete(id);
    broken.set(id, problems);
  }
  return { pinned, broken };
}

/**
 * @param nodes   [{ id, x, y, r, name, value }] — `value` is the second line
 * @param fixed   boxes labels must avoid (quadrant names)
 * @param pinned  Map<id, label> of labels placed by hand (pinnedLabels), which stay put
 * @returns {{ labels: Map<string, {box, full, name, value, score} | null>, hidden: number }}
 */
// One view of the map (a vertical axis at a bubble size), laid out the same
// way wherever it is measured: on the page (templates/map.js), by the pin
// checks (scripts/lib/label-pins.mjs) and by the layout report
// (scripts/lib/reports.mjs). Change it here and all three follow.
//
// The frame a chart of `width` is laid out in. From DESIGN_MIN up, every
// frame shows the one design layout at DESIGN_WIDTH, scaled; a narrower frame
// is laid out at its own width. `design` forces the design layout (the
// arranging tool).
export const viewFrame = (width, count, design = false) =>
  chartFrame(design || width >= DESIGN_MIN ? DESIGN_WIDTH : width, MAX_RADIUS, count);
// The largest figure of a bubble size on the whole map, which sets the biggest
// bubble. Platform products are drawn as squares and do not count.
export const sizeMaximum = (rows, size) =>
  Math.max(0, ...rows.filter(c => c.cls !== 'platform').map(c => c[size] || 0)) || 1;
// Every mark of a view: its place, its size and its label's text. `max` is
// the map's sizeMaximum, so filtering the list never resizes the bubbles.
export function viewNodes(rows, { xKey, axis, size, frame, max }) {
  const { compact, W, H, m, maxRadius } = frame;
  const nodes = rows.map(company => ({
    id: company.id, company, name: labelFor(company), value: valueLabel(company, size),
    x: m.l + company[xKey] / 100 * (W - m.l - m.r), y: H - m.b - company[axis] / 100 * (H - m.t - m.b), xScore: company[xKey], yScore: company[axis],
    r: markRadius(company, size, max, maxRadius), dot: bubbleRadius(company, size, max, maxRadius), square: company.cls === 'platform',
  }));
  separateTies(nodes, { shareCircles: compact });
  return nodes;
}
// The quadrant names of a view and the boxes labels must keep clear of.
export const viewQuadrants = (names, frame, measure) =>
  quadrantLabels({ names, W: frame.W, H: frame.H, m: frame.m, compact: frame.compact, measure });

export function placeLabels(args) {
  // Names come before values. When a name cannot be placed, the labels around
  // it give up their value line (it stays in the tooltip and profile) and the
  // layout runs again, until every name fits or nothing more can be freed.
  const nameOnly = new Set();
  // What each attempt works out about spots alone holds for every attempt.
  const memory = { known: new WeakMap(), lists: new Map(), indexes: new Map() };
  let result = attempt(args, nameOnly, memory);
  for (let round = 0; round < 4 && result.hidden; round++) {
    const missing = args.nodes.filter(node => !result.labels.get(node.id));
    const before = nameOnly.size;
    for (const miss of missing) for (const other of args.nodes) {
      if (Math.hypot(other.x - miss.x, other.y - miss.y) < 120 + 60 * round) nameOnly.add(other.id);
    }
    if (nameOnly.size === before) break;
    // On phones every label shows its name only, whatever `nameOnly` holds,
    // so another attempt would only repeat this one.
    const next = args.compact ? result : attempt(args, nameOnly, memory);
    if (next.hidden <= result.hidden) result = next;
  }
  return { ...result, nameOnly };
}

function attempt({ nodes, W, H, m, compact, measure, fixed = [], pinned = new Map() }, nameOnly, memory) {
  // Where a label may sit: the plot, plus the empty margin above it and to its
  // right. The left and bottom margins hold ticks and axis titles.
  const area = { left: m.l + 2, right: W - 4, top: 4, bottom: H - m.b - 2 };
  const outsidePlot = box => box.y < m.t || box.x + box.w > W - m.r;
  const marks = nodes.map(point => ({ x: point.x - point.r - 3, y: point.y - point.r - 3, w: 2 * point.r + 6, h: 2 * point.r + 6 }));
  const bareMarks = nodes.map(point => ({ x: point.x - point.r, y: point.y - point.r, w: 2 * point.r, h: 2 * point.r }));
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  // Speed: the same spots are scored and checked many thousands of times while
  // other labels come and go. Much of that work depends only on the spot and
  // its own mark (its leader, the marks and quadrant names it overlaps,
  // whether it sits nearer another mark), so it is worked out once per spot
  // and kept. Only the part that depends on the other labels is redone.
  // Spot boxes are never changed once made, so each is known by identity.
  // (It is all kept in `memory`, shared by every attempt.)
  const { known, lists, indexes } = memory;
  const leaderOf = (node, box) => {
    let info = known.get(box);
    if (info && info.node === node) return info;
    const end = leaderEnd(node, box), length = Math.hypot(end.x - node.x, end.y - node.y), long = length > node.r + 9;
    // The span of the label and its leader (when long enough to count).
    const span = long
      ? { left: Math.min(box.x, node.x), right: Math.max(box.x + box.w, node.x), top: Math.min(box.y, node.y), bottom: Math.max(box.y + box.h, node.y) }
      : { left: box.x, right: box.x + box.w, top: box.y, bottom: box.y + box.h };
    // (Every field is declared here, so all of them share one shape.)
    info = { node, box, end, length, long, span, covers: undefined, ambiguous: undefined, shown: undefined, throughMarks: undefined, costs: undefined };
    known.set(box, info);
    return info;
  };
  // Two labels whose spans are clearly apart cannot overlap, and neither
  // leader can run through the other label. (Whether two leaders cross is
  // still checked: that test reads only the lines' turns.)
  const apart = (a, b) => a.right < b.left - 1e-6 || b.right < a.left - 1e-6 || a.bottom < b.top - 1e-6 || b.bottom < a.top - 1e-6;
  // The labels placed so far, by company, each with its leader. The order
  // matters (sums run in it, and so do lists of labels in the way); `turn`
  // records it: a label keeps its turn while it stays placed.
  const placed = new Map();
  let turns = 0;
  const place = (id, box) => {
    const node = nodeById.get(id), before = placed.get(id);
    placed.set(id, { id, box, node, info: leaderOf(node, box), turn: before ? before.turn : ++turns });
  };
  // The rest of what a spot comes to among the marks and quadrant names,
  // each worked out the first time it is asked for.
  const covers = info => info.covers ??= coversMark(info.box, info.node);
  const nearer = info => info.ambiguous ??= ambiguous(info.node, info.box);
  const shown = info => info.shown ??= leaderShown(info.node, info.box, compact);
  // Its leader through other companies' marks: through the clearance around
  // them, as sampled along the line, or through the mark itself, measured
  // exactly as a pin is (a long leader can step over a small mark between
  // samples).
  const throughMarks = info => {
    if (info.throughMarks === undefined) {
      const { node, end, long } = info;
      let count = 0;
      if (long) marks.forEach((mark, index) => { const other = nodes[index]; if (other !== node && !insideBubble(node, other) && (hitsBox(node, end, mark) || lineCrossesMark(node, end, other))) count++; });
      info.throughMarks = count;
    }
    return info.throughMarks;
  };
  // Cost terms are kept one by one, nonzero only, so the running sum in
  // `cost` adds them in the same order as ever and comes to exactly the same
  // number.
  const costs = info => {
    if (!info.costs) {
      const { node, box } = info, quadrantCosts = [], markCosts = [];
      for (const other of fixed) { const term = overlapArea(box, other) * 20; if (term) quadrantCosts.push(term); }
      // Other companies' marks keep a 3px clearance; a label may sit right
      // against its own (2px away on desktop), so its own mark is measured bare.
      marks.forEach((mark, index) => {
        const term = nodes[index] !== node ? overlapArea(box, mark) * 12 : !box.onMark ? overlapArea(box, bareMarks[index]) * 12 : 0;
        if (term) markCosts.push(term);
      });
      info.costs = { quadrantCosts, markCosts, length: Math.max(0, info.length - node.r - 7) * .35 };
    }
    return info.costs;
  };
  // `near` and `longs`, here and below, say which placed labels to look at:
  // when left out, all of them. A caller that knows which labels sit near a
  // spot may pass just those, in placed order (any other is clearly apart
  // and adds nothing), and, for leaders crossing, the labels whose leaders
  // are long enough to count.
  const cost = (box, node, exclude, near = null, longs = null) => {
    const info = leaderOf(node, box), part = costs(info);
    let value = 0;
    // (A label clearly apart adds nothing: skipping it leaves the sum as it was.)
    for (const prior of near ?? placed.values()) if (prior.id !== exclude && !apart(info.span, prior.info.span)) value += overlapArea(box, prior.box) * 20;
    for (const term of part.quadrantCosts) value += term;
    for (const term of part.markCosts) value += term;
    value += part.length;
    // A leader drawn through another label or mark reads as pointing at the wrong one.
    value += (throughMarks(info) + labelConflicts(box, node, info, exclude, true, false, near, longs)) * 150;
    if (nearer(info)) value += 60;
    return value;
  };
  // Leaders that cross a mark, a label or another leader: this label's own
  // leader through other companies' marks (`throughMarks`), and, here,
  // its leader through other labels, theirs through it, and (with
  // `crossings`) leaders crossing. With `any`, it stops at the first one.
  function labelConflicts(box, node, { end, long, span }, exclude, crossings, any = false, near = null, longs = null) {
    let count = 0;
    for (const prior of near ?? placed.values()) {
      if (prior.id === exclude || apart(span, prior.info.span)) continue;
      if (long && hitsBox(node, end, prior.box)) count++;
      if (prior.info.long && hitsBox(prior.node, prior.info.end, box)) count++;
      if (any && count) return count;
    }
    if (crossings && long) for (const prior of longs ?? placed.values()) {
      if (prior.id !== exclude && prior.info.long && segmentsCross(node, end, prior.node, prior.info.end)) count++;
      if (any && count) return count;
    }
    return count;
  }
  // A label must sit closer to its own mark than to any other, or a reader
  // will pair it with the wrong company. A drawn leader says which mark a
  // label belongs to, so a leadered label only needs to keep clear of others.
  const ambiguous = (node, box) => {
    const own = gapTo(node, box), limit = leaderShown(node, box, compact) ? 12 : own - 2;
    return nodes.some(other => other !== node && gapTo(other, box) < limit);
  };
  // Area this box shares with other labels and the quadrant names. Labels
  // may sit over empty chart, never over each other.
  const collision = (box, exclude) => {
    let area = 0;
    for (const prior of placed.values()) if (prior.id !== exclude) area += overlapArea(box, prior.box);
    for (const other of fixed) area += overlapArea(box, other);
    return area;
  };
  // Close positions first; a label that fits nowhere close tries farther
  // out, with a leader, before it is left off.
  const reach = compact ? [0, 4, 8, 14, 22, 32] : [0, 8, 16, 24, 36, 52, 72, 96];
  const farReach = compact ? [44, 58, 74] : [124, 156, 190];
  const nearLimit = compact ? 30 : 110, farLimit = compact ? 84 : 200;
  const candidatesFor = (node, w, h, steps) => {
    const gap = Math.max(node.r, 6) + (compact ? 4 : 2), list = [];
    for (const extra of steps) {
      const offsets = [[gap + extra, -h / 2], [-w - gap - extra, -h / 2], [-w / 2, -h - gap - extra], [-w / 2, gap + extra], [gap + extra, -h - gap - extra], [-w - gap - extra, -h - gap - extra], [gap + extra, gap + extra], [-w - gap - extra, gap + extra]];
      offsets.forEach(([dx, dy], index) => {
        const box = { x: node.x + dx, y: node.y + dy, w, h };
        const clamped = { x: clamp(box.x, area.left, area.right - w), y: clamp(box.y, area.top, area.bottom - h) };
        const placed = { ...box, ...clamped };
        // A spot inside the plot beats an equally good one in the margin.
        list.push({ ...placed, preference: extra * .45 + index * .35 + (Math.abs(box.x - clamped.x) + Math.abs(box.y - clamped.y)) * 3 + (outsidePlot(placed) ? 6 : 0) });
      });
    }
    // Last resort for a big bubble in a crowd: the label sits on the bubble itself.
    if (2 * node.r >= h + 4) list.push({ x: node.x - w / 2, y: node.y - h / 2, w, h, preference: 30, onMark: true });
    return list;
  };
  // The far pass also looks between the eight compass directions: sixteen
  // bearings, each box turned so its nearest edge faces the mark.
  const bearingsFor = (node, w, h, steps, count = 16) => {
    const gap = Math.max(node.r, 6) + (compact ? 4 : 2), list = [];
    for (const extra of steps) for (let i = 0; i < count; i++) {
      if ((i * 8) % count === 0) continue;   // the compass directions are already covered
      const angle = i * 2 * Math.PI / count, d = gap + extra, px = node.x + d * Math.cos(angle), py = node.y + d * Math.sin(angle);
      const box = { x: Math.cos(angle) > .38 ? px : Math.cos(angle) < -.38 ? px - w : px - w / 2, y: Math.sin(angle) > .38 ? py : Math.sin(angle) < -.38 ? py - h : py - h / 2, w, h };
      const clamped = { x: clamp(box.x, area.left, area.right - w), y: clamp(box.y, area.top, area.bottom - h) };
      const placed = { ...box, ...clamped };
      list.push({ ...placed, preference: extra * .45 + 3 + (Math.abs(box.x - clamped.x) + Math.abs(box.y - clamped.y)) * 3 + (outsidePlot(placed) ? 6 : 0) });
    }
    return list;
  };
  // A label covers no other company's mark, and never hides its own: a spot
  // pushed back from the chart's edge onto its own mark may graze it but not
  // cover its centre. Only the last-resort spot on a big bubble sits on its own
  // mark by design.
  const coversMark = (box, node) => (!box.onMark && hidesOwn(box, node)) || nodes.some((other, index) => other !== node && overlapArea(box, bareMarks[index]) > 4);
  // A usable spot: no label overlap, no leader through a mark, label or
  // another leader, not over another company's mark, not nearer another
  // company's mark than its own, not far from its own. A wide chart may relax
  // leader crossings and nearness rather than lose a label; narrow ones may not.
  // `crossings`: leaders may not cross. `nearness`: the label must sit nearest
  // its own mark — always (true), never (false), or only when no leader is
  // drawn ('unlessLeader'), since a leader already shows which mark it names.
  // (Speed: the checks that need no other label come first, since they are
  // known for each spot; the rest stop at the first problem.)
  const valid = (box, node, { crossings = true, nearness = true } = {}, limit = nearLimit, near = null, longs = null) => {
    const info = leaderOf(node, box);
    return usable(info, limit)
      && (nearness === false || (nearness === 'unlessLeader' && shown(info)) || !nearer(info))
      && !clashes(box, node.id, near) && !labelConflicts(box, node, info, node.id, crossings, true, near, longs);
  };
  // Whether collision(box, exclude) > 12. It stops once the sum passes 12,
  // since what is left to add is never negative.
  const clashes = (box, exclude, near = null) => {
    let area = 0;
    for (const prior of near ?? placed.values()) if (prior.id !== exclude && (area += overlapArea(box, prior.box)) > 12) return true;
    for (const other of fixed) area += overlapArea(box, other);
    return area > 12;
  };
  // A spot that fails a check needing no other label can never be used, so
  // the lists of spots below leave it out from the start.
  const usable = (info, limit) => info.length <= info.node.r + limit && !covers(info) && !throughMarks(info);
  // Lists of spots, made once per label and kept.
  const listed = (node, key, make) => {
    if (!lists.has(node)) lists.set(node, new Map());
    const own = lists.get(node);
    if (!own.has(key)) own.set(key, make());
    return own.get(key);
  };
  // (Speed: which spots of a list a placed label comes near, or stands in
  // the way of, depends on nothing else, so it is worked out once for each
  // spot that label is placed in, and kept: by list, `kind` of test, and the
  // placed label's box.)
  const indexed = (list, kind, prior, test) => {
    if (!indexes.has(list)) indexes.set(list, { near: new WeakMap(), blocks: new WeakMap() });
    const byBox = indexes.get(list)[kind];
    let found = byBox.get(prior.box);
    if (!found || found.node !== prior.node) {
      found = { node: prior.node, spots: [] };
      list.forEach(({ info }, index) => { if (test(info)) found.spots.push(index); });
      byBox.set(prior.box, found);
    }
    return found.spots;
  };
  // For each spot of a list, the placed labels not clearly apart from it, in
  // placed order; and every placed label with a long leader.
  const around = (node, list) => {
    const near = [], longs = [];
    for (const prior of placed.values()) {
      if (prior.id === node.id) continue;
      if (prior.info.long) longs.push(prior);
      for (const index of indexed(list, 'near', prior, info => !apart(info.span, prior.info.span))) (near[index] ??= []).push(prior);
    }
    return { near, longs };
  };
  const STRICT = { crossings: true, nearness: true }, RELAXED = { crossings: false, nearness: false };
  // Phones keep leaders from crossing even in the last resort.
  const PHONE_LAST_RESORT = { crossings: true, nearness: 'unlessLeader' };
  // The first pass keeps labels close and, below 1,000px, strict. The far
  // pass, for labels the first could not place, reaches further and relaxes
  // crossings and nearness (on phones, nearness only).
  // `shortLeader`: only spots within SHORT_LEADER of the mark, in all sixteen
  // directions, so a boxed-in label can reach a gap between its neighbours.
  // The best spot is the lowest-scoring valid one (the first in list order
  // on a tie). A spot's score is its preference plus a cost that is never
  // negative, so spots are looked at in order of preference, and the search
  // stops once no spot left could score lower than the best valid one found.
  // Spots are only scored once they pass. (When none passes, the label is
  // left off and no spot is needed.)
  const best = (node, w, h, far = false, shortLeader = false) => {
    const steps = far ? [...reach, ...farReach] : reach, limit = far ? farLimit : nearLimit;
    const list = listed(node, `best|${w}|${h}|${far}|${shortLeader}`, () => [...candidatesFor(node, w, h, steps), ...(far || shortLeader ? bearingsFor(node, w, h, steps) : [])]
      .filter(box => !shortLeader || gapTo(node, box) <= SHORT_LEADER)
      .map((box, order) => ({ box, order })).filter(({ box }) => usable(leaderOf(node, box), limit))
      .sort((a, b) => a.box.preference - b.box.preference || a.order - b.order));
    const passes = far ? [STRICT, compact ? PHONE_LAST_RESORT : RELAXED] : (W >= 1000 ? [STRICT, RELAXED] : [STRICT]);
    const scores = new Map();
    for (const rules of passes) {
      let hit = null;
      for (const spot of list) {
        const { box, order } = spot;
        if (hit && (box.preference > hit.score || (box.preference === hit.score && order > hit.order))) break;
        if (!valid(box, node, rules, limit)) continue;
        if (!scores.has(spot)) scores.set(spot, box.preference + cost(box, node, node.id));
        const score = scores.get(spot);
        if (!hit || score < hit.score || (score === hit.score && order < hit.order)) hit = { box, score, order };
      }
      if (hit) return { box: hit.box, score: hit.score, collides: false };
    }
    return { collides: true };
  };

  // Desktop places crowded marks first; phones place the biggest first, since
  // there some labels will not fit. Each label tries its full name + value
  // form; if that only fits by colliding, a name-only form competes with it.
  const crowd = n => nodes.filter(other => other !== n && Math.hypot(other.x - n.x, other.y - n.y) < 120).length;
  // Labels placed by hand go in first and never move: every other label is
  // placed around them, and no repair below lifts one to make room.
  const pinnedIds = new Set(pinned.keys());
  const ordered = [...nodes].filter(node => !pinnedIds.has(node.id)).sort(compact ? (a, b) => b.r - a.r || crowd(b) - crowd(a) : (a, b) => crowd(b) - crowd(a) || b.r - a.r);
  const labels = new Map();
  for (const [id, label] of pinned) { labels.set(id, label); place(id, label.box); }
  // A placed label a repair may move: any but a pinned one.
  const movable = other => !!labels.get(other.id) && !pinnedIds.has(other.id);
  const choose = (node, far = false, shortLeader = false) => {
    const { name, value } = node;
    const nameWidth = measure(name, 'map-label');
    const compactForm = best(node, nameWidth + (compact ? 8 : 4), compact ? 17 : 20, far);
    let chosen = { ...compactForm, full: false };
    if (!compact && !nameOnly.has(node.id) && value) {
      const valueWidth = measure(value, 'value-label');
      // The value sits under the name or, where two lines do not fit, beside it.
      const stacked = { ...best(node, Math.max(nameWidth, valueWidth) + 6, 36, far, shortLeader), full: true };
      const inline = { ...best(node, nameWidth + INLINE_GAP + valueWidth + 6, 20, far, shortLeader), full: true, valueDx: 3 + nameWidth + INLINE_GAP };
      // A value is worth showing only where it still sits beside its mark: a
      // name-only label next to the mark beats a full one at the end of a
      // leader line. The value stays in the tooltip and the profile.
      const needsLeader = form => leaderShown(node, form.box, compact);
      const farOut = form => !shortLeader || gapTo(node, form.box) > SHORT_LEADER;
      // In the last pass any valid spot within the short leader will do, even
      // one that sits close to a neighbour's bubble: the leader says whose it is.
      const worth = form => !form.collides && !(!compactForm.collides && needsLeader(form) && farOut(form) && !needsLeader(compactForm))
        && (compactForm.collides || shortLeader || form.score <= compactForm.score + (needsLeader(compactForm) ? 80 : 40));
      const options = [stacked, inline].filter(worth);
      chosen = options.find(form => !needsLeader(form)) ?? options[0] ?? chosen;
    }
    return chosen.collides ? null : { box: chosen.box, full: chosen.full, inline: chosen.valueDx != null, valueDx: chosen.valueDx, score: chosen.score, name, value };
  };
  for (const node of ordered) {
    const label = choose(node);
    labels.set(node.id, label);
    if (label) place(node.id, label.box);
  }
  // Refine: with every other label now known, re-place each one in turn.
  // Early choices were made blind to later ones; this lets them move, and lets
  // a label dropped earlier return if a gap has opened.
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const node of ordered) {
      const id = node.id, current = labels.get(id);
      placed.delete(id);
      const currentScore = current ? cost(current.box, node, id) + (current.box.preference ?? 0) : Infinity;
      const next = choose(node);
      if (next && next.score + 1 < currentScore) { labels.set(id, next); moved = true; }
      const kept = labels.get(id);
      if (kept) place(id, kept.box);
    }
    if (!moved) break;
  }
  // Far pass: every label still missing tries farther positions before it is dropped.
  const put = (id, label) => { labels.set(id, label); if (label) place(id, label.box); else placed.delete(id); };
  for (const node of ordered) {
    if (!labels.get(node.id)) put(node.id, choose(node, true));
  }
  // Repair: a label that still has no room may borrow a neighbour's spot, as
  // long as the neighbour then finds another. Either both fit or nothing moves.
  for (const node of ordered) {
    if (labels.get(node.id)) continue;
    const neighbours = nodes.filter(other => other !== node && movable(other) && Math.hypot(other.x - node.x, other.y - node.y) < (compact ? 140 : 160))
      .sort((a, b) => Math.hypot(a.x - node.x, a.y - node.y) - Math.hypot(b.x - node.x, b.y - node.y));
    for (const other of neighbours) {
      const theirs = labels.get(other.id);
      put(other.id, null);
      const mine = choose(node, true);
      if (mine) {
        put(node.id, mine);
        const moved = choose(other, true);
        if (moved) { put(other.id, moved); break; }
        put(node.id, null);
      }
      put(other.id, theirs);
    }
  }
  // A label boxed in on both sides, with neighbours' labels above and below,
  // may need two of them to move at once. Same rule: all three fit or nothing
  // moves. This runs only for a label that would otherwise be left off.
  for (const node of ordered) {
    if (labels.get(node.id)) continue;
    const near = nodes.filter(other => other !== node && movable(other) && Math.hypot(other.x - node.x, other.y - node.y) < (compact ? 140 : 160))
      .sort((a, b) => Math.hypot(a.x - node.x, a.y - node.y) - Math.hypot(b.x - node.x, b.y - node.y)).slice(0, 8);
    let done = false;
    for (let i = 0; i < near.length && !done; i++) for (let j = i + 1; j < near.length && !done; j++) {
      const a = near[i], b = near[j], theirsA = labels.get(a.id), theirsB = labels.get(b.id);
      put(a.id, null); put(b.id, null);
      const mine = choose(node, true);
      if (mine) {
        put(node.id, mine);
        for (const [first, second] of [[a, b], [b, a]]) {
          const one = choose(first, true);
          if (!one) continue;
          put(first.id, one);
          const two = choose(second, true);
          if (two) { put(second.id, two); done = true; break; }
          put(first.id, null);
        }
        if (!done) put(node.id, null);
      }
      if (!done) { put(a.id, theirsA); put(b.id, theirsB); }
    }
  }
  // The repairs above give each label its single best spot, which in a tight
  // crowd can be the very spot a moved neighbour needed. A label still left
  // off tries its next-best spots too, and so does the first neighbour it
  // moves. Same rule: every label fits, by name at least, or nothing moves.
  // On phones, where marks sit closest, it looks among more neighbours and
  // more spots, each also slid a few pixels, since the gap can be a pixel off.
  // The spots are the best ones that pass the strict rules, in score order
  // (list order on a tie), then, if too few do, the best of those that pass
  // only the last-resort rules. Only spots that pass are scored.
  const spots = (node, limit, slides = [[0, 0]]) => {
    const list = listed(node, `spots|${JSON.stringify(slides)}`, () => {
      const w = measure(node.name, 'map-label') + (compact ? 8 : 4), h = compact ? 17 : 20, steps = [...reach, ...farReach];
      return [...candidatesFor(node, w, h, steps), ...bearingsFor(node, w, h, steps)]
        .flatMap(base => slides.map(([dx, dy]) => ({ ...base, x: clamp(base.x + dx, area.left, area.right - w), y: clamp(base.y + dy, area.top, area.bottom - h), preference: base.preference + (Math.abs(dx) + Math.abs(dy)) * .2 })))
        .map((box, order) => ({ box, order, info: leaderOf(node, box) })).filter(({ info }) => usable(info, farLimit));
    });
    // (A spot that passes the strict rules passes the last-resort ones too,
    // so a spot that fails those is done with.)
    const { near, longs } = around(node, list), strict = [], lastResort = [];
    list.forEach(({ box, order }, index) => {
      const close = near[index] ?? [];
      if (!valid(box, node, compact ? PHONE_LAST_RESORT : RELAXED, farLimit, close, longs)) return;
      (valid(box, node, STRICT, farLimit, close, longs) ? strict : lastResort).push({ box, order, score: box.preference + cost(box, node, node.id, close, longs) });
    });
    const byScore = (a, b) => a.score - b.score || a.order - b.order;
    const found = [...strict.sort(byScore).slice(0, limit), ...lastResort.sort(byScore).slice(0, Math.max(0, limit - strict.length))];
    return found.map(({ box, score }) => ({ box, full: false, inline: false, score, name: node.name, value: node.value }));
  };
  for (const node of ordered) {
    if (labels.get(node.id)) continue;
    const near = nodes.filter(other => other !== node && movable(other) && Math.hypot(other.x - node.x, other.y - node.y) < (compact ? 140 : 160))
      .sort((a, b) => Math.hypot(a.x - node.x, a.y - node.y) - Math.hypot(b.x - node.x, b.y - node.y)).slice(0, compact ? 8 : 6);
    const groups = [...near.map(a => [a]), ...near.flatMap((a, i) => near.slice(i + 1).map(b => [a, b]))];
    let done = false;
    for (const group of groups) {
      const theirs = group.map(other => labels.get(other.id));
      group.forEach(other => put(other.id, null));
      for (const mine of spots(node, compact ? 12 : 8, compact ? SLIDES : undefined)) {
        put(node.id, mine);
        for (const order of group.length === 2 ? [group, [group[1], group[0]]] : [group]) {
          const [first, second] = order;
          for (const one of [choose(first, true), ...spots(first, 6, compact ? SLIDES : undefined)]) {
            if (!one) continue;
            put(first.id, one);
            const two = second ? choose(second, true) : true;
            if (two) { if (second) put(second.id, two); done = true; break; }
            put(first.id, null);
          }
          if (done) break;
        }
        if (done) break;
        put(node.id, null);
      }
      if (done) break;
      group.forEach((other, i) => put(other.id, theirs[i]));
    }
  }
  // Last, a label still left off looks at each spot it could take and at the
  // labels standing in that spot's way: overlapping it, or with a leader that
  // would cross its own. It takes a spot that one to three labels block, and
  // those labels find new spots, in any order; one that finds none may in turn
  // move up to two labels in its own way. Same rule: every label fits, by name
  // at least, or nothing moves. Each spot may slide a few pixels. On wide
  // charts, where a mark deep in a cluster may have only a narrow way out
  // between its neighbours' marks, it also looks between the usual bearings
  // (every 7.5°), and a crossing leader is no obstacle, since wide charts
  // allow crossings in the last resort.
  // A placed label stands in a spot's way when it overlaps the spot, when
  // either leader runs through the other label or, on phones, when the two
  // leaders cross.
  const blocks = ({ box, end, long, span }, node, prior) => {
    const other = prior.node, theirs = prior.info;
    return (!apart(span, theirs.span) && (overlapArea(box, prior.box) > 0 || (long && hitsBox(node, end, prior.box)) || (theirs.long && hitsBox(other, theirs.end, box))))
      || (compact && long && theirs.long && segmentsCross(node, end, other, theirs.end));
  };
  const blockedBy = (node, list, prior) => indexed(list, 'blocks', prior, info => blocks(info, node, prior));
  const orders = list => list.length < 2 ? [list] : list.flatMap((first, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map(rest => [first, ...rest]));
  const restore = saved => { for (const [id, label] of saved) put(id, label); };
  const rescue = (node, depth, held, grid = 6) => {
    const most = depth ? 3 : 2, options = [];
    const list = listed(node, 'rescue', () => {
      const w = measure(node.name, 'map-label') + (compact ? 8 : 4), h = compact ? 17 : 20, steps = [...reach, ...farReach];
      return [...candidatesFor(node, w, h, steps), ...bearingsFor(node, w, h, steps, compact ? 16 : 48)].flatMap(base => SLIDES.map(([dx, dy]) => {
        const box = { ...base, x: clamp(base.x + dx, area.left, area.right - w), y: clamp(base.y + dy, area.top, area.bottom - h) };
        return { box, dx, dy, info: leaderOf(node, box) };
      }));
    });
    // The labels in each spot's way. The spot is weighed with those labels
    // lifted and then put back, which moves them to the end of the placed
    // order, so each spot lists them in the order of the moment.
    const inWay = [];
    for (const prior of placed.values()) if (prior.id !== node.id) for (const index of blockedBy(node, list, prior)) (inWay[index] ??= []).push(prior.id);
    for (let index = 0; index < list.length; index++) {
      const { box, dx, dy } = list[index], ids = inWay[index];
      if (!ids || ids.length > most || ids.some(id => held.has(id))) continue;
      if (ids.length > 1) ids.sort((a, b) => placed.get(a).turn - placed.get(b).turn);
      const theirs = ids.map(id => labels.get(id).box);
      ids.forEach(id => placed.delete(id));
      const fits = [STRICT, compact ? PHONE_LAST_RESORT : RELAXED].some(rules => valid(box, node, rules, farLimit));
      ids.forEach((id, i) => place(id, theirs[i]));
      if (fits) options.push({ box, ids, score: ids.length * 100 + box.preference + Math.abs(dx) + Math.abs(dy) });
    }
    options.sort((a, b) => a.score - b.score);
    const tried = new Set();
    for (const { box, ids } of options) {
      const key = ids.join(',') + ':' + Math.round(box.x / grid) + ',' + Math.round(box.y / grid);
      if (tried.has(key)) continue;
      if (tried.size >= (depth ? 12 : 4)) break;
      tried.add(key);
      const saved = new Map(labels);
      ids.forEach(id => put(id, null));
      put(node.id, { box, full: false, inline: false, score: 0, name: node.name, value: node.value });
      const hold = new Set([...held, node.id]);
      for (const order of orders(ids.map(id => nodeById.get(id)))) {
        const before = new Map(labels);
        const fitted = order.every(other => {
          const spot = choose(other, true) ?? spots(other, 1, compact ? SLIDES : undefined)[0];
          if (spot) { put(other.id, spot); return true; }
          return depth > 0 && rescue(other, depth - 1, hold, grid);
        });
        if (fitted) return true;
        restore(before);
      }
      restore(saved);
    }
    return false;
  };
  for (const node of ordered) if (!labels.get(node.id)) rescue(node, 1, new Set(pinnedIds));
  // A label still left off tries once more, counting spots within about 24px
  // of each other as one. Its tries are limited, and slides of one spot can
  // use them all up before it reaches a different spot whose labels in the
  // way can move. Labels that already fit are not touched by this pass.
  for (const node of ordered) if (!labels.get(node.id)) rescue(node, 1, new Set(pinnedIds), 24);
  // Figures: a label showing only its name may borrow a neighbour's spot for
  // its value, as long as the neighbour finds another spot that costs it
  // neither its own value nor a leader it did not need. Either both labels
  // keep what they had, plus this one's value, or nothing moves.
  if (!compact) for (const node of ordered) {
    const mine = labels.get(node.id);
    if (!mine || mine.full || !node.value || nameOnly.has(node.id)) continue;
    const neighbours = nodes.filter(other => other !== node && movable(other) && Math.hypot(other.x - node.x, other.y - node.y) < 160)
      .sort((a, b) => Math.hypot(a.x - node.x, a.y - node.y) - Math.hypot(b.x - node.x, b.y - node.y));
    for (const other of neighbours) {
      const theirs = labels.get(other.id);
      put(other.id, null); put(node.id, null);
      const next = choose(node);
      if (next?.full) {
        put(node.id, next);
        const moved = choose(other);
        if (moved && (moved.full || !theirs.full) && (leaderShown(other, theirs.box, compact) || !leaderShown(other, moved.box, compact))) { put(other.id, moved); break; }
      }
      put(node.id, mine); put(other.id, theirs);
    }
  }
  // Last, a label still showing only its name tries for its figure once more,
  // now allowed a short leader: boxed in by neighbours on every side, the
  // figure a few pixels out beats no figure at all.
  // If even that finds no gap, it may borrow the spot of the neighbour in its
  // way, as long as that neighbour keeps its own figure (at the end of a short
  // leader at most). Either both labels show their figures or nothing moves.
  if (!compact) for (const node of ordered) {
    const mine = labels.get(node.id);
    if (!mine || mine.full || !node.value || nameOnly.has(node.id)) continue;
    put(node.id, null);
    const next = choose(node, false, true);
    if (next?.full) { put(node.id, next); continue; }
    let done = false;
    const neighbours = nodes.filter(other => other !== node && movable(other) && Math.hypot(other.x - node.x, other.y - node.y) < 160)
      .sort((a, b) => Math.hypot(a.x - node.x, a.y - node.y) - Math.hypot(b.x - node.x, b.y - node.y));
    for (const other of neighbours) {
      const theirs = labels.get(other.id);
      put(other.id, null);
      const borrowed = choose(node, false, true);
      if (borrowed?.full) {
        put(node.id, borrowed);
        let moved = choose(other);
        if (!(moved && (moved.full || !theirs.full))) moved = choose(other, false, true);
        if (moved && (moved.full || !theirs.full)) { put(other.id, moved); done = true; break; }
        put(node.id, null);
      }
      put(other.id, theirs);
    }
    if (!done) put(node.id, mine);
  }
  // A figure boxed in by two neighbours at once: both may move, and this
  // label and the first neighbour may each take a next-best spot. Same rule:
  // every label keeps what it had, plus this one's figure, or nothing moves.
  // A moved neighbour keeps its figure and gains no leader beyond a short one.
  const figureSpots = (node, limit) => {
    const list = listed(node, 'figure', () => {
      const nameWidth = measure(node.name, 'map-label'), valueWidth = measure(node.value, 'value-label'), all = [];
      for (const [w, h, valueDx] of [[Math.max(nameWidth, valueWidth) + 6, 36], [nameWidth + INLINE_GAP + valueWidth + 6, 20, 3 + nameWidth + INLINE_GAP]]) {
        // Each spot may also slide a few pixels: in a crowd the gap can be a pixel off the usual spots.
        for (const base of [...candidatesFor(node, w, h, reach), ...bearingsFor(node, w, h, reach)]) for (const [dx, dy] of SLIDES) {
          const box = { ...base, x: clamp(base.x + dx, area.left, area.right - w), y: clamp(base.y + dy, area.top, area.bottom - h), preference: base.preference + (Math.abs(dx) + Math.abs(dy)) * .2 };
          if (gapTo(node, box) <= SHORT_LEADER && usable(leaderOf(node, box), nearLimit)) all.push({ box, valueDx, info: leaderOf(node, box) });
        }
      }
      return all;
    });
    const { near, longs } = around(node, list), found = [];
    list.forEach(({ box, valueDx }, index) => {
      const close = near[index] ?? [];
      if (valid(box, node, RELAXED, nearLimit, close, longs)) found.push({ box, full: true, inline: valueDx != null, valueDx, score: box.preference + cost(box, node, node.id, close, longs), name: node.name, value: node.value });
    });
    return found.sort((a, b) => a.score - b.score).slice(0, limit);
  };
  const keeps = (other, before, after) => !!after && (after.full || !before.full)
    && (leaderShown(other, before.box, compact) || gapTo(other, after.box) <= SHORT_LEADER);
  if (!compact) for (const node of ordered) {
    const mine = labels.get(node.id);
    if (!mine || mine.full || !node.value || nameOnly.has(node.id)) continue;
    // The labels in the way are the ones nearest this mark, wherever their own marks are.
    const reachOf = other => gapTo(node, labels.get(other.id).box);
    const near = nodes.filter(other => other !== node && movable(other) && reachOf(other) < 120)
      .sort((a, b) => reachOf(a) - reachOf(b)).slice(0, 6);
    const groups = [...near.map(a => [a]), ...near.flatMap((a, i) => near.slice(i + 1).map(b => [a, b]))];
    let done = false;
    for (const group of groups) {
      const theirs = group.map(other => labels.get(other.id));
      put(node.id, null); group.forEach(other => put(other.id, null));
      for (const next of figureSpots(node, 6)) {
        put(node.id, next);
        for (const order of group.length === 2 ? [group, [group[1], group[0]]] : [group]) {
          const [first, second] = order, before = theirs[group.indexOf(first)];
          const firstOptions = [choose(first), choose(first, false, true), ...(before.full ? figureSpots(first, 4) : spots(first, 4, SLIDES))];
          for (const one of firstOptions) {
            if (!keeps(first, before, one) || collision(one.box, first.id) > 12) continue;
            put(first.id, one);
            if (!second) { done = true; break; }
            const was = theirs[group.indexOf(second)];
            const two = [choose(second), choose(second, false, true), ...(was.full ? figureSpots(second, 4) : spots(second, 4))]
              .find(option => keeps(second, was, option) && collision(option.box, second.id) <= 12);
            if (two) { put(second.id, two); done = true; break; }
            put(first.id, null);
          }
          if (done) break;
        }
        if (done) break;
        put(node.id, null);
      }
      if (done) break;
      put(node.id, mine); group.forEach((other, i) => put(other.id, theirs[i]));
    }
  }
  const hidden = [...labels.values()].filter(label => !label).length;

  // Untangle: where two leader lines cross, try swapping their labels' places.
  // A swap must leave both labels valid, not merely lower the total cost.
  const labelled = nodes.filter(node => movable(node));
  const total = () => {
    let sum = 0;
    for (const { id, box } of placed.values()) sum += cost(box, nodeById.get(id), id) + collision(box, id) * 20;
    return sum;
  };
  const moveTo = (box, target, node) => ({ ...box, x: clamp(target.x + target.w / 2 < node.x ? target.x + target.w - box.w : target.x, area.left, area.right - box.w), y: clamp(target.y + (target.h - box.h) / 2, area.top, area.bottom - box.h) });
  for (let pass = 0; pass < 3; pass++) {
    let swapped = false;
    for (let i = 0; i < labelled.length; i++) for (let j = i + 1; j < labelled.length; j++) {
      const a = labelled[i], b = labelled[j], la = labels.get(a.id), lb = labels.get(b.id);
      if (!segmentsCross(a, leaderEnd(a, la.box), b, leaderEnd(b, lb.box))) continue;
      const before = total();
      const nextA = moveTo(la.box, lb.box, b), nextB = moveTo(lb.box, la.box, a);
      place(a.id, nextA); place(b.id, nextB);
      if (!ambiguous(a, nextA) && !ambiguous(b, nextB) && valid(nextA, a, RELAXED) && valid(nextB, b, RELAXED) && total() < before) {
        la.box = nextA; lb.box = nextB; swapped = true;
      } else { place(a.id, la.box); place(b.id, lb.box); }
    }
    if (!swapped) break;
  }
  return { labels, hidden };
}
