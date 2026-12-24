import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateMarket, compareWithBase, editionProblems } from './validate-market.mjs';
import { raisedInLastYear } from './funding.mjs';

const MARKETS = new URL('../../data/markets/', import.meta.url);
const published = fs.readdirSync(MARKETS).filter(f => f.endsWith('.json')).map(f => [f, JSON.parse(fs.readFileSync(new URL(f, MARKETS), 'utf8'))]);

// The smallest document every rule is happy with; each test breaks one thing.
const company = (over = {}) => ({
  id: 'acme', name: 'Acme', company: 'Acme', class: 'independent', category: 'work', region: 'US',
  description: 'A personal agent that does things for you across your life.',
  axes: { autonomy: { score: 50, rationale: 'Acts on delegated tasks.' }, breadth: { score: 50, rationale: 'Mail and calendar.' } },
  lastRound: {
    series: 'Seed', amountUsd: 5e6, postMoneyUsd: 2e7, date: '2026-01-01', leads: [], otherInvestors: [],
    confidence: 'reported', source: { url: 'https://news.test/acme', publisher: 'Wire', date: '2026-01-01' },
  },
  metrics: { totalRaisedUsd: 5e6 }, news: [], checks: [{ title: 'Acme site', url: 'https://acme.test/', publisher: 'Acme', date: '2026-09-20' }], locked: [], lastVerified: '2026-09-20',
  ...over,
});
const doc = (companies = [company()], market = {}) => ({
  schemaVersion: 1,
  market: {
    id: 'test-map', name: 'Test map', definition: 'Agents that act for one person.', inclusion: ['Acts for you'],
    regions: ['US'], asOf: '2026-09-26',
    axes: {
      x: { key: 'autonomy', label: 'Autonomy', rubric: '0 = prompted every time; 100 = acts unprompted' },
      y: { key: 'breadth', label: 'Breadth', rubric: '0 = one surface; 100 = the whole of a life' },
    },
    categories: [{ id: 'work', name: 'Work', color: '#25806a', description: 'Agents for work and planning.' }],
    ...market,
  },
  companies,
});
const errorsOf = d => validateMarket(d).errors.map(e => e.msg);
const round = over => ({ ...company().lastRound, ...over });

test('every published dataset passes every rule', () => {
  for (const [file, doc] of published) assert.deepEqual(validateMarket(doc).errors, [], file);
  assert.deepEqual(errorsOf(doc()), []);
  assert.deepEqual(editionProblems(published), [], 'no two maps share an edition number');
});

test('G14: two maps may not share an edition number', () => {
  const map = edition => ({ market: { id: `m${edition}`, edition } });
  assert.deepEqual(editionProblems([['a.json', map(1)], ['b.json', map(2)]]), []);
  assert.deepEqual(editionProblems([['a.json', map(1)], ['b.json', map(2)], ['c.json', map(2)]]), ['c.json: edition 2 is also used by b.json']);
});
test('a reported figure without a source fails (rule 1)', () => {
  assert.match(errorsOf(doc([company({ lastRound: round({ source: null }) })])).join('\n'), /no source is attached/);
});
test('a round entered by hand may have no public source, but its amount is locked (rules 1, 4c)', () => {
  const manual = over => company({ lastRound: round({ confidence: 'manual', source: null, postMoneyUsd: null, ...over }) });
  assert.match(errorsOf(doc([manual()])).join('\n'), /manual round amount must be locked/);
  assert.deepEqual(errorsOf(doc([manual({ amountUsd: 3e6 }), ])).filter(e => !/locked/.test(e)), [], 'no source is needed');
  assert.deepEqual(errorsOf(doc([{ ...manual(), locked: ['lastRound.amountUsd'] }])), []);
  const earlier = { series: 'Seed', amountUsd: 1e6, date: '2025-06-01', confidence: 'manual', source: null };
  assert.deepEqual(errorsOf(doc([company({ earlierRounds: [earlier] })])), []);
  assert.match(errorsOf(doc([company({ earlierRounds: [{ ...earlier, confidence: 'reported' }] })])).join('\n'), /no source is attached/);
  assert.match(errorsOf(doc([company({ earlierRounds: [{ ...earlier, postMoneyUsd: 9e6 }] })])).join('\n'), /manual valuation with no note/);
});
test('a hand-entered valuation must be explained and locked (rules 4, 4b)', () => {
  const manual = company({ lastRound: round({ postMoneyConfidence: 'manual' }) });
  const errs = errorsOf(doc([manual])).join('\n');
  assert.match(errs, /manual valuation must carry a note/);
  assert.match(errs, /must be locked/);
  const fixed = company({ lastRound: round({ postMoneyConfidence: 'manual', note: 'Founder-provided.' }), locked: ['lastRound'] });
  assert.deepEqual(errorsOf(doc([fixed])), [], 'a lock on the parent path counts');
});
test('only http(s) links can be published', () => {
  const bad = company({ news: [{ title: 'Story', url: 'javascript:alert(1)', publisher: 'X', date: '2026-01-01' }] });
  assert.match(errorsOf(doc([bad])).join('\n'), /must match pattern/);
  assert.match(errorsOf(doc([company({ website: 'data:text/html,hi' })])).join('\n'), /website/);
});
test('an empty source object is rejected rather than read as a citation', () => {
  // What the admin editor used to write when a sourceless company was saved.
  const hollow = company({ lastRound: round({ confidence: 'undisclosed', source: { url: null, publisher: null, date: null } }) });
  assert.match(errorsOf(doc([hollow])).join('\n'), /source\/url must be string/);
});
test('scores must match the market axes exactly (rule 12)', () => {
  const missing = company({ axes: { autonomy: { score: 10, rationale: 'x' } } });
  assert.match(errorsOf(doc([missing])).join('\n'), /no score for axis breadth/);
  const extra = company({ axes: { ...company().axes, vibes: { score: 90 } } });
  assert.match(errorsOf(doc([extra])).join('\n'), /scores axis vibes/);
});
test('companies outside the region scope fail (rule 13)', () => {
  assert.match(errorsOf(doc([company({ region: 'SG' })])).join('\n'), /outside the map's scope \(US\)/);
});
test('total funding obeys the same provenance rules as a valuation (rules 14, 15)', () => {
  const small = company({ metrics: { totalRaisedUsd: 1e6 } });
  assert.match(errorsOf(doc([small])).join('\n'), /smaller than the last round/);
  const manual = company({ metrics: { totalRaisedUsd: 9e6, totalRaisedConfidence: 'manual' } });
  assert.match(errorsOf(doc([manual])).join('\n'), /manual total funding must be locked/);
  assert.deepEqual(errorsOf(doc([{ ...manual, locked: ['metrics.totalRaisedUsd'] }])), []);
  const claimed = company({ metrics: { totalRaisedUsd: 9e6, totalRaisedConfidence: 'reported' } });
  assert.match(errorsOf(doc([claimed])).join('\n'), /no totalRaisedSource/);
  const unsourced = validateMarket(doc([company()])).warnings.map(w => w.msg).join('\n');
  assert.match(unsourced, /1 total-funding figures have no recorded source \(acme\)/);
});
test('platforms carry neither a valuation nor their parent\'s funding (rule 3)', () => {
  const platform = company({ class: 'platform', parent: 'Big Co — public.', brand: 'Big', metrics: { totalRaisedUsd: 1e9 } });
  const errs = errorsOf(doc([platform])).join('\n');
  assert.match(errs, /must not carry a post-money valuation/);
  assert.match(errs, /must not carry total funding/);
});
test('dates after the snapshot fail, including the round source (rule 6)', () => {
  const late = company({ lastRound: round({ source: { url: 'https://news.test/x', publisher: 'Wire', date: '2026-10-01' } }) });
  assert.match(errorsOf(doc([late])).join('\n'), /lastRound.source.date 2026-10-01 is after market.asOf/);
});
test('a verification visit filed as news fails (rule 10)', () => {
  const check = company({ news: [{ title: 'Pricing page — checked September 26, 2026', url: 'https://acme.test/', publisher: 'Acme', date: '2026-09-26' }] });
  assert.match(errorsOf(doc([check])).join('\n'), /is a verification check/);
});
test('an acquisition price must be stated and explained (rule 16)', () => {
  const deal = over => company({ lastRound: round({ postMoneyBasis: 'acquisition', postMoneyUsd: 8.2e9, ...over }) });
  assert.match(errorsOf(doc([deal()])).join('\n'), /acquisition price must carry a note/);
  assert.match(errorsOf(doc([deal({ postMoneyUsd: null, note: 'AMD deal.' })])).join('\n'), /no valuation is stated/);
  assert.deepEqual(errorsOf(doc([deal({ note: 'AMD agreed to buy it; not yet closed.' })])), []);
});
test('a carried valuation is stated and says where it comes from (rule 16b)', () => {
  const carried = over => company({ lastRound: round({ postMoneyBasis: 'carried', postMoneyUsd: 3e7, ...over }) });
  assert.match(errorsOf(doc([carried()])).join('\n'), /carried valuation must carry a note/);
  assert.match(errorsOf(doc([carried({ postMoneyUsd: null, note: 'From the seed.' })])).join('\n'), /no valuation is stated/);
  assert.deepEqual(errorsOf(doc([carried({ note: 'The seed valuation plus this round.' })])), []);
});
test('scores are set in steps of 5', () => {
  const fine = company({ axes: { ...company().axes, breadth: { score: 52, rationale: 'Mail and calendar.' } } });
  assert.match(errorsOf(doc([fine])).join('\n'), /must be multiple of 5/);
});
test('every score carries its reasoning (rule 8)', () => {
  const bare = company({ axes: { ...company().axes, breadth: { score: 50 } } });
  assert.match(errorsOf(doc([bare])).join('\n'), /no rationale on the breadth score/);
  const blank = company({ axes: { ...company().axes, autonomy: { score: 50, rationale: '  ' } } });
  assert.match(errorsOf(doc([blank])).join('\n'), /no rationale on the autonomy score/);
});

test('"last verified" is the date of the newest recorded check, never a bare claim (rule 17)', () => {
  const check = date => ({ title: 'Acme newsroom', url: 'https://acme.test/news', publisher: 'Acme', date });
  const errs = c => validateMarket(doc([company(c)])).errors.map(e => e.msg).join(' | ');
  // A date with nothing behind it fails.
  assert.match(errs({ checks: [], lastVerified: '2026-09-20' }), /no recorded check behind it/);
  // A date later or earlier than the newest check fails.
  assert.match(errs({ checks: [check('2026-09-01')], lastVerified: '2026-09-20' }), /must be the date of the latest check, 2026-09-01/);
  assert.match(errs({ checks: [check('2026-09-01'), check('2026-09-25')], lastVerified: '2026-09-01' }), /latest check, 2026-09-25/);
  // The newest check's date passes; no checks and null passes, with a warning.
  assert.equal(errs({ checks: [check('2026-09-01'), check('2026-09-25')], lastVerified: '2026-09-25' }), '');
  const none = validateMarket(doc([company({ checks: [], lastVerified: null })]));
  assert.equal(none.errors.length, 0);
  assert.ok(none.warnings.some(w => /never verified/.test(w.msg)));
});

test('a founder with no LinkedIn link is named until someone looks for one', () => {
  const said = founders => validateMarket(doc([company({ founders })])).warnings.map(w => w.msg).filter(msg => /LinkedIn/.test(msg)).join();
  assert.match(said([{ name: 'Ada Forgotten', linkedin: null }, { name: 'Bo Linked', linkedin: 'https://www.linkedin.com/in/bo/' }]), /^1 founder has .*Acme \(Ada Forgotten\)/);
  assert.match(said([{ name: 'Ada Forgotten' }]), /Ada Forgotten/);
  assert.equal(said([{ name: 'Ada Sought', linkedin: null, linkedinSearched: '2026-12-23' }, { name: 'Bo Linked', linkedin: 'https://www.linkedin.com/in/bo/' }]), '');
  assert.equal(said([]), '');
});

test('a watch run that saw every page unchanged relaxes the 7-day warning to 30, never more', () => {
  const at = verified => company({ checks: [{ title: 'Acme site', url: 'https://acme.test/', publisher: 'Acme', date: verified }], lastVerified: verified });
  const stale = (verified, watch) => validateMarket(doc([at(verified)]), { watchConfirmed: watch }).warnings.map(w => w.msg).filter(msg => /verif|full read/.test(msg)).join(' | ');
  // 20 days old: a warning, unless the watch confirmed every page near the snapshot.
  assert.match(stale('2026-09-06', {}), /re-verify/);
  assert.equal(stale('2026-09-06', { acme: '2026-09-25' }), '');
  // A watch run older than the last read says nothing new.
  assert.match(stale('2026-09-06', { acme: '2026-09-01' }), /re-verify/);
  // Past 30 days a full read is due whatever the watch says, and past 60 the old warning stands.
  assert.match(stale('2026-08-20', { acme: '2026-09-25' }), /monthly full read due/);
  assert.match(stale('2026-07-01', { acme: '2026-09-25' }), /not verified in 87 days/);
  // The watch never changes what counts as a check (rule 17 still applies).
  assert.equal(validateMarket(doc([at('2026-09-06')]), { watchConfirmed: { acme: '2026-09-25' } }).errors.length, 0);
});

test('every score change is logged, and the log agrees with the scores shown (rule 18)', () => {
  const log = changes => ({ scoreLog: [{ date: '2026-09-20', note: 'Recalibrated', changes }] });
  const change = over => ({ id: 'acme', axis: 'autonomy', from: 55, to: 50, why: 'Acts only on approval.', ...over });
  // The log matches today's score: no error.
  assert.deepEqual(errorsOf(doc([company()], log([change()]))), []);
  // A score that moved again without a new entry fails.
  assert.match(errorsOf(doc([company({ axes: { ...company().axes, autonomy: { score: 45, rationale: 'x' } } })], log([change()]))).join(' | '), /latest entry \(2026-09-20\) says 50; log the change/);
  // An entry for an axis the map does not have, or one that changes nothing, fails.
  assert.match(errorsOf(doc([company()], log([change(), change({ axis: 'speed', from: 1, to: 2 })]))).join(' | '), /axis "speed"/);
  assert.match(errorsOf(doc([company()], log([change({ from: 50, to: 50 })]))).join(' | '), /records no change/);
  // An entry made between refreshes may be dated after the snapshot (the
  // snapshot moves only with a refresh), but never in the future.
  const later = d => validateMarket(doc([company()], { scoreLog: [{ date: d, note: 'Later', changes: [change()] }] }), { now: '2026-12-13' }).errors.map(e => e.msg).join(' | ');
  assert.equal(later('2026-12-01'), '');
  assert.match(later('2026-12-20'), /in the future/);
});
test('the score log runs oldest first, each change starts where the last ended, and none is logged twice (rule 18)', () => {
  const change = over => ({ id: 'acme', axis: 'autonomy', from: 55, to: 50, why: 'Acts only on approval.', ...over });
  const entry = (date, changes) => ({ date, note: 'Recalibrated', changes });
  const ok = [entry('2026-09-01', [change({ from: 60, to: 55 })]), entry('2026-09-20', [change()])];
  assert.deepEqual(errorsOf(doc([company()], { scoreLog: ok })), []);
  assert.match(errorsOf(doc([company()], { scoreLog: [ok[1], ok[0]] })).join(' | '), /runs oldest first/);
  // A broken chain: the score went to 55, but the next change starts from 65.
  assert.match(errorsOf(doc([company()], { scoreLog: [ok[0], entry('2026-09-20', [change({ from: 65 })])] })).join(' | '), /went to 55 on 2026-09-01, but the entry of 2026-09-20 starts from 65/);
  assert.match(errorsOf(doc([company()], { scoreLog: [entry('2026-09-20', [change(), change()])] })).join(' | '), /twice/);
});
test('compared with the published map, every score change is logged from the published score (rule 18)', () => {
  const published = doc([company()]);
  const moved = (log, score = 45) => doc([company({ axes: { ...company().axes, autonomy: { score, rationale: 'Asks before acting.' } } })], log ? { scoreLog: log } : {});
  const entry = from => [{ date: '2026-09-25', note: 'Recalibrated', changes: [{ id: 'acme', axis: 'autonomy', from, to: 45, why: 'Asks before acting.' }] }];
  // A first change with no log entry passes rule 18 on its own, but not against the published map.
  assert.deepEqual(errorsOf(moved()), []);
  assert.match(compareWithBase(moved(), published).errors.map(e => e.msg).join(), /changed from the published 50 to 45 with no new score log entry/);
  assert.match(compareWithBase(moved(entry(55)), published).errors.map(e => e.msg).join(), /published at 50, but its new score log entry \(2026-09-25\) starts from 55/);
  assert.deepEqual(compareWithBase(moved(entry(50)), published).errors, []);
  // Editing or dropping a published entry is reported.
  const logged = moved(entry(50));
  assert.match(compareWithBase(moved(), logged).warnings.map(w => w.msg).join(), /changed or removed/);
});
test('a locked value cannot change against the published map without the owner\'s say (rule 5)', () => {
  const locked = over => company({ locked: ['lastRound.amountUsd', 'earlierRounds'], earlierRounds: [{ series: 'Pre-seed', amountUsd: 1e6, date: '2025-06-01', confidence: 'manual', source: null }], ...over });
  const published = doc([locked()]);
  assert.deepEqual(compareWithBase(doc([locked()]), published), { errors: [], warnings: [] });
  const changed = doc([locked({ lastRound: round({ amountUsd: 6e6 }) })]);
  assert.match(compareWithBase(changed, published).errors.map(e => e.msg).join(), /locked lastRound.amountUsd changed from 5000000 to 6000000/);
  // The owner's say turns it into a warning that still names the change.
  const approved = compareWithBase(changed, published, { ownerApproved: true });
  assert.deepEqual(approved.errors, []);
  assert.match(approved.warnings.map(w => w.msg).join(), /changed from 5000000 to 6000000 \(owner approved\)/);
  // Removing the lock is a change too.
  assert.match(compareWithBase(doc([locked({ locked: ['earlierRounds'] })]), published).errors.map(e => e.msg).join(), /lock on lastRound.amountUsd was removed/);
  // A locked history may gain a newer round, but its rounds may not change.
  const earlier = locked().earlierRounds;
  const grown = doc([locked({ earlierRounds: [{ series: 'Seed', amountUsd: 2e6, date: '2025-11-01', confidence: 'manual', source: null }, ...earlier] })]);
  assert.deepEqual(compareWithBase(grown, published).errors, []);
  const rewritten = doc([locked({ earlierRounds: [{ ...earlier[0], amountUsd: 2e6 }] })]);
  assert.match(compareWithBase(rewritten, published).errors.map(e => e.msg).join(), /the Pre-seed round of 2025-06-01 changed or went missing/);
  // A company or map with no published version is not compared.
  assert.deepEqual(compareWithBase(changed, null), { errors: [], warnings: [] });
  assert.deepEqual(compareWithBase(doc([locked({ id: 'new-co' })]), published).errors, []);
});
test('a save that loses a round shows as a smaller sum of recorded rounds', () => {
  const before = doc([company({ earlierRounds: [{ series: 'Pre-seed', amountUsd: 1e6, date: '2025-06-01', confidence: 'reported', source: { url: 'https://news.test/pre', publisher: 'Wire', date: '2025-06-01' } }] })]);
  const after = doc([company({ lastRound: round({ series: 'Series A', amountUsd: 3e6, date: '2026-06-01', source: { url: 'https://news.test/a', publisher: 'Wire', date: '2026-06-01' } }) })]);
  assert.match(compareWithBase(after, before).warnings.map(w => w.msg).join(), /add up to \$3M, less than the published \$6M/);
});
test('earlier rounds are dated, sourced and older than the latest round (rule 19)', () => {
  const earlier = over => ({ series: 'Pre-seed', amountUsd: 1e6, date: '2025-12-01', confidence: 'reported', source: { url: 'https://news.test/pre', publisher: 'Wire', date: '2025-12-01' }, ...over });
  assert.deepEqual(errorsOf(doc([company({ earlierRounds: [earlier()] })])), []);
  assert.match(errorsOf(doc([company({ earlierRounds: [earlier({ date: '2026-02-01' })] })])).join('\n'), /is after lastRound.date/);
  assert.match(errorsOf(doc([company({ earlierRounds: [earlier({ source: undefined })] })])).join('\n'), /source/);
  assert.match(errorsOf(doc([company({ earlierRounds: [earlier({ confidence: 'undisclosed' })] })])).join('\n'), /cannot be "undisclosed"/);
});
test('the latest round cannot carry an amount marked undisclosed, as no other round can (rule 19)', () => {
  assert.match(errorsOf(doc([company({ lastRound: round({ confidence: 'undisclosed', postMoneyUsd: null }) })])).join('\n'), /lastRound has an amount, so it cannot be "undisclosed"/);
  assert.deepEqual(errorsOf(doc([company({ lastRound: round({ amountUsd: null, confidence: 'undisclosed', postMoneyUsd: null, source: null }) })])), []);
});
test('an earlier round keeps every field a latest round has, so moving one into the history changes no total (rule 19)', () => {
  const wm = structuredClone(published.find(([file]) => file === 'world-models.json')[1]);
  const pix = wm.companies.find(c => c.id === 'pixverse');
  assert.ok(pix.lastRound.newMoneyUsd != null, 'PixVerse\'s latest round is an extension that carries newMoneyUsd');
  const total = raisedInLastYear(wm).totalUsd;
  // A newer round of unknown size replaces it; the extension moves into the history unchanged.
  pix.earlierRounds = [structuredClone(pix.lastRound), ...(pix.earlierRounds ?? [])];
  pix.lastRound = { series: 'Series D', amountUsd: null, date: wm.market.asOf, leads: [], otherInvestors: [], confidence: 'undisclosed', postMoneyUsd: null, source: null };
  assert.deepEqual(validateMarket(wm).errors, []);
  assert.equal(raisedInLastYear(wm).totalUsd, total);
  // Its new money is still checked there.
  pix.earlierRounds[0].note = null;
  assert.match(validateMarket(wm).errors.map(e => e.msg).join(), /newMoneyUsd needs a note/);
});
test('an extension names its new money within the round and explains it (rule 19)', () => {
  assert.match(errorsOf(doc([company({ lastRound: round({ newMoneyUsd: 9e6, note: 'Extension.' }) })])).join('\n'), /must be part of lastRound.amountUsd/);
  assert.match(errorsOf(doc([company({ lastRound: round({ newMoneyUsd: 2e6, note: null }) })])).join('\n'), /needs a note/);
  assert.deepEqual(errorsOf(doc([company({ lastRound: round({ newMoneyUsd: 2e6, note: 'Extension of a round opened earlier.' }) })])), []);
});
test('a company that left the map keeps its record, the day it left and its outcome together (rule 20)', () => {
  const gone = { name: 'Gone', fails: 'funding', why: 'No venture backing shown.', removedOn: '2026-09-01', outcome: 'excluded', record: { ...company(), id: 'gone', name: 'Gone' } };
  assert.deepEqual(errorsOf(doc([company()], { judgedExcluded: [gone] })), []);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [{ ...gone, outcome: undefined }] })).join('\n'), /record, removedOn and outcome together; outcome missing/);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [{ ...gone, removedOn: '2027-01-01' }] })).join('\n'), /after market.asOf/);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [{ ...gone, record: { ...company() } }] })).join('\n'), /still on the map/);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [{ ...gone, outcome: 'vanished' }] })).join('\n'), /outcome/);
});
test('a departed company\'s saved row is a company row, and its rounds follow rule 19 (rule 20)', () => {
  const row = over => ({ ...company({ id: 'gone', name: 'Gone' }), ...over });
  const gone = record => ({ name: 'Gone', fails: 'funding', why: 'No venture backing shown.', removedOn: '2026-09-01', outcome: 'shut down', record });
  assert.deepEqual(errorsOf(doc([company()], { judgedExcluded: [gone(row())] })), []);
  // Its scores are kept as they were, off today's grid or not.
  assert.deepEqual(errorsOf(doc([company()], { judgedExcluded: [gone(row({ axes: { autonomy: { score: 62 } } }))] })), []);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [gone(row({ lastRound: { series: 'Seed', amountUsd: 'a lot', confidence: 'reported' } }))] })).join('\n'), /saved record \/lastRound\/amountUsd must be number/);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [gone(row({ lastRound: round({ confidence: 'undisclosed' }) }))] })).join('\n'), /saved record: a round with an amount cannot be "undisclosed"/);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [gone(row({ earlierRounds: [{ series: 'Pre-seed', amountUsd: 1e6, date: '2025-06-01', confidence: 'reported', source: null }] }))] })).join('\n'), /no source is attached/);
  assert.match(errorsOf(doc([company()], { judgedExcluded: [gone(row({ unknownField: 1 }))] })).join('\n'), /saved record \/ must NOT have additional properties/);
});
test('a map names its focus groups, so the page can name every company\'s (rule 9)', () => {
  const bare = doc();
  delete bare.market.categories;
  assert.match(errorsOf(bare).join('\n'), /must have required property 'categories'/);
  assert.match(errorsOf(doc(undefined, { categories: [] })).join('\n'), /must NOT have fewer than 1 items/);
});
test('a company that left the map keeps its rounds on its judged entry (rule 19)', () => {
  const left = { name: 'Gone', fails: 'still operating', why: 'Shut down.', rounds: [{ series: 'Seed', amountUsd: 7.5e6, date: '2026-10-01', confidence: 'reported', source: { url: 'https://news.test/gone', publisher: 'Wire', date: '2026-10-01' } }] };
  assert.match(errorsOf(doc([company()], { judgedExcluded: [left] })).join('\n'), /after market.asOf/);
  assert.deepEqual(errorsOf(doc([company()], { judgedExcluded: [{ ...left, rounds: [{ ...left.rounds[0], date: '2026-09-01', source: { ...left.rounds[0].source, date: '2026-09-01' } }] }] })), []);
});

test('labels placed by hand name a vertical axis, a bubble size and a company on the map; a broken one is a warning', () => {
  const pin = { form: 'name', x: 'right 2', y: 'middle 0' };
  assert.deepEqual(errorsOf(doc(undefined, { labelPins: { breadth: { valuation: { acme: pin }, raised: { acme: pin } } } })), []);
  assert.match(errorsOf(doc(undefined, { labelPins: { speed: { valuation: { acme: pin } } } })).join(), /not a vertical axis/);
  assert.match(errorsOf(doc(undefined, { labelPins: { breadth: { raised: { nobody: pin } } } })).join(), /not on this map/);
  assert.match(errorsOf(doc(undefined, { labelPins: { breadth: { valuation: { acme: { ...pin, x: 'east 2' } } } } })).join(), /pattern/);
  // One set per axis, from before positions were kept per bubble size.
  assert.match(errorsOf(doc(undefined, { labelPins: { breadth: { acme: pin } } })).join(), /labelPins\/breadth property name must be valid/);
  // Two companies at the same scores; Acme's name pinned onto Beta's mark with
  // bubbles by valuation only: the funding view has no positions, so nothing breaks there.
  const beta = company({ id: 'beta', name: 'Beta', company: 'Beta', axes: { autonomy: { score: 60, rationale: 'x' }, breadth: { score: 50, rationale: 'y' } } });
  const result = validateMarket(doc([company(), beta], { labelPins: { breadth: { valuation: { acme: { form: 'name', x: 'right 100', y: 'middle 0' } } } } }));
  assert.deepEqual(result.errors, []);
  const broken = result.warnings.map(w => w.msg).filter(msg => /placed by hand/.test(msg));
  assert.equal(broken.length, 1);
  assert.match(broken[0], /placed by hand on breadth breaks with bubbles by post-money valuation: .*covers Beta's mark/);
});

test('a round may give the day it closed and the day it was first reported, besides the day it was announced (rule 21)', () => {
  const ok = { lastRound: round({ date: '2026-03-10', closedOn: '2026-02-01', reportedOn: '2026-03-02' }) };
  assert.deepEqual(errorsOf(doc([company(ok)])), []);
  assert.deepEqual(errorsOf(doc([company({ lastRound: round({ date: '2026-03-10', closedOn: '2026-04-15' }) })])), [], 'a deal may close after it is announced');
  const bad = (over, pattern) => assert.match(errorsOf(doc([company({ lastRound: round(over) })])).join('\n'), pattern);
  bad({ closedOn: '2026-10-01' }, /lastRound\.closedOn 2026-10-01 is after market\.asOf/);
  bad({ date: '2026-03-10', closedOn: '2026-03-10' }, /closedOn is the day it was announced/);
  bad({ date: '2026-03-10', reportedOn: '2026-03-10' }, /reportedOn \(2026-03-10\) must be before the day it was announced/);
  bad({ date: '2026-03-10', reportedOn: '2026-03-12' }, /must be before the day it was announced/);
  bad({ date: null, confidence: 'undisclosed', amountUsd: null, postMoneyUsd: null, reportedOn: '2026-03-12' }, /reportedOn needs the announcement date/);
  // The same wherever a round is kept: the history, a judged entry's rounds and a saved record.
  const history = company({ earlierRounds: [round({ series: 'Pre-seed', date: '2025-11-01', closedOn: '2025-11-01' })] });
  assert.match(errorsOf(doc([history])).join('\n'), /the Pre-seed earlier round of 2025-11-01\.closedOn is the day it was announced/);
  const judged = { name: 'Gone', fails: 'Inclusion', why: 'Too small.', rounds: [round({ series: 'Seed', date: '2026-02-01', reportedOn: '2026-02-05' })] };
  assert.match(errorsOf(doc([company()], { judgedExcluded: [judged] })).join('\n'), /reportedOn \(2026-02-05\) must be before/);
});

test('a score between anchors names the anchor it meets, and structured evidence points at checks (rule 8)', () => {
  const scored = (score, rationale, more = {}) => company({ axes: { autonomy: { score, rationale, ...more }, breadth: { score: 50, rationale: 'Mail and calendar.' } } });
  // A rubric with anchors at 0, 50 and 100 (a rubric of two anchors has nothing between them to name).
  const axes = { x: { key: 'autonomy', label: 'Autonomy', rubric: '0 = prompted every time; 50 = acts on a schedule; 100 = acts unprompted' }, y: doc().market.axes.y };
  const mapOf = (companies, market = {}) => doc(companies, { axes, ...market });
  assert.deepEqual(errorsOf(mapOf([scored(100, 'Acts unprompted.')])), [], 'a score on an anchor names none');
  assert.deepEqual(errorsOf(mapOf([scored(15, 'Meets the 0 anchor; scheduled runs lift it.')])), []);
  assert.match(errorsOf(mapOf([scored(15, 'Some autonomy, with $0 cost and 0% errors.')])).join('\n'), /sits between anchors, but its reasoning does not name the anchor it meets \(0\)/);
  const check = company().checks[0].url;
  assert.deepEqual(errorsOf(mapOf([scored(15, 'Acme Agent 2 meets the 0 anchor.', { product: 'Acme Agent 2', evidence: [check] })])), []);
  assert.match(errorsOf(mapOf([scored(15, 'Acme meets the 0 anchor.', { product: 'Acme Agent 2', evidence: [check] })])).join('\n'), /does not name the product it scores \(Acme Agent 2\)/);
  assert.match(errorsOf(mapOf([scored(15, 'Acme Agent 2 meets the 0 anchor.', { product: 'Acme Agent 2', evidence: ['https://elsewhere.test/'] })])).join('\n'), /evidence https:\/\/elsewhere\.test\/ is not one of the company's checks/);
  // A score changed from December 15, 2026 on carries both.
  const log = date => ({ scoreLog: [{ date, note: 'Reassessed.', changes: [{ id: 'acme', axis: 'autonomy', from: 10, to: 15, why: 'Scheduled runs.' }] }] });
  const asOf = { asOf: '2026-12-20' }, now = { now: '2026-12-20' };
  const plain = mapOf([scored(15, 'Meets the 0 anchor; scheduled runs lift it.', { })]);
  const at = (d, date) => validateMarket({ ...d, market: { ...d.market, ...asOf, ...log(date) } }, now).errors.map(e => e.msg).join('\n');
  assert.doesNotMatch(at(plain, '2026-12-14'), /names its product/, 'earlier changes are filled in at the next reassessment');
  assert.match(at(plain, '2026-12-15'), /the autonomy score changed on 2026-12-15, so it names its product and lists its evidence/);
  const full = mapOf([scored(15, 'Acme Agent 2 meets the 0 anchor; scheduled runs lift it.', { product: 'Acme Agent 2', evidence: [check] })]);
  assert.doesNotMatch(at(full, '2026-12-15'), /names its product/);
});
