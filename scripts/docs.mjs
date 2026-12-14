#!/usr/bin/env node
/**
 * Renders README.md into docs.html — the handbook page.
 *
 *   npm run docs
 *
 * The README stays the single source of truth; this only re-skins it, so the
 * hosted handbook can never drift from what is in the repo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMarkdown, tocHtml, esc } from './lib/docs-render.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const md = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const DATA = path.join(ROOT, 'data/markets');
const docs = fs.readdirSync(DATA).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')))
  .sort((a, b) => (a.market.edition ?? Infinity) - (b.market.edition ?? Infinity));
const companies = docs.reduce((sum, d) => sum + d.companies.length, 0);
const maps = docs.map(d => (d.market.edition ? String(d.market.edition).padStart(2, '0') + ' ' : '') + d.market.name).join(' · ');
const tpl = fs.readFileSync(path.join(ROOT, 'docs.html'), 'utf8');

const { html, toc } = renderMarkdown(md);

const today = new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
let page = tpl
  .replace(/(<nav class="toc"><p>Contents<\/p><ol>)[\s\S]*?(<\/ol><\/nav>)/,
           (_,a,b)=>a+tocHtml(toc)+b)
  .replace(/(<main>)[\s\S]*?(<\/main>)/, (_,a,b)=>a+html+b)
  .replace(/(<p class="eyebrow">Project handbook · updated )[^<]*(<\/p>)/, `$1${today}$2`)
  .replace(/<div><dt>(?:Map 01|Maps)<\/dt><dd>[^<]*<\/dd><\/div>/, `<div><dt>Maps</dt><dd>${esc(maps)}</dd></div>`)
  .replace(/(<div><dt>Companies<\/dt><dd>)\d+(<\/dd><\/div>)/, `$1${companies}$2`);
fs.writeFileSync(path.join(ROOT,'docs.html'), page);
console.log(`docs.html rebuilt from README — ${toc.length} sections, ${docs.length} maps, ${companies} companies.`);
