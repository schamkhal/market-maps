/**
 * Schema + editorial rules for one market document.
 *
 * Shared by the CLI (scripts/validate.mjs), the admin editor (which refuses to
 * write a file that fails), and the tests, so a rule is enforced the same way
 * wherever data changes. No file I/O beyond reading the schema once.
 */
import fs from 'node:fs';
import Ajv from 'ajv/dist/2020.js';   // the schema is draft 2020-12
import addFormats from 'ajv-formats';
import { checkPins, verticalAxes } from './label-pins.mjs';

const SCHEMA_URL = new URL('../../schema/market.schema.json', import.meta.url);
let compiled = null;
export function schemaValidator() {
  if (!compiled) {
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    compiled = ajv.compile(JSON.parse(fs.readFileSync(SCHEMA_URL, 'utf8')));
  }
  return compiled;
}

// A verification visit reads like "… — checked September 26, 2026". It is
// evidence for the editor, not news for the reader, so it lives in `checks`.
export const CHECK_TITLE = /\bchecked\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4}\s*$/;

// Axis scores travel to the page as flat fields named after the axis, so an
// axis may not take a name the page payload already uses (scripts/lib/site.mjs).
export const RESERVED_AXIS_KEYS = ['id', 'name', 'shortName', 'company', 'brand', 'cls', 'cat', 'hq', 'site', 'desc', 'founded', 'aliases',
  'founders', 'parent', 'traction', 'valuation', 'raised', 'raisedConf', 'raisedSrc', 'lastAmount', 'lastSeries', 'lastDate',
  'leads', 'others', 'conf', 'valConf', 'valNote', 'src', 'valSrc', 'valBasis', 'rationales', 'news', 'checks', 'logo', 'logoDark'];
export const axisKeys = market => ['x', 'y', 'yAlt'].map(k => market.axes?.[k]?.key).filter(Boolean);
export const valuationConfidence = round => round.postMoneyConfidence ?? round.confidence;
// The valuation may carry its own citation; otherwise it shares the round's.
export const valuationSource = round => round.postMoneySource ?? round.source ?? null;
// A lock on a parent path ("lastRound") covers every field beneath it.
// The date of the newest recorded check, or null when there is none.
export const latestCheckDate = company => (company.checks ?? []).map(k => k.date).filter(Boolean).sort().pop() ?? null;
export const isLocked = (company, path) => (company.locked ?? []).some(p => path === p || path.startsWith(p + '.'));
const resolve = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const usd = v => v >= 1e9 ? `$${+(v / 1e9).toFixed(2)}B` : `$${+(v / 1e6).toFixed(1)}M`;

/**
 * @returns {{ errors: {at: string, msg: string}[], warnings: {at: string, msg: string}[] }}
 * `at` is a company id, or '' for the file as a whole.
 */
// `watchConfirmed` maps company ids to the date the page watch last saw every
// listed page of that company unchanged, with its recorded quotes still on it
// (scripts/lib/research.mjs). It only relaxes the staleness warning; it is
// never a check and never moves `lastVerified`.
export function validateMarket(doc, { watchConfirmed = {} } = {}) {
  const errors = [], warnings = [];
  const validate = schemaValidator();
  if (!validate(doc)) {
    for (const e of validate.errors) errors.push({ at: '', msg: `${e.instancePath || '/'} ${e.message}` });
    return { errors, warnings };
  }
  const fail = (at, msg) => errors.push({ at, msg });
  const warn = (at, msg) => warnings.push({ at, msg });
  const { market } = doc;

  const categoryIds = new Set((market.categories ?? []).map(k => k.id));
  if (categoryIds.size !== (market.categories ?? []).length) fail('', 'duplicate id in market.categories');
  const axes = axisKeys(market);
  if (new Set(axes).size !== axes.length) fail('', 'market.axes reuses an axis key');
  for (const key of axes) if (RESERVED_AXIS_KEYS.includes(key)) fail('', `axis key "${key}" collides with a page field; rename the axis`);
  const after = d => d && new Date(d) > new Date(market.asOf);
  const checkRounds = (at, rounds) => {
    for (const r of rounds ?? []) {
      if (after(r.date)) fail(at, `round dated ${r.date} is after market.asOf`);
      if (after(r.source?.date)) fail(at, `round source dated ${r.source.date} is after market.asOf`);
      if (r.amountUsd != null && !['reported', 'minimum', 'manual', 'estimated', 'rumored'].includes(r.confidence)) fail(at, `a round with an amount cannot be "${r.confidence}"`);
      // As for the last round (rule 1): a figure entered manually may have no
      // public source; any other needs one.
      if (!['undisclosed', 'manual'].includes(r.confidence) && !r.source) fail(at, `the ${r.series} round of ${r.date} is "${r.confidence}" but no source is attached`);
      const level = r.postMoneyConfidence ?? r.confidence;
      if (r.postMoneyUsd != null && level !== 'manual' && !r.source) fail(at, `the ${r.series} round of ${r.date} has a valuation with no source`);
      if (r.postMoneyUsd != null && ['estimated', 'manual'].includes(level) && !r.note) fail(at, `the ${r.series} round of ${r.date} has an ${level} valuation with no note explaining it`);
    }
  };
  // A company that shut down or was acquired keeps its rounds on its judgedExcluded entry.
  for (const item of market.judgedExcluded ?? []) checkRounds(item.name, item.rounds);
  // Rule 20: a company that leaves the map keeps its full row (`record`) with the
  // day it left and what became of it, so its funding is never lost.
  for (const item of market.judgedExcluded ?? []) {
    const parts = ['record', 'removedOn', 'outcome'].filter(key => item[key] != null);
    if (parts.length && parts.length < 3) fail(item.name, `a company that left the map needs record, removedOn and outcome together; ${['record', 'removedOn', 'outcome'].filter(key => !parts.includes(key)).join(' and ')} missing`);
    if (item.record && !item.record.id) fail(item.name, 'its saved record has no company id');
    if (after(item.removedOn)) fail(item.name, `removedOn ${item.removedOn} is after market.asOf`);
    if (item.record && doc.companies.some(c => c.id === item.record.id)) fail(item.name, `"${item.record.id}" is still on the map, so it cannot also be a company that left it`);
  }

  const ids = new Set();
  const unsourcedTotals = [];
  for (const c of doc.companies) {
    const at = c.id;
    const round = c.lastRound;
    const totalRaised = c.metrics?.totalRaisedUsd ?? null;
    const totalConf = c.metrics?.totalRaisedConfidence ?? null;

    if (ids.has(c.id)) fail(at, 'duplicate company id');
    ids.add(c.id);

    // Rule 1: every figure that is not "undisclosed" must carry a source.
    // This is the rule the whole product rests on. The one exception is a
    // figure the owner entered by hand from a source that is not public: it is
    // marked "manual", locked (rule 4c) and labelled so on the profile.
    if (!['undisclosed', 'manual'].includes(round.confidence) && !round.source) {
      fail(at, `confidence is "${round.confidence}" but no source is attached`);
    }
    // Rule 4c: a round amount entered by hand is locked, like a manual valuation.
    if (round.confidence === 'manual' && round.amountUsd != null && !isLocked(c, 'lastRound.amountUsd')) {
      fail(at, 'manual round amount must be locked so a refresh cannot replace it');
    }

    // The valuation is its own claim: a round can be well reported while the
    // post-money next to it was typed in by hand.
    const valConf = valuationConfidence(round);

    // Rule 2: a stated post-money needs a source — unless it is openly hand-entered,
    // in which case it must instead be marked, noted and locked (rules 4 and 4b).
    if (round.postMoneyUsd != null && valConf !== 'manual' && !valuationSource(round)) {
      fail(at, 'has a post-money valuation with no source');
    }

    // Rule 3: platforms must not carry a valuation — a parent's market cap
    // is not a bet on one product and is not comparable to a startup's.
    if (c.class === 'platform' && round.postMoneyUsd != null) {
      fail(at, 'platform class must not carry a post-money valuation');
    }
    // …nor the parent's funding, for the same reason.
    if (c.class === 'platform' && totalRaised != null) {
      fail(at, 'platform class must not carry total funding — a parent\'s capital is not this product\'s');
    }

    // Rule 4: a figure that is not straight reporting must say what it actually is.
    if (['estimated', 'manual'].includes(valConf) && round.postMoneyUsd != null && !round.note) {
      fail(at, `${valConf} valuation must carry a note explaining the basis`);
    }

    // Rule 4b: a hand-entered figure must be locked, or a later refresh could
    // quietly replace it with whatever the press says next.
    if (valConf === 'manual' && round.postMoneyUsd != null && !isLocked(c, 'lastRound.postMoneyUsd')) {
      fail(at, 'manual valuation must be locked so a refresh cannot replace it');
    }

    // Rule 5: locked paths must point at something real.
    for (const p of c.locked ?? []) {
      if (resolve(c, p) === undefined) fail(at, `locked path "${p}" does not resolve`);
    }

    // Rule 6: no date may be later than the snapshot the site says it shows.
    if (after(round.date)) fail(at, `lastRound.date ${round.date} is after market.asOf`);
    if (after(round.source?.date)) fail(at, `lastRound.source.date ${round.source.date} is after market.asOf`);
    if (after(round.postMoneySource?.date)) fail(at, `lastRound.postMoneySource.date ${round.postMoneySource.date} is after market.asOf`);
    if (after(c.metrics?.totalRaisedSource?.date)) fail(at, `metrics.totalRaisedSource.date ${c.metrics.totalRaisedSource.date} is after market.asOf`);
    for (const n of c.news ?? []) if (after(n.date)) fail(at, `news item dated ${n.date} is after market.asOf`);
    for (const n of c.checks ?? []) if (after(n.date)) fail(at, `check dated ${n.date} is after market.asOf`);

    // Rule 19: the map adds up every round announced in the 12 months to the
    // snapshot, so earlier rounds are dated, sourced and older than the latest,
    // and an extension says how much of its amount was new money.
    checkRounds(at, c.earlierRounds);
    for (const r of c.earlierRounds ?? []) {
      if (round?.date && r.date > round.date) fail(at, `earlier round dated ${r.date} is after lastRound.date ${round.date}`);
    }
    if (round?.newMoneyUsd != null) {
      if (round.amountUsd == null || round.newMoneyUsd > round.amountUsd) fail(at, 'lastRound.newMoneyUsd must be part of lastRound.amountUsd');
      if (!round.note) fail(at, 'lastRound.newMoneyUsd needs a note explaining the extension');
    }

    // Rule 7: a platform has no founders of its own — it needs a parent description
    // instead, so its page is as informative as an independent's.
    if (c.class === 'platform' && !c.parent) fail(at, 'platform must carry a `parent` description');
    if (c.class !== 'platform' && c.parent) warn(at, 'non-platform carries a parent description');

    // Rule 8: every score carries its reasoning; the profile shows it under the score.
    for (const key of axes) if (c.axes[key] && !String(c.axes[key].rationale ?? '').trim()) fail(at, `no rationale on the ${key} score`);

    // Rule 9: categories are data, so a typo would silently drop a company
    // from every filter tab. Membership is checked, not assumed.
    if (categoryIds.size) {
      if (!categoryIds.has(c.category)) fail(at, `category "${c.category ?? ''}" is not one of market.categories (${[...categoryIds].join(', ')})`);
    } else if (c.category) {
      fail(at, 'has a category but market.categories is not defined');
    }

    // Rule 10: verification visits are not news. They belong in `checks`,
    // or they crowd real reporting out of the research feed.
    for (const n of c.news ?? []) {
      if (CHECK_TITLE.test(n.title)) fail(at, `news item "${n.title}" is a verification check — move it to \`checks\``);
    }

    // Rule 11: a platform is labelled with its consumer brand on the map.
    // Without one the map falls back to the legal parent name (Alphabet, not Google).
    if (c.class === 'platform' && !c.brand) warn(at, 'platform has no `brand`; the map will show the parent company name');

    // Rule 12: scores are keyed by the market's own axes. A missing score would
    // plot at 0; an extra one would never be shown.
    const have = Object.keys(c.axes);
    const missing = axes.filter(k => !have.includes(k)), extra = have.filter(k => !axes.includes(k));
    if (missing.length) fail(at, `no score for axis ${missing.join(', ')}`);
    if (extra.length) fail(at, `scores axis ${extra.join(', ')}, which market.axes does not define`);

    // Rule 13: the scope is data, so it is checked rather than trusted.
    if (market.regions && !market.regions.includes(c.region)) {
      fail(at, `region "${c.region ?? ''}" is outside the map's scope (${market.regions.join(', ')})`);
    }

    // Rule 14: cumulative funding cannot be smaller than the one round inside it.
    if (c.class === 'independent' && totalRaised != null && round.amountUsd != null && totalRaised < round.amountUsd) {
      fail(at, `total funding ${usd(totalRaised)} is smaller than the last round (${usd(round.amountUsd)})`);
    }

    // Rule 15: total funding follows the valuation's provenance rules. A sourced
    // label needs its source; a hand-entered total must be locked.
    if (totalRaised != null && ['reported', 'minimum', 'estimated', 'rumored'].includes(totalConf) && !c.metrics.totalRaisedSource) {
      fail(at, `total funding is "${totalConf}" but no totalRaisedSource is attached`);
    }
    if (totalRaised != null && totalConf === 'manual' && !isLocked(c, 'metrics.totalRaisedUsd')) {
      fail(at, 'manual total funding must be locked so a refresh cannot replace it');
    }
    if (totalRaised != null && !totalConf && !c.metrics.totalRaisedSource) unsourcedTotals.push(c.id);

    // Rule 16: an acquisition price is a different kind of figure from a round's
    // valuation, so it must say what it is: a stated price, explained in the note.
    if (round.postMoneyBasis === 'acquisition') {
      if (round.postMoneyUsd == null) fail(at, 'postMoneyBasis is "acquisition" but no valuation is stated');
      if (!round.note) fail(at, 'an acquisition price must carry a note saying whose deal it is and whether it has closed');
    }
    // Rule 16b: a carried valuation (the last known post-money plus money
    // raised since) is not this round's price, so its note says where it comes from.
    if (round.postMoneyBasis === 'carried') {
      if (round.postMoneyUsd == null) fail(at, 'postMoneyBasis is "carried" but no valuation is stated');
      if (!round.note) fail(at, 'a carried valuation must carry a note naming the round it comes from');
    }

    // Rule 17: "last verified" means a recorded check. The date must be the
    // latest entry in `checks`, so it can never claim a visit nobody logged.
    const latestCheck = latestCheckDate(c);
    if ((c.lastVerified ?? null) !== latestCheck) {
      fail(at, latestCheck
        ? `lastVerified ${c.lastVerified ?? 'null'} must be the date of the latest check, ${latestCheck}`
        : `lastVerified ${c.lastVerified} has no recorded check behind it; add the check or set it to null`);
    }

    // Staleness is a warning, not an error — it is what the weekly refresh exists to fix.
    // Two thresholds: long-unverified, and lagging the snapshot date the site shows,
    // which would otherwise imply every row was checked on that day.
    // A company whose pages the watch saw unchanged near the snapshot may go
    // 30 days between full reads instead of 7; past 30 it is read in full anyway.
    const days = (new Date(market.asOf) - new Date(c.lastVerified)) / 864e5;
    const watched = watchConfirmed[c.id] && watchConfirmed[c.id] >= c.lastVerified;
    if (!c.lastVerified) warn(at, 'never verified: no recorded check');
    else if (days > 60) warn(at, `not verified in ${Math.round(days)} days`);
    else if (days > 30) warn(at, `last verified ${c.lastVerified}, ${Math.round(days)} days before the ${market.asOf} snapshot — monthly full read due`);
    else if (days > 7 && !watched) warn(at, `last verified ${c.lastVerified}, ${Math.round(days)} days before the ${market.asOf} snapshot — re-verify`);
  }

  // Rule 18: the score log is the record of every published change. Each entry
  // names a real axis and an actual change, is no later than the snapshot, and
  // the newest entry for a company and axis matches the score shown today.
  const latestLogged = new Map();
  for (const entry of market.scoreLog ?? []) {
    if (after(entry.date)) fail('', `score log entry dated ${entry.date} is after market.asOf`);
    for (const ch of entry.changes) {
      if (!axes.includes(ch.axis)) fail(ch.id, `score log names axis "${ch.axis}", which market.axes does not define`);
      if (ch.from === ch.to) fail(ch.id, `score log entry for ${ch.axis} records no change (${ch.from})`);
      latestLogged.set(`${ch.id}|${ch.axis}`, { to: ch.to, date: entry.date });
    }
  }
  for (const [key, { to, date }] of latestLogged) {
    const [id, axis] = key.split('|');
    const company = doc.companies.find(c => c.id === id);
    if (company && company.axes[axis] && company.axes[axis].score !== to) {
      fail(id, `${axis} is ${company.axes[axis].score}, but the score log's latest entry (${date}) says ${to}; log the change`);
    }
  }

  // Labels the owner placed by hand (README, Arranging labels by hand). Each
  // view keeps its own: a pin names a vertical axis, a bubble size (the schema
  // allows only valuation and raised) and a company on the map. One that breaks a rule in its view (a score moved its
  // mark, say) is a warning: the site places that label automatically until
  // the owner moves it, unless it was saved anyway. Pins are the owner's; they
  // are never moved for them.
  const verticals = verticalAxes(market);
  for (const [axis, bySize] of Object.entries(market.labelPins ?? {})) {
    if (!verticals.includes(axis)) { fail('', `label pins for "${axis}", which is not a vertical axis of this map`); continue; }
    for (const [size, pins] of Object.entries(bySize ?? {})) {
      for (const id of Object.keys(pins ?? {})) if (!ids.has(id)) fail('', `label pin on ${axis}, bubbles by ${size}, for "${id}", which is not on this map; remove it`);
    }
  }
  const SIZE_NAMES = { valuation: 'post-money valuation', raised: 'total funding' };
  for (const p of checkPins(doc)) warn(p.id, `label placed by hand on ${p.axis} breaks with bubbles by ${SIZE_NAMES[p.size]}: ${p.problems.join('; ')}. ${p.kept
    ? 'The owner saved it anyway, so the site draws it where it was put'
    : 'The site places it automatically until it is moved'}`);

  // One line rather than one per company: this is a backlog, not an alarm.
  if (unsourcedTotals.length) {
    warn('', `${unsourcedTotals.length} total-funding figures have no recorded source (${unsourcedTotals.join(', ')}); the site labels them "source not recorded"`);
  }
  return { errors, warnings };
}

export function summarize(doc) {
  const withVal = doc.companies.filter(c => c.lastRound.postMoneyUsd != null);
  const manual = withVal.filter(c => valuationConfidence(c.lastRound) === 'manual').length;
  return { companies: doc.companies.length, sourced: withVal.length - manual, manual };
}
