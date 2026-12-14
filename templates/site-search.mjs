// Company search in the masthead of every page. Typing a name lists the best
// matches across all maps as you type; choosing one opens that company's
// profile on its map (on the same map without a reload).
//
// The build (scripts/lib/site.mjs) ships this file as assets/build/search.<hash>.js: a
// classic script, so relative builds work from file://, with the company
// index written in front of it and every `export` dropped. Keep it free of
// imports.

// Names compare without case, accents or punctuation: "Lövable", "lovable"
// and "LOVABLE!" are the same name. Letters of any script count (深势科技).
export function normalize(text) {
  return String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Edits between two short strings (insert, delete, change, swap two
// neighbours), stopping once it passes `cap`.
export function editDistance(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let before = null, previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let smallest = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
      if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
      row.push(value);
      smallest = Math.min(smallest, value);
    }
    if (smallest > cap) return cap + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length];
}

const squeeze = text => text.replace(/ /g, '');
// How many typing mistakes a query of this length may carry.
const slack = length => length >= 7 ? 2 : length >= 4 ? 1 : 0;

// How well one name (normalized) answers the query (normalized): 0 when it
// does not. The whole name beats its start, its start beats a later word,
// which beats the initials, then a match inside a word, then a match with a
// typo.
export function nameScore(name, query) {
  if (!name || !query) return 0;
  if (name === query) return 1000;
  if (name.startsWith(query)) return 900 - Math.min(name.length - query.length, 60);
  const flatName = squeeze(name), flatQuery = squeeze(query);
  if (flatName === flatQuery) return 950;
  if (flatName.startsWith(flatQuery)) return 850 - Math.min(flatName.length - flatQuery.length, 60);
  const words = name.split(' ');
  for (let i = 1; i < words.length; i++) {
    if (words.slice(i).join(' ').startsWith(query)) return 700 - i * 10;
  }
  // Initials: "bfl" finds "Black Forest Labs". Checked before a match
  // inside a word, which "il" also is in "Insilico LabClaw".
  if (flatQuery.length >= 2 && words.length >= flatQuery.length && words.map(word => word[0]).join('').startsWith(flatQuery)) return 600;
  if (flatQuery.length >= 2 && flatName.includes(flatQuery)) return 500 - Math.min(flatName.indexOf(flatQuery), 60);
  const allowed = slack(flatQuery.length);
  if (allowed) {
    // Typos: the query against the name's start, or a later word's start,
    // allowing for a letter missed or added. The first letter has to be
    // right: people rarely mistype it, and without it a short query would
    // match half the names on the maps.
    let best = Infinity, offset = 0;
    for (const [index, word] of words.entries()) {
      const start = offset;
      offset += word.length;
      if (word[0] !== flatQuery[0]) continue;
      for (const length of [flatQuery.length - 1, flatQuery.length, flatQuery.length + 1]) {
        const distance = editDistance(flatQuery, flatName.slice(start, start + length), allowed);
        if (distance <= allowed) best = Math.min(best, distance + (index ? 0.5 : 0));
      }
    }
    if (best < Infinity) return 400 - Math.round(best * 60);
  }
  return 0;
}

// The best matches for a query, best first. `entries` are
// { name, alt: [other names], map, id }; returns
// [{ entry, score, via }], where `via` is the other name that matched, if any.
export function rankCompanies(entries, query, limit = 8) {
  const wanted = normalize(query);
  if (!wanted) return [];
  const results = [];
  for (const entry of entries) {
    const keys = entry.keys ?? (entry.keys = [entry.name, ...(entry.alt ?? [])].map(normalize));
    let score = nameScore(keys[0], wanted), via = null;
    for (let i = 1; i < keys.length; i++) {
      // Another name (a short name, the company behind a product, a former
      // name) counts a little less than the name on the map.
      const other = nameScore(keys[i], wanted) - 15;
      if (other > score) { score = other; via = entry.alt[i - 1]; }
    }
    if (score > 0) results.push({ entry, score, via });
  }
  return results
    .sort((a, b) => b.score - a.score || a.entry.name.length - b.entry.name.length || a.entry.name.localeCompare(b.entry.name))
    .slice(0, limit);
}

// The search box. `index` is { maps: [{ id, name }], items: [{ n, a, m, id }] };
// the mount ([data-site-search]) says where pages are: data-root ("/" or a
// relative "../") and data-file ("index.html" in relative builds, else "").
export function startSearch(index, doc = document) {
  const root = doc.querySelector('[data-site-search]');
  if (!root) return;
  const input = root.querySelector('input');
  const list = root.querySelector('[role="listbox"]');
  // "No company matches" is said here, not in the listbox: an open listbox
  // with no options reads to a screen reader as a broken list.
  const status = root.querySelector('[role="status"]');
  const say = text => { if (status) status.textContent = text; };
  const toggle = root.querySelector('.search-toggle');
  const cancel = root.querySelector('.search-cancel');
  const entries = index.items.map(item => ({ name: item.n, alt: item.a ?? [], id: item.id, map: index.maps[item.m] }));
  const href = entry => `${root.dataset.root}${entry.map.id}/${root.dataset.file}?company=${encodeURIComponent(entry.id)}`;
  const esc = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  let results = [], active = -1;

  const show = open => {
    list.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (!open) { active = -1; input.removeAttribute('aria-activedescendant'); }
  };
  const highlight = index => {
    active = index;
    list.querySelectorAll('[role="option"]').forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));
    const option = list.querySelector(`#site-search-${index}`);
    if (option) { input.setAttribute('aria-activedescendant', option.id); option.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };
  const update = () => {
    const query = input.value.trim();
    if (!query) { results = []; list.innerHTML = ''; show(false); say(''); return; }
    results = rankCompanies(entries, query);
    if (!results.length) {
      list.innerHTML = '';
      show(false);
      say(`No company on the maps matches “${query}”.`);
      return;
    }
    say('');
    list.innerHTML = results.map(({ entry, via }, i) => `<a role="option" id="site-search-${i}" aria-selected="false" class="search-option" href="${esc(href(entry))}" data-index="${i}"><b>${esc(entry.name)}</b><span>${via ? esc(via) + ' · ' : ''}${esc(entry.map.name)}</span></a>`).join('');
    show(true);
    highlight(0);
  };
  const close = () => {
    show(false);
    say('');
    if (root.classList.contains('open')) {
      root.classList.remove('open');
      toggle?.setAttribute('aria-expanded', 'false');
    }
  };
  const go = entry => {
    // The map that shows this company opens the profile itself, without a
    // reload; any other page follows the link.
    const handled = !window.dispatchEvent(new CustomEvent('companysearch', { cancelable: true, detail: { map: entry.map.id, id: entry.id } }));
    input.value = '';
    close();
    if (!handled) location.href = href(entry);
  };

  input.addEventListener('input', update);
  input.addEventListener('focus', () => { if (input.value.trim()) update(); });
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!results.length) return;
      event.preventDefault();
      if (list.hidden) update();
      highlight((active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (event.key === 'Enter') {
      const chosen = results[active >= 0 ? active : 0];
      if (chosen && !list.hidden) { event.preventDefault(); go(chosen.entry); }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (!list.hidden && input.value) { input.value = ''; update(); }
      else { close(); input.blur(); toggle?.focus(); }
    }
  });
  // Choosing with the pointer keeps the focus in the box until the click.
  list.addEventListener('pointerdown', event => event.preventDefault());
  list.addEventListener('pointermove', event => {
    const option = event.target.closest('[role="option"]');
    if (option) highlight(Number(option.dataset.index));
  });
  list.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    // A modified click (new tab, new window) follows the link as usual.
    if (!option || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    go(results[Number(option.dataset.index)].entry);
  });
  doc.addEventListener('pointerdown', event => { if (!root.contains(event.target)) close(); });
  root.addEventListener('focusout', event => { if (!root.contains(event.relatedTarget)) { show(false); say(''); } });

  // Phones show a button that opens the box over the masthead.
  toggle?.addEventListener('click', () => {
    root.classList.add('open');
    toggle.setAttribute('aria-expanded', 'true');
    input.focus();
  });
  cancel?.addEventListener('click', () => { input.value = ''; update(); close(); toggle?.focus(); });

  // "/" jumps to the box only while nothing on the page has the focus, so a
  // key press meant for a control, a link or assistive software is left alone
  // (WCAG 2.1.4). With the focus anywhere else, "/" does nothing.
  doc.addEventListener('keydown', event => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if ((target !== doc.body && target !== doc.documentElement) || doc.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (toggle && getComputedStyle(toggle).display !== 'none') toggle.click();
    else input.focus();
  });
}
