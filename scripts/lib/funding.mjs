/**
 * Money raised in the 12 months to a map's snapshot date (`market.asOf`).
 *
 * Every funding round announced in the window counts, not only each company's
 * latest one: `lastRound`, the rounds in `earlierRounds`, and the rounds kept on
 * a `judgedExcluded` entry for a company that left the map because it shut down
 * or was acquired. The window moves with `asOf`, so the figure is recalculated
 * at every build; a refresh only has to record each new round.
 *
 * Left out: platform products (their money is the parent's), acquisitions
 * (a deal price is not money raised), and rounds whose size was not disclosed
 * or is only rumored or estimated. The figure is therefore a floor.
 */

// Confidence levels whose amounts are added up. Manual figures are the owner's own.
export const COUNTED = new Set(['reported', 'minimum', 'manual']);

// lastRound also records events that are not money raised.
const NOT_A_ROUND = /^(acquired|public company|private — not comparable|parent product)/i;
export const isFundingRound = round => Boolean(round?.series) && !NOT_A_ROUND.test(round.series);

// The amount a round adds: for an extension that restates a round opened
// earlier, only the new money announced on its date (`newMoneyUsd`).
const freshAmount = round => round.newMoneyUsd ?? round.amountUsd;

export function windowStart(asOf) {
  const start = new Date(`${asOf}T00:00:00Z`);
  start.setUTCFullYear(start.getUTCFullYear() - 1);
  return start.toISOString().slice(0, 10);
}

// Funding rounds announced in the `days` before the snapshot date, counted one
// by one: a company with two rounds in the window counts twice. Independents
// only: an acquired company's latest event is its acquisition, and a platform's
// round belongs to its parent. A round counts whether or not its size is public.
export function recentRounds(doc, days = 90) {
  const end = Date.parse(`${doc.market.asOf}T00:00:00Z`);
  const recent = date => { const age = (end - Date.parse(`${date}T00:00:00Z`)) / 864e5; return age >= 0 && age <= days; };
  let count = 0;
  for (const c of doc.companies) {
    if (c.class !== 'independent') continue;
    for (const round of [c.lastRound, ...(c.earlierRounds ?? [])]) if (isFundingRound(round) && round.date && recent(round.date)) count++;
  }
  return count;
}

export function raisedInLastYear(doc) {
  const to = doc.market.asOf, from = windowStart(to);
  const inWindow = date => Boolean(date) && date > from && date <= to;
  const rounds = [];
  const add = (name, round) => {
    const amountUsd = freshAmount(round);
    if (isFundingRound(round) && inWindow(round.date) && COUNTED.has(round.confidence) && amountUsd > 0) {
      // What the rounds report shows beside each figure: how firm it is, the
      // round's headline size when only part of it was new money, its source,
      // and the other dates a round can carry. The site uses only the totals.
      rounds.push({
        name, series: round.series, date: round.date, amountUsd, confidence: round.confidence,
        headlineUsd: round.newMoneyUsd != null && round.amountUsd != null && round.amountUsd !== amountUsd ? round.amountUsd : null,
        source: round.source ? { publisher: round.source.publisher ?? null, date: round.source.date ?? null } : null,
        closedOn: round.closedOn ?? null, reportedOn: round.reportedOn ?? null,
      });
    }
  };
  for (const c of doc.companies) {
    if (c.class === 'platform') continue;
    if (c.lastRound) add(c.name, c.lastRound);
    for (const round of c.earlierRounds ?? []) add(c.name, round);
  }
  for (const item of doc.market.judgedExcluded ?? []) for (const round of item.rounds ?? []) add(item.name, round);
  rounds.sort((a, b) => b.date.localeCompare(a.date) || b.amountUsd - a.amountUsd);
  const since = new Date(`${from}T00:00:00Z`); since.setUTCDate(since.getUTCDate() + 1);
  return {
    from,
    // The first day inside the window, for display.
    since: since.toISOString().slice(0, 10),
    to,
    totalUsd: rounds.reduce((sum, r) => sum + r.amountUsd, 0),
    rounds,
    companies: new Set(rounds.map(r => r.name)).size,
  };
}
