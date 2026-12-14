import test from 'node:test';
import assert from 'node:assert/strict';
import { raisedInLastYear, windowStart, isFundingRound, recentRounds } from './funding.mjs';

const round = (date, amountUsd, extra = {}) => ({ series: 'Seed', date, amountUsd, confidence: 'reported', ...extra });
const doc = (companies, market = {}) => ({ market: { asOf: '2026-12-07', ...market }, companies });

test('the window is the 12 months up to and including the snapshot date', () => {
  assert.equal(windowStart('2026-12-07'), '2025-12-07');
  const result = raisedInLastYear(doc([
    { name: 'Inside', class: 'independent', lastRound: round('2026-12-07', 5) },
    { name: 'Edge', class: 'independent', lastRound: round('2025-12-08', 7) },
    { name: 'Outside', class: 'independent', lastRound: round('2025-12-07', 100) },
  ]));
  assert.equal(result.totalUsd, 12);
  assert.equal(result.companies, 2);
});

test('every round counts, not only the latest one', () => {
  const result = raisedInLastYear(doc([
    { name: 'A', class: 'independent', lastRound: round('2026-09-01', 30), earlierRounds: [round('2026-02-01', 10), round('2025-06-01', 99)] },
  ]));
  assert.equal(result.totalUsd, 40, 'the 2025 round is outside the window');
  assert.equal(result.rounds.length, 2);
});

test('an extension counts only the new money announced with it', () => {
  const result = raisedInLastYear(doc([
    { name: 'Ext', class: 'independent', lastRound: round('2026-07-14', 439, { newMoneyUsd: 139 }), earlierRounds: [round('2026-03-13', 300)] },
  ]));
  assert.equal(result.totalUsd, 439);
});

test('companies that left the map after shutting down or being acquired still count', () => {
  const result = raisedInLastYear(doc([], { judgedExcluded: [{ name: 'Gone', fails: 'still operating', why: 'Shut down.', rounds: [round('2026-09-03', 7.5)] }] }));
  assert.equal(result.totalUsd, 7.5);
  assert.deepEqual(result.rounds.map(r => r.name), ['Gone']);
});

test('acquisitions, platforms, undisclosed and rumored figures are left out', () => {
  assert.equal(isFundingRound({ series: 'Acquired by Amazon' }), false);
  const result = raisedInLastYear(doc([
    { name: 'Bought', class: 'acquired', lastRound: round('2026-07-23', 400, { series: 'Acquired' }), earlierRounds: [round('2026-04-08', 10)] },
    { name: 'Platform', class: 'platform', lastRound: round('2026-05-01', 1000) },
    { name: 'Quiet', class: 'independent', lastRound: round('2026-05-01', null, { confidence: 'undisclosed' }) },
    { name: 'Rumor', class: 'independent', lastRound: round('2026-05-01', 500, { confidence: 'rumored' }) },
    { name: 'Floor', class: 'independent', lastRound: round('2026-05-01', 20, { confidence: 'minimum' }) },
    { name: 'Owner', class: 'independent', lastRound: round('2026-05-01', 6, { confidence: 'manual' }) },
  ]));
  assert.equal(result.totalUsd, 36, 'the acquired company’s funding round, a minimum and a manual figure');
});

// CODE-5: the hero's "rounds in the last 90 days" counted companies, so Mecka's
// October and December rounds counted once.
test('rounds in the last 90 days are counted one by one', () => {
  const count = recentRounds(doc([
    { name: 'Two', class: 'independent', lastRound: round('2026-12-01', 30), earlierRounds: [round('2026-10-07', 10), round('2026-06-01', 99)] },
    { name: 'Edge', class: 'independent', lastRound: round('2026-09-08', 5) },
    { name: 'Too old', class: 'independent', lastRound: round('2026-09-07', 5) },
    { name: 'Size unknown', class: 'independent', lastRound: { series: 'Seed', date: '2026-11-01', amountUsd: null, confidence: 'undisclosed' } },
    { name: 'Undated', class: 'independent', lastRound: { series: 'Seed', date: null, confidence: 'undisclosed' } },
    { name: 'Platform', class: 'platform', lastRound: round('2026-11-01', 1e9) },
    { name: 'Bought', class: 'acquired', lastRound: { series: 'Acquired by Big', date: '2026-11-01', confidence: 'reported' } },
  ]));
  assert.equal(count, 4, 'two rounds for Two, the 90th day, and the round of unknown size');
});
