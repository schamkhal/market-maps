#!/usr/bin/env node
/**
 * Watches the first-party pages in research/sources and says which need reading.
 *
 *   npm run watch -- [--map M] [--company ID] [--limit N] [--dry-run]
 *
 * For each listed page it fetches the text, compares a hash with the last run,
 * and looks for the quotes the ledger recorded the last time someone read the
 * page. A page counts as unchanged only when someone read it on or after the
 * day it last changed and every one of those quotes is still on it. Pages that
 * come back blank, blocked or walled go to a reader.
 *
 * It identifies itself honestly (set WATCH_USER_AGENT to change the wording),
 * obeys robots.txt and research/blocked.json, never retries a refusal, and
 * waits between requests to one site. It keeps hashes, lengths and dates in
 * research/watch/<map>.json, never page text. Its results are not checks:
 * nothing in data/markets changes and `lastVerified` does not move.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadResearch, readings, urlKey, blockedSite, watchRecord, pageText, feedLinks, feedItems,
  parseRobots, robotsAllows, robotsDelay, WATCH_ACTIONS, NEWS_DAYS, RESEARCH_DIR, daysBetween, today,
} from './lib/research.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'source-watch';
const UA = process.env.WATCH_USER_AGENT || `${TOKEN}/1.0 (checks public pages for changes; obeys robots.txt)`;
const SITES_AT_ONCE = 6, MIN_GAP_MS = 1500, MAX_GAP_MS = 10000, TIMEOUT_MS = 20000;
const REFUSED = new Set([401, 403, 429, 451]);

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(`--${name}`); return i < 0 ? null : args[i + 1]?.startsWith('--') || args[i + 1] == null ? true : args[i + 1]; };
const only = { map: opt('map'), company: opt('company') }, limit = Number(opt('limit')) || Infinity, dry = Boolean(opt('dry-run'));
const date = today();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const research = loadResearch(ROOT);
const docs = fs.readdirSync(path.join(ROOT, 'data/markets')).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/markets', f), 'utf8')))
  .filter(doc => !only.map || doc.market.id === only.map);
if (!docs.length) { console.error(`no map "${only.map}"`); process.exit(1); }

// ── robots.txt, once per site ────────────────────────────────────────────
const robots = new Map();
function robotsOf(origin) {
  if (!robots.has(origin)) robots.set(origin, (async () => {
    try {
      const res = await fetch(`${origin}/robots.txt`, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (REFUSED.has(res.status)) return { refused: `robots.txt answered HTTP ${res.status}` };
      if (res.status >= 400 && res.status < 500) return { groups: [] };          // no robots.txt: no rules
      if (!res.ok) return { refused: `robots.txt answered HTTP ${res.status}` };  // server trouble: stay away
      return { groups: parseRobots(await res.text()) };
    } catch (e) {
      return { refused: `robots.txt unreachable (${e.cause?.code ?? e.name})` };
    }
  })());
  return robots.get(origin);
}

async function load(url, kind) {
  const url_ = new URL(url);
  const rules = await robotsOf(url_.origin);
  if (rules.refused) return { fetched: { blocked: rules.refused }, delay: 0 };
  if (!robotsAllows(rules.groups, TOKEN, url_.pathname + url_.search)) return { fetched: { blocked: 'robots.txt disallows it' }, delay: 0 };
  const delay = Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, robotsDelay(rules.groups, TOKEN) * 1000));
  let res;
  try {
    res = await fetch(url, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.5' },
      redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return { fetched: { error: e.name === 'TimeoutError' ? 'timed out' : String(e.cause?.code ?? e.message) }, delay };
  }
  if (REFUSED.has(res.status)) return { fetched: { http: res.status, blocked: `HTTP ${res.status}` }, delay };
  if (!res.ok) return { fetched: { http: res.status, error: `HTTP ${res.status}` }, delay };
  const type = res.headers.get('content-type') ?? '';
  if (!/html|xml|rss|atom|text\/plain/i.test(type)) return { fetched: { http: res.status, error: `not a page (${type.split(';')[0] || 'no type'})` }, delay };
  const body = await res.text();
  if (kind === 'rss' || /xml|rss|atom/i.test(type) && !/html/i.test(type)) {
    const items = feedItems(body);
    return { fetched: { http: res.status, text: items.map(i => `${i.title} ${i.link} ${i.date}`).join('\n') }, items, delay };
  }
  return { fetched: { http: res.status, text: pageText(body) }, feeds: feedLinks(body, res.url || url), delay };
}

// ── The run ──────────────────────────────────────────────────────────────
const summary = [];
for (const doc of docs) {
  const id = doc.market.id;
  const registry = research.sources[id];
  if (!registry) { console.log(`${id}: no source list (npm run research -- sources-seed)`); continue; }
  const file = path.join(ROOT, RESEARCH_DIR, 'watch', `${id}.json`);
  const state = research.watch[id] ?? { market: id, runs: [], pages: {} };
  const pageReadings = readings(research.ledger.entries.filter(e => e.market === id));
  const jobs = [];
  for (const [companyId, entry] of Object.entries(registry.companies)) {
    if (only.company && companyId !== only.company) continue;
    for (const page of entry.pages) if (page.watch !== false) jobs.push({ companyId, page });
  }
  jobs.splice(limit);
  if (dry) {
    for (const { companyId, page } of jobs) {
      const site = blockedSite(page.url, research.blocked);
      console.log(`${id} ${companyId} ${page.kind} ${page.url}${site ? `  (skipped: ${site.host} is on the blocked list)` : ''}`);
    }
    continue;
  }
  // One queue per site, several sites at a time.
  const bySite = new Map();
  for (const job of jobs) {
    const origin = new URL(job.page.url).origin;
    if (!bySite.has(origin)) bySite.set(origin, []);
    bySite.get(origin).push(job);
  }
  const results = [];
  const queues = [...bySite.values()];
  const worker = async () => {
    for (let queue; (queue = queues.shift());) {
      for (const [i, { companyId, page }] of queue.entries()) {
        const key = urlKey(page.url), previous = state.pages[key] ?? null;
        const site = blockedSite(page.url, research.blocked);
        const got = site ? { fetched: { blocked: `on the blocked list: ${site.reason}` }, delay: 0 } : await load(page.url, page.kind);
        const record = watchRecord({ previous, fetched: got.fetched, reading: pageReadings.get(key) ?? null, kind: page.kind, date });
        const fresh = (got.items ?? []).filter(item => item.link && !(previous?.items ?? []).some(old => old.link === item.link)
          && (!item.date || daysBetween(item.date, date) <= NEWS_DAYS));
        state.pages[key] = {
          url: page.url, company: companyId, kind: page.kind, ...record,
          ...(got.feeds?.length ? { feeds: got.feeds } : {}),
          ...(got.items ? { items: got.items.slice(0, 20) } : {}),
        };
        results.push({ companyId, page, status: record.status, reason: record.reason, fresh });
        if (i < queue.length - 1 && got.delay) await sleep(got.delay);
      }
    }
  };
  await Promise.all(Array.from({ length: SITES_AT_ONCE }, worker));
  const counts = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  state.runs = [...(state.runs ?? []), { date, pages: results.length, counts, ...(only.company ? { company: only.company } : {}) }].slice(-30);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 1) + '\n');
  summary.push({ id, results, counts });
}

for (const { id, results, counts } of summary) {
  console.log(`\n${id}: ${results.length} pages — ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  const byCompany = new Map();
  for (const r of results.filter(r => WATCH_ACTIONS[r.status] || r.fresh.length)) {
    if (!byCompany.has(r.companyId)) byCompany.set(r.companyId, []);
    byCompany.get(r.companyId).push(r);
  }
  for (const [companyId, rows] of byCompany) {
    console.log(`  ${companyId}`);
    for (const r of rows) {
      if (WATCH_ACTIONS[r.status]) console.log(`    ${r.status}: ${r.page.url}${r.reason ? ` (${r.reason})` : ''}`);
      for (const item of r.fresh) console.log(`    new post ${item.date ?? ''}: ${item.title} — ${item.link}`);
    }
  }
}
if (summary.length) console.log('\nWatch results are not checks. Read the pages listed above; record what you read in the ledger and in `checks`.');
