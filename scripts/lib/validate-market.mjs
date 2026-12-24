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
let compiled = null, compiledRecord = null;
const newAjv = () => { const ajv = new Ajv({ allErrors: true, strict: false }); addFormats(ajv); return ajv; };
export function schemaValidator() {
  if (!compiled) compiled = newAjv().compile(JSON.parse(fs.readFileSync(SCHEMA_URL, 'utf8')));
  return compiled;
}
// A departed company's saved row (`judgedExcluded[].record`) is a company row
// as it stood when it left. Its scores are kept as they were, so they are not
// checked: older rows predate today's axes and the 5-point grid.
export function recordValidator() {
  if (!compiledRecord) {
    const schema = JSON.parse(fs.readFileSync(SCHEMA_URL, 'utf8'));
    const company = structuredClone(schema.$defs.company);
    company.required = company.required.filter(key => key !== 'axes');
    company.properties.axes = { type: 'object' };
    compiledRecord = newAjv().compile({ $schema: schema.$schema, $defs: schema.$defs, ...company });
  }
  return compiledRecord;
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

// Checks across the map files: an edition number is the map's place in the
// masthead, the hub and the switcher ("Market map 08"), so two maps may not
// share one. Takes [file, doc] pairs; returns the error messages.
export function editionProblems(files) {
  const seen = new Map(), problems = [];
  for (const [file, doc] of files) {
    const edition = doc?.market?.edition;
    if (edition == null) continue;
    if (seen.has(edition)) problems.push(`${file}: edition ${edition} is also used by ${seen.get(edition)}`);
    else seen.set(edition, file);
  }
  return problems;
}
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
// The amount a round can carry without being "undisclosed".
const STATED = ['reported', 'minimum', 'manual', 'estimated', 'rumored'];
// What counts as money raised by a round: for an extension, the new money only.
const freshAmount = round => round?.newMoneyUsd ?? round?.amountUsd ?? 0;
const NOT_A_ROUND = /^(acquired|public company|private — not comparable|parent product)/i;
// Every amount recorded for a company's rounds, latest and earlier, so a save
// that drops a round (the old latest one, say) shows up as a smaller sum.
export function recordedRounds(company) {
  return [company?.lastRound, ...(company?.earlierRounds ?? [])]
    .filter(round => round?.series && !NOT_A_ROUND.test(round.series))
    .reduce((sum, round) => sum + freshAmount(round), 0);
}

// Scores changed from this day on carry structured evidence (rule 8).
export const STRUCTURED_FROM = '2026-12-15';

export function validateMarket(doc, { watchConfirmed = {}, now = new Date().toLocaleDateString('en-CA') } = {}) {
  const errors = [], warnings = [];
  const validate = schemaValidator();
  if (!validate(doc)) {
    for (const e of validate.errors) errors.push({ at: '', msg: `${e.instancePath || '/'} ${e.message}` });
    return { errors, warnings };
  }
  const fail = (at, msg) => errors.push({ at, msg });
  const warn = (at, msg) => warnings.push({ at, msg });
  const { market } = doc;

  // Rule 9's other half: a map needs its focus groups (the schema requires at
  // least one), or the page has no category to name for any company.
  const categoryIds = new Set((market.categories ?? []).map(k => k.id));
  if (categoryIds.size !== (market.categories ?? []).length) fail('', 'duplicate id in market.categories');
  const axes = axisKeys(market);
  // Each axis's anchors, from its rubric ("0 = …; 25 = …; …").
  const anchors = Object.fromEntries(Object.values(market.axes ?? {}).filter(a => a?.key).map(a => [a.key, [...String(a.rubric ?? '').matchAll(/(?:^|;\s*)(\d+)\s*=/g)].map(m => Number(m[1]))]));
  if (new Set(axes).size !== axes.length) fail('', 'market.axes reuses an axis key');
  for (const key of axes) if (RESERVED_AXIS_KEYS.includes(key)) fail('', `axis key "${key}" collides with a page field; rename the axis`);
  const after = d => d && new Date(d) > new Date(market.asOf);
  // An extension restates a round opened earlier; only its new money counts,
  // and its note says so. The same wherever the round is kept.
  const checkNewMoney = (at, label, r) => {
    if (r?.newMoneyUsd == null) return;
    if (r.amountUsd == null || r.newMoneyUsd > r.amountUsd) fail(at, `${label}.newMoneyUsd must be part of ${label}.amountUsd`);
    if (!r.note) fail(at, `${label}.newMoneyUsd needs a note explaining the extension`);
  };
  // Rule 21: a round's other dates, the day it closed and the day it
  // was first reported, where either differs from the day it was announced.
  const checkRoundDates = (at, label, r) => {
    if (!r) return;
    for (const key of ['closedOn', 'reportedOn']) if (after(r[key])) fail(at, `${label}.${key} ${r[key]} is after market.asOf`);
    if (r.closedOn && r.closedOn === r.date) fail(at, `${label}.closedOn is the day it was announced; leave it out`);
    if (r.reportedOn && !r.date) fail(at, `${label}.reportedOn needs the announcement date; a round never announced is dated the day it was first reported`);
    else if (r.reportedOn && r.reportedOn >= r.date) fail(at, `${label}.reportedOn (${r.reportedOn}) must be before the day it was announced (${r.date}); a round first reported when it was announced needs none`);
  };
  const checkRounds = (at, rounds, label = 'earlier round') => {
    for (const r of rounds ?? []) {
      if (after(r.date)) fail(at, `round dated ${r.date} is after market.asOf`);
      checkRoundDates(at, `the ${r.series} ${label} of ${r.date}`, r);
      if (after(r.source?.date)) fail(at, `round source dated ${r.source.date} is after market.asOf`);
      if (after(r.postMoneySource?.date)) fail(at, `valuation source dated ${r.postMoneySource.date} is after market.asOf`);
      if (r.amountUsd != null && !STATED.includes(r.confidence)) fail(at, `a round with an amount cannot be "${r.confidence}"`);
      // As for the last round (rule 1): a figure entered manually may have no
      // public source; any other needs one.
      if (!['undisclosed', 'manual'].includes(r.confidence) && !r.source) fail(at, `the ${r.series} round of ${r.date} is "${r.confidence}" but no source is attached`);
      const level = r.postMoneyConfidence ?? r.confidence;
      if (r.postMoneyUsd != null && level !== 'manual' && !valuationSource(r)) fail(at, `the ${r.series} round of ${r.date} has a valuation with no source`);
      if (r.postMoneyUsd != null && ['estimated', 'manual'].includes(level) && !r.note) fail(at, `the ${r.series} round of ${r.date} has an ${level} valuation with no note explaining it`);
      checkNewMoney(at, `the ${r.series} ${label} of ${r.date}`, r);
    }
  };
  // A company that shut down or was acquired keeps its rounds on its judgedExcluded entry.
  for (const item of market.judgedExcluded ?? []) checkRounds(item.name, item.rounds);
  // Rule 20: a company that leaves the map keeps its full row (`record`) with the
  // day it left and what became of it, so its funding is never lost. The row is
  // a company row (its scores are kept as they were), and its rounds follow
  // rule 19 like any other: the owner will count the money these companies raised.
  const checkRecord = recordValidator();
  for (const item of market.judgedExcluded ?? []) {
    const parts = ['record', 'removedOn', 'outcome'].filter(key => item[key] != null);
    if (parts.length && parts.length < 3) fail(item.name, `a company that left the map needs record, removedOn and outcome together; ${['record', 'removedOn', 'outcome'].filter(key => !parts.includes(key)).join(' and ')} missing`);
    if (item.record && !item.record.id) fail(item.name, 'its saved record has no company id');
    if (after(item.removedOn)) fail(item.name, `removedOn ${item.removedOn} is after market.asOf`);
    if (item.record && doc.companies.some(c => c.id === item.record.id)) fail(item.name, `"${item.record.id}" is still on the map, so it cannot also be a company that left it`);
    if (item.record && !checkRecord(item.record)) {
      for (const e of checkRecord.errors) fail(item.name, `saved record ${e.instancePath || '/'} ${e.message}`);
    } else if (item.record) {
      const { lastRound: last, earlierRounds: earlier } = item.record;
      if (last?.amountUsd != null && !STATED.includes(last.confidence)) fail(item.name, `saved record: a round with an amount cannot be "${last.confidence}"`);
      checkNewMoney(item.name, 'saved record lastRound', last);
      checkRoundDates(item.name, 'saved record lastRound', last);
      checkRounds(item.name, earlier);
      if (item.removedOn && last?.date > item.removedOn) fail(item.name, `saved record's last round (${last.date}) is after the day it left the map (${item.removedOn})`);
    }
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
    // A stated amount is never "undisclosed", for the latest round as for any
    // other (rule 19): a figure with a label that hides it is mislabelled.
    if (round.amountUsd != null && !STATED.includes(round.confidence)) {
      fail(at, `lastRound has an amount, so it cannot be "${round.confidence}"`);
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
    checkNewMoney(at, 'lastRound', round);
    checkRoundDates(at, 'lastRound', round);

    // Rule 7: a platform has no founders of its own — it needs a parent description
    // instead, so its page is as informative as an independent's.
    if (c.class === 'platform' && !c.parent) fail(at, 'platform must carry a `parent` description');
    if (c.class !== 'platform' && c.parent) warn(at, 'non-platform carries a parent description');

    // Rule 8: every score carries its reasoning; the profile shows it under the score.
    // A score between two anchors names the anchor it meets (the highest at or
    // below it). The structured evidence, where given: `product` (the product and
    // version scored, which the reasoning names) and `evidence` (pages in the
    // company's checks that the score rests on).
    const checked = new Set((c.checks ?? []).map(k => String(k.url ?? '').replace(/\/$/, '')));
    for (const key of axes) {
      const s = c.axes[key];
      if (!s) continue;
      const reason = String(s.rationale ?? '');
      if (!reason.trim()) { fail(at, `no rationale on the ${key} score`); continue; }
      const steps = anchors[key] ?? [];
      if (steps.length > 2 && !steps.includes(s.score)) {
        const met = Math.max(...steps.filter(a => a <= s.score));
        if (!new RegExp(`(^|[^\\d$.])${met}(?![\\d%])`).test(reason)) fail(at, `the ${key} score of ${s.score} sits between anchors, but its reasoning does not name the anchor it meets (${met})`);
      }
      if (s.product != null && !reason.toLowerCase().includes(String(s.product).toLowerCase())) fail(at, `the ${key} score's reasoning does not name the product it scores (${s.product})`);
      for (const url of s.evidence ?? []) if (!checked.has(String(url).replace(/\/$/, ''))) fail(at, `the ${key} score's evidence ${url} is not one of the company's checks`);
    }

    // Rule 9: categories are data, so a typo would silently drop a company
    // from every filter tab, and the page names each company's category.
    // Membership is checked, not assumed.
    if (!categoryIds.has(c.category)) fail(at, `category "${c.category ?? ''}" is not one of market.categories (${[...categoryIds].join(', ')})`);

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
  // names a real axis and an actual change and is not dated in the future; the
  // entries run oldest first; each change to a score starts where the one
  // before it ended; no change is logged twice; and the newest entry for a
  // company and axis matches the score shown today. A change logged between
  // refreshes (in the admin editor) is dated the day it was made, which can be
  // after the map's snapshot date: the snapshot moves only with a refresh.
  // (Changes against the published version are checked by compareWithBase.)
  const latestLogged = new Map();
  const tomorrow = new Date(`${now}T00:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const latestAllowed = tomorrow.toISOString().slice(0, 10);   // a day's slack for time zones
  let previousDate = null;
  const seenChanges = new Set();
  for (const entry of market.scoreLog ?? []) {
    if (entry.date > latestAllowed) fail('', `score log entry dated ${entry.date} is in the future`);
    if (previousDate && entry.date < previousDate) fail('', `score log entry dated ${entry.date} comes after one dated ${previousDate}; the log runs oldest first`);
    previousDate = entry.date;
    for (const ch of entry.changes) {
      if (!axes.includes(ch.axis)) fail(ch.id, `score log names axis "${ch.axis}", which market.axes does not define`);
      if (ch.from === ch.to) fail(ch.id, `score log entry for ${ch.axis} records no change (${ch.from})`);
      const key = `${ch.id}|${ch.axis}`, twice = `${entry.date}|${key}|${ch.from}|${ch.to}`;
      if (seenChanges.has(twice)) fail(ch.id, `score log records the ${ch.axis} change ${ch.from} → ${ch.to} of ${entry.date} twice`);
      seenChanges.add(twice);
      const before = latestLogged.get(key);
      if (before && before.to !== ch.from) fail(ch.id, `score log: ${ch.axis} went to ${before.to} on ${before.date}, but the entry of ${entry.date} starts from ${ch.from}`);
      latestLogged.set(key, { to: ch.to, date: entry.date });
    }
  }
  // Rule 8: a score changed from STRUCTURED_FROM on carries its evidence in
  // structured form (`product` and `evidence`).
  for (const [key, { to, date }] of latestLogged) {
    if (date < STRUCTURED_FROM) continue;
    const [id, axis] = key.split('|'), score = doc.companies.find(c => c.id === id)?.axes?.[axis];
    if (score?.score === to && (!score.product || !score.evidence?.length)) fail(id, `the ${axis} score changed on ${date}, so it names its product and lists its evidence (\`product\`, \`evidence\`)`);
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
  // Links were forgotten for two weeks in December 2026, because nothing asked for
  // them. A founder someone has looked for (`linkedinSearched`) is left out, so this
  // names only the ones still to do.
  const unlinked = doc.companies.map(c => [c.name, (c.founders ?? []).filter(p => !p.linkedin && !p.linkedinSearched).map(p => p.name)]).filter(([, names]) => names.length);
  if (unlinked.length) {
    const count = unlinked.flatMap(([, names]) => names).length;
    warn('', `${count} founder${count === 1 ? ' has' : 's have'} no LinkedIn link and no search recorded: ${unlinked.map(([name, names]) => `${name} (${names.join(', ')})`).join('; ')}. Add the link, or \`linkedinSearched\` with the day no profile could be matched`);
  }
  return { errors, warnings };
}

// The same value whatever order its keys were written in.
const canonical = value => JSON.stringify(value ?? null, (key, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);

/**
 * Rules 5 and 18 against the published version of the same map (`base`, the
 * file as it is on origin/main): a locked value may not change, nor its lock be
 * removed, without the owner's say; and every score that differs from the
 * published one is logged, starting from the published score.
 *
 * A locked `earlierRounds` is a funding history: its rounds may not change or
 * go, but a newer round may join it (a refresh moves the old latest round there).
 *
 * `ownerApproved` (the owner said so: `npm run validate -- --owner-approved`)
 * turns the locked-value errors into warnings that still list every change.
 * @returns {{ errors: {at, msg}[], warnings: {at, msg}[] }}
 */
export function compareWithBase(doc, base, { ownerApproved = false } = {}) {
  const errors = [], warnings = [];
  if (!base?.companies) return { errors, warnings };
  const lockedChange = (at, msg) => (ownerApproved ? warnings : errors).push({ at, msg: ownerApproved ? `${msg} (owner approved)` : `${msg}; locked fields change only with the owner's say (npm run validate -- --owner-approved)` });
  const before = new Map(base.companies.map(c => [c.id, c]));
  const logged = log => {
    const out = new Map();
    for (const entry of log ?? []) for (const ch of entry.changes ?? []) {
      const key = `${ch.id}|${ch.axis}`;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push({ ...ch, date: entry.date });
    }
    return out;
  };
  const logNow = logged(doc.market.scoreLog), logThen = logged(base.market?.scoreLog);
  for (const c of doc.companies) {
    const old = before.get(c.id);
    if (!old) continue;
    for (const p of old.locked ?? []) {
      if (!(c.locked ?? []).includes(p) && !isLocked(c, p)) { lockedChange(c.id, `the lock on ${p} was removed`); continue; }
      const was = resolve(old, p), is = resolve(c, p);
      if (p === 'earlierRounds' && Array.isArray(was)) {
        const kept = new Set((Array.isArray(is) ? is : []).map(canonical));
        const lost = was.filter(r => !kept.has(canonical(r)));
        if (lost.length) lockedChange(c.id, `locked earlierRounds: ${lost.map(r => `the ${r.series} round of ${r.date}`).join(', ')} changed or went missing`);
      } else if (canonical(was) !== canonical(is)) {
        lockedChange(c.id, `locked ${p} changed from ${canonical(was)} to ${canonical(is)}`);
      }
    }
    for (const [axis, { score } = {}] of Object.entries(c.axes ?? {})) {
      const published = old.axes?.[axis]?.score;
      if (published == null || published === score) continue;
      const key = `${c.id}|${axis}`, now = logNow.get(key) ?? [], then = logThen.get(key) ?? [];
      const added = now.slice(then.length);
      if (!added.length) errors.push({ at: c.id, msg: `${axis} changed from the published ${published} to ${score} with no new score log entry` });
      else if (added[0].from !== published) errors.push({ at: c.id, msg: `${axis} was published at ${published}, but its new score log entry (${added[0].date}) starts from ${added[0].from}` });
    }
    // An edit that loses a round (a new latest round written over the old one)
    // shows as a smaller sum of the rounds recorded for the company.
    const sumThen = recordedRounds(old), sumNow = recordedRounds(c);
    if (sumNow < sumThen) warnings.push({ at: c.id, msg: `the rounds recorded for it add up to ${usd(sumNow)}, less than the published ${usd(sumThen)}; check that no round was lost` });
  }
  for (const [key, then] of logThen) {
    const now = logNow.get(key) ?? [];
    if (now.length < then.length || then.some((ch, i) => canonical(ch) !== canonical(now[i]))) {
      warnings.push({ at: key.split('|')[0], msg: `published score log entries for ${key.split('|')[1]} were changed or removed; the log only grows` });
    }
  }
  return { errors, warnings };
}

export function summarize(doc) {
  const withVal = doc.companies.filter(c => c.lastRound.postMoneyUsd != null);
  const manual = withVal.filter(c => valuationConfidence(c.lastRound) === 'manual').length;
  return { companies: doc.companies.length, sourced: withVal.length - manual, manual };
}
