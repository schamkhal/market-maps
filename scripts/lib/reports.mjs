/**
 * Ready-made reports for refreshes and reassessments, so a session reads one
 * short report instead of a 200 KB data file. Each returns { data, text }.
 *
 *   companyReport  one company: funding, scores against the rubric anchors, evidence, sources
 *   peersReport    every company on an axis grouped by the anchor it meets, with rationales
 *   roundsReport   the rounds counted in a map's 12-month total, and those left out
 *   layoutReport   hidden labels, overlapping marks and marks outside the plot (desktop)
 *   planReport     what a refresh must read, from the watch, the ledger and the check dates
 *
 * Nothing here writes data or touches the site.
 */
import { configureCategories, SIZES, rubricSteps, money, totalMoney } from '../../templates/map-model.mjs';
import { placeLabels, pinnedLabels, DESIGN_WIDTH, DESIGN_MIN } from '../../templates/label-layout.mjs';
import { layoutAt, viewPins } from './label-pins.mjs';
import { measureText } from './text-widths.mjs';
import { raisedInLastYear, isFundingRound, COUNTED } from './funding.mjs';
import { readings, urlKey, volatility, watchConfirmed, WATCH_ACTIONS, FULL_READ_DAYS, WATCH_FRESH_DAYS, NEWS_DAYS, daysBetween, today } from './research.mjs';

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
    return { axis: axis.key, label: axis.label, score: s.score, meets: met, next, rationale: s.rationale, product: s.product ?? null, evidence: s.evidence ?? [] };
  });
  const lines = [
    `${c.name} — ${market} › ${c.id}`,
    `${c.class} · ${c.category} · ${c.website}`,
    `last verified ${c.lastVerified ?? 'never'} · snapshot ${doc.market.asOf}${c.locked?.length ? ` · locked: ${c.locked.join(', ')}` : ''}`,
    '', ...fundingLines(c),
  ];
  for (const s of scores) {
    lines.push('', `${s.axis} ${s.score} — ${s.label}`);
    if (s.meets) lines.push(`  meets ${s.meets.score}: ${s.meets.text}`);
    if (s.next) lines.push(`  next  ${s.next.score}: ${s.next.text}`);
    lines.push(`  rationale: ${s.rationale}`);
    lines.push(s.product || s.evidence.length ? `  product: ${s.product ?? '—'} · evidence: ${s.evidence.join(', ') || '—'}` : '  product and evidence: not recorded yet');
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

// The money fields a funding check needs, so it never has to open the map
// file: the total and its source, every round with its investors, note and
// sources, and which of these the owner has locked.
function fundingLines(c) {
  const locks = new Set(c.locked ?? []);
  const lock = (...paths) => paths.some(p => locks.has(p)) ? ' [locked]' : '';
  const cite = s => s ? `${s.publisher}, ${s.date} ${s.url}` : 'no source';
  const names = list => list?.length ? list.join(', ') : '—';
  const round = (r, prefix) => {
    const head = `${r.date ?? 'undated'} ${r.series ?? '—'} ${r.amountUsd != null ? money(r.amountUsd) : 'undisclosed'} (${r.confidence})`
      + (r.newMoneyUsd != null ? ` · new money ${money(r.newMoneyUsd)}` : '')
      + (r.postMoneyUsd != null ? ` · post-money ${money(r.postMoneyUsd)} (${r.postMoneyConfidence ?? r.confidence}${r.postMoneyBasis && r.postMoneyBasis !== 'round' ? `, ${r.postMoneyBasis}` : ''})` : '');
    const out = [`${head}${prefix ? lock(...['series', 'amountUsd', 'date', 'postMoneyUsd'].map(f => `${prefix}.${f}`)) : ''}`,
      `  leads: ${names(r.leads)}${prefix ? lock(`${prefix}.leads`) : ''} · others: ${names(r.otherInvestors)}${prefix ? lock(`${prefix}.otherInvestors`) : ''}`,
      `  source: ${cite(r.source)}`];
    if (r.closedOn || r.reportedOn) out.push(`  ${[r.closedOn && `closed ${r.closedOn}`, r.reportedOn && `first reported ${r.reportedOn}`].filter(Boolean).join(' · ')}`);
    if (r.postMoneySource) out.push(`  valuation source: ${cite(r.postMoneySource)}`);
    if (r.note) out.push(`  note: ${r.note}`);
    return out;
  };
  const m = c.metrics ?? {};
  const earlier = c.earlierRounds ?? [];
  return [
    'Funding:',
    `  total: ${m.totalRaisedUsd != null ? money(m.totalRaisedUsd) : 'not disclosed'} (${m.totalRaisedConfidence ?? 'no confidence set'})${lock('metrics.totalRaisedUsd')} — ${cite(m.totalRaisedSource)}`,
    ...round(c.lastRound, 'lastRound').map((line, i) => (i ? '    ' : '  last round: ') + line),
    `  earlier rounds (${earlier.length})${lock('earlierRounds')}${earlier.length ? ':' : ''}`,
    ...earlier.flatMap(r => round(r, null).map(line => '    ' + line)),
  ];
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

// How firm a counted figure is and where it comes from, on one line.
const roundDetail = x => [
  x.confidence === 'manual' ? 'entered manually' : x.confidence,
  x.headlineUsd != null ? `new money of a ${money(x.headlineUsd)} round` : null,
  x.source ? [x.source.publisher, x.source.date].filter(Boolean).join(', ') || 'source without a publisher' : x.confidence === 'manual' ? null : 'no source',
  x.closedOn ? `closed ${x.closedOn}` : null,
  x.reportedOn ? `first reported ${x.reportedOn}` : null,
].filter(Boolean).join(' · ');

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
    ...r.rounds.map(x => `  ${x.date}  ${money(x.amountUsd).padStart(7)}  ${x.name} — ${x.series}\n${' '.repeat(23)}${roundDetail(x)}`),
  ];
  if (left.length) lines.push('  not counted:', ...left.map(x => `  ${x.date}  ${(x.amountUsd != null ? money(x.amountUsd) : '—').padStart(7)}  ${x.name} — ${x.series ?? '?'} (${x.reason})`));
  return { data: { ...r, left }, text: lines.join('\n') };
}

// ── Layout ───────────────────────────────────────────────────────────────

// Phones show the list only, so the map is laid out at desktop widths: the
// design layout every frame from DESIGN_MIN (1080) up shows, scaled, with the
// owner's hand-placed labels, and two narrower frames laid out at their width.
export const LAYOUT_WIDTHS = [DESIGN_WIDTH, 960, 720];
const boxHitsCircle = (box, x, y, r) => Math.hypot(x - Math.max(box.x, Math.min(x, box.x + box.w)), y - Math.max(box.y, Math.min(y, box.y + box.h))) < r - 0.5;
const boxesOverlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

// The same marks, platform squares, hand-placed labels and placer the page
// uses (label-pins.mjs layoutAt), with text widths taken from the fonts'
// metrics (text-widths.mjs) rather than measured in a browser.
export function layoutOnce(doc, { width, axis, size }) {
  configureCategories(doc.market.categories, doc.market.allDescription);
  const { frame: { W, H, m, compact }, nodes, fixed, pinned: pinsApply } = layoutAt(doc, axis, size, width);
  const measure = measureText;
  const { pinned } = pinnedLabels({ nodes, pins: pinsApply ? viewPins(doc.market, axis, size) : null, W, H, m, measure, fixed });
  const { labels } = placeLabels({ nodes, W, H, m, compact, measure, fixed, pinned });
  const placed = nodes.map(node => ({ node, label: labels.get(node.id) })).filter(p => p.label);
  const name = node => node.name;
  const overlapping = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j];
    if (Math.hypot(a.x - b.x, a.y - b.y) < a.dot + b.dot - 1) overlapping.push(`${a.name} / ${b.name}`);
  }
  return {
    width, axis, size, laidOutAt: W, pinned: pinned.size,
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
  const lines = [`${doc.market.id} (${doc.companies.length} companies) — label widths from font metrics; frames from ${DESIGN_MIN}px show the ${DESIGN_WIDTH} layout`,
    '  width  y axis        size       pinned  hidden  name-only  outside  marks overlap  labels on marks  labels overlap  left of axis'];
  for (const r of runs) {
    lines.push(`  ${String(r.width).padEnd(5)}  ${r.axis.padEnd(12)}  ${r.size.padEnd(9)}  ${String(r.pinned).padStart(6)}  ${String(r.hidden.length).padStart(6)}  ${String(r.nameOnly).padStart(9)}  ${String(r.outside.length).padStart(7)}  ${String(r.overlapping.length).padStart(13)}  ${String(r.labelsOnMarks.length).padStart(15)}  ${String(r.labelsOverlapping.length).padStart(14)}  ${String(r.leftOfAxis.length).padStart(12)}`);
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
// The day every page listed for a company had last been read: for each page,
// the newest ledger reading or check of it, and the oldest of those. null
// when a listed page has never been read. Reading one page does not reset the
// month for the whole company (lastVerified is the newest check of any page).
function lastFullRead(c, pages, entries) {
  if (!pages.length) return null;
  const readOn = new Map();
  const note = (url, date) => { const key = urlKey(url); if (date && (!readOn.has(key) || date > readOn.get(key))) readOn.set(key, date); };
  for (const e of entries) if (e.company === c.id && e.result !== 'blocked') note(e.url, e.read);
  for (const check of c.checks ?? []) note(check.url, check.date);
  const dates = pages.map(page => readOn.get(urlKey(page.url)) ?? null);
  return dates.includes(null) ? null : dates.sort()[0];
}
// A locked path covers the fields under it: a lock on lastRound.amountUsd
// covers that field, a lock on earlierRounds covers earlierRounds.0.amountUsd.
const lockedBy = (c, field) => (c.locked ?? []).find(path => field === path || field.startsWith(`${path}.`)) ?? null;

export function planReport(doc, research = {}, { now = today() } = {}) {
  const market = doc.market.id;
  const registry = research.sources?.[market], state = research.watch?.[market];
  const entries = (research.ledger?.entries ?? []).filter(e => e.market === market);
  const lastRun = state?.runs?.at(-1)?.date ?? null;
  // Watch results speak for WATCH_FRESH_DAYS; an older run says nothing about today.
  const runAge = lastRun ? daysBetween(lastRun, now) : null;
  const staleRun = runAge != null && runAge > WATCH_FRESH_DAYS;
  const companies = doc.companies.map(c => {
    const all = registry?.companies?.[c.id]?.pages ?? [];
    const listed = all.filter(page => page.watch !== false);
    // Pages the watch never fetches (watch: false) are read by hand every refresh.
    const byHand = all.filter(page => page.watch === false).map(page => ({ url: page.url, kind: page.kind, status: 'read by hand', action: 'not watched: read it by hand' }));
    const pages = listed.map(page => {
      const record = state?.pages?.[urlKey(page.url)];
      const status = staleRun ? 'watch out of date' : record && record.checked === lastRun ? record.status : 'not watched';
      const action = status === 'watch out of date' ? `the last watch run is ${runAge} days old: read it`
        : status === 'not watched' ? (lastRun ? 'not in the last watch run: read it' : 'no watch run yet: read it') : WATCH_ACTIONS[status];
      return { url: page.url, kind: page.kind, status, action };
    });
    // A stable fact is re-read only when the newest ledger entry for it
    // contradicts the map. A locked field the ledger contradicts is the
    // owner's call, whatever kind of field it is: it is always listed.
    const newest = new Map();
    for (const e of entries.filter(e => e.company === c.id && e.field)) {
      if (!newest.has(e.field) || e.read >= newest.get(e.field).read) newest.set(e.field, e);
    }
    const contradictions = [...newest.values()].filter(e => e.result === 'contradicts');
    const contradicted = contradictions.filter(e => volatility(e.field) === 'stable' && !lockedBy(c, e.field));
    const lockedConflicts = contradictions.filter(e => lockedBy(c, e.field)).map(e => ({ ...e, lock: lockedBy(c, e.field) }));
    const fullReadOn = all.length ? lastFullRead(c, all, entries) : c.lastVerified ?? null;
    const age = fullReadOn ? daysBetween(fullReadOn, now) : null;
    return {
      id: c.id, name: c.name, lastVerified: c.lastVerified, lastFullRead: fullReadOn, age,
      fullRead: age == null || age > FULL_READ_DAYS,
      confirmedOn: watchConfirmed({ registry, state, companyId: c.id, asOf: now }),
      toRead: [...pages.filter(p => p.action), ...byHand], unchanged: pages.filter(p => !p.action).length,
      listed: all.length, watched: listed.length, contradicted, lockedConflicts,
    };
  });
  const order = c => (c.fullRead ? 0 : c.toRead.length || c.contradicted.length || c.lockedConflicts.length ? 1 : c.listed ? 2 : 3);
  companies.sort((a, b) => order(a) - order(b) || b.toRead.length - a.toRead.length || a.name.localeCompare(b.name));
  const count = test => companies.filter(test).length;
  const lines = [
    `${market}: refresh plan for ${now} (last watch run: ${lastRun ?? 'none'})`,
    `  full read due (not every listed page read in ${FULL_READ_DAYS} days): ${count(c => c.fullRead)} · pages to read: ${companies.reduce((n, c) => n + c.toRead.length, 0)} at ${count(c => c.toRead.length)} companies · every page unchanged: ${count(c => c.confirmedOn)} · no source list: ${count(c => !c.listed)}`,
    `  Every company, every refresh: a news search for the last ${NEWS_DAYS} days (rounds, launches, acquisitions, shutdowns) and the`,
    '  volatile facts (shipped features, availability, traction, status). Watch results are not checks; only pages read go in `checks`.',
    '  A score reassessment reads every company\'s evidence (ledger quotes or the page) whatever the watch says.',
  ];
  if (!lastRun) lines.push(`  No watch run yet: run \`npm run watch -- --map ${market}\` first, or read every listed page.`);
  if (staleRun) lines.push(`  WARNING: the last watch run (${lastRun}) is ${runAge} days old, past the ${WATCH_FRESH_DAYS} days a run speaks for. Run \`npm run watch -- --map ${market}\` first, or read every listed page; none is taken as unchanged.`);
  const conflicts = companies.flatMap(c => c.lockedConflicts.map(e => ({ c, e })));
  if (conflicts.length) {
    lines.push('', `For the owner: the ledger contradicts ${conflicts.length} locked field${conflicts.length === 1 ? '' : 's'} (locked fields change only with the owner's say):`);
    for (const { c, e } of conflicts) lines.push(`  ${c.name} ${e.field}${e.lock !== e.field ? ` (under the lock on ${e.lock})` : ''}: ${e.claim} (${e.url}, ${e.read})`);
  }
  for (const c of companies) {
    const age = c.age == null ? 'no full read on record' : `last full read ${c.lastFullRead} (${c.age} day${c.age === 1 ? '' : 's'} ago)`;
    const newest = c.lastVerified && c.lastVerified !== c.lastFullRead ? `; newest check ${c.lastVerified}` : '';
    lines.push('', `● ${c.name} (${c.id}) — ${age}${newest}`);
    if (c.fullRead) lines.push(`    full read due: monthly cycle`);
    if (!c.listed) lines.push('    no pages listed: add them (npm run research -- sources-seed)');
    for (const page of c.toRead) lines.push(`    ${page.status}: ${page.url} — ${page.action}`);
    for (const e of c.contradicted) lines.push(`    re-verify ${e.field}: ${e.claim} (${e.url}, ${e.read})`);
    for (const e of c.lockedConflicts) lines.push(`    locked ${e.field} contradicted: ${e.claim} (${e.url}, ${e.read}) — for the owner`);
    if (c.unchanged) lines.push(`    ${c.unchanged} page${c.unchanged === 1 ? '' : 's'} unchanged since last read${c.confirmedOn ? ' (all of them)' : ''}`);
  }
  return { data: { market, now, lastRun, companies }, text: lines.join('\n') };
}
