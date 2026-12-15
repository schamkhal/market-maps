#!/usr/bin/env node
/**
 * Validates every data/markets/*.json against schema/market.schema.json,
 * then applies the editorial rules a JSON Schema cannot express.
 * The rules live in scripts/lib/validate-market.mjs so the admin editor and
 * the tests enforce exactly the same thing.
 *
 * This runs in CI on every push and pull request, so a malformed data file
 * fails before it deploys.
 *
 * Each map is also compared with its published version (the file on
 * origin/main; set VALIDATE_BASE to another git ref): a locked value may not
 * change and a changed score must be logged. Run it before every push. Where
 * the owner has approved a change to a locked value, say so:
 *
 *   node scripts/validate.mjs [--owner-approved]
 *   OWNER_APPROVED=1 npm run build
 *
 * Without a published version to compare with (a new map, a shallow clone),
 * that comparison is skipped with a notice.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateMarket, compareWithBase, summarize, editionProblems } from './lib/validate-market.mjs';
import { loadResearch, checkResearch, watchConfirmations } from './lib/research.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(ROOT, 'data/markets');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));

const errors = [];
const warnings = [];
const notices = [];
const where = (rel, at) => at ? `${rel} › ${at}` : rel;
const ownerApproved = process.argv.includes('--owner-approved') || /^(1|true|yes)$/i.test(process.env.OWNER_APPROVED ?? '');

// The published version of a data file, or null when there is none to read.
const BASE = process.env.VALIDATE_BASE || 'origin/main';
const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
let baseReady = false;
try { git(['rev-parse', '--verify', '--quiet', `${BASE}^{commit}`]); baseReady = true; }
catch { notices.push(`no published version (${BASE}) to compare with: locked values and score changes were not checked against it`); }
function publishedVersion(rel) {
  if (!baseReady) return null;
  try { return JSON.parse(git(['show', `${BASE}:${rel}`])); } catch { return null; }
}
if (!files.length) errors.push('data/markets: no market files found');

// Research files (source list, ledger, watch log) are checked too; the watch
// log can relax a staleness warning but never counts as a check.
const research = loadResearch(ROOT);
const docs = [];

const seen = new Map();   // market id → file, across files
const byDoc = new Map();  // doc → file, for the checks across files
const featured = [];
for (const f of files) {
  const rel = `data/markets/${f}`;
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  } catch (e) {
    errors.push(`${rel}: invalid JSON — ${e.message}`);
    continue;
  }
  const result = validateMarket(doc, { watchConfirmed: watchConfirmations(research, doc) });
  for (const e of result.errors) errors.push(`${where(rel, e.at)}: ${e.msg}`);
  for (const w of result.warnings) warnings.push(`${where(rel, w.at)}: ${w.msg}`);
  if (!result.errors.length) {
    const compared = compareWithBase(doc, publishedVersion(rel), { ownerApproved });
    for (const e of compared.errors) errors.push(`${where(rel, e.at)}: ${e.msg}`);
    for (const w of compared.warnings) warnings.push(`${where(rel, w.at)}: ${w.msg}`);
  }
  if (!doc?.market?.id) continue;
  docs.push(doc);
  byDoc.set(doc, rel);

  // Market ids become URL paths, so two files may not claim the same one.
  if (seen.has(doc.market.id)) errors.push(`${rel}: market id "${doc.market.id}" is also used by ${seen.get(doc.market.id)}`);
  seen.set(doc.market.id, rel);
  if (doc.market.featured) featured.push(rel);

  if (!result.errors.length) {
    const s = summarize(doc);
    console.log(`✓ ${rel} — ${s.companies} companies, ${s.sourced} sourced post-money` + (s.manual ? `, ${s.manual} entered by hand` : ''));
  }
}
{
  const r = checkResearch(research, docs);
  for (const e of r.errors) errors.push(`${e.at}: ${e.msg}`);
  for (const w of r.warnings) warnings.push(`${w.at}: ${w.msg}`);
}
// The featured map is served at the site root; two would fight over it.
if (featured.length > 1) errors.push(`only one market may be featured: ${featured.join(', ')}`);
errors.push(...editionProblems(docs.map(doc => [byDoc.get(doc), doc])));

for (const n of notices) console.warn(`  note  ${n}`);
for (const w of warnings) console.warn(`  warn  ${w}`);
if (errors.length) {
  console.error(`\n✗ ${errors.length} error${errors.length === 1 ? '' : 's'}:`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`\nAll market files valid${warnings.length ? ` (${warnings.length} warning${warnings.length === 1 ? '' : 's'})` : ''}.`);
