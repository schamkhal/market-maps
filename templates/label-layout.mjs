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
//  - a placed label never covers another company's mark;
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
const gapTo = (point, box) => { const end = leaderEnd(point, box); return Math.hypot(end.x - point.x, end.y - point.y) - point.r; };
// A small mark can sit inside a bigger company's bubble (two near-identical
// scores). Its leader has to cross that bubble to reach any label, so that one
// crossing is allowed: the leader starts inside it rather than passing through.
const insideBubble = (point, other) => Math.hypot(point.x - other.x, point.y - other.y) < other.r;
export const geometry = { overlapArea, segmentsCross, segmentHitsBox, gapTo, insideBubble };
// A leader is drawn once the label sits clearly away from its mark.
export const leaderShown = (node, box, compact) => gapTo(node, box) > (compact ? 9 : 17);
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

/**
 * @param nodes   [{ id, x, y, r, name, value }] — `value` is the second line
 * @param fixed   boxes labels must avoid (quadrant names)
 * @returns {{ labels: Map<string, {box, full, name, value, score} | null>, hidden: number }}
 */
export function placeLabels(args) {
  // Names come before values. When a name cannot be placed, the labels around
  // it give up their value line (it stays in the tooltip and profile) and the
  // layout runs again, until every name fits or nothing more can be freed.
  const nameOnly = new Set();
  let result = attempt(args, nameOnly);
  for (let round = 0; round < 4 && result.hidden; round++) {
    const missing = args.nodes.filter(node => !result.labels.get(node.id));
    const before = nameOnly.size;
    for (const miss of missing) for (const other of args.nodes) {
      if (Math.hypot(other.x - miss.x, other.y - miss.y) < 120 + 60 * round) nameOnly.add(other.id);
    }
    if (nameOnly.size === before) break;
    const next = attempt(args, nameOnly);
    if (next.hidden <= result.hidden) result = next;
  }
  return { ...result, nameOnly };
}

function attempt({ nodes, W, H, m, compact, measure, fixed = [] }, nameOnly) {
  // Where a label may sit: the plot, plus the empty margin above it and to its
  // right. The left and bottom margins hold ticks and axis titles.
  const area = { left: m.l + 2, right: W - 4, top: 4, bottom: H - m.b - 2 };
  const outsidePlot = box => box.y < m.t || box.x + box.w > W - m.r;
  const marks = nodes.map(point => ({ x: point.x - point.r - 3, y: point.y - point.r - 3, w: 2 * point.r + 6, h: 2 * point.r + 6 }));
  const placed = new Map();
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const cost = (box, node, exclude) => {
    let value = 0;
    for (const [id, prior] of placed) if (id !== exclude) value += overlapArea(box, prior) * 20;
    for (const other of fixed) value += overlapArea(box, other) * 20;
    // Other companies' marks keep a 3px clearance; a label may sit right
    // against its own (2px away on desktop), so its own mark is measured bare.
    marks.forEach((mark, index) => {
      if (nodes[index] !== node) value += overlapArea(box, mark) * 12;
      else if (!box.onMark) value += overlapArea(box, { x: node.x - node.r, y: node.y - node.r, w: 2 * node.r, h: 2 * node.r }) * 12;
    });
    const end = leaderEnd(node, box);
    const length = Math.hypot(end.x - node.x, end.y - node.y);
    value += Math.max(0, length - node.r - 7) * .35;
    // A leader drawn through another label or mark reads as pointing at the wrong one.
    value += leaderConflicts(box, node, exclude) * 150;
    if (ambiguous(node, box)) value += 60;
    return value;
  };
  // Leaders that cross a mark, a label or another leader: this label's own
  // leader through others, and others' leaders through this label.
  function leaderConflicts(box, node, exclude, crossings = true) {
    const end = leaderEnd(node, box), long = Math.hypot(end.x - node.x, end.y - node.y) > node.r + 9;
    let count = 0;
    if (long) marks.forEach((mark, index) => { if (nodes[index] !== node && !insideBubble(node, nodes[index]) && segmentHitsBox(node, end, mark)) count++; });
    for (const [id, prior] of placed) {
      if (id === exclude) continue;
      if (long && segmentHitsBox(node, end, prior)) count++;
      const other = nodeById.get(id), otherEnd = leaderEnd(other, prior);
      const otherLong = Math.hypot(otherEnd.x - other.x, otherEnd.y - other.y) > other.r + 9;
      if (otherLong && segmentHitsBox(other, otherEnd, box)) count++;
      if (crossings && long && otherLong && segmentsCross(node, end, other, otherEnd)) count++;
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
    for (const [id, prior] of placed) if (id !== exclude) area += overlapArea(box, prior);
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
  const tooFar = (node, box, limit = nearLimit) => { const end = leaderEnd(node, box); return Math.hypot(end.x - node.x, end.y - node.y) > node.r + limit; };
  const coversMark = (box, node) => nodes.some(other => other !== node && overlapArea(box, { x: other.x - other.r, y: other.y - other.r, w: 2 * other.r, h: 2 * other.r }) > 4);
  // A usable spot: no label overlap, no leader through a mark, label or
  // another leader, not over another company's mark, not nearer another
  // company's mark than its own, not far from its own. A wide chart may relax
  // leader crossings and nearness rather than lose a label; narrow ones may not.
  // `crossings`: leaders may not cross. `nearness`: the label must sit nearest
  // its own mark — always (true), never (false), or only when no leader is
  // drawn ('unlessLeader'), since a leader already shows which mark it names.
  const valid = (box, node, { crossings = true, nearness = true } = {}, limit = nearLimit) => collision(box, node.id) <= 12
    && !coversMark(box, node) && !tooFar(node, box, limit)
    && leaderConflicts(box, node, node.id, crossings) === 0
    && (nearness === false || (nearness === 'unlessLeader' && leaderShown(node, box, compact)) || !ambiguous(node, box));
  const STRICT = { crossings: true, nearness: true }, RELAXED = { crossings: false, nearness: false };
  // Phones keep leaders from crossing even in the last resort.
  const PHONE_LAST_RESORT = { crossings: true, nearness: 'unlessLeader' };
  // The first pass keeps labels close and, below 1,000px, strict. The far
  // pass, for labels the first could not place, reaches further and relaxes
  // crossings and nearness (on phones, nearness only).
  // `shortLeader`: only spots within SHORT_LEADER of the mark, in all sixteen
  // directions, so a boxed-in label can reach a gap between its neighbours.
  const best = (node, w, h, far = false, shortLeader = false) => {
    const steps = far ? [...reach, ...farReach] : reach;
    const scored = [...candidatesFor(node, w, h, steps), ...(far || shortLeader ? bearingsFor(node, w, h, steps) : [])]
      .filter(box => !shortLeader || gapTo(node, box) <= SHORT_LEADER)
      .map(box => ({ box, score: box.preference + cost(box, node, node.id) })).sort((a, b) => a.score - b.score);
    const passes = far ? [STRICT, compact ? PHONE_LAST_RESORT : RELAXED] : (W >= 1000 ? [STRICT, RELAXED] : [STRICT]);
    for (const rules of passes) {
      const hit = scored.find(({ box }) => valid(box, node, rules, far ? farLimit : nearLimit));
      if (hit) return { ...hit, collides: false };
    }
    return { ...scored[0], collides: true };
  };

  // Desktop places crowded marks first; phones place the biggest first, since
  // there some labels will not fit. Each label tries its full name + value
  // form; if that only fits by colliding, a name-only form competes with it.
  const crowd = n => nodes.filter(other => other !== n && Math.hypot(other.x - n.x, other.y - n.y) < 120).length;
  const ordered = [...nodes].sort(compact ? (a, b) => b.r - a.r || crowd(b) - crowd(a) : (a, b) => crowd(b) - crowd(a) || b.r - a.r);
  const labels = new Map();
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
    if (label) placed.set(node.id, label.box);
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
      if (kept) placed.set(id, kept.box);
    }
    if (!moved) break;
  }
  // Far pass: every label still missing tries farther positions before it is dropped.
  const put = (id, label) => { labels.set(id, label); if (label) placed.set(id, label.box); else placed.delete(id); };
  for (const node of ordered) {
    if (!labels.get(node.id)) put(node.id, choose(node, true));
  }
  // Repair: a label that still has no room may borrow a neighbour's spot, as
  // long as the neighbour then finds another. Either both fit or nothing moves.
  for (const node of ordered) {
    if (labels.get(node.id)) continue;
    const neighbours = nodes.filter(other => other !== node && labels.get(other.id) && Math.hypot(other.x - node.x, other.y - node.y) < (compact ? 140 : 160))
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
    const near = nodes.filter(other => other !== node && labels.get(other.id) && Math.hypot(other.x - node.x, other.y - node.y) < (compact ? 140 : 160))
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
  const spots =(node, limit, slides = [[0, 0]]) => {
    const w = measure(node.name, 'map-label') + (compact ? 8 : 4), h = compact ? 17 : 20, steps = [...reach, ...farReach];
    const scored = [...candidatesFor(node, w, h, steps), ...bearingsFor(node, w, h, steps)]
      .flatMap(base => slides.map(([dx, dy]) => ({ ...base, x: clamp(base.x + dx, area.left, area.right - w), y: clamp(base.y + dy, area.top, area.bottom - h), preference: base.preference + (Math.abs(dx) + Math.abs(dy)) * .2 })))
      .map(box => ({ box, score: box.preference + cost(box, node, node.id) })).sort((a, b) => a.score - b.score);
    const found = [];
    for (const rules of [STRICT, compact ? PHONE_LAST_RESORT : RELAXED]) for (const spot of scored) {
      if (found.length < limit && !found.includes(spot) && valid(spot.box, node, rules, farLimit)) found.push(spot);
    }
    return found.map(({ box, score }) => ({ box, full: false, inline: false, score, name: node.name, value: node.value }));
  };
  for (const node of ordered) {
    if (labels.get(node.id)) continue;
    const near = nodes.filter(other => other !== node && labels.get(other.id) && Math.hypot(other.x - node.x, other.y - node.y) < (compact ? 140 : 160))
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
  const blockersOf = (box, node) => {
    const ids = [], end = leaderEnd(node, box), long = Math.hypot(end.x - node.x, end.y - node.y) > node.r + 9;
    for (const [id, prior] of placed) {
      if (id === node.id) continue;
      const other = nodeById.get(id), otherEnd = leaderEnd(other, prior);
      const otherLong = Math.hypot(otherEnd.x - other.x, otherEnd.y - other.y) > other.r + 9;
      if (overlapArea(box, prior) > 0 || (long && segmentHitsBox(node, end, prior)) || (otherLong && segmentHitsBox(other, otherEnd, box))
        || (compact && long && otherLong && segmentsCross(node, end, other, otherEnd))) ids.push(id);
    }
    return ids;
  };
  const orders = list => list.length < 2 ? [list] : list.flatMap((first, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map(rest => [first, ...rest]));
  const restore = saved => { for (const [id, label] of saved) put(id, label); };
  const rescue = (node, depth, held) => {
    const w = measure(node.name, 'map-label') + (compact ? 8 : 4), h = compact ? 17 : 20, steps = [...reach, ...farReach];
    const most = depth ? 3 : 2, options = [];
    for (const base of [...candidatesFor(node, w, h, steps), ...bearingsFor(node, w, h, steps, compact ? 16 : 48)]) for (const [dx, dy] of SLIDES) {
      const box = { ...base, x: clamp(base.x + dx, area.left, area.right - w), y: clamp(base.y + dy, area.top, area.bottom - h) };
      const ids = blockersOf(box, node);
      if (!ids.length || ids.length > most || ids.some(id => held.has(id))) continue;
      const theirs = ids.map(id => labels.get(id).box);
      ids.forEach(id => placed.delete(id));
      const fits = [STRICT, compact ? PHONE_LAST_RESORT : RELAXED].some(rules => valid(box, node, rules, farLimit));
      ids.forEach((id, i) => placed.set(id, theirs[i]));
      if (fits) options.push({ box, ids, score: ids.length * 100 + box.preference + Math.abs(dx) + Math.abs(dy) });
    }
    options.sort((a, b) => a.score - b.score);
    const tried = new Set();
    for (const { box, ids } of options) {
      const key = ids.join(',') + ':' + Math.round(box.x / 6) + ',' + Math.round(box.y / 6);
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
          return depth > 0 && rescue(other, depth - 1, hold);
        });
        if (fitted) return true;
        restore(before);
      }
      restore(saved);
    }
    return false;
  };
  for (const node of ordered) if (!labels.get(node.id)) rescue(node, 1, new Set());
  // Figures: a label showing only its name may borrow a neighbour's spot for
  // its value, as long as the neighbour finds another spot that costs it
  // neither its own value nor a leader it did not need. Either both labels
  // keep what they had, plus this one's value, or nothing moves.
  if (!compact) for (const node of ordered) {
    const mine = labels.get(node.id);
    if (!mine || mine.full || !node.value || nameOnly.has(node.id)) continue;
    const neighbours = nodes.filter(other => other !== node && labels.get(other.id) && Math.hypot(other.x - node.x, other.y - node.y) < 160)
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
    const neighbours = nodes.filter(other => other !== node && labels.get(other.id) && Math.hypot(other.x - node.x, other.y - node.y) < 160)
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
    const nameWidth = measure(node.name, 'map-label'), valueWidth = measure(node.value, 'value-label'), found = [];
    for (const [w, h, valueDx] of [[Math.max(nameWidth, valueWidth) + 6, 36], [nameWidth + INLINE_GAP + valueWidth + 6, 20, 3 + nameWidth + INLINE_GAP]]) {
      // Each spot may also slide a few pixels: in a crowd the gap can be a pixel off the usual spots.
      for (const base of [...candidatesFor(node, w, h, reach), ...bearingsFor(node, w, h, reach)]) for (const [dx, dy] of SLIDES) {
        const box = { ...base, x: clamp(base.x + dx, area.left, area.right - w), y: clamp(base.y + dy, area.top, area.bottom - h), preference: base.preference + (Math.abs(dx) + Math.abs(dy)) * .2 };
        if (gapTo(node, box) <= SHORT_LEADER && valid(box, node, RELAXED)) found.push({ box, full: true, inline: valueDx != null, valueDx, score: box.preference + cost(box, node, node.id), name: node.name, value: node.value });
      }
    }
    return found.sort((a, b) => a.score - b.score).slice(0, limit);
  };
  const keeps = (other, before, after) => !!after && (after.full || !before.full)
    && (leaderShown(other, before.box, compact) || gapTo(other, after.box) <= SHORT_LEADER);
  if (!compact) for (const node of ordered) {
    const mine = labels.get(node.id);
    if (!mine || mine.full || !node.value || nameOnly.has(node.id)) continue;
    // The labels in the way are the ones nearest this mark, wherever their own marks are.
    const reachOf = other => gapTo(node, labels.get(other.id).box);
    const near = nodes.filter(other => other !== node && labels.get(other.id) && reachOf(other) < 120)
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
  const labelled = nodes.filter(node => labels.get(node.id));
  const total = () => {
    let sum = 0;
    for (const [id, box] of placed) sum += cost(box, nodeById.get(id), id) + collision(box, id) * 20;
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
      placed.set(a.id, nextA); placed.set(b.id, nextB);
      if (!ambiguous(a, nextA) && !ambiguous(b, nextB) && valid(nextA, a, RELAXED) && valid(nextB, b, RELAXED) && total() < before) {
        la.box = nextA; lb.box = nextB; swapped = true;
      } else { placed.set(a.id, la.box); placed.set(b.id, lb.box); }
    }
    if (!swapped) break;
  }
  return { labels, hidden };
}
