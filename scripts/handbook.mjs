#!/usr/bin/env node
/**
 * Prints parts of the handbook, so a task reads only what it needs.
 *
 *   npm run handbook                          list the sections, with sizes
 *   npm run handbook -- "Refreshing a map"    print one section (and its subsections)
 *   npm run handbook -- "Scope of map 04" "Validation rules"
 *
 * A title matches exactly, then by its start, then anywhere in the heading.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sections, sectionText, tokens } from './lib/handbook.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const md = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const args = process.argv.slice(2);
const lines = md.split('\n');

if (!args.length) {
  console.log(`README.md: about ${tokens(md).toLocaleString('en')} tokens in all.\n`);
  for (const h of sections(md)) {
    const t = tokens(lines.slice(h.start, h.end).join('\n'));
    console.log(`${'  '.repeat(h.level - 1)}${h.title}  (~${t.toLocaleString('en')} tokens)`);
  }
  process.exit(0);
}
let missing = 0;
for (const q of args) {
  const text = sectionText(md, q);
  if (!text) { console.error(`No heading matches "${q}". Run npm run handbook for the list.`); missing++; continue; }
  process.stdout.write(text + (args.length > 1 ? '\n' : ''));
}
process.exit(missing ? 1 : 0);
