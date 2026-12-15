import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { anchorsAround, axisOf, companyReport, peersReport, roundsReport, layoutOnce, planReport } from './reports.mjs';
import { raisedInLastYear } from './funding.mjs';
import { totalMoney } from '../../templates/map-model.mjs';
import { urlKey } from './research.mjs';

const MARKETS = new URL('../../data/markets/', import.meta.url);
const maps = fs.readdirSync(MARKETS).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(new URL(f, MARKETS), 'utf8')));
const map = maps[0];
const company = map.companies.find(c => c.class !== 'platform');

test('a score meets the highest anchor at or below it; the next anchor is the one above', () => {
  const rubric = '0 = none; 25 = some; 50 = half; 75 = most; 100 = all';
  assert.deepEqual([anchorsAround(rubric, 60).met.score, anchorsAround(rubric, 60).next.score], [50, 75]);
  assert.deepEqual([anchorsAround(rubric, 75).met.score, anchorsAround(rubric, 75).next.score], [75, 100]);
  assert.equal(anchorsAround(rubric, 100).next, null);
  assert.equal(axisOf(map, 'x').key, map.market.axes.x.key);
  assert.equal(axisOf(map, map.market.axes.y.key), map.market.axes.y);
  assert.throws(() => axisOf(map, 'nope'), /has no axis/);
});

test('the company report shows each score against its anchors, its evidence and its pages', () => {
  const research = {
    ledger: { entries: [{ read: '2026-12-07', market: map.market.id, company: company.id, result: 'confirms', claim: 'Still shipping', quote: 'now available', url: 'https://x.test/' }] },
    sources: { [map.market.id]: { companies: { [company.id]: { pages: [{ url: 'https://x.test/', kind: 'home' }] } } } },
    watch: { [map.market.id]: { runs: [{ date: '2026-12-07' }], pages: { [urlKey('https://x.test/')]: { status: 'changed', checked: '2026-12-07' } } } },
  };
  const { data, text } = companyReport(map, company.id, research);
  assert.equal(data.scores.length, ['x', 'y', 'yAlt'].filter(k => map.market.axes[k]).length);
  for (const s of data.scores) assert.ok(s.meets.score <= s.score);
  assert.match(text, /"now available"/);
  assert.match(text, /home\s+changed\s+https:\/\/x\.test\//);
  assert.throws(() => companyReport(map, 'nobody'), /is not on/);
});

test('the company report shows the funding fields and marks the locked ones', () => {
  const source = (publisher, date) => ({ url: `https://${publisher.toLowerCase()}.test/`, publisher, date });
  const funded = {
    ...company, id: 'funded-co', locked: ['metrics.totalRaisedUsd', 'lastRound.leads', 'earlierRounds'],
    metrics: { totalRaisedUsd: 280e6, totalRaisedConfidence: 'minimum', totalRaisedSource: source('Teahose', '2026-08-24') },
    lastRound: { series: 'Series B', amountUsd: 138e6, postMoneyUsd: 2.1e9, date: '2026-06-23', leads: ['Lead Fund'], otherInvestors: ['Other Fund'],
      confidence: 'reported', postMoneyConfidence: 'minimum', postMoneyBasis: 'carried', note: 'A note on the round.',
      source: source('Gasgoo', '2026-06-23'), postMoneySource: source('Forbes', '2026-05-26') },
    earlierRounds: [{ series: 'Series A', amountUsd: 20e6, date: '2025-03-11', leads: [], otherInvestors: [], confidence: 'reported', source: source('EqualOcean', '2025-03-11') }],
  };
  const { text } = companyReport({ ...map, companies: [...map.companies, funded] }, 'funded-co');
  assert.match(text, /total: \$280M \(minimum\) \[locked\] — Teahose, 2026-08-24 https:\/\/teahose\.test\//);
  assert.match(text, /last round: 2026-06-23 Series B \$138M \(reported\) · post-money \$2\.1B \(minimum, carried\)\n/);
  assert.match(text, /leads: Lead Fund \[locked\] · others: Other Fund\n/);
  assert.match(text, /valuation source: Forbes, 2026-05-26/);
  assert.match(text, /note: A note on the round\./);
  assert.match(text, /earlier rounds \(1\) \[locked\]:\n {4}2025-03-11 Series A \$20M \(reported\)\n.*\n {6}source: EqualOcean, 2025-03-11/);
});

test('peers are grouped by the anchor they meet, and a score picks its anchor\'s group', () => {
  const axis = map.market.axes.x;
  const all = peersReport(map, 'x').data;
  assert.equal(all.groups.reduce((n, g) => n + g.companies.length, 0), map.companies.length);
  for (const g of all.groups) for (const c of g.companies) assert.equal(anchorsAround(axis.rubric, c.score).met.score, g.anchor);
  const score = company.axes[axis.key].score;
  const one = peersReport(map, axis.key, score).data;
  assert.equal(one.groups.length, 1);
  assert.ok(one.groups[0].companies.some(c => c.id === company.id));
});

test('the rounds report adds up to the hero total, and says why other rounds are left out', () => {
  for (const doc of maps) {
    const { data, text } = roundsReport(doc);
    assert.equal(data.totalUsd, raisedInLastYear(doc).totalUsd);
    assert.ok(text.startsWith(`${doc.market.id}: ${totalMoney(data.totalUsd)} publicly raised`));
    for (const left of data.left) assert.ok(left.reason);
    // G12: each counted round says how firm it is and where it comes from.
    for (const round of data.rounds) assert.ok(round.confidence, `${round.name} ${round.series}`);
  }
  const doc = {
    market: { id: 'test-map', asOf: '2026-12-14' },
    companies: [{ id: 'acme', name: 'Acme', class: 'independent', lastRound: {
      series: 'Series A extension', date: '2026-10-01', amountUsd: 50e6, newMoneyUsd: 20e6, confidence: 'reported',
      closedOn: '2026-09-20', reportedOn: '2026-09-25', source: { url: 'https://example.com/a', publisher: 'Example', date: '2026-10-01' },
    } }],
  };
  const { text } = roundsReport(doc);
  assert.match(text, /2026-10-01 +\$20M  Acme — Series A extension\n +reported · new money of a \$50M round · Example, 2026-10-01 · closed 2026-09-20 · first reported 2026-09-25/);
});

test('the layout report counts what a reader would see on a desktop chart', () => {
  const run = layoutOnce(map, { width: 1160, axis: map.market.axes.y.key, size: 'valuation' });
  for (const key of ['hidden', 'outside', 'overlapping', 'labelsOnMarks', 'labelsOverlapping', 'leftOfAxis']) assert.ok(Array.isArray(run[key]), key);
  assert.equal(run.leftOfAxis.length, 0, 'labels never sit left of the y axis');
});

test('the layout report lays the map out as the page does, with the owner\'s pins', () => {
  // B9: it used its own node builder, ignored the pins and drew platforms as circles.
  const pinnedMap = maps.find(doc => Object.keys(doc.market.labelPins?.[doc.market.axes.y.key]?.valuation ?? {}).length);
  const axis = pinnedMap.market.axes.y.key;
  const wide = layoutOnce(pinnedMap, { width: 1160, axis, size: 'valuation' });
  assert.equal(wide.laidOutAt, 1320, 'from 1080px up the page shows the 1320 layout, scaled');
  assert.ok(wide.pinned > 0, 'the hand-placed labels are used there');
  assert.deepEqual(layoutOnce(pinnedMap, { width: 1320, axis, size: 'valuation' }), { ...wide, width: 1320 });
  const narrow = layoutOnce(pinnedMap, { width: 960, axis, size: 'valuation' });
  assert.equal(narrow.laidOutAt, 960);
  assert.equal(narrow.pinned, 0, 'pins belong to the design layout only');
});

test('the plan asks for a full read past 30 days and lists pages the watch could not clear', () => {
  const [a, b] = map.companies;
  const research = {
    ledger: { entries: [{ read: '2026-12-01', market: map.market.id, company: b.id, field: 'founded', result: 'contradicts', claim: 'Founded 2023, not 2024', quote: 'since 2023', url: 'https://b.test/about' }] },
    sources: { [map.market.id]: { companies: {
      [a.id]: { pages: [{ url: 'https://a.test/', kind: 'home' }] },
      [b.id]: { pages: [{ url: 'https://b.test/', kind: 'home' }, { url: 'https://b.test/blog', kind: 'blog' }] },
    } } },
    watch: { [map.market.id]: { runs: [{ date: '2026-12-07' }], pages: {
      [urlKey('https://a.test/')]: { status: 'unchanged', checked: '2026-12-07' },
      [urlKey('https://b.test/')]: { status: 'unchanged', checked: '2026-12-07' },
      [urlKey('https://b.test/blog')]: { status: 'thin', checked: '2026-12-07' },
    } } },
  };
  const { data, text } = planReport(map, research, { now: '2026-12-07' });
  const plan = id => data.companies.find(c => c.id === id);
  assert.equal(plan(a.id).confirmedOn, '2026-12-07');
  assert.equal(plan(a.id).toRead.length, 0);
  assert.deepEqual(plan(b.id).toRead.map(p => p.status), ['thin']);
  assert.equal(plan(b.id).contradicted[0].field, 'founded');
  assert.match(text, /re-verify founded/);
  assert.match(text, /Watch results are not checks/);
  // A month later everyone is due a full read, whatever the watch says.
  assert.ok(planReport(map, research, { now: '2027-01-30' }).data.companies.every(c => c.fullRead));
});

// CODE-11. A plan built on one company with two listed pages, one of them read by hand.
const planFixture = ({ checks = [], entries = [], runs = [{ date: '2026-12-07' }], locked = [] } = {}) => {
  const doc = structuredClone(map);
  const c = doc.companies.find(x => x.class !== 'platform');
  Object.assign(c, { checks, locked, lastVerified: checks.map(k => k.date).sort().pop() ?? null });
  doc.companies = [c];
  const research = {
    ledger: { entries: entries.map(e => ({ market: doc.market.id, company: c.id, ...e })) },
    sources: { [doc.market.id]: { companies: { [c.id]: { pages: [{ url: 'https://c.test/', kind: 'home' }, { url: 'https://c.test/app', kind: 'product', watch: false }] } } } },
    watch: { [doc.market.id]: { runs, pages: { [urlKey('https://c.test/')]: { status: 'unchanged', checked: runs.at(-1)?.date } } } },
  };
  return { doc, c, research };
};
const check = (url, date) => ({ title: 'Page', url, publisher: 'C', date });

test('G1: reading one page does not reset the month for the whole company', () => {
  const { doc, research } = planFixture({ checks: [check('https://c.test/', '2026-11-01'), check('https://c.test/app', '2026-11-01'), check('https://c.test/', '2026-12-05')] });
  const [plan] = planReport(doc, research, { now: '2026-12-07' }).data.companies;
  assert.equal(plan.lastVerified, '2026-12-05');
  assert.equal(plan.lastFullRead, '2026-11-01', 'the hand-read page was last read on November 1');
  assert.equal(plan.fullRead, true, '36 days since every page was read');
  const done = planFixture({ checks: [check('https://c.test/', '2026-12-05'), check('https://c.test/app', '2026-12-06')] });
  assert.equal(planReport(done.doc, done.research, { now: '2026-12-07' }).data.companies[0].fullRead, false);
  // A ledger reading counts like a check.
  const ledger = planFixture({ checks: [check('https://c.test/', '2026-12-05')], entries: [{ read: '2026-12-06', result: 'confirms', claim: 'x', quote: 'x', url: 'https://c.test/app' }] });
  assert.equal(planReport(ledger.doc, ledger.research, { now: '2026-12-07' }).data.companies[0].lastFullRead, '2026-12-05');
});

test('G2: an old watch run clears nothing', () => {
  const { doc, research } = planFixture({ runs: [{ date: '2026-11-20' }] });
  const { data, text } = planReport(doc, research, { now: '2026-12-07' });
  assert.match(text, /WARNING: the last watch run \(2026-11-20\) is 17 days old/);
  assert.equal(data.companies[0].unchanged, 0);
  assert.ok(data.companies[0].toRead.some(p => p.url === 'https://c.test/' && p.status === 'watch out of date'));
  assert.doesNotMatch(planReport(doc, planFixture().research, { now: '2026-12-07' }).text, /WARNING/);
});

test('G3: pages the watch skips, and every page before the first run, are listed to read by hand', () => {
  const { doc, research } = planFixture();
  const { data, text } = planReport(doc, research, { now: '2026-12-07' });
  assert.ok(data.companies[0].toRead.some(p => p.url === 'https://c.test/app' && p.status === 'read by hand'));
  assert.match(text, /read by hand: https:\/\/c\.test\/app/);
  const first = planFixture({ runs: [] });
  const before = planReport(first.doc, first.research, { now: '2026-12-07' }).text;
  assert.match(before, /not watched: https:\/\/c\.test\/ — no watch run yet: read it/);
  assert.match(before, /read by hand: https:\/\/c\.test\/app/);
});

test('G7: a ledger contradiction on a locked field is always shown to the owner', () => {
  // As Owkin's press kit ($304.1M) against the owner's locked $334M.
  const entries = [{ read: '2026-12-06', field: 'metrics.totalRaisedUsd', result: 'contradicts', claim: 'Press kit: $304.1M raised, against the manual $334M', quote: 'has raised $304.1m', url: 'https://c.test/press' }];
  const { doc, research } = planFixture({ entries, locked: ['metrics.totalRaisedUsd'] });
  const { data, text } = planReport(doc, research, { now: '2026-12-07' });
  assert.equal(data.companies[0].lockedConflicts[0].field, 'metrics.totalRaisedUsd');
  assert.match(text, /For the owner: the ledger contradicts 1 locked field/);
  assert.match(text, /locked metrics\.totalRaisedUsd contradicted/);
  // A field under a locked path counts; an unlocked volatile field is not listed.
  const under = planFixture({ entries: [{ ...entries[0], field: 'earlierRounds.0.amountUsd' }], locked: ['earlierRounds'] });
  assert.equal(planReport(under.doc, under.research, { now: '2026-12-07' }).data.companies[0].lockedConflicts[0].lock, 'earlierRounds');
  const open = planFixture({ entries });
  assert.equal(planReport(open.doc, open.research, { now: '2026-12-07' }).data.companies[0].lockedConflicts.length, 0);
});
