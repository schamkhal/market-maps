/**
 * What the admin editor does to a company when you press Save, as a pure
 * function over the parsed market document so it can be tested.
 *
 * These rules keep hand edits honest:
 *  - A figure typed by hand (round size, valuation or total raised) is marked
 *    `manual` and locked, unless the same save attaches a new source or sets
 *    its confidence explicitly — so the site never cites an article for a
 *    number the article does not contain. A manual figure stays manual until
 *    a new source comes with it.
 *  - A source whose fields are all empty is removed rather than written as a
 *    hollow object that would read as a citation.
 *  - A field the file never had is not added just because the form showed it.
 *  - A score that moves needs a reason, and goes in the market's score log.
 *  - Correcting the latest round and recording a new one are different saves.
 *    A new round (`newRound`) first moves the current round, whole, into
 *    `earlierRounds`, where it keeps counting in the 12-month total, then
 *    starts the new round from empty fields. A correction that moves the
 *    round to a later date and changes its series or size is refused: that is
 *    a new round, and saving it as a correction would lose the old one.
 *  - Saving never moves the map's date (`market.asOf`); a refresh does.
 */

import { recordedRounds } from './validate-market.mjs';

const CONFIDENCE = ['reported', 'minimum', 'estimated', 'rumored', 'manual', 'undisclosed'];
const IDENTITY = [
  { path: 'name', label: 'Name', type: 'text' },
  { path: 'shortName', label: 'Short map label', type: 'text' },
  { path: 'company', label: 'Company', type: 'text' },
  { path: 'brand', label: 'Brand (platforms)', type: 'text' },
  { path: 'category', label: 'Category', type: 'select', options: 'categories' },
  { path: 'class', label: 'Class', type: 'select', options: ['independent', 'platform', 'acquired'] },
  { path: 'region', label: 'Region', type: 'text' },
  { path: 'website', label: 'Website', type: 'text' },
  { path: 'hq', label: 'HQ', type: 'text' },
  { path: 'description', label: 'Description', type: 'textarea' },
  { path: 'founded', label: 'Founded', type: 'number' },
  { path: 'parent', label: 'Parent (platforms)', type: 'textarea' },
  { path: 'traction', label: 'Traction', type: 'text' },
];
const ROUND = [
  { path: 'lastRound.series', label: 'Round', type: 'text' },
  { path: 'lastRound.amountUsd', label: 'Round size (USD)', type: 'number' },
  { path: 'lastRound.postMoneyUsd', label: 'Post-money (USD)', type: 'number' },
  { path: 'lastRound.date', label: 'Round date (the day it was announced)', type: 'date' },
  { path: 'lastRound.closedOn', label: 'Closed on (if not the day it was announced)', type: 'date' },
  { path: 'lastRound.reportedOn', label: 'First reported on (if before it was announced)', type: 'date' },
  { path: 'lastRound.confidence', label: 'Round confidence', type: 'select', options: CONFIDENCE },
  { path: 'lastRound.postMoneyConfidence', label: 'Valuation confidence', type: 'select', options: [['', '— same as the round'], ...CONFIDENCE] },
  { path: 'lastRound.note', label: 'Valuation note', type: 'textarea' },
  { path: 'lastRound.source.url', label: 'Round source URL', type: 'text' },
  { path: 'lastRound.source.publisher', label: 'Round source publisher', type: 'text' },
  { path: 'lastRound.source.date', label: 'Round source date', type: 'date' },
  { path: 'lastRound.postMoneySource.url', label: 'Valuation source URL (if not the round\'s)', type: 'text' },
  { path: 'lastRound.postMoneySource.publisher', label: 'Valuation source publisher', type: 'text' },
  { path: 'lastRound.postMoneySource.date', label: 'Valuation source date', type: 'date' },
];
const METRICS = [
  { path: 'metrics.totalRaisedUsd', label: 'Total raised (USD)', type: 'number' },
  { path: 'metrics.totalRaisedConfidence', label: 'Total raised confidence', type: 'select', options: [['', '— not recorded'], ...CONFIDENCE] },
  { path: 'metrics.totalRaisedSource.url', label: 'Total raised source URL', type: 'text' },
  { path: 'metrics.totalRaisedSource.publisher', label: 'Total raised publisher', type: 'text' },
  { path: 'metrics.totalRaisedSource.date', label: 'Total raised source date', type: 'date' },
];

// Not a company field: the reason logged in market.scoreLog when a score moves.
export const SCORE_REASON = '_scoreReason';
const EDITOR_NOTE = 'Edited in the admin editor.';

// Score fields follow the market's own axes.
export function editableFields(market) {
  const axes = [market.axes?.x, market.axes?.y, market.axes?.yAlt].filter(Boolean);
  const scores = axes.flatMap(axis => [
    { path: `axes.${axis.key}.score`, label: axis.short || axis.label, type: 'range' },
    { path: `axes.${axis.key}.rationale`, label: `${axis.short || axis.label} — why`, type: 'textarea' },
    { path: `axes.${axis.key}.product`, label: `${axis.short || axis.label} — product and version scored`, type: 'text', optional: true },
    { path: `axes.${axis.key}.evidence`, label: `${axis.short || axis.label} — evidence (check URLs, one per line)`, type: 'lines', optional: true },
  ]);
  const reason = { path: SCORE_REASON, label: 'Why the score changed (logged; needed when a score moves)', type: 'textarea' };
  return [...IDENTITY, ...scores, reason, ...ROUND, ...METRICS];
}

const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function set(o, p, v) {
  const keys = p.split('.'), last = keys.pop();
  let cur = o;
  for (const k of keys) { if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = {}; cur = cur[k]; }
  cur[last] = v;
}
function remove(o, p) {
  const keys = p.split('.'), last = keys.pop();
  const parent = get(o, keys.join('.')) ?? (keys.length ? undefined : o);
  if (parent && typeof parent === 'object') delete parent[last];
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const usd = n => `$${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })}M`;
// A round slot with nothing in it yet (no series, size or date) has nothing to keep.
const emptyRound = r => !r || (!r.date && r.amountUsd == null && (!r.series || /^undisclosed$/i.test(r.series)));

// Moves the current latest round into the funding history and starts an empty
// one. The old round's locks keep protecting it there: they become a lock on
// `earlierRounds`, which lets rounds be added but not changed (rule 5).
function startNewRound(c, notes) {
  const old = c.lastRound;
  if (!emptyRound(old)) {
    if (!old.date) throw new Error(`The current round (${old.series || 'no series'}) has no date, so it cannot go into the funding history: correct its date first, then record the new round`);
    if (!old.series) throw new Error('The current round has no series name, so it cannot go into the funding history: name it first, then record the new round');
    c.earlierRounds = [{ ...structuredClone(old), source: old.source ?? null }, ...(c.earlierRounds ?? [])];
    notes.push(`${old.series} of ${old.date} moved into the funding history`);
    const roundLocks = (c.locked ?? []).filter(p => p.startsWith('lastRound.'));
    if (roundLocks.length) {
      c.locked = [...new Set([...c.locked.filter(p => !p.startsWith('lastRound.')), 'earlierRounds'])];
      notes.push(`Its locks (${roundLocks.join(', ')}) now lock the funding history instead`);
    }
  }
  c.lastRound = { series: null, amountUsd: null, postMoneyUsd: null, date: null, leads: [], otherInvestors: [], confidence: 'undisclosed', source: null };
}

/**
 * @param doc     parsed market document (mutated in place)
 * @param edit    { id, values: { [path]: string }, locked: string[], newRound?: boolean }
 * @returns {{ company, notes: string[] }}
 */
export function applyEdits(doc, { id, values = {}, locked, newRound = false }, { today = new Date().toLocaleDateString('en-CA') } = {}) {
  const c = doc.companies.find(x => x.id === id);
  if (!c) throw new Error('unknown company');
  const fields = editableFields(doc.market);
  const notes = [];
  const original = structuredClone(c);
  if (newRound) {
    // Locks the form posts back describe the old round; carry its round locks
    // the same way, so a lock on the old figure does not land on the new one.
    if (locked) c.locked = [...locked];
    startNewRound(c, notes);
    if (locked) locked = c.locked;
  }
  // The new round's fields are compared with the empty round, so a figure
  // typed into it needs a source or a stated confidence, like any other.
  const before = structuredClone(c);

  for (const [p, raw] of Object.entries(values)) {
    const field = fields.find(f => f.path === p);
    if (!field || p === SCORE_REASON) continue;
    let v = raw;
    if (field.type === 'number' || field.type === 'range') v = raw === '' || raw == null ? null : Number(raw);
    else if (field.type === 'lines') { v = String(raw ?? '').split(/\n+/).map(line => line.trim()).filter(Boolean); if (!v.length) v = null; }
    else if (v === '' || v == null) v = null;
    // An optional field left empty is no field at all, not a null.
    if (v == null && field.optional) { if (get(c, p) !== undefined) remove(c, p); continue; }
    // Leave absent what was absent: an untouched empty input is not a new null field.
    if (v == null && get(before, p) === undefined) continue;
    set(c, p, v);
  }
  // A source with nothing in it is no source at all.
  for (const p of ['lastRound.source', 'lastRound.postMoneySource', 'metrics.totalRaisedSource']) {
    const src = get(c, p);
    if (src && typeof src === 'object' && !src.url && !src.publisher && !src.date) {
      if (get(before, p) === undefined) remove(c, p); else set(c, p, null);
    }
  }

  const changed = p => !same(get(before, p), get(c, p));
  const lockSet = new Set(locked ?? c.locked ?? []);
  // Only a new, non-empty link counts as a new source: clearing a citation
  // does not vouch for the figure that replaces it.
  const newSource = p => changed(p) && !!get(c, p);
  // Typing a figure by hand means you vouch for it: it is manual unless this
  // save also attaches a new source or states its confidence.
  const vouch = (value, confidence, sourceUrls, lockPath, label) => {
    // A manual figure stays manual until a new source comes with it. A form
    // left open after an earlier save still shows the old confidence, and
    // posting that back must not turn the owner's estimate into a citation.
    if (get(before, confidence) === 'manual' && get(c, confidence) !== 'manual'
      && get(c, value) != null && !sourceUrls.some(newSource)) {
      set(c, confidence, 'manual');
      notes.push(`${label} kept as manual: a figure leaves manual only with a new source`);
    }
    if (!changed(value) || get(c, value) == null) return;
    if (!sourceUrls.some(newSource) && !changed(confidence)) {
      set(c, confidence, 'manual');
      notes.push(`${label} marked manual: no new source came with the new figure`);
    }
    if (get(c, confidence) === 'manual' && !lockSet.has(lockPath)) {
      lockSet.add(lockPath);
      notes.push(`${label} locked so a refresh cannot overwrite it`);
    }
  };
  const inherited = get(c, 'lastRound.postMoneyConfidence') == null ? get(before, 'lastRound.confidence') : null;
  vouch('lastRound.amountUsd', 'lastRound.confidence', ['lastRound.source.url'], 'lastRound.amountUsd', 'Round size');
  // A valuation that took the round's confidence keeps what it had: a round
  // size typed by hand does not make a cited valuation manual.
  if (inherited && inherited !== 'manual' && get(c, 'lastRound.confidence') === 'manual'
    && get(c, 'lastRound.postMoneyUsd') != null && !changed('lastRound.postMoneyUsd')) {
    set(c, 'lastRound.postMoneyConfidence', inherited);
    notes.push(`Valuation keeps its own confidence (${inherited}) now that the round is manual`);
  }
  vouch('lastRound.postMoneyUsd', 'lastRound.postMoneyConfidence', ['lastRound.source.url', 'lastRound.postMoneySource.url'], 'lastRound.postMoneyUsd', 'Valuation');
  vouch('metrics.totalRaisedUsd', 'metrics.totalRaisedConfidence', ['metrics.totalRaisedSource.url'], 'metrics.totalRaisedUsd', 'Total raised');

  c.locked = [...lockSet];

  // A correction cannot quietly replace the round with a later one.
  if (!newRound && original.lastRound?.date && c.lastRound?.date > original.lastRound.date
    && (changed('lastRound.series') || changed('lastRound.amountUsd'))) {
    throw new Error(`Not saved: this moves the round from ${original.lastRound.date} to ${c.lastRound.date} and changes its ${changed('lastRound.series') ? 'series' : 'size'}, which is a new round. Tick "Record a new round" so the ${original.lastRound.series || 'current'} round stays in the funding history, or change only what was wrong`);
  }
  // Backstop: the rounds on record should not add up to less after a save.
  const had = recordedRounds(original), has = recordedRounds(c);
  if (has < had) notes.push(`Warning: the rounds on record now add up to ${usd(has)}, less than the ${usd(had)} before this save. Check that no round was lost`);
  if (newRound && !changed('metrics.totalRaisedUsd') && c.metrics?.totalRaisedUsd != null && c.lastRound.amountUsd != null) {
    notes.push(`Total raised still says ${usd(c.metrics.totalRaisedUsd)}: update it if the new round adds to it`);
  }

  // Every score change goes in the market's score log with its reason (rule 18),
  // dated today. The map's date stays where the last refresh put it.
  const moved = Object.keys(c.axes ?? {})
    .filter(axis => before.axes?.[axis]?.score !== c.axes[axis]?.score)
    .map(axis => ({ id: c.id, axis, from: before.axes?.[axis]?.score ?? null, to: c.axes[axis].score }));
  if (moved.length) {
    const why = String(values[SCORE_REASON] ?? '').trim();
    if (!why) throw new Error('A score changed: say why in "Why the score changed" so the change can be logged');
    const market = doc.market;
    market.scoreLog ??= [];
    const last = market.scoreLog.at(-1);
    const entry = last?.date === today && last.note === EDITOR_NOTE ? last
      : (market.scoreLog.push({ date: today, note: EDITOR_NOTE, changes: [] }), market.scoreLog.at(-1));
    entry.changes.push(...moved.map(m => ({ ...m, why })));
    notes.push(`${moved.length === 1 ? 'Score change' : `${moved.length} score changes`} logged in the score log`);
  }
  // Saving is not verifying: the date follows the newest recorded check.
  c.lastVerified = (c.checks ?? []).map(k => k.date).filter(Boolean).sort().pop() ?? null;
  return { company: c, notes };
}
