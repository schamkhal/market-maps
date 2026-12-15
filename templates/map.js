import { CATEGORIES, configureCategories, OWNERSHIP, CONFIDENCE, AXIS_NAMES, AXES, configureAxes, configureDefaults, SIZES,
  esc, date, money, totalMoney, labelFor, valueConfidence, raisedConfidence, figure, isDealPrice, isCaveat, rubricSteps,
  spokenFigure, tooltipLines, bubbleRadius, RING_GAP, legendReferences, legendCaption, heroStats, readState, stateQuery, filterCompanies,
  sortCompanies, sortLabel, researchFeed } from './map-model.mjs';
import { leaderEnd, leaderShown, hitRadius, markAt, DESIGN_WIDTH, labelSize, labelForm, labelInk, pinFor, pinBox, OFF_MAP, pinProblems,
  pinWarnings, pinnedLabels, placeLabels, viewFrame, sizeMaximum, viewNodes, viewQuadrants } from './label-layout.mjs';
import { categoryColor, avatar, externalLink, confidenceChip, renderProfile } from './profile.mjs';

// The map's data and settings, written into the page by the build (scripts/lib/site.mjs).
const { data: DATA, site: SITE } = JSON.parse(document.getElementById('mapData').textContent);
const $ = selector => document.querySelector(selector);
const SVG_NS = 'http://www.w3.org/2000/svg';
const MOBILE = '(max-width:700px)';
// Phones show the list only: the map needs a wider screen. The reader's own
// choice of view stays in state (and the URL) for when the screen widens.
const mobile = matchMedia(MOBILE);
const currentView = () => mobile.matches ? 'table' : state.view;
configureCategories(SITE.categories, SITE.allDescription);
configureAxes(SITE.axes);
configureDefaults({ size: SITE.defaultSize });
const color = categoryColor;
// Fixed dataset-wide maxima: a filter never rescales the bubbles.
const maximums = Object.fromEntries(SIZES.map(size => [size, sizeMaximum(DATA, size)]));
const SIZE_NAMES = { valuation: 'Post-money valuation', raised: 'Total funding' };
let state = readState(location.search);
// The ownership filter offers only the kinds this map has: no "Acquired" on a
// map with no acquired company.
for (const option of [...document.querySelectorAll('#ownership option')]) {
  if (option.value !== 'all' && !DATA.some(c => c.cls === option.value)) option.remove();
}
if (state.ownership !== 'all' && !DATA.some(c => c.cls === state.ownership)) state.ownership = 'all';
let currentRows = [];
let selectedTrigger = null;
let mapSignature = '';
let layoutWidth = 0;
// The tooltip's company, the one Escape dismissed (closed until the pointer
// leaves it or focus moves), a pending switch to another mark, and the timer
// behind both the switch and a delayed close.
let tooltipFor = null;
let dismissed = null;
let pendingFor = null;
let tooltipTimer = 0;
// The local arranging tool (npm run admin, never deployed) sets this before
// the page runs: it supplies hand-placed labels as they are being arranged
// and reads each layout back. On the live site it is undefined.
const arrange = window.mapArrange ?? null;
// A profile opened by the reader adds one history entry, so the Back button
// (or a phone's back gesture) closes it instead of leaving the page.
let profilePushed = false;
let closingFromHistory = false;
// The company whose row or mark should take focus back once the list has
// re-rendered after a history step.
let refocusId = null;
const dialog = $('#companyDialog');
const tooltip = $('#tooltip');
const plot = $('#plot');

// Returns whether the URL changed: an embedded or sandboxed page may refuse,
// and the map must keep working when it does.
function syncUrl(push = false) {
  const url = location.pathname + '?' + stateQuery(state) + location.hash;
  try {
    if (push) history.pushState({ profile: state.selected }, '', url);
    else history.replaceState(history.state, '', url);
    return true;
  } catch { return false; }
}
const muted = (text = '—') => `<span class="cell-muted">${text}</span>`;
// A figure carries a chip only when it is a caveat: an estimate or a rumour.
const caveatChip = level => isCaveat(level) ? `<span class="cell-secondary"><span class="confidence ${level}">${esc(CONFIDENCE[level])}</span></span>` : '';
function valuationMarkup(company) {
  if (company.valuation == null) return '<span class="cell-secondary">Unknown</span>';
  return `<span class="value-amount">${figure(company, 'valuation')}</span>${caveatChip(valueConfidence(company))}${isDealPrice(company) ? '<span class="cell-secondary">Acquisition price</span>' : ''}`;
}
function raisedMarkup(company) {
  if (company.raised == null) return '<span class="cell-secondary">Unknown</span>';
  return `<span class="value-amount">${figure(company, 'raised')}</span>${caveatChip(raisedConfidence(company))}`;
}
// The list's ownership tag: one short word beside the focus colour.
const OWNERSHIP_TAG = { independent: 'Independent', platform: 'Platform', acquired: 'Acquired' };

// Columns are data-driven: one score column per market axis.
const columns = () => [
  { key: 'name', label: 'Company', sort: 'name', dir: 'ascending' },
  { key: 'focus', label: 'Focus / ownership' },
  ...AXES.all.map(axis => ({ key: axis, label: AXIS_NAMES[axis], sort: axis, dir: 'descending', num: true })),
  { key: 'valuation', label: 'Post-money valuation', sort: 'valuation', dir: 'descending' },
  { key: 'raised', label: 'Total funding', sort: 'raised', dir: 'descending' },
  { key: 'round', label: 'Last round / event' },
];

function initialize() {
  // The title, tagline and byline are in the page already (scripts/lib/site.mjs).
  const stats = heroStats(DATA, SITE);
  const raised = SITE.raisedLastYear;
  $('#marketStats').innerHTML = [
    [stats.tracked, 'products tracked'],
    [totalMoney(raised.totalUsd), 'publicly raised in the last 12 months'],
    [stats.recentRounds, 'rounds in the last 90 days'],
    [stats.platforms, 'big-platform products'],
  ].map(([value, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
  document.querySelectorAll('[data-home]').forEach(link => link.href = SITE.home);
  if (SITE.maps?.length > 1) {
    $('#mapSwitch').removeAttribute('data-pending');
    $('#mapSelect').innerHTML = SITE.maps.map(map => `<option value="${esc(map.href)}"${map.id === SITE.marketId ? ' selected' : ''}>${esc(map.name)}</option>`).join('');
    $('#mapSelect').addEventListener('change', event => { location.href = event.target.value; });
  } else $('#mapSwitch').hidden = true;
  $('#categoryFilters').innerHTML = Object.entries(CATEGORIES).map(([id, category]) => `<button data-category="${esc(id)}" aria-pressed="false" style="--category:${esc(category.color)}">${id !== 'all' ? '<i class="category-dot" aria-hidden="true"></i>' : ''}${esc(category.name)}<span class="count"></span></button>`).join('');
  $('#yAxis').innerHTML = AXES.y.map(axis => `<option value="${esc(axis)}">${esc(AXIS_NAMES[axis])}</option>`).join('');
  $('#sortBy').innerHTML = [...AXES.all, 'valuation', 'raised', 'name'].map(value => `<option value="${esc(value)}">${esc(sortLabel(value))}</option>`).join('');
  $('#tableHead').innerHTML = columns().map(col => col.sort
    ? `<th scope="col" data-col="${esc(col.key)}"${col.num ? ' class="num"' : ''}><button class="sort-button" data-sort="${esc(col.sort)}">${esc(col.label)}<span class="sort-arrow" aria-hidden="true"></span></button></th>`
    : `<th scope="col">${esc(col.label)}</th>`).join('');
  $('#acquiredKey').hidden = !DATA.some(c => c.cls === 'acquired');
  $('#categoryKey').innerHTML = Object.entries(CATEGORIES).filter(([id]) => id !== 'all')
    .map(([, category]) => `<span style="--category:${esc(category.color)}"><i class="category-dot" aria-hidden="true"></i>${esc(category.name)}</span>`).join('');
  $('#axisRubrics').innerHTML = [SITE.axes.x, SITE.axes.y, SITE.axes.yAlt].filter(Boolean).map(axis => {
    const steps = rubricSteps(axis.rubric);
    const body = steps.length > 1
      ? `<ol class="rubric-steps">${steps.map(step => `<li><span class="rubric-score">${step.score}</span><span>${esc(step.text)}</span></li>`).join('')}</ol>`
      : `<p>${esc(axis.rubric)}</p>`;
    return `<div class="rubric"><strong>${esc(axis.label)}</strong>${body}</div>`;
  }).join('');
  $('#scopeDetails').innerHTML = `<p>${esc(SITE.scope)}</p><ul>${SITE.inclusion.map(item => `<li>${esc(item)}</li>`).join('')}</ul>${SITE.exclusions.length ? `<p>Outside the target scope: ${esc(SITE.exclusions.join('; '))}.</p>` : ''}`;
  renderExclusions();

  $('#categoryFilters').addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (button) { state.category = button.dataset.category; render(); }
  });
  $('#search').addEventListener('input', event => { state.query = event.target.value; render(); });
  for (const [id, key] of [['ownership', 'ownership'], ['yAxis', 'axis'], ['sizeBy', 'size']]) {
    $('#' + id).addEventListener('change', event => { state[key] = event.target.value; render(); });
  }
  // A new column starts in its natural order; the same column again turns it round.
  $('#sortBy').addEventListener('change', event => { state.sort = event.target.value; state.reverse = false; render(); });
  $('#tableHead').addEventListener('click', event => {
    const button = event.target.closest('[data-sort]');
    if (!button) return;
    if (state.sort === button.dataset.sort) state.reverse = !state.reverse;
    else { state.sort = button.dataset.sort; state.reverse = false; }
    render();
  });
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => { state.view = button.dataset.view; render(); }));
  $('#researchMore').addEventListener('click', () => { researchExpanded = !researchExpanded; renderResearch(currentRows); });
  // Both buttons hide once the filters are cleared, which would drop focus to
  // the page and send the next Tab past the list. Focus goes to the heading
  // just above the companies brought back; the count beside it is announced.
  for (const id of ['resetFilters', 'clearFilters']) $('#' + id).addEventListener('click', () => {
    state.category = 'all'; state.ownership = 'all'; state.query = ''; render();
    $('#viewTitle').focus();
  });

  $('#closeDialog').addEventListener('click', () => dialog.close());
  $('#prevCompany').addEventListener('click', () => stepProfile(-1));
  $('#nextCompany').addEventListener('click', () => stepProfile(1));
  dialog.addEventListener('keydown', event => {
    if (event.target.closest('input, select, textarea') || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); stepProfile(event.key === 'ArrowRight' ? 1 : -1); }
  });
  dialog.addEventListener('click', event => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
  dialog.addEventListener('close', () => {
    const closedId = state.selected;
    state.selected = null;
    // Closing a profile the reader opened steps back over its history entry;
    // popstate then brings the URL back in line (and redraws, so focus is
    // restored again there).
    if (profilePushed && !closingFromHistory) {
      refocusId = closedId;
      const pending = location.href;
      history.back();
      // A browser may ignore a history step it did not see the reader ask
      // for; the URL still loses the closed profile either way.
      setTimeout(() => { if (location.href === pending && !dialog.open) { refocusId = null; syncUrl(); } }, 400);
    } else syncUrl();
    profilePushed = false;
    closingFromHistory = false;
    const target = selectedTrigger?.isConnected ? selectedTrigger : closedId && triggerFor(closedId);
    target?.focus({ preventScroll: true });
  });
  // A click anywhere on a list row opens its profile; the name stays the
  // keyboard target. Selecting text in a row does not count as a click.
  for (const selector of ['#tableRows', '#mobileRows']) $(selector).addEventListener('click', event => {
    if (String(getSelection?.() ?? '').trim()) return;
    const button = event.target.closest('[data-company]') || event.target.closest('tr')?.querySelector('[data-company]');
    if (button) openProfile(button.dataset.company, button);
  });
  window.addEventListener('popstate', () => {
    const next = readState(location.search);
    const wanted = next.selected && DATA.some(c => c.id === next.selected) ? next.selected : null;
    const closing = state.selected;
    state = { ...next, selected: null };
    // The dialog's close event fires later; the flag tells it the history
    // step has already happened. The redraw below replaces the trigger the
    // dialog would return focus to, so focus goes back after it.
    if (!wanted && dialog.open) { closingFromHistory = true; refocusId ??= closing; dialog.close(); }
    render();
    if (wanted) { openProfile(wanted, null, { push: false }); profilePushed = true; }
    else if (refocusId) triggerFor(refocusId)?.focus({ preventScroll: true });
    refocusId = null;
  });
  // Tabbing to a mark scrolls it into view: its tooltip follows it while it
  // stays on screen. Any other tooltip closes when the page scrolls.
  window.addEventListener('scroll', () => {
    const focused = document.activeElement;
    if (!tooltip.hidden && plot.contains(focused) && focused.dataset?.company === tooltipFor) {
      const box = focused.getBoundingClientRect();
      if (box.bottom > 0 && box.top < innerHeight) { placeTooltip(box); return; }
    }
    hideTooltip();
  }, { passive: true });
  // The masthead's company search opens a company on this map in place.
  window.addEventListener('companysearch', event => {
    const { map, id } = event.detail ?? {};
    if (map !== SITE.marketId || !DATA.some(c => c.id === id)) return;
    event.preventDefault();
    openProfile(id, null);
  });

  // Map interaction is delegated: the plot's contents are redrawn often.
  plot.addEventListener('click', event => {
    const node = companyAt(event);
    if (node) openProfile(node.dataset.company, node);
  });
  plot.addEventListener('keydown', event => {
    const node = event.target.closest('[role="button"][data-company]');
    if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openProfile(node.dataset.company, node); }
  });
  let hovered = null;
  const hover = id => { if (id !== hovered) highlight(hovered = id); };
  plot.addEventListener('pointerover', event => hover(companyAt(event)?.dataset.company ?? null));
  plot.addEventListener('pointerleave', () => { hover(null); hideTooltipSoon(); });
  plot.addEventListener('pointermove', event => {
    const node = companyAt(event);
    const id = node?.dataset.company ?? null;
    // One hit area can hold the point for two marks; the nearest wins as the pointer moves.
    hover(id);
    if (id !== dismissed) dismissed = null;
    if (event.pointerType === 'touch') { if (!node) hideTooltip(); return; }
    if (node) pointTooltip(node); else hideTooltipSoon();
  });
  // The tooltip can be hovered (WCAG 1.4.13): it stays open while the
  // pointer is on it, and its company stays highlighted.
  tooltip.addEventListener('pointerenter', () => { clearTimeout(tooltipTimer); pendingFor = null; if (tooltipFor) hover(tooltipFor); });
  tooltip.addEventListener('pointerleave', () => { hover(null); hideTooltipSoon(); });
  // Escape dismisses it without moving focus or the pointer.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || tooltip.hidden) return;
    dismissed = tooltipFor;
    hideTooltip();
  });
  // Keyboard users get the same figures a mouse hover shows.
  plot.addEventListener('focusin', event => {
    const node = event.target.closest('[role="button"][data-company]');
    if (!node) return;
    highlight(node.dataset.company);
    dismissed = null;
    showTooltipFor(node);
  });
  plot.addEventListener('focusout', () => { highlight(null); hideTooltip(); });

  // Crossing the phone breakpoint swaps between the list-only phone page and
  // the reader's chosen view.
  mobile.addEventListener('change', () => render());
  // The map is drawn at the frame's real pixel width, so it re-lays out
  // (never scrolls sideways) when the frame changes size.
  new ResizeObserver(entries => {
    const width = Math.round(entries[0].contentRect.width);
    if (!width || Math.abs(width - layoutWidth) < 8) return;
    if (currentView() === 'map' && currentRows.length) renderMap(currentRows);
  }).observe($('#plotFrame'));
  trackSections();
  const initialSelection = state.selected;
  state.selected = null;
  render();
  if (initialSelection && DATA.some(c => c.id === initialSelection)) openProfile(initialSelection, null, { push: false });
  document.fonts.ready.then(() => { mapSignature = ''; if (currentView() === 'map' && currentRows.length) renderMap(currentRows); });
}

// The masthead marks the section being read, not a fixed "Landscape".
function trackSections() {
  const links = [...document.querySelectorAll('#mainNav a[href^="#"]')];
  const sections = links.map(link => document.getElementById(link.getAttribute('href').slice(1))).filter(Boolean);
  let frame = 0;
  const update = () => {
    frame = 0;
    let active = sections[0];
    for (const section of sections) if (section.getBoundingClientRect().top <= innerHeight * .35) active = section;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) active = sections.at(-1);
    for (const link of links) {
      if (link.getAttribute('href') === '#' + active?.id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  };
  addEventListener('scroll', () => { frame ||= requestAnimationFrame(update); }, { passive: true });
  update();
}

function renderExclusions() {
  const judged = SITE.judgedExcluded || [], regional = SITE.excludedNonUS || [];
  if (!judged.length && !regional.length) return;
  $('#exclusionsPanel').hidden = false;
  $('#exclusionDetails').innerHTML = (judged.length ? `<p>Each candidate below fails a stated criterion, so the boundary can be argued with.</p><ul class="judged-list">${judged.map(item => `<li><strong>${esc(item.name)}</strong><span class="fails">Fails: ${esc(item.fails)}</span><p>${esc(item.why)}</p></li>`).join('')}</ul>` : '')
    + (regional.length ? `<p>Qualified on the criteria but outside the region scope: ${regional.map(item => `${esc(item.name)} (${esc(item.hq)})`).join(', ')}.</p>` : '');
}

// A shared link or a step back can select a tab scrolled out of the strip
// (a phone shows two or three): the strip, and only the strip, scrolls to it.
// Only when the selection changes, so a reader's own scrolling stays put.
let stripShows = null;
function revealCategory() {
  const strip = $('#categoryFilters'), tab = strip.querySelector('[aria-pressed="true"]');
  if (!tab) return;
  const view = strip.getBoundingClientRect(), box = tab.getBoundingClientRect(), pad = 24;
  if (box.left < view.left) strip.scrollLeft -= view.left - box.left + pad;
  else if (box.right > view.right) strip.scrollLeft += box.right - view.right + pad;
}

function render() {
  hideTooltip();
  currentRows = sortCompanies(filterCompanies(DATA, state), state.sort, state.reverse);
  $('#search').value = state.query;
  $('#ownership').value = state.ownership;
  $('#yAxis').value = state.axis;
  $('#sizeBy').value = state.size;
  $('#sortBy').value = state.sort;
  // The menu names the order shown, turned round or not.
  for (const option of $('#sortBy').options) option.textContent = sortLabel(option.value, option.value === state.sort && state.reverse);
  for (const button of document.querySelectorAll('[data-category]')) {
    button.setAttribute('aria-pressed', String(state.category === button.dataset.category));
    button.querySelector('.count').textContent = filterCompanies(DATA, state, button.dataset.category).length;
  }
  if (state.category !== stripShows) { stripShows = state.category; revealCategory(); }
  const view = currentView();
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(view === button.dataset.view)));
  $('#categoryCopy').textContent = CATEGORIES[state.category].description;
  $('#viewTitle').textContent = view === 'map' ? 'Capability landscape' : 'Company directory';
  $('#resultCount').textContent = `${currentRows.length} of ${DATA.length} products`;
  $('#chartSummary').textContent = `${AXIS_NAMES[state.axis]} · ${SIZE_NAMES[state.size]}`;
  $('#resetFilters').hidden = state.category === 'all' && state.ownership === 'all' && !state.query;
  $('#chartOptions').hidden = view !== 'map' || !currentRows.length;
  $('#listControls').hidden = view !== 'table' || !currentRows.length;
  $('#mapView').hidden = view !== 'map' || !currentRows.length;
  $('#listView').hidden = view !== 'table' || !currentRows.length;
  $('#emptyState').hidden = currentRows.length > 0;
  if (view === 'map' && currentRows.length) renderMap(currentRows);
  if (view === 'table') renderList(currentRows);
  renderResearch(currentRows);
  syncUrl();
}

/* ---------- map ---------------------------------------------------------- */

function highlight(id) {
  plot.classList.toggle('has-active', Boolean(id));
  for (const node of plot.querySelectorAll('.is-active')) node.classList.remove('is-active');
  if (id) for (const node of plot.querySelectorAll(`[data-company="${CSS.escape(id)}"]`)) node.classList.add('is-active');
}
// The tooltip sits beside the mark it describes, never over it, on whichever
// side has room. It closes a moment after the pointer has left both the mark
// and the tooltip, so the pointer can move onto it (WCAG 1.4.13).
function showTooltipFor(node) {
  clearTimeout(tooltipTimer);
  pendingFor = null;
  const id = node.dataset.company;
  if (id === dismissed) return;
  if (id !== tooltipFor || tooltip.hidden) {
    const company = DATA.find(c => c.id === id);
    if (!company) return;
    tooltip.innerHTML = `<b>${esc(company.name)}</b>${tooltipLines(company, state.size).map(line => `<span>${esc(line)}</span>`).join('')}`;
    tooltip.hidden = false;
    tooltipFor = id;
  }
  placeTooltip(node.getBoundingClientRect());
}
// On the way to an open tooltip the pointer can cross a neighbour's mark: the
// tooltip switches only if the pointer stays there a moment.
function pointTooltip(node) {
  const id = node.dataset.company;
  if (tooltip.hidden || id === tooltipFor) { showTooltipFor(node); return; }
  if (id === pendingFor) return;
  clearTimeout(tooltipTimer);
  pendingFor = id;
  tooltipTimer = setTimeout(() => showTooltipFor(node), 120);
}
function placeTooltip(box) {
  const { width, height } = tooltip.getBoundingClientRect();
  const gap = 6, edge = 8;
  let left = box.right + gap + width <= innerWidth - edge ? box.right + gap
    : box.left - gap - width >= edge ? box.left - gap - width : null;
  let top;
  if (left !== null) top = box.top + box.height / 2 - height / 2;
  else {
    // No room on either side: above the mark, or below it.
    left = box.left + box.width / 2 - width / 2;
    top = box.top - gap - height >= edge ? box.top - gap - height : box.bottom + gap;
  }
  tooltip.style.left = Math.max(edge, Math.min(left, innerWidth - width - edge)) + 'px';
  tooltip.style.top = Math.max(edge, Math.min(top, innerHeight - height - edge)) + 'px';
}
function hideTooltip() {
  clearTimeout(tooltipTimer);
  pendingFor = null;
  tooltip.hidden = true;
  tooltipFor = null;
}
function hideTooltipSoon() {
  clearTimeout(tooltipTimer);
  pendingFor = null;
  tooltipTimer = setTimeout(hideTooltip, 200);
}

// The chart frame the map is laid out in. On desktop that is one design
// width, scaled to the reader's frame with its names, so every reader sees
// the same arrangement (and the labels placed by hand). A frame narrower
// than DESIGN_MIN would shrink the text too far, so there the map is laid
// out at its real width, automatically.
const layoutFrame = width => viewFrame(width, DATA.length, !!arrange);
// The marks as last drawn, for pointers that land on a hit area only.
let drawnNodes = [];
// The company element a pointer event is on: a mark, a label, or, on a hit
// area, the mark that area resolves to (markAt). Always the focusable mark
// when there is one, so a profile opened by pointer returns focus to it.
function companyAt(event) {
  const target = event.target.closest?.('[data-company]');
  let id = target?.dataset.company ?? null;
  if (!id && event.target.classList?.contains('hit')) {
    const ctm = plot.getScreenCTM();
    const point = ctm && new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    id = point ? markAt(drawnNodes, point.x, point.y)?.id ?? null : null;
  }
  if (!id) return null;
  return plot.querySelector(`.map-node[role="button"][data-company="${CSS.escape(id)}"]`) ?? target;
}
// Each company's mark: its place on the chart and its size.
const layoutNodes = (rows, axis, size, frame) => viewNodes(rows, { xKey: AXES.x, axis, size, frame, max: maximums[size] });
// Measure with the SVG's own text engine, so whatever font actually
// rendered (web font or fallback) is what the layout accounts for.
// The layout asks for the same few strings many times, so each is measured once.
function textMeasure() {
  const probe = document.createElementNS(SVG_NS, 'g');
  probe.setAttribute('visibility', 'hidden');
  plot.appendChild(probe);
  const widths = new Map();
  const measure = (text, className) => {
    const key = `${className}|${text}`;
    if (widths.has(key)) return widths.get(key);
    const node = document.createElementNS(SVG_NS, 'text');
    node.setAttribute('class', className);
    node.textContent = text;
    probe.appendChild(node);
    const width = node.getComputedTextLength() || text.length * 7.2;
    node.remove();
    widths.set(key, width);
    return width;
  };
  return { measure, done: () => probe.remove() };
}
// The labels placed by hand for a view, where the map is laid out at the design
// width. They are arranged for the whole map: with a filter or search on, the
// neighbours a name was placed around may be gone, so every label is placed
// automatically, right beside its own mark where there is room.
// Each view keeps its own: a vertical axis at one bubble size.
const pinsFor = (axis, size, W, filtered) => W !== DESIGN_WIDTH || filtered ? null : arrange ? arrange.pins(axis, size) : SITE.labelPins?.[axis]?.[size] ?? null;
let lastLegend = null;

function renderMap(rows) {
  const frame = $('#plotFrame');
  layoutWidth = Math.round(frame.clientWidth) || 1160;
  const layout = layoutFrame(layoutWidth), { compact, W, H, m, maxRadius } = layout;
  // The legend's circles match the bubbles as drawn, scaled with the map.
  const scale = Math.min(1, layoutWidth / W);
  const signature = `${state.axis}|${state.size}|${W}|${rows.map(c => c.id).sort().join(',')}`;
  if (signature === mapSignature) {
    if (lastLegend && lastLegend.scale !== scale) renderLegend({ ...lastLegend, scale });
    return;
  }
  mapSignature = signature;
  const xKey = AXES.x, yKey = state.axis, xDef = AXES.defs[xKey] || {}, yDef = AXES.defs[yKey] || {};
  const x = score => m.l + score / 100 * (W - m.l - m.r);
  const y = score => H - m.b - score / 100 * (H - m.t - m.b);
  const max = maximums[state.size] || 1;
  const nodes = layoutNodes(rows, yKey, state.size, layout);
  // Gridlines are the owner's choice, the same on every map whatever the
  // rubric steps (the scores and steps are unchanged, only the lines are): the
  // horizontal axis at 0, 25, 50, 75 and 100 (0, 50 and 100 on phones), every
  // vertical axis at 0, 50 and 100.
  const xTicks = compact ? [0, 50, 100] : [0, 25, 50, 75, 100], yTicks = [0, 50, 100];
  // The grid numbers are drawn once the labels are placed: a number a name
  // covers is left out.
  let grid = '';
  const ticks = [];
  for (const value of xTicks) {
    grid += `<line class="grid-line ${value === 50 ? 'mid-line' : ''}" x1="${x(value)}" y1="${m.t}" x2="${x(value)}" y2="${H - m.b}"/>`;
    ticks.push({ text: String(value), x: x(value), y: H - m.b + 16, anchor: 'middle' });
  }
  for (const value of yTicks) {
    grid += `<line class="grid-line ${value === 50 ? 'mid-line' : ''}" x1="${m.l}" y1="${y(value)}" x2="${W - m.r}" y2="${y(value)}"/>`;
    ticks.push({ text: String(value), x: m.l - (compact ? 8 : 13), y: y(value) + 3, anchor: 'end' });
  }
  const endY = compact ? H - m.b + 32 : H - 20;
  grid += `<text class="axis-title" x="${(m.l + W - m.r) / 2}" y="${compact ? H - 8 : H - 20}" text-anchor="middle">${esc(AXIS_NAMES[xKey].toUpperCase())} →</text>`;
  if (xDef.low) grid += `<text class="tick axis-end" x="${m.l}" y="${endY}">${esc(xDef.low)}</text>`;
  if (xDef.high) grid += `<text class="tick axis-end" x="${W - m.r}" y="${endY}" text-anchor="end">${esc(xDef.high)}</text>`;

  plot.setAttribute('viewBox', `0 0 ${W} ${H}`);
  plot.setAttribute('width', W);
  plot.setAttribute('height', H);
  plot.classList.toggle('compact', compact);
  plot.innerHTML = grid;

  const { measure, done } = textMeasure();

  // The vertical title sits mid-axis; the axis ends read along the same line
  // when there is room for them beside it.
  const titleX = compact ? 12 : 19, midY = (m.t + H - m.b) / 2;
  const yTitle = `${AXIS_NAMES[yKey].toUpperCase()} →`;
  const yTitleWidth = measure(yTitle, 'axis-title');
  let yAxisText = `<text class="axis-title" transform="translate(${titleX} ${midY}) rotate(-90)" text-anchor="middle">${esc(yTitle)}</text>`;
  // On narrow charts the tick labels sit close to this line, so the ends step
  // in far enough to clear the 0 and 100 ticks.
  const endInset = compact ? 16 : 0;
  const plotHeight = H - m.t - m.b;
  const room = plotHeight / 2 - yTitleWidth / 2 - 10 - endInset;
  const endClass = 'tick axis-end y-end';
  // A chart laid out at its own width (700–1079px) is only 460px tall, and a
  // long end may not fit beside the title. The ends then read along a line of
  // their own, between the title and the grid numbers (which end at m.l - 13),
  // as the horizontal axis's ends do on phones, if the two fit there together.
  const ends = [[yDef.high, true], [yDef.low, false]].filter(([text]) => text)
    .map(([text, high]) => ({ text, high, w: measure(text, endClass) }));
  const ownLine = !compact && ends.some(end => end.w > room)
    && ends.reduce((sum, end) => sum + end.w, 0) + 10 * (ends.length - 1) <= plotHeight;
  const endX = ownLine ? titleX + 15 : titleX;
  const yEnds = ends.filter(end => ownLine || end.w <= room).map(end => ({ ...end,
    y: end.high ? m.t + endInset : H - m.b - endInset,
    // As drawn: 11px type turned a quarter, so about 9px of it lies left of
    // the line and 3px right; the text runs down from the top end, up from the bottom.
    box: { x: endX - 9, y: end.high ? m.t + endInset : H - m.b - endInset - end.w, w: 12, h: end.w } }));
  const yTitleBox = { x: titleX - 9, y: midY - yTitleWidth / 2, w: 12, h: yTitleWidth };

  // Quadrant names are data, and they occupy space labels must avoid.
  const quads = viewQuadrants(SITE.quadrants?.[yKey], layout, measure);
  const quadrants = quads.map(q => `<text class="quadrant-label" x="${q.x}" y="${q.y}" text-anchor="${q.anchor}">${esc(q.text)}</text>`).join('');
  const fixed = quads.map(q => q.box);
  // Labels placed by hand go in first; a pin that breaks a rule here is placed
  // automatically, unless the owner saved it anyway.
  const filtered = rows.length !== DATA.length;
  const { pinned, broken } = pinnedLabels({ nodes, pins: pinsFor(yKey, state.size, W, filtered), W, H, m, measure, fixed, keepBroken: !!arrange });
  const { labels, hidden } = placeLabels({ nodes, W, H, m, compact, measure, fixed, pinned });
  // Labels that had a figure to show but room only for the name.
  const nameOnly = nodes.filter(node => node.value && labels.get(node.company.id) && !labels.get(node.company.id).full).length;
  // The arranging tool judges a label by its text, so it needs every label's lines.
  if (arrange) for (const node of nodes) { const label = labels.get(node.id); if (label && !label.ink) label.ink = labelInk(label.box, labelSize(node, labelForm(label), measure)); }
  // A grid number under a name's text (with its halo) is left out. Names placed
  // by hand may run over the axes; the placer's own keep inside the plot.
  const inkOf = (node, label) => label.ink ?? (compact ? [label.box] : labelInk(label.box, labelSize(node, labelForm(label), measure)));
  const inks = nodes.flatMap(node => { const label = labels.get(node.id); return label ? inkOf(node, label) : []; });
  const meets = (a, b) => a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2;
  // Ends on a line of their own sit where a name placed by hand may run over
  // the axis: such an end is left out.
  const shownEnds = yEnds.filter(end => !ownLine || !inks.some(ink => meets(ink, end.box)));
  for (const end of shownEnds) yAxisText += `<text class="${endClass}" transform="translate(${endX} ${end.y}) rotate(-90)" text-anchor="${end.high ? 'end' : 'start'}">${esc(end.text)}</text>`;
  // Marks are drawn over the grid numbers, so a number under a mark (with its
  // outline and ring) steps just clear of it: down on the horizontal axis,
  // left on the vertical. If that step is long, or lands on other text or
  // another mark, the number is left out. Scores and marks stay where they are.
  // A mark's reach includes its 1.5px outline and a hair of space.
  const reach = node => (node.square ? node.dot : node.r) + 2;
  const covers = (node, box) => {
    const r = reach(node);
    if (node.square) return box.x < node.x + r && node.x - r < box.x + box.w && box.y < node.y + r && node.y - r < box.y + box.h;
    return Math.hypot(node.x - Math.max(box.x, Math.min(node.x, box.x + box.w)), node.y - Math.max(box.y, Math.min(node.y, box.y + box.h))) < r;
  };
  const axisText = [yTitleBox, ...shownEnds.map(end => end.box)];
  const MAX_STEP = 14;
  const tickText = ticks.map(tick => {
    const w = measure(tick.text, 'tick');
    const boxAt = (x, y) => ({ x: tick.anchor === 'end' ? x - w : x - w / 2, y: y - 9, w, h: 12 });
    const box = boxAt(tick.x, tick.y);
    if (inks.some(ink => meets(ink, box))) return null;
    const over = nodes.filter(node => covers(node, box));
    if (!over.length) return tick;
    if (compact) return null;
    const across = tick.anchor === 'middle';   // a number on the horizontal axis
    const step = Math.max(...over.map(node => across ? node.y + reach(node) + 2 - box.y : box.x + box.w - (node.x - reach(node) - 2)));
    const moved = across ? { ...tick, y: tick.y + step } : { ...tick, x: tick.x - step };
    const next = boxAt(moved.x, moved.y);
    const clear = step <= MAX_STEP && !inks.some(ink => meets(ink, next)) && !nodes.some(node => covers(node, next)) && !axisText.some(text => meets(text, next));
    return clear ? moved : null;
  }).filter(Boolean).map(tick => `<text class="tick" x="${tick.x}" y="${tick.y}" text-anchor="${tick.anchor}">${tick.text}</text>`).join('');
  done();

  // Layers, bottom to top: hit areas, marks, labels, then an invisible copy of
  // each mark's shape, so a label never takes a click meant for the mark under it.
  let hits = '', markup = '', labelNodes = '', tops = '';
  drawnNodes = nodes;
  for (const node of nodes) {
    const c = node.company, label = labels.get(c.id), missing = c[state.size] == null;
    const hue = `style="--c:${esc(color(c))}"`;
    const point = c.cls === 'platform'
      ? `<rect class="point square" x="${node.x - node.dot}" y="${node.y - node.dot}" width="${2 * node.dot}" height="${2 * node.dot}" rx="2" ${hue}/>`
      : `<circle class="point${missing ? ' hollow' : ''}" cx="${node.x}" cy="${node.y}" r="${node.dot}" ${hue}/>`
        + (c.cls === 'acquired' ? `<circle class="ring" cx="${node.x}" cy="${node.y}" r="${node.dot + RING_GAP}" ${hue}/>` : '');
    hits += `<circle class="hit" cx="${node.x}" cy="${node.y}" r="${hitRadius(node)}"/>`;
    markup += `<g class="map-node" data-company="${esc(c.id)}" role="button" tabindex="0" aria-label="${esc(c.name)}. ${esc(AXIS_NAMES[xKey])} ${c[xKey]}, ${esc(AXIS_NAMES[yKey])} ${c[yKey]}. ${esc(spokenFigure(c, state.size) || `${SIZE_NAMES[state.size]} not disclosed`)}. Open profile.">${point}</g>`;
    tops += c.cls === 'platform'
      ? `<rect class="mark-top" data-company="${esc(c.id)}" x="${node.x - node.dot}" y="${node.y - node.dot}" width="${2 * node.dot}" height="${2 * node.dot}"/>`
      : `<circle class="mark-top" data-company="${esc(c.id)}" cx="${node.x}" cy="${node.y}" r="${node.dot}"/>`;
    if (!label) continue;
    const box = label.box, end = leaderEnd(node, box);
    labelNodes += `${leaderShown(node, box, compact) ? `<line class="leader-line" data-company="${esc(c.id)}" x1="${node.x}" y1="${node.y}" x2="${end.x}" y2="${end.y}" pointer-events="none"/>` : ''}<g class="map-node map-label-group" data-company="${esc(c.id)}" aria-hidden="true"><rect class="label-bg" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="4"/><text class="map-label" x="${box.x + (label.full ? 3 : compact ? 4 : 2)}" y="${box.y + (label.full && !label.inline ? 15 : box.h / 2 + 4)}">${esc(label.name)}</text>${label.full ? `<text class="value-label" x="${box.x + (label.inline ? label.valueDx : 3)}" y="${box.y + (label.inline ? box.h / 2 + 4 : 30)}">${esc(label.value)}</text>` : ''}</g>`;
  }
  plot.setAttribute('aria-label', `Companies by ${AXIS_NAMES[xKey].toLowerCase()} and ${AXIS_NAMES[yKey].toLowerCase()}. Use Tab to focus a company and Enter to open it.`);
  plot.insertAdjacentHTML('beforeend', tickText + yAxisText + quadrants + `<g class="hit-layer">${hits}</g>` + markup + labelNodes + `<g class="mark-tops" aria-hidden="true">${tops}</g>`);
  lastLegend = { max, maxRadius, compact, hiddenLabels: hidden, nameOnly, scale };
  renderLegend(lastLegend);
  arrange?.rendered({
    axis: yKey, size: state.size, W, H, m, nodes, labels, pinned, broken, fixed, filtered,
    tools: { pinFor, pinBox, labelSize, labelForm, pinProblems, pinWarnings, leaderEnd, leaderShown, OFF_MAP },
    rerender: () => { mapSignature = ''; renderMap(currentRows); },
    // The pins that break a rule in a view, with that view's own pins: either vertical axis, either bubble size.
    check: (axis, size) => {
      const frame = layoutFrame(DESIGN_WIDTH), all = layoutNodes(DATA, axis, size, frame), text = textMeasure();
      const fixedThere = viewQuadrants(SITE.quadrants?.[axis], frame, text.measure).map(q => q.box);
      const result = pinnedLabels({ nodes: all, pins: arrange.pins(axis, size), W: frame.W, H: frame.H, m: frame.m, measure: text.measure, fixed: fixedThere }).broken;
      text.done();
      return result;
    },
  });
}

// Reference circles on the map's own scale, one per tenfold step.
function renderLegend({ max, maxRadius, compact, hiddenLabels = 0, nameOnly = 0, scale = 1 }) {
  const legend = $('#sizeLegend'), note = $('#chartNote');
  const labelNote = compact ? 'On small screens labels show names only' + (hiddenLabels ? ` and ${hiddenLabels} ${hiddenLabels === 1 ? 'is' : 'are'} hidden to avoid overlap` : '') + '; tap any mark for its figures. '
    : hiddenLabels ? `${hiddenLabels} ${hiddenLabels === 1 ? 'label is' : 'labels are'} hidden to avoid overlap; hover or focus a mark for its figures. `
    : nameOnly ? 'Where a figure would not fit beside its mark, the label shows the name only; hover or focus a mark for its figures. ' : '';
  note.innerHTML = labelNote + (state.size === 'valuation'
    ? (DATA.some(isDealPrice) ? 'Estimates, rumored figures and announced acquisition prices' : 'Estimates and rumored figures') + ' say so in their tooltips and profiles. Platform values are excluded. <a href="#methodology">Scoring &amp; data notes ↗</a>'
    : 'Total funding is cumulative capital recorded in the dataset, not a company valuation. Platform parent funding is excluded. <a href="#methodology">Data notes ↗</a>');
  const refs = legendReferences(max);
  const radii = refs.map(value => bubbleRadius({ [state.size]: value }, state.size, max, maxRadius) * scale);
  const R = Math.max(...radii);
  let x = 1, items = '';
  refs.forEach((value, index) => {
    const r = radii[index], text = money(value), w = Math.max(2 * r, text.length * 6.4);
    items += `<circle cx="${x + w / 2}" cy="${2 * R + 1 - r}" r="${r}"/><text x="${x + w / 2}" y="${2 * R + 15}" text-anchor="middle">${text}</text>`;
    x += w + 12;
  });
  const width = x - 11, height = 2 * R + 19;
  legend.innerHTML = `<span class="legend-title">Bubble size: ${esc(SIZE_NAMES[state.size].toLowerCase())}<small>${legendCaption(refs)}</small></span><svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Bubble size reference: ${refs.map(money).join(', ')}">${items}</svg>`;
}

/* ---------- list ----------------------------------------------------------- */

function renderList(rows) {
  for (const th of document.querySelectorAll('#tableHead th[data-col]')) {
    const col = columns().find(item => item.key === th.dataset.col);
    const turned = { ascending: 'descending', descending: 'ascending' };
    th.setAttribute('aria-sort', col.sort === state.sort ? (state.reverse ? turned[col.dir] : col.dir) : 'none');
  }
  const scoreCell = (c, axis) => `<td class="num"><span class="metric-score">${esc(c[axis])}<span class="mini-track" aria-hidden="true"><i style="width:${Number(c[axis]) || 0}%"></i></span></span></td>`;
  const roundCell = c => `${esc(c.lastSeries || 'Unknown')}<span class="cell-secondary">${c.lastDate ? date(c.lastDate) : 'Date unknown'}</span>`;
  // The category is written out beside its dot, not left to the colour alone.
  const focusCell = c => `<span class="focus-tag" style="--category:${esc(color(c))}"><i class="category-dot" aria-hidden="true"></i><span class="focus-name">${esc(CATEGORIES[c.cat].name)}</span><span class="own-tag">${OWNERSHIP_TAG[c.cls]}</span></span>`;
  const moneyCells = c => c.cls === 'platform'
    ? `<td colspan="3">${muted('Platform')}</td>`
    : `<td>${valuationMarkup(c)}</td><td>${raisedMarkup(c)}</td><td>${roundCell(c)}</td>`;
  $('#tableRows').innerHTML = rows.map(c => `<tr class="${c.cls === 'platform' ? 'is-platform' : ''}"><td><button class="company-button" data-company="${esc(c.id)}">${avatar(c)}<span>${esc(c.name)}${c.company && c.company !== c.name ? `<span class="cell-secondary">${esc(c.company)}</span>` : ''}</span></button></td><td>${focusCell(c)}</td>${AXES.all.map(axis => scoreCell(c, axis)).join('')}${moneyCells(c)}</tr>`).join('');
  // Cards show the horizontal axis and whichever vertical axis the map uses.
  const cardAxes = [AXES.x, state.axis].filter((axis, index, all) => axis && all.indexOf(axis) === index);
  $('#mobileRows').innerHTML = rows.map(c => `<button class="company-card" data-company="${esc(c.id)}"><div class="card-top">${avatar(c)}<div><h3>${esc(c.name)}</h3><p>${esc(CATEGORIES[c.cat].name)} · ${OWNERSHIP[c.cls]}</p></div><span aria-hidden="true">↗</span></div><dl class="card-metrics">${cardAxes.map(axis => `<div><dt>${esc(AXIS_NAMES[axis])}</dt><dd><span class="card-score">${esc(c[axis])}</span><span class="mini-track" aria-hidden="true"><i style="width:${Number(c[axis]) || 0}%"></i></span></dd></div>`).join('')}<div><dt>Valuation</dt><dd>${c.cls === 'platform' ? '<span class="cell-muted">Platform</span>' : `<span class="card-value">${figure(c, 'valuation')}</span>`}${c.cls !== 'platform' && c.valuation != null && isCaveat(valueConfidence(c)) ? confidenceChip(c) : ''}${isDealPrice(c) ? '<span class="card-note">Acquisition price</span>' : ''}</dd></div></dl></button>`).join('');
}

// Six articles show; the button under them adds every other article from the
// four weeks to the map's snapshot date. The choice holds while filters change.
let researchExpanded = false;
function renderResearch(rows) {
  const { top, more, expanded } = researchFeed(rows, { asOf: SITE.asOf });
  const articles = researchExpanded ? expanded : top;
  const byId = new Map(DATA.map(c => [c.id, c]));
  const toggle = $('#researchMore');
  toggle.hidden = !more.length;
  toggle.setAttribute('aria-expanded', String(researchExpanded));
  toggle.textContent = researchExpanded ? 'Show fewer' : 'More recent news';
  $('#researchItems').innerHTML = articles.map(article => {
    const lead = byId.get(article.companies[0]?.id);
    const names = article.companies.map(labelFor);
    const shown = names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
    const who = names.length > 2 ? `<span aria-hidden="true" title="${esc(names.join(', '))}">${esc(shown)}</span><span class="visually-hidden">${esc(names.join(', '))}</span>` : esc(shown);
    return externalLink(article.u, `<div class="article-companies" style="--category:${esc(lead ? color(lead) : CATEGORIES.all.color)}"><span><i class="category-dot" aria-hidden="true"></i>${who}</span><span aria-hidden="true">↗</span></div><h3>${esc(article.t)}</h3><div class="article-meta"><span>${esc(article.p)}</span><time datetime="${esc(article.d)}">${date(article.d)}</time></div>`, 'research-card');
  }).join('') || '<p class="research-empty">No linked news matches the current filters.</p>';
}

/* ---------- profile drawer ------------------------------------------------ */

// Previous / next walk the companies in the order the reader is looking at.
const profileRows = () => currentRows.some(c => c.id === state.selected) ? currentRows : DATA;
function triggerFor(id) {
  const selector = `[data-company="${CSS.escape(id)}"]`;
  if (currentView() === 'map') return plot.querySelector(`[role="button"]${selector}`);
  return [...document.querySelectorAll(`#listView ${selector}`)].find(el => el.offsetParent !== null) || null;
}
function stepProfile(delta) {
  const rows = profileRows(), index = rows.findIndex(c => c.id === state.selected);
  if (index < 0 || rows.length < 2) return;
  openProfile(rows[(index + delta + rows.length) % rows.length].id, null, { push: false });
}
function openProfile(id, trigger, { push = true } = {}) {
  const company = DATA.find(c => c.id === id);
  if (!company) return;
  const wasOpen = dialog.open;
  state.selected = id;
  selectedTrigger = triggerFor(id) || trigger || selectedTrigger;
  hideTooltip();
  $('#companyContent').innerHTML = renderProfile(company);
  const rows = profileRows(), index = rows.findIndex(c => c.id === id);
  $('#dialogPosition').textContent = index >= 0 ? `${index + 1} of ${rows.length}` : '';
  $('#prevCompany').disabled = $('#nextCompany').disabled = rows.length < 2;
  if (!wasOpen) dialog.showModal();
  dialog.scrollTop = 0;
  if (!wasOpen) $('#closeDialog').focus({ preventScroll: true });
  if (push && !wasOpen) profilePushed = syncUrl(true); else syncUrl();
}

// ?card lays the map out alone at 1200×627 for its link-preview image
// (scripts/previews.mjs); visitors never see it.
if (new URLSearchParams(location.search).has('card')) document.documentElement.classList.add('card');
initialize();
