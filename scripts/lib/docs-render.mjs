/**
 * README.md → the handbook's HTML (scripts/docs.mjs writes it into docs.html).
 * A small Markdown subset: headings, paragraphs, lists, tables, code blocks,
 * inline code, bold, italics and links.
 *
 * Text is escaped before any markup is added. A link target also has its
 * quotes escaped, so it cannot leave its href, and a script link renders as
 * plain text. Headings in the contents list are escaped like the page.
 */
export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// For an attribute value already escaped by esc(): the quotes too.
const quoteSafe = s => s.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const scriptLink = url => /^\s*(javascript|vbscript|data):/i.test(url.replace(/&amp;/g, '&'));

export const inline = s => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[\s(])\*([^*]+)\*/g, '$1<em>$2</em>')
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, url) => scriptLink(url) ? text : `<a href="${quoteSafe(url)}">${text}</a>`);
export const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The contents list: one link per second-level heading.
export const tocHtml = toc => toc.map(t => `<li><a href="#${t.id}">${esc(t.t)}</a></li>`).join('');

export function renderMarkdown(md) {
  const lines = md.split('\n'); const out = []; const toc = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith('```')) { const buf = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) { buf.push(lines[i]); i++; } i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
    if (/^\|/.test(l)) { const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
      const cells = r => r.split('|').slice(1, -1).map(c => c.trim());
      out.push(`<div class="tw"><table><thead><tr>${cells(rows[0]).map(h => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>${
        rows.slice(2).map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue; }
    if (/^- /.test(l)) { const it = [];
      while (i < lines.length && /^- /.test(lines[i])) { let x = lines[i].slice(2); i++;
        // an indented line continues the item above it
        while (i < lines.length && /^\s+\S/.test(lines[i])) { x += ' ' + lines[i].trim(); i++; }
        it.push(x); }
      out.push(`<ul>${it.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`); continue; }
    if (/^\d+\. /.test(l)) { const it = [];
      while (i < lines.length && /^\d+\. /.test(lines[i])) { let x = lines[i].replace(/^\d+\. /, ''); i++;
        while (i < lines.length && /^\s+\S/.test(lines[i])) { x += ' ' + lines[i].trim(); i++; }
        it.push(x); }
      out.push(`<ol>${it.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`); continue; }
    const h = l.match(/^(#{1,3}) (.+)$/);
    if (h) { const lv = h[1].length, t = h[2];
      if (lv === 2) toc.push({ t, id: slug(t) });
      out.push(lv === 1 ? `<h1>${inline(t)}</h1>` : `<h${lv} id="${slug(t)}">${inline(t)}</h${lv}>`);
      i++; continue; }
    if (l.trim() === '---') { out.push('<hr>'); i++; continue; }
    if (l.trim() === '') { i++; continue; }
    // the first line always belongs to the paragraph, so a wrapped line such as "35." cannot stall the loop
    const p = [lines[i]]; i++;
    while (i < lines.length && lines[i].trim() !== '' && !/^[#\-|>]|^\d+\.|^```/.test(lines[i])) { p.push(lines[i]); i++; }
    out.push(`<p>${inline(p.join(' '))}</p>`);
  }
  return { html: out.join('\n'), toc };
}
