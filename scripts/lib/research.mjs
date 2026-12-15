/**
 * Research tooling: the source list, the research ledger and the page watch.
 * None of it is built into the site; it exists so a refresh reads less and
 * forgets nothing.
 *
 *   research/sources/<map>.json   first-party pages to read for each company
 *   research/blocked.json         sites that refuse automated reading
 *   research/ledger/<YYYY-MM>.jsonl  every finding, with a short quote, as it is made
 *   research/watch/<map>.json     what the watch script saw: hashes and dates, no page text
 *
 * A watch result is never a check. `checks` (and so `lastVerified`) records only
 * pages someone read; the watch only says which pages need reading.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const RESEARCH_DIR = 'research';
export const PAGE_KINDS = ['home', 'newsroom', 'blog', 'rss', 'docs', 'pricing', 'product', 'article', 'other'];
export const RESULTS = ['confirms', 'updates', 'new', 'contradicts', 'blocked'];
export const QUOTE_MAX = 200;        // a short quote, not a copy of the page
export const CLAIM_MAX = 300;
export const FULL_READ_DAYS = 30;    // every company is read in full at least this often
export const WATCH_FRESH_DAYS = 7;   // a watch run speaks for this long
export const THIN_TEXT = 400;        // characters below which a page is not readable by script
export const NEWS_DAYS = 90;

const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
export const today = () => new Date().toLocaleDateString('en-CA');
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
export const isHttp = value => typeof value === 'string' && /^https?:\/\/\S+$/i.test(value);

// ── Links ────────────────────────────────────────────────────────────────

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi|igshid|mkt_tok|ref_src|trk)$/i;

export function cleanUrl(raw) {
  const url = new URL(String(raw).trim());
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = '';
  return url.toString();
}

export const hasTracking = raw => {
  try { return [...new URL(raw).searchParams.keys()].some(key => TRACKING.test(key)); } catch { return false; }
};

// One key per page, whatever the spelling: no scheme, no www., no trailing slash.
export function urlKey(raw) {
  try {
    const url = new URL(cleanUrl(raw));
    return `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`;
  } catch { return String(raw ?? '').trim(); }
}

export const hostOf = raw => {
  try { return new URL(raw).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
};

// The registrable part of a host, near enough: worldlabs.ai, bbc.co.uk.
const SECOND_LEVEL = new Set(['co', 'com', 'ac', 'org', 'net', 'gov', 'edu', 'or', 'ne']);
export function siteOf(raw) {
  const host = hostOf(raw);
  if (!host) return null;
  const parts = host.split('.');
  const n = parts.length >= 3 && SECOND_LEVEL.has(parts.at(-2)) && parts.at(-1).length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}

// ── What changes and what does not ───────────────────────────────────────

// Stable facts stay true once true: who founded a company, when, and the rounds
// it has announced. They are re-read only when news contradicts them. Everything
// else (scores, features, availability, traction, status) is volatile and is
// confirmed at every refresh.
const STABLE = new Set(['name', 'company', 'founded', 'founders', 'hq', 'parent', 'website', 'lastRound', 'earlierRounds']);
export const volatility = field => STABLE.has(String(field ?? '').split('.')[0]) ? 'stable' : 'volatile';

// ── Ledger ───────────────────────────────────────────────────────────────

// `time`: when an entry for today was written (ISO, UTC). It tells the watch
// whether a page was read before or after a change seen the same day.
const LEDGER_KEYS = ['read', 'time', 'market', 'company', 'field', 'result', 'claim', 'value', 'quote', 'url', 'publisher', 'by'];

export function ledgerProblems(entry, { now = today() } = {}) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return ['not an object'];
  const problems = [];
  for (const key of Object.keys(entry)) if (!LEDGER_KEYS.includes(key) && key !== 'at') problems.push(`unknown field "${key}"`);
  if (!isDate(entry.read)) problems.push('read must be the date the page was read (YYYY-MM-DD)');
  if (entry.time != null && (typeof entry.time !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(entry.time))) problems.push('time must be an ISO time in UTC, such as 2026-12-13T15:04:05Z');
  else if (entry.read > now) problems.push(`read ${entry.read} is in the future`);
  for (const key of ['market', 'company', 'claim']) {
    if (typeof entry[key] !== 'string' || !entry[key].trim()) problems.push(`${key} is required`);
  }
  if (typeof entry.claim === 'string' && entry.claim.length > CLAIM_MAX) problems.push(`claim is longer than ${CLAIM_MAX} characters`);
  if (!isHttp(entry.url)) problems.push('url must be an http(s) link');
  else if (hasTracking(entry.url)) problems.push('url carries tracking parameters; strip them');
  if (!RESULTS.includes(entry.result)) problems.push(`result must be one of ${RESULTS.join(', ')}`);
  if (entry.quote != null && typeof entry.quote !== 'string') problems.push('quote must be text');
  else if (entry.result !== 'blocked' && !entry.quote?.trim()) problems.push('quote is required: the words on the page that carry the claim');
  else if (entry.quote?.length > QUOTE_MAX) problems.push(`quote is longer than ${QUOTE_MAX} characters`);
  if (entry.field != null && (typeof entry.field !== 'string' || !/^[A-Za-z]\w*(\.\w+)*$/.test(entry.field))) {
    problems.push('field must be a dot path such as axes.autonomy or lastRound.amountUsd');
  }
  return problems;
}

export function parseLedger(text, file = 'ledger') {
  const entries = [], errors = [];
  String(text ?? '').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const at = `${file}:${i + 1}`;
    let entry;
    try { entry = JSON.parse(line); } catch (e) { errors.push({ at, msg: `invalid JSON — ${e.message}` }); return; }
    for (const msg of ledgerProblems(entry)) errors.push({ at, msg });
    if (entry && typeof entry === 'object') entries.push({ ...entry, at });
  });
  return { entries, errors };
}

// A clean entry in a fixed key order, ready to append.
export function ledgerEntry(input, { now = today(), time = new Date().toISOString() } = {}) {
  const entry = { ...input, read: input.read ?? now };
  // Only an entry for today can say when the reading happened.
  if (entry.time == null && entry.read === now) entry.time = time;
  if (isHttp(entry.url)) entry.url = cleanUrl(entry.url);
  if (typeof entry.quote === 'string') entry.quote = entry.quote.replace(/\s+/g, ' ').trim();
  const clean = Object.fromEntries(LEDGER_KEYS.filter(key => entry[key] != null && entry[key] !== '').map(key => [key, entry[key]]));
  const problems = ledgerProblems(clean, { now });
  if (problems.length) throw new Error(problems.join('; '));
  return clean;
}

export function appendLedger(root, input) {
  const entry = ledgerEntry(input);
  const file = ledgerFile(root, entry);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(entry) + '\n');
  return { file, entry };
}

const ledgerFile = (root, entry) => path.join(root, RESEARCH_DIR, 'ledger', `${entry.read.slice(0, 7)}.jsonl`);

// Two lines record the same finding when every field but the time agrees.
export const sameFinding = (a, b) => LEDGER_KEYS.every(key => key === 'time' || JSON.stringify(a[key] ?? null) === JSON.stringify(b[key] ?? null));

// A batch is all or nothing: every line is checked before any is written, so
// a bad line leaves the ledger as it was. A line that repeats a finding
// already recorded (or one earlier in the batch) is skipped, so running a
// batch again adds nothing.
export function appendLedgerBatch(root, inputs, { existing = [], now = today(), time = new Date().toISOString() } = {}) {
  const entries = [], problems = [];
  inputs.forEach((input, i) => {
    try { entries.push(ledgerEntry(input, { now, time })); } catch (e) { problems.push(`entry ${i + 1}: ${e.message}`); }
  });
  if (problems.length) throw new Error(`nothing written:\n  ${problems.join('\n  ')}`);
  const written = [], skipped = [];
  for (const entry of entries) {
    if ([...existing, ...written.map(w => w.entry)].some(e => sameFinding(e, entry))) skipped.push(entry);
    else written.push({ file: ledgerFile(root, entry), entry });
  }
  const byFile = new Map();
  for (const { file, entry } of written) byFile.set(file, (byFile.get(file) ?? '') + JSON.stringify(entry) + '\n');
  for (const [file, text] of byFile) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, text);
  }
  return { written, skipped };
}

// The `checks` entry for a ledger line, for `research add --check "title"`:
// one page read, recorded once as a finding and once as a visit. It moves
// lastVerified to the newest check, as the admin editor does. Returns the
// problem instead of adding a check that validation would refuse.
export function checkProblem(doc, entry) {
  const c = doc.companies.find(company => company.id === entry.company);
  if (!c) return `"${entry.company}" is not a company on ${doc.market.id}; a check needs one`;
  if (!entry.publisher) return 'a check needs the publisher (--publisher)';
  if (doc.market.asOf && entry.read > doc.market.asOf) return `a check dated ${entry.read} would be after the map's date (market.asOf ${doc.market.asOf}); add it when a refresh moves that date`;
  return null;
}
export function addCheck(doc, entry, title) {
  const problem = checkProblem(doc, entry);
  if (problem) throw new Error(problem);
  if (typeof title !== 'string' || !title.trim()) throw new Error('a check needs a title');
  const c = doc.companies.find(company => company.id === entry.company);
  c.checks ??= [];
  const same = k => urlKey(k.url) === urlKey(entry.url) && k.date === entry.read;
  const added = !c.checks.some(same);
  if (added) c.checks.push({ title: title.trim(), url: entry.url, publisher: entry.publisher, date: entry.read });
  c.lastVerified = c.checks.map(k => k.date).filter(Boolean).sort().pop() ?? null;
  return { added, lastVerified: c.lastVerified };
}

// The newest reading of each page: the day it was last read, the latest time
// recorded that day (entries written since `time` was added carry one), and
// the quotes recorded that day. Those quotes are the facts the watch looks for.
export function readings(entries) {
  const byPage = new Map();
  for (const entry of entries) {
    if (!isHttp(entry.url) || !isDate(entry.read)) continue;
    const key = urlKey(entry.url), seen = byPage.get(key);
    if (!seen || entry.read > seen.read) byPage.set(key, { read: entry.read, time: null, quotes: [] });
    const now = byPage.get(key);
    if (entry.read !== now.read) continue;
    if (entry.time && (!now.time || entry.time > now.time)) now.time = entry.time;
    if (entry.quote && entry.result !== 'blocked') now.quotes.push(entry.quote);
  }
  for (const value of byPage.values()) value.quotes = [...new Set(value.quotes)];
  return byPage;
}

// ── Source list ──────────────────────────────────────────────────────────

// The watch looks for the quotes the ledger recorded at the last reading of a
// page; a page lists no quotes of its own.
const PAGE_KEYS = ['url', 'kind', 'watch', 'note'];
const COMPANY_KEYS = ['pages', 'note'];

export const blockedSite = (url, blocked) => {
  const host = hostOf(url);
  return host ? (blocked?.sites ?? []).find(site => host === site.host || host.endsWith(`.${site.host}`)) ?? null : null;
};

export function sourcesProblems(registry, doc, blocked) {
  const errors = [], warnings = [];
  const file = `research/sources/${doc?.market?.id}.json`;
  const err = (at, msg) => errors.push({ at: at ? `${file} › ${at}` : file, msg });
  const warn = (at, msg) => warnings.push({ at: at ? `${file} › ${at}` : file, msg });
  if (registry?.market !== doc?.market?.id) err('', `market must be "${doc?.market?.id}"`);
  if (!registry?.companies || typeof registry.companies !== 'object') { err('', 'companies must be an object keyed by company id'); return { errors, warnings }; }
  const ids = new Set(doc.companies.map(c => c.id));
  for (const [id, entry] of Object.entries(registry.companies)) {
    if (!ids.has(id)) warn(id, 'not a company on this map (did it leave?)');
    for (const key of Object.keys(entry ?? {})) if (!COMPANY_KEYS.includes(key)) err(id, `unknown field "${key}"`);
    if (!Array.isArray(entry?.pages)) { err(id, 'pages must be a list'); continue; }
    const seen = new Set();
    entry.pages.forEach((page, i) => {
      const at = `${id} › pages[${i}]`;
      for (const key of Object.keys(page ?? {})) if (!PAGE_KEYS.includes(key)) err(at, `unknown field "${key}"`);
      if (!isHttp(page?.url)) { err(at, 'url must be an http(s) link'); return; }
      if (hasTracking(page.url)) err(at, 'url carries tracking parameters; strip them');
      if (!PAGE_KINDS.includes(page.kind)) err(at, `kind must be one of ${PAGE_KINDS.join(', ')}`);
      if (page.watch != null && typeof page.watch !== 'boolean') err(at, 'watch must be true or false');
      const key = urlKey(page.url);
      if (seen.has(key)) err(at, `listed twice: ${page.url}`);
      seen.add(key);
      const site = blockedSite(page.url, blocked);
      if (site && page.watch !== false) warn(at, `${site.host} is on the blocked list (${site.reason}); the watch skips it`);
    });
  }
  return { errors, warnings };
}

export function blockedProblems(blocked) {
  const errors = [], at = 'research/blocked.json';
  if (!Array.isArray(blocked?.sites)) return [{ at, msg: 'sites must be a list' }];
  blocked.sites.forEach((site, i) => {
    if (typeof site?.host !== 'string' || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(site.host)) errors.push({ at: `${at} › sites[${i}]`, msg: 'host must be a bare host name such as businesswire.com' });
    if (typeof site?.reason !== 'string' || !site.reason.trim()) errors.push({ at: `${at} › sites[${i}]`, msg: 'reason is required' });
    if (site?.since != null && !isDate(site.since)) errors.push({ at: `${at} › sites[${i}]`, msg: 'since must be a date' });
  });
  return errors;
}

const INDEX_SEGMENTS = new Set(['blog', 'news', 'newsroom', 'press', 'updates', 'research', 'announcements', 'changelog', 'stories', 'insights']);
const NEWSROOMS = new Set(['news', 'newsroom', 'press', 'announcements']);

export function guessKind(raw) {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase(), segments = url.pathname.toLowerCase().split('/').filter(Boolean);
  const last = segments.at(-1) ?? '';
  if (/^(feed|rss|atom)(\.xml)?$|\.(rss|atom)$|^(rss|atom|feed|index)\.xml$/.test(last)) return 'rss';
  if (host.startsWith('docs.') || segments[0] === 'docs' || segments[0] === 'documentation') return 'docs';
  if (segments.includes('pricing')) return 'pricing';
  if (/^(blog|news|newsroom|press)\./.test(host)) return segments.length ? 'article' : /^blog\./.test(host) ? 'blog' : 'newsroom';
  if (!segments.length) return 'home';
  if (INDEX_SEGMENTS.has(segments[0])) return segments.length > 1 ? 'article' : NEWSROOMS.has(segments[0]) ? 'newsroom' : 'blog';
  return 'product';
}

const KIND_ORDER = Object.fromEntries(PAGE_KINDS.map((kind, i) => [kind, i]));

// First-party links the data already holds, on the company's own site: its
// home page, the pages behind its checks, news and round sources, the index of
// any blog or newsroom those come from, and feeds the watch has found.
export function seedCompany(company, { feeds = [] } = {}) {
  if (!isHttp(company.website)) return [];
  const site = siteOf(company.website);
  const urls = [
    company.website,
    ...(company.checks ?? []).map(c => c.url),
    ...(company.news ?? []).map(n => n.url),
    company.lastRound?.source?.url, company.lastRound?.postMoneySource?.url,
    company.metrics?.totalRaisedSource?.url,
    ...(company.earlierRounds ?? []).map(r => r.source?.url),
    ...feeds,
  ].filter(url => isHttp(url) && siteOf(url) === site);
  const pages = new Map();
  const add = (url, kind) => {
    try {
      const clean = cleanUrl(url), key = urlKey(clean);
      if (!pages.has(key)) pages.set(key, { url: clean, kind: kind ?? guessKind(clean) });
    } catch { /* not a URL */ }
  };
  for (const url of urls) {
    add(url);
    const parsed = new URL(url), first = parsed.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
    if (guessKind(url) === 'article' && INDEX_SEGMENTS.has(first)) add(`${parsed.origin}/${first}`);
    if (guessKind(url) === 'article' && /^blog\./.test(parsed.hostname)) add(`${parsed.origin}/`, 'blog');
  }
  return [...pages.values()];
}

export function seedSources(doc, existing = null, { watch = null } = {}) {
  const registry = { market: doc.market.id, companies: structuredClone(existing?.companies ?? {}) };
  let added = 0;
  for (const company of doc.companies) {
    const feeds = Object.values(watch?.pages ?? {}).filter(p => p.company === company.id).flatMap(p => p.feeds ?? []);
    const entry = registry.companies[company.id] ??= { pages: [] };
    const known = new Set(entry.pages.map(p => urlKey(p.url)));
    const fresh = seedCompany(company, { feeds }).filter(page => !known.has(urlKey(page.url)))
      .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.url.localeCompare(b.url));
    entry.pages.push(...fresh);
    added += fresh.length;
  }
  return { registry, added };
}

// ── Reading pages ────────────────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', middot: '·', copy: '©', reg: '®', trade: '™' };
export const decodeEntities = text => String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
  try { return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))); } catch { return all; }
});

// The readable text of an HTML page: no scripts, styles or markup.
export function pageText(html) {
  const body = String(html ?? '')
    .replace(/<(script|style|noscript|template|svg|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ');
  return decodeEntities(body).replace(/\s+/g, ' ').trim();
}

// Compared text: case, curly quotes, dashes and spacing do not count as change.
export const normalize = text => String(text ?? '').normalize('NFKC').toLowerCase()
  .replace(/[‘’‛′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐-―−]/g, '-')
  .replace(/\s+/g, ' ').trim();

export const hashText = text => crypto.createHash('sha256').update(normalize(text)).digest('hex').slice(0, 16);

// A quote is found when each part of it (split at an ellipsis) is on the page.
export function factFound(fact, normalizedText) {
  const parts = normalize(fact).split(/\s*\.\.\.\s*/).filter(part => part.length >= 3);
  return parts.length > 0 && parts.every(part => normalizedText.includes(part));
}

export function feedLinks(html, base) {
  const out = new Set();
  for (const [tag] of String(html ?? '').matchAll(/<link\b[^>]*>/gi)) {
    if (!/rel=["']?alternate/i.test(tag) || !/type=["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    try { if (href) out.add(cleanUrl(new URL(decodeEntities(href), base).toString())); } catch { /* bad link */ }
  }
  return [...out];
}

export function feedItems(xml) {
  const items = [];
  const text = value => value == null ? null
    : decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() || null;
  for (const [, body] of String(xml ?? '').matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)) {
    const pick = tag => body.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))?.[1];
    const link = text(pick('link')) ?? body.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] ?? null;
    const when = text(pick('pubDate') ?? pick('published') ?? pick('updated') ?? pick('dc:date'));
    const parsed = when ? new Date(when) : null;
    items.push({ title: text(pick('title')), link: link && decodeEntities(link), date: parsed && !Number.isNaN(+parsed) ? parsed.toISOString().slice(0, 10) : null });
  }
  return items;
}

// ── robots.txt ───────────────────────────────────────────────────────────

export function parseRobots(text) {
  const groups = [];
  let group = null, inAgents = false;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim(), colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase(), value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!inAgents) groups.push(group = { agents: [], rules: [], delay: null });
      group.agents.push(value.toLowerCase());
      inAgents = true;
      continue;
    }
    inAgents = false;
    if (!group) continue;
    if ((key === 'allow' || key === 'disallow') && value) group.rules.push({ allow: key === 'allow', path: value });
    else if (key === 'crawl-delay') group.delay = Number(value) || null;
  }
  return groups;
}

// The groups that apply to an agent: its own, or else the `*` group.
export function robotsGroups(groups, token) {
  const name = token.toLowerCase();
  const own = groups.filter(g => g.agents.some(agent => agent !== '*' && name.includes(agent)));
  return own.length ? own : groups.filter(g => g.agents.includes('*'));
}

export function robotsAllows(groups, token, pathname) {
  let best = null;
  for (const rule of robotsGroups(groups, token).flatMap(g => g.rules)) {
    const pattern = rule.path.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$');
    if (!new RegExp(`^${pattern}`).test(pathname)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return !best || best.allow;
}

export const robotsDelay = (groups, token) => Math.max(0, ...robotsGroups(groups, token).map(g => g.delay ?? 0));

// ── Watch results ────────────────────────────────────────────────────────

// What each status asks of the next reader. Only `unchanged` asks nothing.
export const WATCH_ACTIONS = {
  unchanged: null,
  changed: 'changed since it was last read: read it',
  new: 'no earlier copy to compare with: read it',
  unanchored: 'no quote recorded for this page: read it once and record one',
  'fact-missing': 'a recorded quote is no longer on the page: read it',
  thin: 'little or no text (drawn by script, or walled): read it in a browser',
  blocked: 'refused scripted reading: read it in the browser, a subscription, or a syndicated or archived copy',
  error: 'did not load: fix the link or retry',
};

/**
 * previous  the page's last watch record (or null)
 * fetched   { blocked, error, http, text } — text is the readable page text
 * reading   { read, quotes } from the ledger for this page (or null)
 * Returns the new record: hashes, dates and counts, never the text itself.
 */
export function watchRecord({ previous = null, fetched, reading = null, kind, date, time = new Date().toISOString() }) {
  const base = { checked: date, firstSeen: previous?.firstSeen ?? date, http: fetched.http ?? null };
  if (fetched.blocked) return { ...previous, ...base, status: 'blocked', reason: fetched.blocked };
  if (fetched.error) return { ...previous, ...base, status: 'error', reason: fetched.error };
  const normalized = normalize(fetched.text);
  const hash = hashText(fetched.text);
  const changed = !previous?.hash ? date : previous.hash !== hash ? date : previous.changed ?? previous.firstSeen ?? date;
  // When the run saw the page differ from its last copy. A page seen for the
  // first time has no such moment: nothing on it is known to have changed.
  const changedAt = previous?.hash && previous.hash !== hash ? time : previous?.hash ? previous.changedAt ?? null : null;
  const record = { ...base, hash, length: normalized.length, changed, ...(changedAt ? { changedAt } : {}) };
  if (kind !== 'rss' && normalized.length < THIN_TEXT) return { ...record, status: 'thin' };
  const quotes = reading?.quotes ?? [];
  const missing = quotes.filter(quote => !factFound(quote, normalized));
  record.facts = [quotes.length - missing.length, quotes.length];
  if (!quotes.length) return { ...record, status: 'unanchored' };
  if (missing.length) return { ...record, status: 'fact-missing' };
  // Unchanged means: someone read the page after it last changed. A change
  // the watch saw is compared by time, so a page that changed later on the
  // day it was read is not taken as read; a reading with no time that day
  // cannot tell, so it is not taken as read either.
  const readSince = changedAt ? (reading.time ? reading.time >= changedAt : reading.read > changed) : reading.read >= changed;
  if (readSince) return { ...record, status: 'unchanged' };
  return { ...record, status: !previous?.hash || changed === record.firstSeen ? 'new' : 'changed' };
}

// The watch speaks for a company only when every page listed for it was seen
// unchanged, with its recorded quotes still on it, in a run near the snapshot.
export function watchConfirmed({ registry, state, companyId, asOf }) {
  const pages = (registry?.companies?.[companyId]?.pages ?? []).filter(page => page.watch !== false);
  const run = state?.runs?.at(-1)?.date;
  if (!pages.length || !run || Math.abs(daysBetween(run, asOf)) > WATCH_FRESH_DAYS) return null;
  const ok = pages.every(page => {
    const record = state.pages?.[urlKey(page.url)];
    return record?.status === 'unchanged' && record.checked === run;
  });
  return ok ? run : null;
}

export function watchConfirmations(research, doc) {
  const id = doc?.market?.id;
  const registry = research?.sources?.[id], state = research?.watch?.[id];
  if (!registry || !state) return {};
  return Object.fromEntries(doc.companies
    .map(c => [c.id, watchConfirmed({ registry, state, companyId: c.id, asOf: doc.market.asOf })])
    .filter(([, date]) => date));
}

// ── Loading and checking ─────────────────────────────────────────────────

export function loadResearch(root) {
  const dir = path.join(root, RESEARCH_DIR);
  const errors = [];
  const list = sub => { try { return fs.readdirSync(path.join(dir, sub)).sort(); } catch { return []; } };
  const readJson = (rel, fallback) => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8')); } catch (e) {
      if (e.code !== 'ENOENT') errors.push({ at: `research/${rel}`, msg: `invalid JSON — ${e.message}` });
      return fallback;
    }
  };
  const ledger = { entries: [], errors: [] };
  for (const f of list('ledger').filter(f => f.endsWith('.jsonl'))) {
    const result = parseLedger(fs.readFileSync(path.join(dir, 'ledger', f), 'utf8'), `research/ledger/${f}`);
    ledger.entries.push(...result.entries);
    ledger.errors.push(...result.errors);
  }
  const byMap = sub => Object.fromEntries(list(sub).filter(f => f.endsWith('.json'))
    .map(f => [f.replace(/\.json$/, ''), readJson(`${sub}/${f}`, null)]).filter(([, value]) => value));
  return { ledger, sources: byMap('sources'), watch: byMap('watch'), blocked: readJson('blocked.json', { sites: [] }), errors };
}

// A company that left the map keeps its id in the ledger; its exclusion entry has only a name.
const nameKey = name => String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function checkResearch(research, docs) {
  const errors = [...research.errors, ...research.ledger.errors, ...blockedProblems(research.blocked)];
  const warnings = [];
  const byId = new Map(docs.map(doc => [doc.market.id, doc]));
  for (const [id, registry] of Object.entries(research.sources)) {
    const doc = byId.get(id);
    if (!doc) { errors.push({ at: `research/sources/${id}.json`, msg: 'no map has this id' }); continue; }
    const result = sourcesProblems(registry, doc, research.blocked);
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  }
  for (const id of Object.keys(research.watch)) {
    if (!byId.has(id)) errors.push({ at: `research/watch/${id}.json`, msg: 'no map has this id' });
  }
  for (const entry of research.ledger.entries) {
    const doc = byId.get(entry.market);
    if (!doc) { errors.push({ at: entry.at, msg: `market "${entry.market}" is not a map` }); continue; }
    const known = doc.companies.some(c => c.id === entry.company)
      || (doc.market.judgedExcluded ?? []).some(item => item.id === entry.company || item.name === entry.company
        || nameKey(item.name) === entry.company);
    if (!known) warnings.push({ at: entry.at, msg: `"${entry.company}" is neither on ${entry.market} nor on its judged-and-excluded list` });
  }
  return { errors, warnings };
}
