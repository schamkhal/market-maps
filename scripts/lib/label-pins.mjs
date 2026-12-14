// Labels placed by hand, checked in Node (npm run validate, the arranging
// tool's save). The page lays out the desktop map at the design width and
// draws each pin relative to its own mark (templates/label-layout.mjs); this
// lays the map out the same way, with text widths estimated from the fonts
// (text-widths.mjs), and lists every pin that breaks a rule in some view.
// On the site such a pin is placed automatically until it is moved, unless
// the owner saved it anyway (`keep`).
import { markRadius, bubbleRadius, labelFor, valueLabel, MAX_RADIUS, SIZES, separateTies } from '../../templates/map-model.mjs';
import { chartFrame, quadrantLabels, pinnedLabels, DESIGN_WIDTH, DESIGN_MIN, OFF_MAP } from '../../templates/label-layout.mjs';
import { toPagePayload } from './site.mjs';
import { measureText } from './text-widths.mjs';

export const verticalAxes = market => [market.axes?.y?.key, market.axes?.yAlt?.key].filter(Boolean);

// The marks in a frame of the given width, as templates/map.js lays them out
// (layoutFrame, layoutNodes): from DESIGN_MIN up, every frame shows the one
// layout at DESIGN_WIDTH, scaled; a narrower frame is laid out at its width.
// `pinned`: whether the owner's hand-placed labels apply there (they belong
// to the design layout only).
export function layoutAt(doc, axis, size, width = DESIGN_WIDTH) {
  const rows = toPagePayload(doc), xKey = doc.market.axes.x.key;
  const frame = chartFrame(width >= DESIGN_MIN ? DESIGN_WIDTH : width, MAX_RADIUS, rows.length), { W, H, m, compact, maxRadius } = frame;
  const max = Math.max(0, ...rows.filter(c => c.cls !== 'platform').map(c => c[size] || 0)) || 1;
  const nodes = rows.map(c => ({
    id: c.id, name: labelFor(c), value: valueLabel(c, size),
    x: m.l + c[xKey] / 100 * (W - m.l - m.r), y: H - m.b - c[axis] / 100 * (H - m.t - m.b), xScore: c[xKey], yScore: c[axis],
    r: markRadius(c, size, max, maxRadius), dot: bubbleRadius(c, size, max, maxRadius), square: c.cls === 'platform',
  }));
  separateTies(nodes, { shareCircles: compact });
  const fixed = quadrantLabels({ names: doc.market.quadrants?.[axis], W, H, m, compact, measure: measureText }).map(q => q.box);
  return { frame, nodes, fixed, pinned: W === DESIGN_WIDTH };
}
// The marks at the design width, where the hand-placed labels apply.
export const designLayout = (doc, axis, size) => layoutAt(doc, axis, size, DESIGN_WIDTH);

// The positions of one view: a vertical axis at one bubble size. Each view
// keeps its own (market.labelPins[axis][size][id]).
export const viewPins = (market, axis, size) => {
  const here = market.labelPins?.[axis]?.[size];
  return here && typeof here === 'object' && Object.keys(here).length ? here : null;
};

// Every pin that breaks a rule, by vertical axis and bubble size:
// [{ axis, size, id, name, problems, kept }]. `kept`: the owner saved it anyway,
// so the site draws it where it was put.
export function checkPins(doc) {
  const axes = verticalAxes(doc.market), found = [];
  for (const axis of Object.keys(doc.market.labelPins ?? {}).filter(key => axes.includes(key))) for (const size of SIZES) {
    const pins = viewPins(doc.market, axis, size);
    if (!pins) continue;
    const { frame: { W, H, m }, nodes, fixed } = designLayout(doc, axis, size);
    const { broken } = pinnedLabels({ nodes, pins, W, H, m, measure: measureText, fixed });
    for (const [id, problems] of broken) found.push({ axis, size, id, name: nodes.find(node => node.id === id)?.name ?? id, problems,
      kept: !!pins[id]?.keep && !problems.includes(OFF_MAP) });
  }
  return found;
}
