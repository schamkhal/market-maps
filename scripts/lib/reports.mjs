/**
 * Ready-made reports for refreshes and reassessments, so a session reads one
 * short report instead of a 200 KB data file. Each returns { data, text }.
 *
 *   companyReport  one company: scores against the rubric anchors, evidence, sources
 *   peersReport    every company on an axis grouped by the anchor it meets, with rationales
 *   roundsReport   the rounds counted in a map's 12-month total, and those left out
 *   layoutReport   hidden labels, overlapping marks and marks outside the plot (desktop)
 *   planReport     what a refresh must read, from the watch, the ledger and the check dates
 *
 * Nothing here writes data or touches the site.
 */
import { configureCategories, markRadius, bubbleRadius, labelFor, valueLabel, MAX_RADIUS, SIZES, separateTies, rubricSteps, money, totalMoney } from '../../templates/map-model.mjs';
import { placeLabels, chartFrame, quadrantLabels } from '../../templates/label-layout.mjs';
import { toPagePayload } from './site.mjs';
import { raisedInLastYear, isFundingRound, COUNTED } from './funding.mjs';
import { readings, urlKey, volatility, watchConfirmed, WATCH_ACTIONS, FULL_READ_DAYS, NEWS_DAYS, daysBetween, today } from './research.mjs';

const AXIS_SLOTS = ['x', 'y', 'yAlt'];
const clip = (text, max) => !max || String(text).length <= max ? String(text) : `${String(text).slice(0, max - 1)}…`;

export function axisOf(doc, name) {
  const axes = doc.market.axes;
  const axis = axes[name] ?? AXIS_SLOTS.map(slot => axes[slot]).find(a => a?.key === name);
  if (!axis) throw new Error(`${doc.market.id} has no axis "${name}" (axes: ${AXIS_SLOTS.map(s => axes[s]?.key).filter(Boolean).join(', ')})`);
  return axis;
}

// The anchor a score meets (the highest at or below it) and the next one up.
export function anchorsAround(rubric, score) {
  const steps = rubricSteps(rubric);
  const met = steps.filter(step => step.score <= score).at(-1) ?? null;
  const next = steps.find(step => step.score > (met?.score ?? -1) && step.score > score) ?? null;
  return { met, next, steps };
}

const companyOf = (doc, id) => {
  const company = doc.companies.find(c => c.id === id);
  if (!company) throw new Error(`"${id}" is not on ${doc.market.id}`);
  return company;
};

// ── One company ──────────────────────────────────────────────────────────

export function companyReport(doc, id, research = {}, { quotes = 12 } = {}) {
  const c = companyOf(doc, id), market = doc.market.id;
  const axes = AXIS_SLOTS.map(slot => doc.market.axes[slot]).filter(Boolean);
  const evidence = (research.ledger?.entries ?? []).filter(e => e.market === market && e.company === id)
    .sort((a, b) => b.read.localeCompare(a.read));
  const state = research.watch?.[market];
  const pages = (research.sources?.[market]?.companies?.[id]?.pages ?? [])
    .map(page => ({ ...page, watch: state?.pages?.[urlKey(page.url)]?.status ?? (page.watch === false ? 'off' : 'not watched') }));
  const scores = axes.map(axis => {
    const s = c.axes[axis.key], { met, next } = anchorsAround(axis.rubric, s.score);
    return { axis: axis.key, label: axis.label, score: s.score, meets: met, next, rationale: s.rationale };
  });
  const round = c.lastRound;
  const lines = [
    `${c.name} — ${market} › ${c.id}`,
    `${c.class} · ${c.category} · ${c.website}`,
    `last verified ${c.lastVerified ?? 'never'} · snapshot ${doc.market.asOf}${c.locked?.length ? ` · locked: ${c.locked.join(', ')}` : ''}`,
    `last round: ${round.series ?? '—'} ${round.amountUsd != null ? money(round.amountUsd) : 'undisclosed'}${round.date ? ` on ${round.date}` : ''} (${round.confidence})`
      + (round.postMoneyUsd != null ? ` · post-money ${money(round.postMoneyUsd)} (${round.postMoneyConfidence ?? round.confidence})` : ''),
  ];
  for (const s of scores) {
    lines.push('', `${s.axis} ${s.score} — ${s.label}`);
    if (s.meets) lines.push(`  meets ${s.meets.score}: ${s.meets.text}`);
    if (s.next) lines.push(`  next  ${s.next.score}: ${s.next.text}`);
    lines.push(`  rationale: ${s.rationale}`);
  }
  lines.push('', `Evidence in the ledger (${evidence.length}${evidence.length > quotes ? `, newest ${quotes}` : ''}):`);
  if (!evidence.length) lines.push('  none recorded yet');
  for (const e of evidence.slice(0, quotes)) {
    lines.push(`  ${e.read} ${e.result}${e.field ? ` ${e.field}` : ''}: ${e.claim}`);
    if (e.quote) lines.push(`    "${e.quote}"`);
    lines.push(`    ${e.url}`);
  }
  lines.push('', `Sources (${pages.length}):`);
  if (!pages.length) lines.push('  none listed: run `npm run research -- sources-seed`');
  for (const page of pages) lines.push(`  ${page.kind.padEnd(8)} ${page.watch.padEnd(12)} ${page.url}`);
  const checks = [...(c.checks ?? [])].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  lines.push('', 'Latest checks:', ...checks.map(k => `  ${k.date} ${k.title} — ${k.url}`));
  return { data: { id: c.id, name: c.name, market, scores, evidence: evidence.slice(0, quotes), pages, checks }, text: lines.join('\n') };
}

// ── Companies on the same anchor ─────────────────────────────────────────

export function peersReport(doc, axisName, score = null, { width = 0 } = {}) {
  const axis = axisOf(doc, axisName);
  const { steps } = anchorsAround(axis.rubric, 0);
  const rows = doc.companies.map(c => {
    const s = c.axes[axis.key];
    return { id: c.id, name: c.name, score: s.score, anchor: anchorsAround(axis.rubric, s.score).met?.score ?? null, rationale: s.rationale };
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const target = score == null ? null : anchorsAround(axis.rubric, Number(score)).met?.score ?? null;
  const shown = score == null ? rows : rows.filter(r => r.anchor === target);
  const groups = [...new Set(shown.map(r => r.anchor))].map(anchor => ({
    anchor, text: steps.find(step => step.score === anchor)?.text ?? null, companies: shown.filter(r => r.anchor === anchor),
  }));
  const lines = [`${doc.market.id} › ${axis.key} (${axis.label})${score == null ? '' : `, companies on the ${target} anchor with ${score} marked`}`];
  for (const group of groups) {
    lines.push('', `${group.anchor} = ${group.text ?? '(no anchor)'}`);
    for (const r of group.companies) {
      lines.push(`  ${String(r.score).padStart(3)}${score != null && r.score === Number(score) ? ' ◆' : '  '} ${r.name} (${r.id})`);
      lines.push(`        ${clip(r.rationale, width)}`);
    }
  }
  return { data: { axis: axis.key, score: score == null ? null : Number(score), groups }, text: lines.join('\n') };
}

// ── Rounds in the 12-month window ────────────────────────────────────────

export function roundsReport(doc) {
  const r = raisedInLastYear(doc);
  const left = [];
  const consider = (name, round, platform = false) => {
    if (!round?.date || !(round.date > r.from && round.date <= r.to)) return;
    const amount = round.newMoneyUsd ?? round.amountUsd;
    const reason = platform ? 'platform product'
      : !isFundingRound(round) ? 'not a funding round'
      : !COUNTED.has(round.confidence) ? `${round.confidence} figure`
      : !(amount > 0) ? 'amount not disclosed' : null;
    if (reason) left.push({ name, series: round.series ?? null, date: round.date, amountUsd: amount ?? null, reason });
  };
  for (const c of doc.companies) {
    consider(c.name, c.lastRound, c.class === 'platform');
    for (const round of c.earlierRounds ?? []) consider(c.name, round, c.class === 'platform');
  }
  for (const item of doc.market.judgedExcluded ?? []) for (const round of item.rounds ?? []) consider(item.name, round);
  left.sort((a, b) => b.date.localeCompare(a.date));
  const lines = [
    `${doc.market.id}: ${totalMoney(r.totalUsd)} publicly raised from ${r.since} to ${r.to}, ${r.rounds.length} rounds by ${r.companies} companies`,
    ...r.rounds.map(x => `  ${x.date}  ${money(x.amountUsd).padStart(7)}  ${x.name} — ${x.series}`),
  ];
  if (left.length) lines.push('  not counted:', ...left.map(x => `  ${x.date}  ${(x.amountUsd != null ? money(x.amountUsd) : '—').padStart(7)}  ${x.name} — ${x.series ?? '?'} (${x.reason})`));
  return { data: { ...r, left }, text: lines.join('\n') };
}

// ── Layout ───────────────────────────────────────────────────────────────

// Phones show the list only, so the map is laid out at desktop widths.
export const LAYOUT_WIDTHS = [1160, 960, 720];
// Text widths are estimated (the browser measures the real font), so the
// counts can differ by a label or two from what a reader sees.
const measure = (text, cls) => String(text).length * (cls === 'value-label' ? 6.6 : 7.2);
const boxHitsCircle = (box, x, y, r) => Math.hypot(x - Math.max(box.x, Math.min(x, box.x + box.w)), y - Math.max(box.y, Math.min(y, box.y + box.h))) < r - 0.5;
const boxesOverlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

export function layoutOnce(doc, { width, axis, size }) {
  configureCategories(doc.market.categories, doc.market.allDescription);
  const rows = toPagePayload(doc), xKey = doc.market.axes.x.key;
  const { W, H, m, compact, maxRadius } = chartFrame(width, MAX_RADIUS, rows.length);
  const max = Math.max(0, ...rows.filter(c => c.cls !== 'platform').map(c => c[size] || 0)) || 1;
  const nodes = rows.map(c => ({
    id: c.id, name: labelFor(c), value: valueLabel(c, size),
    x: m.l + c[xKey] / 100 * (W - m.l - m.r), y: H - m.b - c[axis] / 100 * (H - m.t - m.b), xScore: c[xKey], yScore: c[axis],
    r: markRadius(c, size, max, maxRadius), dot: bubbleRadius(c, size, max, maxRadius),
  }));
  separateTies(nodes, { shareCircles: compact });
  const fixed = quadrantLabels({ names: doc.market.quadrants?.[axis], W, H, m, compact, measure }).map(q => q.box);
  const { labels } = placeLabels({ nodes, W, H, m, compact, measure, fixed });
  const placed = nodes.map(node => ({ node, label: labels.get(node.id) })).filter(p => p.label);
  const name = node => node.name;
  const overlapping = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j];
    if (Math.hypot(a.x - b.x, a.y - b.y) < a.dot + b.dot - 1) overlapping.push(`${a.name} / ${b.name}`);
  }
  return {
    width, axis, size,
    hidden: nodes.filter(node => !labels.get(node.id)).map(name),
    nameOnly: placed.filter(p => p.node.value && !p.label.full).length,
    outside: nodes.filter(n => n.x < m.l - 0.5 || n.x > W - m.r + 0.5 || n.y < m.t - 0.5 || n.y > H - m.b + 0.5).map(name),
    overlapping,
    labelsOnMarks: placed.filter(p => nodes.some(o => o !== p.node && boxHitsCircle(p.label.box, o.x, o.y, o.dot))).map(p => p.node.name),
    labelsOverlapping: placed.flatMap((p, i) => placed.slice(i + 1).filter(q => boxesOverlap(p.label.box, q.label.box)).map(q => `${p.node.name} / ${q.node.name}`)),
    leftOfAxis: placed.filter(p => p.label.box.x < m.l).map(p => p.node.name),
  };
}

export function layoutReport(doc, { widths = LAYOUT_WIDTHS, sizes = SIZES } = {}) {
  const axes = ['y', 'yAlt'].map(slot => doc.market.axes[slot]?.key).filter(Boolean);
  const runs = [];
  for (const width of widths) for (const axis of axes) for (const size of sizes) runs.push(layoutOnce(doc, { width, axis, size }));
  const lines = [`${doc.market.id} (${doc.companies.length} companies) — label widths estimated`,
    '  width  y axis        size       hidden  name-only  outside  marks overlap  labels on marks  labels overlap  left of axis'];
  for (const r of runs) {
    lines.push(`  ${String(r.width).padEnd(5)}  ${r.axis.padEnd(12)}  ${r.size.padEnd(9)}  ${String(r.hidden.length).padStart(6)}  ${String(r.nameOnly).padStart(9)}  ${String(r.outside.length).padStart(7)}  ${String(r.overlapping.length).padStart(13)}  ${String(r.labelsOnMarks.length).padStart(15)}  ${String(r.labelsOverlapping.length).padStart(14)}  ${String(r.leftOfAxis.length).padStart(12)}`);
  }
  const named = (key, title) => {
    const all = [...new Set(runs.flatMap(r => r[key]))];
    if (all.length) lines.push(`  ${title}: ${all.join(', ')}`);
  };
  named('hidden', 'hidden somewhere');
  named('outside', 'outside the plot somewhere');
  named('overlapping', 'marks overlapping somewhere');
  named('labelsOnMarks', 'labels over another mark somewhere');
  named('leftOfAxis', 'labels left of the y axis somewhere');
  return { data: runs, text: lines.join('\n') };
}

// ── Refresh plan ─────────────────────────────────────────────────────────

// For each company: is a full read due, which listed pages need reading and
// why, and which stable facts news has contradicted. Volatile facts are
// confirmed for every company at every refresh, so they are stated once.
export function planReport(doc, research = {}, { now = today() } = {}) {
  const market = doc.market.id;
  const registry = research.sources?.[market], state = research.watch?.[market];
  const entries = (research.ledger?.entries ?? []).filter(e => e.market === market);
  const lastRun = state?.runs?.at(-1)?.date ?? null;
  const companies = doc.companies.map(c => {
    const age = c.lastVerified ? daysBetween(c.lastVerified, now) : null;
    const listed = (registry?.companies?.[c.id]?.pages ?? []).filter(page => page.watch !== false);
    const pages = listed.map(page => {
      const record = state?.pages?.[urlKey(page.url)];
      const status = record && record.checked === lastRun ? record.status : 'not watched';
      return { url: page.url, kind: page.kind, status, action: status === 'not watched' ? 'not in the last watch run: read it' : WATCH_ACTIONS[status] };
    });
    // A stable fact is re-read only when the newest ledger entry for it contradicts the map.
    const newest = new Map();
    for (const e of entries.filter(e => e.company === c.id && e.field && volatility(e.field) === 'stable')) {
      if (!newest.has(e.field) || e.read >= newest.get(e.field).read) newest.set(e.field, e);
    }
    const contradicted = [...newest.values()].filter(e => e.result === 'contradicts');
    return {
      id: c.id, name: c.name, lastVerified: c.lastVerified, age,
      fullRead: age == null || age > FULL_READ_DAYS,
      confirmedOn: watchConfirmed({ registry, state, companyId: c.id, asOf: now }),
      toRead: pages.filter(p => p.action), unchanged: pages.filter(p => !p.action).length,
      listed: listed.length, contradicted,
    };
  });
  const order = c => (c.fullRead ? 0 : c.toRead.length || c.contradicted.length ? 1 : c.listed ? 2 : 3);
  companies.sort((a, b) => order(a) - order(b) || b.toRead.length - a.toRead.length || a.name.localeCompare(b.name));
  const count = test => companies.filter(test).length;
  const lines = [
    `${market}: refresh plan for ${now} (last watch run: ${lastRun ?? 'none'})`,
    `  full read due (none in ${FULL_READ_DAYS} days): ${count(c => c.fullRead)} · pages to read: ${companies.reduce((n, c) => n + c.toRead.length, 0)} at ${count(c => c.toRead.length)} companies · every page unchanged: ${count(c => c.confirmedOn)} · no source list: ${count(c => !c.listed)}`,
    `  Every company, every refresh: a news search for the last ${NEWS_DAYS} days (rounds, launches, acquisitions, shutdowns) and the`,
    '  volatile facts (shipped features, availability, traction, status). Watch results are not checks; only pages read go in `checks`.',
    '  A score reassessment reads every company\'s evidence (ledger quotes or the page) whatever the watch says.',
  ];
  if (!lastRun) lines.push(`  No watch run yet: run \`npm run watch -- --map ${market}\` first, or read every listed page.`);
  for (const c of companies) {
    const age = c.age == null ? 'never read' : `last read ${c.lastVerified} (${c.age} day${c.age === 1 ? '' : 's'} ago)`;
    lines.push('', `● ${c.name} (${c.id}) — ${age}`);
    if (c.fullRead) lines.push(`    full read due: monthly cycle`);
    if (!c.listed) lines.push('    no pages listed: add them (npm run research -- sources-seed)');
    // Before the first watch run every page is unread by the script; say so once.
    if (!lastRun && c.listed) lines.push(`    ${c.listed} page${c.listed === 1 ? '' : 's'} listed, none watched yet`);
    else for (const page of c.toRead) lines.push(`    ${page.status}: ${page.url} — ${page.action}`);
    for (const e of c.contradicted) lines.push(`    re-verify ${e.field}: ${e.claim} (${e.url}, ${e.read})`);
    if (c.unchanged) lines.push(`    ${c.unchanged} page${c.unchanged === 1 ? '' : 's'} unchanged since last read${c.confirmedOn ? ' (all of them)' : ''}`);
  }
  return { data: { market, now, lastRun, companies }, text: lines.join('\n') };
}
