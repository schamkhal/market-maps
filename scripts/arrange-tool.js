// Arranging labels by hand: the local tool behind npm run admin. Never deployed.
//
// The admin server adds it to a real map page, built from the working copy,
// after setting window.ARRANGE = { file, id, name, token, tokenHeader, revision, axes: [{ key, label }], pins }.
// It runs before the page's own script, which asks it for the pins of each
// view (window.mapArrange.pins) and reports every layout back (rendered).
// Each view keeps its own positions: a vertical axis at one bubble size
// (market.labelPins[axis][size][id]). Positions are kept relative to each
// label's own mark (templates/label-layout.mjs, Labels placed by hand); Save
// writes them to the map's market.labelPins. A position that breaks a rule in
// its view is shown in red, and saved anyway, marked `keep` so the site draws
// it as placed; only one that would run off the map, where the page cuts it
// off, is refused. Saving touches only the views changed since the last save.
(() => {
  'use strict';
  const CONFIG = window.ARRANGE;
  const SIZES = [['valuation', 'post-money valuation'], ['raised', 'total funding']];
  const FORMS = [['stacked', 'Figure below'], ['inline', 'Figure beside'], ['name', 'Name only']];
  const clone = value => JSON.parse(JSON.stringify(value ?? {}));
  // Pins as saved: empty views left out, companies in order.
  const normal = pins => {
    const out = {};
    for (const axis of Object.keys(pins).sort()) for (const size of Object.keys(pins[axis] ?? {}).sort()) {
      const here = pins[axis][size] ?? {}, ids = Object.keys(here).filter(id => here[id]).sort();
      if (ids.length) (out[axis] ??= {})[size] = Object.fromEntries(ids.map(id => [id, here[id]]));
    }
    return out;
  };
  const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

  let draft = clone(CONFIG.pins);
  let savedJSON = JSON.stringify(normal(draft));
  const history = [];
  let view = null, selected = null, drag = null, nudge = null, message = null, live = null, panel = null;
  const dirty = () => JSON.stringify(normal(draft)) !== savedJSON;

  window.mapArrange = {
    pins: (axis, size) => draft[axis]?.[size] ?? null,
    rendered: info => { view = info; live = null; checked = null; setup(); decorate(); },
  };

  const plot = () => document.getElementById('plot');
  const nodeOf = id => view.nodes.find(node => node.id === id);
  const nameOf = id => view.nodes.find(node => node.id === id)?.name ?? id;
  const formOf = label => label.full ? (label.inline ? 'inline' : 'stacked') : 'name';
  const shift = (box, dx, dy) => ({ ...box, x: box.x + dx, y: box.y + dy });
  // The positions of the view on screen: its vertical axis at its bubble size.
  const viewPins = () => ((draft[view.axis] ??= {})[view.size] ??= {});
  const groupOf = id => plot().querySelector(`.map-label-group[data-company="${CSS.escape(id)}"]`);
  const svgPoint = event => new DOMPoint(event.clientX, event.clientY).matrixTransform(plot().getScreenCTM().inverse());

  // Every change is undoable, and redraws the map: labels placed
  // automatically arrange themselves around the pins again.
  function change(mutate) {
    history.push(clone(draft));
    if (history.length > 200) history.shift();
    mutate();
    message = null;
    view?.rerender();
  }
  const pinAt = (id, box, form) => view.tools.pinFor(nodeOf(id), box, form);

  // What a label moved by (dx, dy) would break, judged by its text; what a
  // reader might misread; and the labels placed automatically it would push aside.
  function assess(id, label, dx = 0, dy = 0) {
    const { tools, nodes, W, H, m, fixed } = view, box = shift(label.box, dx, dy);
    const pins = new Map([...view.pinned].filter(([other]) => other !== id));
    pins.set(id, { box, ink: label.ink.map(line => shift(line, dx, dy)) });
    const problems = tools.pinProblems({ nodes, pins, W, H, m, fixed }).get(id) ?? [];
    const drawn = new Map([...view.labels].filter(([other, shown]) => shown && other !== id).map(([other, shown]) => [other, shown.box]));
    drawn.set(id, box);
    const warnings = tools.pinWarnings({ nodes, labels: drawn, ids: [id] }).get(id) ?? [];
    const moves = [...view.labels].filter(([other, shown]) => shown && other !== id && !view.pinned.has(other) && overlap(box, shown.box) > 12).map(([other]) => nameOf(other));
    return { problems, warnings, moves };
  }

  // The leader of a label being moved, drawn as the page draws it: once the
  // label sits clearly away from its mark.
  function showLeader(id, box) {
    const node = nodeOf(id), svg = plot();
    let line = svg.querySelector(`line.leader-line[data-company="${CSS.escape(id)}"]`);
    if (!line) {
      line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', 'leader-line');
      line.setAttribute('data-company', id);
      line.setAttribute('pointer-events', 'none');
      svg.insertBefore(line, groupOf(id));
    }
    const shown = view.tools.leaderShown(node, box, false), end = view.tools.leaderEnd(node, box);
    line.style.display = shown ? '' : 'none';
    line.setAttribute('x1', node.x); line.setAttribute('y1', node.y); line.setAttribute('x2', end.x); line.setAttribute('y2', end.y);
  }

  function moving(id, label, group, dx, dy) {
    const box = shift(label.box, dx, dy);
    group?.setAttribute('transform', `translate(${dx} ${dy})`);
    showLeader(id, box);
    live = { id, ...assess(id, label, dx, dy) };
    group?.classList.toggle('arr-bad', live.problems.length > 0);
    renderPanel();
    return box;
  }

  function onDown(event) {
    // A filtered map shows every label placed automatically, as readers see it; nothing to drag.
    if (!view || view.filtered || event.button !== 0) return;
    const group = event.target.closest('.map-label-group');
    if (!group) return;
    const id = group.dataset.company, label = view.labels.get(id);
    if (!label) return;
    event.preventDefault();
    event.stopPropagation();
    plot().setPointerCapture(event.pointerId);
    drag = { id, group, label, start: svgPoint(event), moved: false, box: label.box };
    if (selected !== id) { selected = id; decorate(); }
  }
  function onMove(event) {
    if (!drag) return;
    const point = svgPoint(event), dx = Math.round(point.x - drag.start.x), dy = Math.round(point.y - drag.start.y);
    if (!drag.moved && Math.hypot(dx, dy) < 2) return;
    drag.moved = true;
    document.body.classList.add('arr-dragging');
    drag.box = moving(drag.id, drag.label, drag.group, dx, dy);
  }
  function onUp() {
    if (!drag) return;
    const { id, moved, box, label } = drag;
    drag = null;
    document.body.classList.remove('arr-dragging');
    if (moved) change(() => { viewPins()[id] = pinAt(id, box, formOf(label)); });
  }
  // Arrow keys nudge the selected label, 1px (Shift: 5px); the map redraws
  // once the keys rest. Delete releases it; Escape lets it go.
  function onKey(event) {
    if (!view || !selected || event.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (event.key === 'Escape') { selected = null; live = null; decorate(); return; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && draft[view.axis]?.[view.size]?.[selected]) { event.preventDefault(); release(selected); return; }
    if ((event.metaKey || event.ctrlKey) && event.key === 'z') { event.preventDefault(); undo(); return; }
    const step = event.shiftKey ? 5 : 1;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    const label = view.labels.get(selected);
    if (!delta || !label) return;
    event.preventDefault();
    if (!nudge || nudge.id !== selected) nudge = { id: selected, label, dx: 0, dy: 0 };
    nudge.dx += delta[0]; nudge.dy += delta[1];
    nudge.box = moving(selected, label, groupOf(selected), nudge.dx, nudge.dy);
    clearTimeout(nudge.timer);
    nudge.timer = setTimeout(() => {
      const { id, box, label: was } = nudge;
      nudge = null;
      change(() => { viewPins()[id] = pinAt(id, box, formOf(was)); });
    }, 400);
  }

  function setForm(form) {
    const id = selected, label = view.labels.get(id), pins = viewPins();
    change(() => { pins[id] = pins[id] ? { ...pins[id], form } : label ? pinAt(id, label.box, form) : { form, x: 'right 2', y: 'middle 0' }; });
  }
  function release(id) { change(() => { delete viewPins()[id]; }); }
  function undo() { if (!history.length) return; draft = history.pop(); message = null; view.rerender(); }
  const actions = {
    form: button => setForm(button.dataset.form),
    release: () => release(selected),
    deselect: () => { selected = null; live = null; decorate(); },
    undo,
    // Every label as it is drawn now becomes a pin, so nothing moves but what is dragged.
    placeAll: () => change(() => {
      const pins = viewPins();
      for (const [id, label] of view.labels) if (label && !pins[id]) pins[id] = pinAt(id, label.box, formOf(label));
    }),
    releaseAll: () => { if (confirm(`Release every label placed by hand in this view (${axisName(view.axis)}, bubbles by ${sizeName(view.size)})? The other views keep theirs. (Nothing is saved until you press Save.)`)) change(() => { if (draft[view.axis]) delete draft[view.axis][view.size]; }); },
    revert: () => change(() => { draft = JSON.parse(savedJSON); }),
    // A label left off the map, given a place to start from.
    place: button => { selected = button.dataset.id; change(() => { viewPins()[button.dataset.id] = { form: 'name', x: 'right 2', y: 'middle 0' }; }); },
    select: button => { selected = button.dataset.id; live = null; decorate(); groupOf(selected)?.scrollIntoView?.({ block: 'nearest' }); },
    save,
  };
  const axisName = key => CONFIG.axes.find(axis => axis.key === key)?.label ?? key;
  const sizeName = key => SIZES.find(([size]) => size === key)?.[1] ?? key;

  // Every view the pins must hold in: each vertical axis, at each bubble size.
  // Checked once per layout.
  let checked = null;
  const views = () => checked ??= CONFIG.axes.flatMap(({ key }) => SIZES.map(([size, sizeName]) => ({ key, size, sizeName, broken: view.check(key, size) })));

  // The views whose positions differ from the last save. Saving touches only
  // these, so saving one view never changes how another is drawn.
  const viewJSON = (pins, axis, size) => JSON.stringify(normal({ [axis]: { [size]: pins?.[axis]?.[size] ?? {} } }));
  const changed = (axis, size) => viewJSON(draft, axis, size) !== viewJSON(JSON.parse(savedJSON), axis, size);

  async function save() {
    const bad = views().filter(item => item.broken.size && changed(item.key, item.size));
    const describe = item => [...item.broken].map(([id, problems]) => `${nameOf(id)} — ${axisName(item.key)}, bubbles by ${item.sizeName}: ${problems.join('; ')}`);
    // Text past the map's frame would be cut off on the page: that alone stops a save.
    const offMap = bad.map(item => ({ ...item, broken: new Map([...item.broken].filter(([, problems]) => problems.includes(view.tools.OFF_MAP))) })).filter(item => item.broken.size);
    if (offMap.length) {
      message = { kind: 'err', text: 'Not saved. These would run off the map, where the page cuts them off:', list: offMap.flatMap(describe) };
      return renderPanel();
    }
    // Every other broken position is kept where it was put; one that now holds loses the mark.
    const breaking = new Set(bad.flatMap(item => [...item.broken.keys()].map(id => `${item.key}|${item.size}|${id}`)));
    for (const [axis, bySize] of Object.entries(draft)) for (const [size, pins] of Object.entries(bySize ?? {})) {
      if (!changed(axis, size)) continue;
      for (const [id, pin] of Object.entries(pins ?? {})) {
        if (!pin) continue;
        if (breaking.has(`${axis}|${size}|${id}`)) pins[id] = { ...pin, keep: true };
        else if (pin.keep) { const { keep, ...rest } = pin; pins[id] = rest; }
      }
    }
    const keptList = bad.flatMap(describe);
    try {
      // The admin token and the file's revision: the server refuses a save
      // from anywhere else, or from a page older than the file on disk.
      const response = await fetch('/api/pins', { method: 'POST', headers: { 'content-type': 'application/json', [CONFIG.tokenHeader]: CONFIG.token }, body: JSON.stringify({ file: CONFIG.file, pins: normal(draft), revision: CONFIG.revision }) });
      const result = await response.json();
      if (!result.ok) message = { kind: 'err', text: result.error, list: result.problems };
      else {
        CONFIG.revision = result.revision;
        savedJSON = JSON.stringify(normal(draft));
        message = { kind: keptList.length ? 'warn' : 'ok', text: `Saved ${result.count} position${result.count === 1 ? '' : 's'} to data/markets/${CONFIG.file}. Nothing is published: review with git diff.`
          + (keptList.length ? ' These break a check and are kept where you put them:' : ''),
          list: keptList.length ? keptList : result.warnings?.length ? ['npm run validate, which estimates text widths, would flag:', ...result.warnings] : null };
      }
    } catch (error) { message = { kind: 'err', text: `Not saved: ${error.message}` }; }
    renderPanel();
  }

  function decorate() {
    if (!view) return;
    const svg = plot();
    for (const group of svg.querySelectorAll('.map-label-group')) {
      const id = group.dataset.company;
      group.classList.toggle('arr-pinned', view.pinned.has(id));
      group.classList.toggle('arr-bad', view.broken.has(id));
      group.classList.toggle('arr-selected', id === selected);
    }
    for (const mark of svg.querySelectorAll('.map-node:not(.map-label-group)')) mark.classList.toggle('arr-selected-mark', mark.dataset.company === selected);
    renderPanel();
  }

  function renderPanel() {
    if (!panel || !view) return;
    const pins = draft[view.axis]?.[view.size] ?? {};
    const shown = [...view.labels].filter(([, label]) => label);
    const hidden = view.nodes.filter(node => !view.labels.get(node.id));
    const byHand = shown.filter(([id]) => view.pinned.has(id)).length;
    const list = items => items?.length ? `<ul>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : '';

    let pick = '<p class="arr-muted">Click or drag a name to select it.</p>';
    if (selected && nodeOf(selected)) {
      const label = view.labels.get(selected), pin = pins[selected], form = pin?.form ?? (label ? formOf(label) : null);
      const node = nodeOf(selected), noFigure = !node.value;
      // While it moves, what it would break where it is now; at rest, what the page found.
      const state = live?.id === selected ? live
        : { problems: view.broken.get(selected) ?? [], warnings: label ? assess(selected, label).warnings : [], moves: [] };
      pick = `<p><b>${esc(node.name)}</b> <span class="arr-muted">${pin ? `placed by hand · ${esc(pin.x)}, ${esc(pin.y)}` : label ? 'placed automatically' : 'not shown'}</span></p>
        <p class="arr-forms">${FORMS.map(([key, text]) => `<button data-action="form" data-form="${key}" class="${form === key ? 'on' : ''}" ${noFigure && key !== 'name' ? 'disabled title="No figure to show at this bubble size"' : ''}>${text}</button>`).join('')}
        ${pin ? '<button data-action="release" title="Let the placer choose (Delete)">Release</button>' : ''}<button data-action="deselect" title="Escape">Done</button></p>
        ${state.problems.length ? `<div class="arr-err">Breaks a rule:${list(state.problems)}</div>` : label || pin ? '<p class="arr-good">Holds here.</p>' : ''}
        ${state.warnings?.length ? `<div class="arr-warn">A reader may misread it:${list(state.warnings)}</div>` : ''}
        ${state.moves?.length ? `<p class="arr-muted">Moves aside: ${esc(state.moves.join(', '))}</p>` : ''}`;
    }

    const checks = views().map(item => `<li class="${item.broken.size ? 'bad' : ''}">${esc(axisName(item.key))} · ${esc(item.sizeName)}: ${item.broken.size
      ? [...item.broken].map(([id, problems]) => `<button class="arr-link" data-action="select" data-id="${esc(id)}">${esc(nameOf(id))}</button> ${esc(problems.join('; '))}`).join(' · ')
      : 'every position holds'}</li>`).join('');

    panel.innerHTML = `<div class="arr-head">
        <b>Arranging labels</b><span>${esc(CONFIG.name)} · ${esc(axisName(view.axis))} · bubbles by ${esc(sizeName(view.size))}</span>
        ${dirty() ? '<span class="arr-dirty">Unsaved changes</span>' : '<span class="arr-muted">Saved</span>'}
        <span class="arr-actions">
          <button data-action="undo" ${history.length ? '' : 'disabled'} title="⌘Z">Undo</button>
          <button data-action="placeAll" title="Every label as drawn now stays where it is">Place all as shown</button>
          <button data-action="releaseAll" ${Object.keys(pins).length ? '' : 'disabled'} title="Only this view: this vertical axis at this bubble size">Release all in this view</button>
          <button data-action="revert" ${dirty() ? '' : 'disabled'}>Revert to saved</button>
          <button data-action="save" class="primary" ${dirty() ? '' : 'disabled'}>Save</button>
        </span></div>
      ${message ? `<div class="arr-msg ${message.kind}">${esc(message.text)}${list(message.list)}</div>` : ''}
      ${view.filtered ? '<div class="arr-msg err">A filter or search is on, so the map shows what readers see then: every label placed automatically. Show every company to arrange.</div>' : ''}
      <div class="arr-body">
        <section>${pick}</section>
        <section><p><b>${byHand}</b> placed by hand · <b>${shown.length - byHand}</b> automatic · <b>${hidden.length}</b> not shown</p>
          ${hidden.length ? `<p>Not shown: ${hidden.map(node => `<button class="arr-link" data-action="place" data-id="${esc(node.id)}">${esc(node.name)}</button>`).join(', ')} <span class="arr-muted">(click to place one)</span></p>` : ''}
          <p class="arr-muted">Every view, checked with the fonts on this page:</p><ul class="arr-checks">${checks}</ul></section>
        <section class="arr-muted"><p>Drag a name where it should sit: it stays there and the other names arrange around it. Arrow keys nudge the selected name 1px (Shift: 5px); Delete releases it.</p>
          <p>A leader line appears once a name sits more than 17px from its mark. Red: the position breaks a check. You can still save it, and the site then draws it where you put it; only a name running off the map is refused.</p>
          <p>Each view keeps its own positions: each vertical axis at each bubble size. Moving a name here never moves it in another view; switch the map's vertical axis or bubble size to arrange the others. Save stores every view you changed.</p></section>
      </div>`;
  }

  let ready = false;
  function setup() {
    if (ready) return;
    ready = true;
    const style = document.createElement('style');
    style.textContent = `
      body{padding-bottom:44vh}
      #arrangePanel{position:fixed;left:0;right:0;bottom:0;z-index:60;max-height:40vh;overflow:auto;background:#fff;color:#131826;border-top:2px solid #2748CC;box-shadow:0 -6px 24px rgba(0,0,0,.12);font:13px/1.5 system-ui,-apple-system,sans-serif;padding:10px 18px 12px}
      #arrangePanel .arr-head{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}
      #arrangePanel .arr-actions{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
      #arrangePanel button{font:inherit;font-size:12px;padding:3px 9px;border:1px solid #C9CEDC;border-radius:6px;background:#F4F5F9;color:#131826;cursor:pointer}
      #arrangePanel button:disabled{opacity:.45;cursor:default}
      #arrangePanel button.on{background:#2748CC;border-color:#2748CC;color:#fff}
      #arrangePanel button.primary{background:#2748CC;border-color:#2748CC;color:#fff;font-weight:600}
      #arrangePanel .arr-link{border:0;background:none;padding:0;color:#2748CC;text-decoration:underline;font-size:13px}
      #arrangePanel .arr-body{display:grid;grid-template-columns:1.2fr 1.2fr 1fr;gap:22px;margin-top:8px}
      #arrangePanel p{margin:0 0 6px}#arrangePanel ul{margin:2px 0 6px;padding-left:18px}
      #arrangePanel .arr-muted{color:#6B7490}
      #arrangePanel .arr-dirty{color:#A2660D;font-weight:600}
      #arrangePanel .arr-forms{display:flex;gap:6px;flex-wrap:wrap}
      #arrangePanel .arr-err,#arrangePanel .arr-checks .bad{color:#B3261E}
      #arrangePanel .arr-warn{color:#A2660D}
      #arrangePanel .arr-good{color:#1B6844}
      #arrangePanel .arr-checks{list-style:none;padding:0}
      #arrangePanel .arr-msg{margin-top:8px;padding:6px 10px;border-radius:6px;background:#F4F5F9}
      #arrangePanel .arr-msg.err{background:#FBE9E7;color:#B3261E}
      #arrangePanel .arr-msg.ok{background:#DCEFE4;color:#1B6844}
      #arrangePanel .arr-msg.warn{background:#FFF4D6;color:#7A5300}
      #plot .map-label-group{cursor:grab}
      .arr-dragging #plot .map-label-group{cursor:grabbing}
      .arr-dragging #tooltip{display:none!important}
      #plot .arr-pinned .label-bg{stroke:#2748CC;stroke-width:1;stroke-dasharray:3 2;stroke-opacity:.55}
      #plot .arr-selected .label-bg{stroke:#2748CC;stroke-width:1.5;stroke-dasharray:none;stroke-opacity:1;fill:rgba(39,72,204,.07)}
      #plot .arr-bad .label-bg{stroke:#B3261E;stroke-width:2;stroke-dasharray:none;stroke-opacity:1;fill:rgba(179,38,30,.09)}
      #plot .arr-selected-mark .point{stroke:#2748CC;stroke-width:2}`;
    document.head.appendChild(style);
    panel = document.createElement('aside');
    panel.id = 'arrangePanel';
    panel.setAttribute('aria-label', 'Arranging labels');
    document.body.appendChild(panel);
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (button && !button.disabled) actions[button.dataset.action]?.(button);
    });
    const svg = plot();
    svg.addEventListener('pointerdown', onDown, true);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    // A name is for arranging here: clicking it does not open the profile.
    svg.addEventListener('click', event => { if (event.target.closest('.map-label-group')) { event.stopPropagation(); event.preventDefault(); } }, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
  }
})();
