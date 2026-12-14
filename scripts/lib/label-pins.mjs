// Labels placed by hand, checked in Node (npm run validate, the arranging
// tool's save). The page lays out the desktop map at the design width and
// draws each pin relative to its own mark (templates/label-layout.mjs); this
// lays the map out the same way, with text widths estimated from the fonts
// (text-widths.mjs), and lists every pin that breaks a rule in some view.
// On the site such a pin is placed automatically until it is moved, unless
// the owner saved it anyway (`keep`).
import { SIZES } from '../../templates/map-model.mjs';
import { viewFrame, viewNodes, viewQuadrants, sizeMaximum, pinnedLabels, DESIGN_WIDTH, OFF_MAP } from '../../templates/label-layout.mjs';
import { toPagePayload } from './site.mjs';
import { measureText } from './text-widths.mjs';

export const verticalAxes = market => [market.axes?.y?.key, market.axes?.yAlt?.key].filter(Boolean);

// The marks in a frame of the given width, laid out by the same functions the
// page uses (templates/label-layout.mjs: viewFrame, viewNodes, viewQuadrants).
// `pinned`: whether the owner's hand-placed labels apply there (they belong
// to the design layout only).
export function layoutAt(doc, axis, size, width = DESIGN_WIDTH) {
  const rows = toPagePayload(doc), frame = viewFrame(width, rows.length);
  const nodes = viewNodes(rows, { xKey: doc.market.axes.x.key, axis, size, frame, max: sizeMaximum(rows, size) });
  const fixed = viewQuadrants(doc.market.quadrants?.[axis], frame, measureText).map(q => q.box);
  return { frame, nodes, fixed, pinned: frame.W === DESIGN_WIDTH };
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
