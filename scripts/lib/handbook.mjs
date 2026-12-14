/**
 * Reads one part of the handbook (README.md) at a time, so a task can load the
 * sections it needs instead of the whole file. Headings inside code fences are
 * ignored.
 */

/** Every heading: { level, title, start, end } with 0-based line numbers; end is exclusive. */
export function sections(md) {
  const lines = md.split('\n');
  const heads = [];
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) return;
    const m = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (m) heads.push({ level: m[1].length, title: m[2], start: i });
  });
  for (const [k, h] of heads.entries()) {
    const next = heads.slice(k + 1).find(o => o.level <= h.level);
    h.end = next ? next.start : lines.length;
  }
  return heads;
}

const norm = s => s.toLowerCase().replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();

/** Finds a heading by its title: an exact match first, then a prefix, then a word match. */
export function findSection(md, query) {
  const q = norm(query);
  const all = sections(md);
  return all.find(h => norm(h.title) === q)
    ?? all.find(h => norm(h.title).startsWith(q))
    ?? all.find(h => norm(h.title).includes(q))
    ?? null;
}

/** The text of one section, with its subsections. */
export function sectionText(md, query) {
  const h = findSection(md, query);
  if (!h) return null;
  return md.split('\n').slice(h.start, h.end).join('\n').replace(/\n+$/, '') + '\n';
}

/** A rough token count (about 4 characters a token), for the section list. */
export const tokens = text => Math.round(text.length / 4);
