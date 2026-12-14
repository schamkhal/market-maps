#!/usr/bin/env node
/**
 * Local admin editor — Phase 2.
 *
 * Runs a tiny server on 127.0.0.1 only. Never deploy this; it writes to
 * your working copy so your edits show up as a normal git diff you commit.
 *
 *   npm run admin      →  http://127.0.0.1:4321
 *
 * Locking: tick the padlock on a field and its dot-path is added to the
 * company's `locked` array. A refresh never overwrites anything listed there
 * without the editor's approval — that is how a hand-entered number survives.
 *
 * Saving runs the same rules as `npm run validate` (scripts/lib/validate-market.mjs)
 * and refuses to write a change that breaks one. A valuation or funding total
 * typed without a new source is marked manual and locked automatically
 * (scripts/lib/edit-company.mjs).
 *
 * Arranging labels: http://127.0.0.1:4321/arrange/ opens the real map pages,
 * built from the working copy, with the arranging tool added
 * (scripts/arrange-tool.js). Drag a name where it should sit; Save writes the
 * positions to the map's `market.labelPins`. See README, Arranging labels by hand.
 *
 * Only the admin's own pages can save (scripts/lib/admin-guard.mjs): each save
 * carries a token the server makes when it starts, comes from the admin's own
 * address, is JSON of a bounded size, and names the revision of the file it
 * was made from; a file that changed since is not overwritten. Files are
 * written whole and renamed into place.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyEdits, editableFields } from './lib/edit-company.mjs';
import { validateMarket } from './lib/validate-market.mjs';
import { buildSite, loadTemplates, loadLogos } from './lib/site.mjs';
import { checkPins, verticalAxes } from './lib/label-pins.mjs';
import { SIZES } from '../templates/map-model.mjs';
import { refuseWrite, readBody, staleRevision, revisionOf, writeAtomic, newToken, TOKEN_HEADER } from './lib/admin-guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data/markets');
const PORT = Number(process.env.PORT || 4321);

// Made fresh at every start and written only into the admin's own pages.
const TOKEN = newToken();
const OWN_HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];

const files = () => fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json'));
const text = f => fs.readFileSync(path.join(DATA_DIR, f), 'utf8');
const load = f => JSON.parse(text(f));
const revision = f => revisionOf(text(f));
// Returns the file's new revision, for the page to send with its next save.
const save = (f, doc) => { const body = JSON.stringify(doc, null, 2) + '\n'; writeAtomic(path.join(DATA_DIR, f), body); return revisionOf(body); };
const json = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };

// The site as it would build now, for the arranging pages. Kept for the
// requests a page makes (logos), rebuilt for every page.
let built = null;
const site = () => (built = buildSite(files().map(load), { templates: loadTemplates(ROOT), logos: loadLogos(ROOT), relative: true }).files);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.gif': 'image/gif', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };
// A map page with the arranging tool: its settings and pins first, then the
// tool, both before the page's own script, which reads them.
const arrangePage = (page, file, doc) => page.replace('</head>', () => `<script>window.ARRANGE = ${JSON.stringify({
  file, id: doc.market.id, name: doc.market.name, token: TOKEN, tokenHeader: TOKEN_HEADER, revision: revision(file),
  axes: verticalAxes(doc.market).map(key => ({ key, label: Object.values(doc.market.axes).find(a => a.key === key)?.label ?? key })),
  pins: doc.market.labelPins ?? {},
}).replace(/</g, '\\u003c')};</script><script src="/arrange/tool.js"></script></head>`);
// Pins sit with the map's other display settings, after defaultSize.
function withPins(market, pins) {
  const out = {};
  const keys = Object.keys(market).filter(key => key !== 'labelPins');
  const after = keys.includes('defaultSize') ? 'defaultSize' : keys.includes('categories') ? 'categories' : 'axes';
  for (const key of keys) { out[key] = market[key]; if (key === after && pins) out.labelPins = pins; }
  return out;
}

const server = http.createServer(async (req, res) => {
  // Only requests addressed to the admin itself (a page on another name that
  // resolves here, say, gets nothing).
  if (!OWN_HOSTS.includes(String(req.headers.host ?? '').toLowerCase())) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('Forbidden'); }
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'POST') {
    const refused = refuseWrite(req, { token: TOKEN, port: PORT });
    if (refused) return json(res, refused.status, { ok: false, error: `Not saved: ${refused.error}` });
  }

  if (req.method === 'GET' && url.pathname === '/arrange/tool.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    return res.end(fs.readFileSync(path.join(ROOT, 'scripts/arrange-tool.js')));
  }
  if (req.method === 'GET' && (url.pathname === '/arrange' || url.pathname.startsWith('/arrange/'))) {
    let rel = decodeURIComponent(url.pathname.slice('/arrange'.length)).replace(/^\/+/, '');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (url.pathname === '/arrange') { res.writeHead(302, { location: '/arrange/' }); return res.end(); }
    const isPage = rel.endsWith('.html');
    const all = isPage || !built ? site() : built;
    let body = all.get(rel);
    if (body == null) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    const mapFile = files().find(f => `${load(f).market.id}/index.html` === rel);
    if (mapFile) body = arrangePage(String(body), mapFile, load(mapFile));
    res.writeHead(200, { 'content-type': TYPES[path.extname(rel)] || 'application/octet-stream', 'cache-control': 'no-store' });
    return res.end(body);
  }

  if (req.method === 'POST' && url.pathname === '/api/pins') {
    try {
      const { file, pins, revision: sent } = JSON.parse(await readBody(req));
      if (!files().includes(file)) throw new Error('unknown market file');
      const stale = staleRevision(sent, revision(file));
      if (stale) return json(res, 409, { ok: false, error: `Not saved: ${stale}` });
      const doc = load(file);
      const describe = p => (p.at ? `${p.at}: ` : '') + p.msg;
      const existing = new Set(validateMarket(doc).errors.map(describe));
      // A page opened before positions were kept per bubble size sends one set
      // per axis; saving it would mix the views up.
      for (const bySize of Object.values(pins ?? {})) for (const [key, value] of Object.entries(bySize ?? {})) {
        if (!SIZES.includes(key) && value?.form) throw new Error('This page was opened before label positions were kept per bubble size. Reload it and arrange again; its unsaved moves cannot be saved.');
      }
      // Only the map's vertical axes, its bubble sizes and its companies; empty views are left out.
      const axes = verticalAxes(doc.market), ids = new Set(doc.companies.map(c => c.id)), clean = {};
      for (const axis of axes) {
        const bySize = {};
        for (const size of SIZES) {
          const kept = Object.fromEntries(Object.entries(pins?.[axis]?.[size] ?? {}).filter(([id, pin]) => ids.has(id) && pin)
            .sort(([a], [b]) => a.localeCompare(b)).map(([id, { form, x, y, keep }]) => [id, keep === true ? { form, x, y, keep } : { form, x, y }]));
          if (Object.keys(kept).length) bySize[size] = kept;
        }
        if (Object.keys(bySize).length) clean[axis] = bySize;
      }
      doc.market = withPins(doc.market, Object.keys(clean).length ? clean : null);
      const result = validateMarket(doc);
      const introduced = result.errors.map(describe).filter(e => !existing.has(e));
      if (introduced.length) {
        res.writeHead(422, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'Not saved — these positions break a validation rule', problems: introduced }));
      }
      const saved = save(file, doc);
      // The page checked every pin with the real fonts; this re-check uses
      // estimated text widths, as npm run validate does.
      const warnings = checkPins(doc).map(p => `${p.name} on ${p.axis}, bubbles by ${p.size}: ${p.problems.join('; ')}`);
      return json(res, 200, { ok: true, revision: saved, count: Object.values(clean).flatMap(Object.values).reduce((n, view) => n + Object.keys(view).length, 0), warnings });
    } catch (e) {
      return json(res, e.status ?? 400, { ok: false, error: e.message });
    }
  }

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(html());
  }

  if (req.method === 'GET' && url.pathname === '/api/markets') {
    const out = files().map(f => { const doc = load(f); return { file: f, revision: revision(f), doc, fields: editableFields(doc.market) }; });
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(out));
  }

  if (req.method === 'POST' && url.pathname === '/api/save') {
    try {
      const { file, id, values, locked, newRound, revision: sent } = JSON.parse(await readBody(req));
      if (!files().includes(file)) throw new Error('unknown market file');
      const stale = staleRevision(sent, revision(file));
      if (stale) return json(res, 409, { ok: false, error: `Not saved: ${stale}` });
      const doc = load(file);
      // Only problems this edit introduces block the save; the rest are the
      // file's existing state and `npm run validate` reports them anyway.
      const describe = p => (p.at ? `${p.at}: ` : '') + p.msg;
      const existing = new Set(validateMarket(doc).errors.map(describe));
      const { company, notes } = applyEdits(doc, { id, values, locked, newRound: newRound === true });
      const result = validateMarket(doc);
      const introduced = result.errors.map(describe).filter(e => !existing.has(e));
      if (introduced.length) return json(res, 422, { ok: false, error: 'Not saved — this edit breaks a validation rule', problems: introduced, notes });
      const saved = save(file, doc);
      const warnings = result.warnings.filter(w => w.at === id).map(describe);
      return json(res, 200, { ok: true, revision: saved, lastVerified: company.lastVerified, notes, warnings });
    } catch (e) {
      return json(res, e.status ?? 400, { ok: false, error: e.message });
    }
  }

  res.writeHead(404).end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Admin editor  →  http://127.0.0.1:${PORT}`);
  console.log(`Arrange labels →  http://127.0.0.1:${PORT}/arrange/`);
  console.log(`Edits write straight to data/markets/. Review with \`git diff\`, then commit.`);
});

function html() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Market map admin</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">
<style>
:root{--paper:#F4F5F9;--surface:#fff;--surface-2:#EBEDF4;--ink:#131826;--ink-2:#3E475E;--ink-3:#6B7490;
 --rule:#D6DAE6;--rule-soft:#E4E7F0;--accent:#2748CC;--accent-soft:#E5E9FA;--accent-ink:#1B3496;--ochre:#A2660D;--ochre-soft:#F7EDD9;--ok:#1B6844;--ok-soft:#DCEFE4}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--paper:#0D1119;--surface:#151A26;--surface-2:#1D2331;
 --ink:#EDEFF5;--ink-2:#B4BBCD;--ink-3:#828BA3;--rule:#2A3242;--rule-soft:#222937;--accent:#7D95F5;--accent-soft:#1C2647;--accent-ink:#A8B9FF;--ochre:#D9A448;--ochre-soft:#2E2413;--ok:#6FC79A;--ok-soft:#15301F}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:"IBM Plex Sans",system-ui,sans-serif;font-size:14px;line-height:1.55}
header{padding:18px 22px;border-bottom:1px solid var(--rule);background:var(--surface);display:flex;gap:16px;align-items:center;flex-wrap:wrap;position:sticky;top:0;z-index:5}
header h1{font-size:15px;margin:0;font-weight:600}
header .hint{font-family:"IBM Plex Mono",monospace;font-size:11px;color:var(--ink-3)}
.layout{display:grid;grid-template-columns:246px minmax(0,1fr);gap:0;min-height:calc(100vh - 61px)}
@media (max-width:760px){.layout{grid-template-columns:1fr}}
aside{border-right:1px solid var(--rule);background:var(--surface);padding:12px 0;overflow-y:auto}
aside button{display:block;width:100%;text-align:left;padding:9px 20px;border:0;background:none;cursor:pointer;
 color:var(--ink-2);font-family:inherit;font-size:13.5px;border-left:2px solid transparent}
aside button:hover{background:var(--surface-2)}
aside button[aria-current=true]{background:var(--accent-soft);color:var(--accent-ink);border-left-color:var(--accent);font-weight:600}
aside .lk{font-family:"IBM Plex Mono",monospace;font-size:10px;color:var(--ochre);margin-left:6px}
main{padding:22px 26px;max-width:760px}
main h2{font-size:19px;margin:0 0 4px}
main .sub{font-family:"IBM Plex Mono",monospace;font-size:11.5px;color:var(--ink-3);margin:0 0 22px}
.f{display:grid;grid-template-columns:172px minmax(0,1fr) 30px;gap:12px;align-items:start;padding:9px 0;border-bottom:1px solid var(--rule-soft)}
.f > label{font-family:"IBM Plex Mono",monospace;font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3);padding-top:8px}
.f input[type=text],.f input[type=number],.f input[type=date],.f select,.f textarea{
 width:100%;padding:7px 10px;border:1px solid var(--rule);border-radius:4px;background:var(--paper);
 color:var(--ink);font-family:inherit;font-size:13.5px}
.f textarea{min-height:62px;resize:vertical;line-height:1.5}
.f input:focus,.f select:focus,.f textarea:focus{outline:2px solid var(--accent);outline-offset:-1px;border-color:transparent}
.rangewrap{display:flex;align-items:center;gap:11px}
.rangewrap input[type=range]{flex:1;accent-color:var(--accent)}
.rangewrap output{font-family:"IBM Plex Mono",monospace;font-size:12.5px;width:28px;text-align:right;font-variant-numeric:tabular-nums}
.lockbtn{border:1px solid var(--rule);background:var(--paper);border-radius:4px;width:30px;height:30px;cursor:pointer;
 font-size:13px;line-height:1;margin-top:4px;color:var(--ink-3)}
.lockbtn[aria-pressed=true]{background:var(--ochre-soft);border-color:var(--ochre);color:var(--ochre)}
.bar{position:sticky;bottom:0;background:var(--surface);border-top:1px solid var(--rule);padding:14px 26px;
 margin:26px -26px 0;display:flex;gap:14px;align-items:center}
.bar button{padding:9px 20px;border:0;border-radius:4px;background:var(--accent);color:#fff;font-family:inherit;
 font-size:13.5px;font-weight:600;cursor:pointer}
.bar button:disabled{opacity:.45;cursor:default}
.bar .msg{font-family:"IBM Plex Mono",monospace;font-size:11.5px;color:var(--ink-3)}
.bar .msg.ok{color:var(--ok)}.bar .msg.err{color:#9C2B2B}
.locknote{background:var(--ochre-soft);color:var(--ochre);border-left:2px solid var(--ochre);padding:10px 13px;
 border-radius:0 4px 4px 0;font-size:12.5px;margin:0 0 20px}
.problems{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:6px;font-size:12.5px}
.problems li{padding:8px 11px;border-radius:4px;border-left:2px solid var(--rule);background:var(--surface-2)}
.problems li.err{border-color:#9C2B2B;color:#9C2B2B}.problems li.note{border-color:var(--ochre);color:var(--ochre)}
</style></head><body>
<header>
  <h1>Market map admin</h1>
  <span class="hint">writes to data/markets/ · review with git diff · 🔒 = a refresh may never overwrite</span>
  <a class="hint" href="/arrange/" style="margin-left:auto;color:var(--accent)">Arrange labels on a map →</a>
</header>
<div class="layout"><aside id="list"></aside><main id="pane"></main></div>
<script>
// Written into this page when the server started; every save carries it.
const TOKEN=${JSON.stringify(TOKEN)}, TOKEN_HEADER=${JSON.stringify(TOKEN_HEADER)};
const get=(o,p)=>p.split('.').reduce((a,k)=>a==null?undefined:a[k],o);
// Every value from the data file is escaped before it reaches innerHTML.
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let markets=[], cur=null, locked=new Set();

async function boot(){
  markets = await (await fetch('/api/markets')).json();
  renderList();
  const first = markets[0]?.doc.companies[0];
  if(first) select(markets[0].file, first.id);
}
function renderList(){
  document.getElementById('list').innerHTML = markets.map(m=>
    m.doc.companies.map(c=>
      \`<button data-file="\${esc(m.file)}" data-id="\${esc(c.id)}" aria-current="\${cur&&cur.id===c.id}">\${esc(c.name)}\${
        (c.locked||[]).length?'<span class="lk">🔒'+c.locked.length+'</span>':''}</button>\`).join('')).join('');
  document.querySelectorAll('#list button').forEach(b=>
    b.onclick=()=>select(b.dataset.file,b.dataset.id));
}
function select(file,id){
  const m = markets.find(x=>x.file===file);
  const c = m.doc.companies.find(x=>x.id===id);
  cur = { file, id, c, market: m.doc.market, fields: m.fields, revision: m.revision };
  locked = new Set(c.locked||[]);
  renderList(); renderPane();
}
function renderPane(){
  const {c} = cur;
  document.getElementById('pane').innerHTML = \`
    <h2>\${esc(c.name)}</h2>
    <p class="sub">\${esc(c.id)} · \${esc(c.class)} · last check \${esc(c.lastVerified || 'none recorded')}</p>
    <p class="locknote">Lock a field when you have entered a number that is not public. Locked paths go into the company's <code>locked</code> array and a refresh never changes them without your approval. A valuation or total you type without a new source is marked manual and locked for you.</p>
    <p class="locknote newround"><label><input type="checkbox" id="newRound"> Record a new round. The current round (\${esc(c.lastRound.series||'no series')}, \${esc(c.lastRound.date||'no date')}) moves into the company's funding history, where it still counts in the 12-month total, and the round fields below start empty for the new one. Leave this unticked to correct the current round.</label></p>
    \${cur.fields.map(f=>field(f,c)).join('')}
    <div class="bar"><button id="save">Save to JSON</button><span class="msg" id="msg"></span></div>
    <ul class="problems" id="problems" hidden></ul>\`;
  document.querySelectorAll('.lockbtn').forEach(b=>b.onclick=()=>{
    const p=b.dataset.p;
    if(locked.has(p))locked.delete(p);else locked.add(p);
    b.setAttribute('aria-pressed',locked.has(p));
  });
  document.querySelectorAll('input[type=range]').forEach(r=>
    r.oninput=()=>r.nextElementSibling.value=r.value);
  // A new round starts from empty round fields, so nothing of the old round
  // (its valuation, note or sources) is carried into it by accident.
  const kept={};
  document.getElementById('newRound').onchange=e=>{
    document.querySelectorAll('[data-p^="lastRound."]').forEach(el=>{
      if(el.classList.contains('lockbtn'))return;
      if(e.target.checked){ kept[el.dataset.p]=el.value; el.value=el.tagName==='SELECT'&&el.dataset.p==='lastRound.confidence'?'undisclosed':''; }
      else if(el.dataset.p in kept) el.value=kept[el.dataset.p];
    });
  };
  document.getElementById('save').onclick=saveCompany;
}
function field(f,c){
  const v = get(c,f.path);
  const val = v==null?'':Array.isArray(v)?v.join('\\n'):String(v);
  let input;
  if(f.type==='textarea'||f.type==='lines') input=\`<textarea data-p="\${esc(f.path)}">\${esc(val)}</textarea>\`;
  else if(f.type==='select') {
    // Category choices come from the market's own categories list; an option
    // is a value, or a [value, label] pair when the label differs.
    const options=(f.options==='categories'?(cur.market.categories||[]).map(k=>[k.id,k.name]):f.options).map(o=>Array.isArray(o)?o:[o,o]);
    input=\`<select data-p="\${esc(f.path)}">\${options.map(([o,label])=>\`<option value="\${esc(o)}"\${o===val?' selected':''}>\${esc(label)}</option>\`).join('')}</select>\`;
  }
  // Scores move in steps of 5, the only values the schema accepts.
  else if(f.type==='range') input=\`<div class="rangewrap"><input type="range" min="0" max="100" step="5" value="\${esc(val||0)}" data-p="\${esc(f.path)}"><output>\${esc(val||0)}</output></div>\`;
  else input=\`<input type="\${esc(f.type)}" value="\${esc(val)}" data-p="\${esc(f.path)}">\`;
  // The score-change reason is logged, not stored on the company, so it has no lock.
  const lock=f.path.startsWith('_')?'':\`<button class="lockbtn" data-p="\${esc(f.path)}" aria-pressed="\${locked.has(f.path)}" title="Lock this field against refreshes">🔒</button>\`;
  return \`<div class="f"><label>\${esc(f.label)}</label>\${input}\${lock}</div>\`;
}
async function saveCompany(){
  const btn=document.getElementById('save'), msg=document.getElementById('msg'), list=document.getElementById('problems');
  btn.disabled=true; msg.className='msg'; msg.textContent='saving…'; list.hidden=true;
  const values={};
  document.querySelectorAll('[data-p]').forEach(el=>{
    if(el.classList.contains('lockbtn'))return;
    values[el.dataset.p]=el.value;
  });
  const r = await (await fetch('/api/save',{method:'POST',headers:{'content-type':'application/json',[TOKEN_HEADER]:TOKEN},
    body:JSON.stringify({file:cur.file,id:cur.id,values,locked:[...locked],newRound:document.getElementById('newRound').checked,revision:cur.revision})})).json();
  const lines=[...(r.problems||[]).map(p=>['err',p]),...(r.notes||[]).map(n=>['note',n]),...(r.warnings||[]).map(w=>['warn',w])];
  const report=(cls,text)=>{
    const msg=document.getElementById('msg'), list=document.getElementById('problems');
    list.innerHTML=lines.map(([kind,line])=>\`<li class="\${kind}">\${esc(line)}</li>\`).join('');
    list.hidden=!lines.length;
    msg.className=cls; msg.textContent=text;
  };
  if(r.ok){
    markets = await (await fetch('/api/markets')).json();
    const m=markets.find(x=>x.file===cur.file);
    cur.c=m.doc.companies.find(x=>x.id===cur.id); cur.market=m.doc.market; cur.fields=m.fields; cur.revision=m.revision;
    locked=new Set(cur.c.locked||[]);
    // Redraw the form from the saved record: the save may have marked a figure
    // manual, and a form still showing the old confidence would post it back.
    renderList(); renderPane();
    report('msg ok','saved · last check '+(r.lastVerified||'none recorded')+' · passes validation');
  } else { report('msg err',r.error); btn.disabled=false; }
}
boot();
</script></body></html>`;
}
