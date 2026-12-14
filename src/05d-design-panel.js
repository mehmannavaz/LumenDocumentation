
  /* ==================================================================
     v1.3.15 — DESIGN MODE (the panel)
     A dock on the right: Layout (every part, with an eye, a place and
     settings), Add (the library of parts), Style (theme, width, type,
     brightness) and Presets. Above it: the device preview and undo.
     ================================================================== */

  let dsPanelEl = null;
  let dsTyping = false;      // a history entry was pushed for the field being edited
  let dsDragId = '';
  let dsHlTimer = 0;

  const dsTypeIcon = (type) => (DS_ICON[type.icon] || DS_ICON.info);
  function dsPartName(d, id) {
    const item = d.items[id];
    const type = item && DS_TYPES[item.type];
    if (!type) return id;
    const s = item.s || {};
    if (item.type === 'custom.text') return s.text ? 'Text: “' + String(s.text).replace(/\s+/g, ' ').slice(0, 30) + '”' : 'Custom text';
    if (item.type === 'custom.link' || item.type === 'custom.button') return s.label || type.name;
    return type.name;
  }
  const dsAreaName = (slot) => DS_SLOTS[slot] ? `${DS_AREAS.find(a => a.id === DS_SLOTS[slot].area).name} · ${DS_SLOTS[slot].name}` : '';

  // ---- Moving, adding, removing ----
  function dsDetach(d, id) {
    for (const s of DS_SLOT_IDS) {
      const i = d.order[s].indexOf(id);
      if (i >= 0) d.order[s].splice(i, 1);
    }
  }
  function dsMovePart(id, targetId, below) {
    const d = normalizeDesign(state.design);
    const item = d.items[id];
    const target = d.items[targetId];
    if (!item || !target || id === targetId) return;
    const type = DS_TYPES[item.type];
    if (!type.slots.includes(target.slot)) {
      toast(`“${type.name}” cannot go into the ${DS_SLOTS[target.slot].area === 'float' ? 'floating corner' : DS_AREAS.find(a => a.id === DS_SLOTS[target.slot].area).name.toLowerCase()}`, '↕');
      return;
    }
    dsPushHistory();
    dsDetach(d, id);
    item.slot = target.slot;
    const list = d.order[target.slot];
    list.splice(list.indexOf(targetId) + (below ? 1 : 0), 0, id);
    state.design = normalizeDesign(d);
    dsUI.selected = id;
    save();
    applyDesign();
  }
  // Alt+↑ / Alt+↓: one place up or down, on to the neighbouring place at the edge
  function dsShiftPart(id, dir) {
    const d = normalizeDesign(state.design);
    const item = d.items[id];
    if (!item) return;
    const type = DS_TYPES[item.type];
    const slot = item.slot;
    if (!slot) return;
    const list = d.order[slot];
    const i = list.indexOf(id);
    const j = i + dir;
    dsPushHistory();
    if (j >= 0 && j < list.length) {
      list.splice(i, 1);
      list.splice(j, 0, id);
    } else {
      const area = DS_SLOTS[slot].area;
      const neighbours = DS_SLOT_IDS.filter(s => DS_SLOTS[s].area === area && type.slots.includes(s));
      const k = neighbours.indexOf(slot) + dir;
      if (k < 0 || k >= neighbours.length) { dsHistory.pop(); return; }
      dsDetach(d, id);
      item.slot = neighbours[k];
      if (dir < 0) d.order[neighbours[k]].push(id); else d.order[neighbours[k]].unshift(id);
    }
    state.design = normalizeDesign(d);
    save();
    applyDesign();
  }
  // The id a part of this type gets when it is new: a fixed one for a part
  // that exists once (its own, or the id of the built-in part of that type),
  // a counted one for a part that may exist several times
  function dsPartId(d, typeId) {
    const type = DS_TYPES[typeId];
    if (!type.multiple) { const b = DS_BUILTIN.find(b => b.type === typeId); return b ? b.id : typeId; }
    let n = 1;
    while (d.items['x' + typeId + '.' + n]) n++;
    return 'x' + typeId + '.' + n;
  }
  // Adds a part (or brings back one that exists), returns its id
  function dsAddPart(typeId) {
    const type = DS_TYPES[typeId];
    if (!type) return '';
    const d = normalizeDesign(state.design);
    const builtin = DS_BUILTIN.find(b => b.type === typeId);
    const existing = !type.multiple && Object.keys(d.items).find(k => d.items[k].type === typeId);
    const single = !type.multiple;
    const id = existing || dsPartId(d, typeId);
    const slot = builtin && single ? builtin.slot : (type.slot || '');
    // In the sidebar a new part goes above the list of pages, elsewhere at the end of its place
    const place = (x, id, slot) => { if (!slot || x.order[slot].includes(id)) return; if (slot === 'sidebar.head') x.order[slot].unshift(id); else x.order[slot].push(id); };
    if (single) {
      dsCommit((x) => {
        delete x.removed[id];
        if (!x.items[id]) { x.items[id] = { type: typeId, on: true, slot, s: {} }; place(x, id, slot); }
        x.items[id].on = true;
      }, `Added: ${type.name}`);
    } else {
      const newId = id;
      dsCommit((x) => {
        x.items[newId] = { type: typeId, on: true, slot: type.slot, s: {} };
        place(x, newId, type.slot);
      }, `Added: ${type.name}`);
      return newId;
    }
    return id;
  }
  function dsRemovePart(id) {
    const d = getDesign();
    const type = d.items[id] && DS_TYPES[d.items[id].type];
    if (!type) return;
    dsCommit((x) => {
      dsDetach(x, id);
      delete x.items[id];
      if (DS_BUILTIN.some(b => b.id === id)) x.removed[id] = 1;
    }, `Removed: ${dsPartName(d, id)}`);
    dsUI.selected = '';
  }
  function dsTogglePart(id) {
    dsCommit((x) => { if (x.items[id]) x.items[id].on = x.items[id].on === false; }, undefined);
  }
  function dsToggleArea(areaId) {
    dsCommit((x) => { x.areas[areaId] = x.areas[areaId] === false; }, undefined);
  }
  // A setting of one part. `live` is a keystroke or a slider step: the page
  // follows at once and the form is left alone (so nothing loses the focus).
  function dsSetField(id, key, value, live) {
    const d = normalizeDesign(state.design);
    const item = d.items[id];
    if (!item) return;
    if (!dsTyping) { dsPushHistory(); dsTyping = true; }
    if (key === 'slot') {
      dsDetach(d, id);
      item.slot = value;
      d.order[value].push(id);
    } else if (key === 'cover') {
      if (value) item.s.cover = true; else delete item.s.cover;
    } else item.s[key] = value;
    state.design = normalizeDesign(d);
    save();
    if (live) {
      applyDesign(false);
      const row = dsPanelEl && dsPanelEl.querySelector(`.ds-row[data-id="${CSS.escape(id)}"] .ds-row-name`);
      if (row) row.textContent = dsPartName(getDesign(), id);
    } else {
      dsTyping = false;
      // After the click that moved the focus away: redrawing now would swallow that click
      setTimeout(() => applyDesign(), 0);
    }
  }

  // ---- Presets ----
  const dsOn = (d, id, on) => { if (d.items[id]) d.items[id].on = on; };
  const dsPut = (d, typeId, slot) => {
    const type = DS_TYPES[typeId];
    // A part of this type that is already in the design is used again
    const id = Object.keys(d.items).find(k => d.items[k].type === typeId) || dsPartId(d, typeId);
    if (!d.items[id]) d.items[id] = { type: typeId, on: true, slot: slot || type.slot, s: {} };
    d.items[id].on = true;
    if (slot && d.items[id].slot !== slot) { dsDetach(d, id); d.items[id].slot = slot; }
    if (!dsListed(d, id)) d.order[d.items[id].slot].push(id);
    return id;
  };
  const dsListed = (d, id) => DS_SLOT_IDS.some(s => d.order[s].includes(id));
  const DS_PRESETS = [
    { id: 'default', name: 'Default', desc: 'Every part in its usual place', apply(d) { Object.assign(d, normalizeDesign(null)); } },
    { id: 'minimal', name: 'Minimal', desc: 'Title and text only: no status bar, no small print', apply(d) {
      d.areas.status = false; d.areas.toc = false;
      ['top.tools', 'top.nav', 'top.secondary', 'head.breadcrumb', 'meta.number', 'meta.reading', 'meta.words', 'meta.tags', 'head.actions'].forEach(id => dsOn(d, id, false));
      dsOn(d, 'bg.grid', false);
    } },
    { id: 'article', name: 'Article', desc: 'Narrow column, serif type, author and update date in the header', apply(d) {
      d.style.width = 'narrow'; d.style.font = 'serif'; d.style.header = 'card';
      d.areas.sidebar = false; d.areas.status = false; d.areas.toc = false;
      ['head.breadcrumb', 'meta.number', 'meta.reading', 'meta.words', 'meta.tags'].forEach(id => dsOn(d, id, false));
      dsPut(d, 'date.updated', 'page.head'); dsPut(d, 'meta.author', 'page.head');
    } },
    { id: 'book', name: 'Book', desc: 'Wide pages, a card header with both dates and the version', apply(d) {
      d.style.width = 'wide'; d.style.header = 'card';
      ['head.breadcrumb', 'meta.reading', 'meta.tags'].forEach(id => dsOn(d, id, false));
      dsPut(d, 'date.created', 'page.head'); dsPut(d, 'date.updated', 'page.head'); dsPut(d, 'meta.version', 'page.head');
    } },
    { id: 'landing', name: 'Landing', desc: 'No side panels: a banner header, reading mode and brightness in the corner', apply(d) {
      d.areas.sidebar = false; d.areas.toc = false; d.areas.status = false;
      d.style.header = 'banner'; d.style.width = 'wide';
      ['head.breadcrumb', 'meta.number', 'meta.reading', 'meta.words', 'meta.tags', 'top.menu'].forEach(id => dsOn(d, id, false));
      dsPut(d, 'action.brightness', 'float'); dsPut(d, 'action.reading', 'float');
    } },
    { id: 'focus', name: 'Focus', desc: 'For long reading: nothing on the sides, the theme and brightness within reach', apply(d) {
      d.areas.sidebar = false; d.areas.toc = false; d.areas.status = false; d.style.width = 'narrow';
      ['head.breadcrumb', 'meta.number', 'meta.reading', 'meta.words', 'meta.tags', 'head.actions', 'top.menu'].forEach(id => dsOn(d, id, false));
      dsPut(d, 'action.brightness', 'float'); dsPut(d, 'action.theme', 'float');
    } },
    { id: 'compact', name: 'Compact', desc: 'A slim header; the small print moves down into the status bar', apply(d) {
      d.style.header = 'plain';
      ['head.breadcrumb', 'meta.number', 'meta.reading', 'meta.words', 'meta.tags', 'head.subtitle'].forEach(id => dsOn(d, id, false));
      ['status.words', 'status.reading', 'status.progress'].forEach(id => dsOn(d, id, true));
      dsPut(d, 'meta.chars', 'status.start'); dsPut(d, 'date.updated', 'status.end');
    } },
  ];
  function dsApplyPreset(id) {
    const preset = DS_PRESETS.find(p => p.id === id);
    if (!preset) return;
    dsCommit((d) => { preset.apply(d); }, 'Preset: ' + preset.name);
  }

  // ---- Focus: kept across a re-render of the panel ----
  function dsFocusSnapshot() {
    const a = document.activeElement;
    if (!a || !dsPanelEl || !dsPanelEl.contains(a)) return null;
    const form = a.closest('[data-form]');
    if (a.dataset.dsSet && form) return { form: form.dataset.form, key: a.dataset.dsSet };
    if (a.dataset.dsCmd) return { cmd: a.dataset.dsCmd, id: a.dataset.id || '', n: [...dsPanelEl.querySelectorAll(`[data-ds-cmd="${a.dataset.dsCmd}"]`)].indexOf(a) };
    if (a.dataset.dsTab) return { tab: a.dataset.dsTab };
    if (a.id) return { id: a.id };
    return null;
  }
  function dsRestoreFocus(snap) {
    if (!snap || !dsPanelEl) return;
    let el = null;
    if (snap.form) el = dsPanelEl.querySelector(`[data-form="${CSS.escape(snap.form)}"] [data-ds-set="${CSS.escape(snap.key)}"]`);
    else if (snap.cmd && snap.id) el = dsPanelEl.querySelector(`[data-ds-cmd="${CSS.escape(snap.cmd)}"][data-id="${CSS.escape(snap.id)}"]`);
    else if (snap.cmd) el = dsPanelEl.querySelectorAll(`[data-ds-cmd="${CSS.escape(snap.cmd)}"]`)[snap.n] || null;
    else if (snap.tab) el = dsPanelEl.querySelector(`[data-ds-tab="${CSS.escape(snap.tab)}"]`);
    else if (snap.id) el = dsPanelEl.querySelector(`#${CSS.escape(snap.id)}`);
    if (el) el.focus({ preventScroll: true });
  }

  // ---- Layout tab ----
  function dsRowsForArea(d, areaId) {
    const out = [];
    for (const slot of DS_SLOT_IDS.filter(s => DS_SLOTS[s].area === areaId)) {
      const rows = d.order[slot].filter(id => d.items[id]);
      if (rows.length) out.push({ slot, name: DS_SLOTS[slot].name, rows });
    }
    const loose = Object.keys(d.items).filter(id => d.items[id] && DS_TYPES[d.items[id].type] && !DS_TYPES[d.items[id].type].slots.length && DS_TYPES[d.items[id].type].group === areaId);
    if (loose.length) out.push({ slot: '', name: '', rows: loose });
    return out;
  }
  function dsFieldHTML(def, value) {
    const v = value === undefined ? (def.def !== undefined ? def.def : '') : value;
    if (def.type === 'select') {
      return `<label class="ds-field"><span>${def.label}</span><select data-ds-set="${def.key}">${def.options.map(o => `<option value="${escapeHtml(o[0])}"${o[0] === v ? ' selected' : ''}>${escapeHtml(o[1])}</option>`).join('')}</select></label>`;
    }
    if (def.type === 'textarea') {
      return `<label class="ds-field"><span>${def.label}</span><textarea data-ds-set="${def.key}" rows="3" placeholder="${escapeHtml(def.placeholder || '')}">${escapeHtml(v)}</textarea></label>`;
    }
    if (def.type === 'range') {
      return `<label class="ds-field ds-field-range"><span>${def.label}</span><input type="range" min="${def.min}" max="${def.max}" step="${def.step}" value="${v}" data-ds-set="${def.key}"><output>${v}</output></label>`;
    }
    return `<label class="ds-field"><span>${def.label}</span><input type="text" data-ds-set="${def.key}" value="${escapeHtml(v)}" placeholder="${escapeHtml(def.placeholder || '')}"></label>`;
  }
  function dsFormHTML(d, id) {
    const item = d.items[id];
    const type = DS_TYPES[item.type];
    const s = item.s || {};
    let html = `<div class="ds-form" data-form="${escapeHtml(id)}">`;
    if (type.slots.length > 1) {
      html += `<label class="ds-field"><span>Place</span><select data-ds-set="slot">${type.slots.map(sl => `<option value="${sl}"${sl === item.slot ? ' selected' : ''}>${escapeHtml(dsAreaName(sl))}</option>`).join('')}</select></label>`;
    }
    if (type.settings) for (const def of type.settings) html += dsFieldHTML(def, s[def.key]);
    if (type.cover === false) html += `<label class="ds-check"><input type="checkbox" data-ds-set="cover"${s.cover ? ' checked' : ''}><span>Show on the cover page too</span></label>`;
    html += `<button type="button" class="ds-remove" data-ds-cmd="remove" data-id="${escapeHtml(id)}">${DS_ICON.trash} Remove this part</button></div>`;
    return html;
  }
  function dsRowHTML(d, id, draggable) {
    const item = d.items[id];
    const type = DS_TYPES[item.type];
    const on = dsIsOn(d, item, type);
    const sel = dsUI.selected === id;
    const name = dsPartName(d, id);
    const hasForm = (type.settings && type.settings.length > 0) || type.slots.length > 1 || type.cover === false;
    return `<div class="ds-row${on ? '' : ' is-off'}${sel ? ' is-selected' : ''}${dsUI.hover === id ? ' is-hover' : ''}" data-id="${escapeHtml(id)}"${draggable ? ' draggable="true"' : ''}>
      <span class="ds-grip" aria-hidden="true">${draggable ? DS_ICON.grip : ''}</span>
      <button type="button" class="ds-eye" data-ds-cmd="toggle" data-id="${escapeHtml(id)}" aria-pressed="${on}" aria-label="${on ? 'Hide' : 'Show'} ${escapeHtml(name)}" title="${on ? 'Hide' : 'Show'}">${on ? DS_ICON.eye : DS_ICON.eyeOff}</button>
      <button type="button" class="ds-row-main" data-ds-cmd="select" data-id="${escapeHtml(id)}" aria-expanded="${sel && hasForm}"><span class="ds-row-icon">${dsTypeIcon(type)}</span><span class="ds-row-name">${escapeHtml(name)}</span>${on ? '' : '<span class="ds-row-tag">hidden</span>'}</button>
      ${hasForm ? `<span class="ds-row-gear" aria-hidden="true">${DS_ICON.gear}</span>` : ''}
      <button type="button" class="ds-row-x" data-ds-cmd="remove" data-id="${escapeHtml(id)}" title="Remove this part" aria-label="Remove ${escapeHtml(name)}">${DS_ICON.trash}</button>
    </div>${sel && hasForm ? dsFormHTML(d, id) : ''}`;
  }
  function dsLayoutHTML(d) {
    return DS_AREAS.map(area => {
      const on = d.areas[area.id] !== false;
      const groups = dsRowsForArea(d, area.id);
      const n = groups.reduce((sum, g) => sum + g.rows.length, 0);
      return `<section class="ds-area${on ? '' : ' is-off'}" data-area="${area.id}">
        <div class="ds-area-head">
          <button type="button" class="ds-eye" data-ds-cmd="area" data-id="${area.id}" aria-pressed="${on}" aria-label="${on ? 'Hide' : 'Show'} the ${area.name.toLowerCase()}" title="${on ? 'Hide' : 'Show'} the whole ${area.name.toLowerCase()}">${on ? DS_ICON.eye : DS_ICON.eyeOff}</button>
          <span class="ds-area-name">${area.name}</span>
          <span class="ds-area-n">${n ? n + (n === 1 ? ' part' : ' parts') : 'whole area'}</span>
        </div>
        ${groups.map(g => `<div class="ds-rows"${g.slot ? ` data-slot="${g.slot}"` : ''}>${groups.length > 1 ? `<div class="ds-slot-name">${g.name}</div>` : ''}${g.rows.map(id => dsRowHTML(d, id, !!g.slot)).join('')}</div>`).join('')}
      </section>`;
    }).join('');
  }

  // ---- Add tab ----
  const DS_ADD_AREAS = ['topbar', 'sidebar', 'pagehead', 'pagefoot', 'status', 'float'];
  function dsAddHTML(d) {
    const q = dsUI.query.trim().toLowerCase();
    let html = `<label class="ds-search">${DS_ICON.search}<input type="search" id="dsAddSearch" placeholder="Search parts…" aria-label="Search parts" value="${escapeHtml(dsUI.query)}"></label><div id="dsAddList">`;
    for (const area of DS_ADD_AREAS) {
      // Every part is listed once, under the area it goes to by default
      const home = (t) => (DS_SLOTS[t.slot] ? DS_SLOTS[t.slot].area : '') || (DS_SLOTS[t.slots[0]] ? DS_SLOTS[t.slots[0]].area : '');
      const types = Object.keys(DS_TYPES).map(k => DS_TYPES[k]).filter(t => home(t) === area);
      const list = q ? types.filter(t => (t.name + ' ' + (t.desc || '')).toLowerCase().includes(q)) : types;
      if (!list.length) continue;
      html += `<div class="ds-add-group"><div class="ds-add-title">${DS_AREAS.find(a => a.id === area).name}${q ? '' : ''}</div><div class="ds-add-grid">`;
      for (const t of list) {
        const typeId = Object.keys(DS_TYPES).find(k => DS_TYPES[k] === t);
        const existing = !t.multiple && Object.keys(d.items).find(k => d.items[k].type === typeId);
        const stateTxt = existing ? (dsIsOn(d, d.items[existing], t) ? 'Added' : 'Hidden') : '';
        html += `<button type="button" class="ds-add${existing ? ' is-added' : ''}${existing && !dsIsOn(d, d.items[existing], t) ? ' is-hidden' : ''}" data-add="${escapeHtml(typeId)}" data-name="${escapeHtml(t.name)}">
          <span class="ds-add-icon">${dsTypeIcon(t)}</span>
          <span class="ds-add-name">${escapeHtml(t.name)}</span>
          <span class="ds-add-state">${existing ? escapeHtml(stateTxt) : DS_ICON.plus}</span>
        </button>`;
      }
      html += '</div></div>';
    }
    if (q && html.indexOf('ds-add-group') < 0) html += `<div class="ds-empty">No part matches “${escapeHtml(dsUI.query.trim())}”.</div>`;
    return html + '</div>';
  }

  // ---- Style tab ----
  const DS_SWATCHES = {
    midnight: 'linear-gradient(135deg, #0e0e12, #18181d)',
    glass: 'linear-gradient(135deg, #0f0c29, #302b63)',
    daylight: 'linear-gradient(135deg, #fafaf7, #ffffff)',
    sepia: 'linear-gradient(135deg, #f4ecd8, #fbf3df)',
    terminal: 'linear-gradient(0, #000, #0a1a0a)',
  };
  const DS_ACCENTS = ['#d4af7f', '#60a5fa', '#a78bfa', '#34d399', '#fb7185', '#fb923c', '#2dd4bf', '#f472b6'];
  function dsStyleHTML() {
    const st = getDesign().style;
    const accent = (state.settings.accent || '').toLowerCase();
    const seg = (key, options) => `<div class="ds-seg" role="group" aria-label="${key}">${options.map(o => `<button type="button" data-ds-style="${key}" data-val="${o[0]}" aria-pressed="${st[key] === o[0]}">${o[1]}</button>`).join('')}</div>`;
    return `
      <div class="ds-field">
        <span class="ds-field-title">Theme</span>
        <div class="ds-themes">${THEMES.map(t => `<button type="button" class="ds-theme${state.settings.theme === t ? ' is-on' : ''}" data-ds-theme="${t}" aria-pressed="${state.settings.theme === t}"><span class="ds-swatch" style="background:${DS_SWATCHES[t]}"></span><span>${themeLabel(t)}</span></button>`).join('')}</div>
      </div>
      <div class="ds-field">
        <span class="ds-field-title">Accent colour</span>
        <div class="ds-accents">
          <button type="button" class="ds-swatch-btn is-auto${accent ? '' : ' is-on'}" data-ds-accent="" title="Theme default" aria-label="Theme default accent"></button>
          ${DS_ACCENTS.map(c => `<button type="button" class="ds-swatch-btn${accent === c ? ' is-on' : ''}" data-ds-accent="${c}" style="--sw:${c}" title="${c}" aria-label="Accent ${c}"></button>`).join('')}
          <label class="ds-swatch-btn ds-swatch-custom" title="Your own colour"><input type="color" id="dsAccentPicker" value="${accent && /^#[0-9a-f]{6}$/.test(accent) ? accent : '#d4af7f'}" aria-label="Your own accent colour"></label>
        </div>
      </div>
      <div class="ds-field"><span class="ds-field-title">Content width</span>${seg('width', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide'], ['full', 'Full']])}</div>
      <div class="ds-field"><span class="ds-field-title">Page header</span>${seg('header', [['plain', 'Plain'], ['card', 'Card'], ['banner', 'Banner']])}</div>
      <div class="ds-field"><span class="ds-field-title">Typeface</span>${seg('font', [['', 'Default'], ['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono'], ['persian', 'Persian']])}</div>
      <div class="ds-field">
        <span class="ds-field-title">Default brightness</span>
        <div class="ds-range-row"><span>60%</span><input type="range" id="dsBrightRange" min="60" max="130" step="5" value="${st.brightness}" aria-label="Default brightness"><span>130%</span><output id="dsBrightOut">${st.brightness}%</output></div>
        <span class="ds-field-hint">Readers can still change it for themselves with a brightness button.</span>
      </div>
      <div class="ds-field">
        <span class="ds-field-title">Text size</span>
        <div class="ds-stepper"><button type="button" data-ds-fontstep="-1" aria-label="Smaller text">A−</button><span>${state.settings.font}px</span><button type="button" data-ds-fontstep="1" aria-label="Larger text">A+</button></div>
      </div>`;
  }

  // ---- Presets tab: each card is a small picture of the layout it makes ----
  function dsPresetHTML() {
    return '<div class="ds-presets">' + DS_PRESETS.map(p => {
      const t = normalizeDesign(null);
      p.apply(t);
      const on = (id) => !!(t.items[id] && t.items[id].on);
      const meta = Object.keys(t.items).some(id => t.items[id].on && /^(date\.|meta\.(chars|author|version))/.test(id));
      const floats = t.order.float.filter(on).length;
      const cls = ['ds-mini', 'w-' + t.style.width, 'h-' + t.style.header, 'f-' + (t.style.font || 'default'),
        t.areas.topbar ? '' : 'no-top', t.areas.sidebar ? '' : 'no-side', t.areas.status ? '' : 'no-status', t.areas.toc ? '' : 'no-toc', meta ? 'has-meta' : ''].join(' ');
      return `<button type="button" class="ds-preset" data-preset="${p.id}">
        <span class="${cls}"><i class="m-top"></i><i class="m-side"></i><i class="m-head"></i><i class="m-body"></i><i class="m-status"></i>${floats ? `<i class="m-float" style="--n:${Math.min(floats, 3)}"></i>` : ''}</span>
        <span class="ds-preset-name">${escapeHtml(p.name)}</span>
        <span class="ds-preset-desc">${escapeHtml(p.desc)}</span>
      </button>`;
    }).join('') + '</div>';
  }

  function dsCommand(cmd, id) {
    if (cmd === 'undo') return dsUndo();
    if (cmd === 'redo') return dsRedo();
    if (cmd === 'close') return closeDesign();
    if (cmd === 'area') return dsToggleArea(id);
    if (cmd === 'toggle') return dsTogglePart(id);
    if (cmd === 'remove') return dsRemovePart(id);
    if (cmd === 'select') { dsUI.selected = dsUI.selected === id ? '' : id; renderDesignPanel(); dsUpdateHighlights(); }
  }
  // A style value. `live` is a step of the slider (the page follows at once,
  // the slider is not rebuilt); the release commits it.
  function dsStyleSet(key, v, live) {
    if (!dsTyping && v === getDesign().style[key]) { dsTyping = false; if (!live) applyDesign(); return; }
    if (!dsTyping) { dsPushHistory(); dsTyping = true; }
    const d = normalizeDesign(state.design);
    d.style[key] = v;
    state.design = normalizeDesign(d);
    save();
    if (live) applyDesign(false);
    else { dsTyping = false; applyDesign(); }
  }

  // ---- The panel ----
  let dsLastSelected = null;
  function ensureDesignPanel() {
    if (dsPanelEl && dsPanelEl.isConnected) return;
    dsPanelEl = dsH(`<aside class="ds-panel" id="dsPanel" role="region" aria-label="Design mode">
      <div class="ds-head">
        <span class="ds-head-title">${DS_ICON.design}<span>Design</span></span>
        <div class="ds-devices" role="group" aria-label="Preview size">
          <button type="button" data-ds-device="desktop" title="Desktop size" aria-label="Desktop size">${DS_ICON.desktop}</button>
          <button type="button" data-ds-device="tablet" title="Tablet size" aria-label="Tablet size">${DS_ICON.tablet}</button>
          <button type="button" data-ds-device="phone" title="Phone size" aria-label="Phone size">${DS_ICON.phone}</button>
        </div>
        <span class="ds-head-actions">
          <button type="button" data-ds-cmd="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${DS_ICON.undo}</button>
          <button type="button" data-ds-cmd="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">${DS_ICON.redo}</button>
          <button type="button" class="ds-done" data-ds-cmd="close" title="Done (Esc)">Done</button>
        </span>
      </div>
      <div class="ds-tabs" role="tablist">
        <button type="button" role="tab" data-ds-tab="layout">Layout</button>
        <button type="button" role="tab" data-ds-tab="add">Add</button>
        <button type="button" role="tab" data-ds-tab="style">Style</button>
        <button type="button" role="tab" data-ds-tab="presets">Presets</button>
      </div>
      <div class="ds-body" id="dsBody"></div>
      <div class="ds-foot">Click any part of the page to select it · drag rows to move them · <kbd>Ctrl</kbd> <kbd>Z</kbd> undoes</div>
    </aside>`);
    document.body.appendChild(dsPanelEl);
    dsBindPanel(dsPanelEl);
  }
  function dsBindPanel(p) {
    p.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-ds-tab]');
      if (tab) { dsUI.tab = tab.dataset.dsTab; dsTyping = false; renderDesignPanel(); return; }
      const dev = e.target.closest('[data-ds-device]');
      if (dev) { dsUI.device = dev.dataset.dsDevice; renderDesignPanel(); dsRenderPreview(); return; }
      const add = e.target.closest('[data-add]');
      if (add) {
        const id = dsAddPart(add.dataset.add);
        if (id) { dsUI.selected = id; dsUI.tab = 'layout'; dsUI.query = ''; renderDesignPanel(); }
        return;
      }
      const preset = e.target.closest('[data-preset]');
      if (preset) { dsApplyPreset(preset.dataset.preset); return; }
      const theme = e.target.closest('[data-ds-theme]');
      if (theme) { setTheme(theme.dataset.dsTheme); renderDesignPanel(); return; }
      const sw = e.target.closest('[data-ds-accent]');
      if (sw) { setAccent(sw.dataset.dsAccent); renderDesignPanel(); return; }
      const seg = e.target.closest('[data-ds-style]');
      if (seg) { dsStyleSet(seg.dataset.dsStyle, seg.dataset.val, false); return; }
      const step = e.target.closest('[data-ds-fontstep]');
      if (step) { setFont(Math.max(13, Math.min(22, state.settings.font + Number(step.dataset.dsFontstep)))); renderDesignPanel(); return; }
      const cmd = e.target.closest('[data-ds-cmd]');
      if (cmd) dsCommand(cmd.dataset.dsCmd, cmd.dataset.id);
    });
    p.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'dsAddSearch') { dsUI.query = t.value; dsRenderAddList(); return; }
      if (t.id === 'dsBrightRange') { dsStyleSet('brightness', Number(t.value), true); const o = p.querySelector('#dsBrightOut'); if (o) o.textContent = t.value + '%'; return; }
      if (t.id === 'dsAccentPicker') { setAccent(t.value); p.querySelectorAll('[data-ds-accent]').forEach(b => b.classList.toggle('is-on', false)); return; }
      if (!t.dataset.dsSet) return;
      const form = t.closest('[data-form]');
      if (!form) return;
      const out = t.type === 'range' ? form.querySelector(`[data-ds-set="${t.dataset.dsSet}"] ~ output`) : null;
      if (out) out.textContent = t.value;
      dsSetField(form.dataset.form, t.dataset.dsSet, t.type === 'checkbox' ? t.checked : (t.type === 'range' ? Number(t.value) : t.value), true);
    });
    p.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'dsBrightRange') { dsStyleSet('brightness', Number(t.value), false); return; }
      if (!t.dataset.dsSet) return;
      const form = t.closest('[data-form]');
      if (form) dsSetField(form.dataset.form, t.dataset.dsSet, t.type === 'checkbox' ? t.checked : (t.type === 'range' ? Number(t.value) : t.value), false);
    });
    // A new field means the next change gets its own undo step
    p.addEventListener('focusout', (e) => {
      if (!e.target.matches('[data-ds-set], #dsBrightRange')) return;
      const to = e.relatedTarget;
      if (to && to.matches && to.matches('[data-ds-set], #dsBrightRange')) return;
      dsTyping = false;
    });
    // Drag a row onto another one to move it (also across places)
    p.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.ds-row[draggable="true"]');
      if (!row) return;
      dsDragId = row.dataset.id;
      row.classList.add('is-dragging');
      try { e.dataTransfer.setData('text/plain', dsDragId); e.dataTransfer.effectAllowed = 'move'; } catch (err) { /* ignore */ }
    });
    p.addEventListener('dragend', () => {
      dsDragId = '';
      p.querySelectorAll('.is-dragging, .drop-above, .drop-below').forEach(n => n.classList.remove('is-dragging', 'drop-above', 'drop-below'));
    });
    p.addEventListener('dragover', (e) => {
      const row = e.target.closest('.ds-row[draggable="true"]');
      if (!row || !dsDragId || row.dataset.id === dsDragId) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      p.querySelectorAll('.drop-above, .drop-below').forEach(n => n.classList.remove('drop-above', 'drop-below'));
      row.classList.add(e.clientY > r.top + r.height / 2 ? 'drop-below' : 'drop-above');
    });
    p.addEventListener('drop', (e) => {
      const row = e.target.closest('.ds-row[draggable="true"]');
      if (!row || !dsDragId) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      dsMovePart(dsDragId, row.dataset.id, e.clientY > r.top + r.height / 2);
      dsDragId = '';
    });
    // Esc leaves a field first, then Design mode (the page's own key handler skips keys typed in fields)
    p.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      const field = e.target.closest && e.target.closest('input, textarea, select');
      // Only the field is left: the page's own handler must not close Design mode as well
      if (field && field.type !== 'range') { e.stopPropagation(); field.blur(); return; }
      // A dialog open above Design mode (shortcuts, versions…) goes first: the page's own key handler closes it
      if (typeof overlayOpen === 'function' && overlayOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      closeDesign();
    });
    // Alt+↑ / Alt+↓ moves the chosen row
    p.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      const main = e.target.closest('.ds-row-main');
      if (!main) return;
      e.preventDefault();
      dsShiftPart(main.dataset.id, e.key === 'ArrowUp' ? -1 : 1);
    });
    // Resting on a row shows where the part is on the page
    p.addEventListener('pointerover', (e) => {
      const row = e.target.closest('.ds-row');
      const id = row ? row.dataset.id : '';
      if (id === dsUI.hover) return;
      dsUI.hover = id;
      dsSyncHover();
      dsUpdateHighlights();
    });
    p.addEventListener('pointerleave', () => { dsUI.hover = ''; dsSyncHover(); dsUpdateHighlights(); });
    window.addEventListener('message', (e) => {
      if (e.data && e.data.lumenPreviewReady) dsPreviewPost();
    });
  }
  function dsRenderAddList() {
    const p = dsPanelEl;
    if (!p) return;
    const start = dsAddHTML(getDesign());
    const m = start.match(/<div id="dsAddList">([\s\S]*)<\/div>$/);
    const list = p.querySelector('#dsAddList');
    if (list && m) list.innerHTML = m[1];
  }
  function renderDesignPanel() {
    if (!dsUI.open) return;
    ensureDesignPanel();
    const snap = dsFocusSnapshot();
    const d = getDesign();
    const p = dsPanelEl;
    p.querySelector('[data-ds-cmd="undo"]').disabled = !dsHistory.length;
    p.querySelector('[data-ds-cmd="redo"]').disabled = !dsFuture.length;
    p.querySelectorAll('[data-ds-device]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dsDevice === dsUI.device)));
    p.querySelectorAll('[data-ds-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.dsTab === dsUI.tab)));
    const body = p.querySelector('#dsBody');
    const scroll = body.scrollTop;
    body.innerHTML = dsUI.tab === 'layout' ? dsLayoutHTML(d) : dsUI.tab === 'add' ? dsAddHTML(d) : dsUI.tab === 'style' ? dsStyleHTML(d) : dsPresetHTML(d);
    body.scrollTop = scroll;
    p.classList.toggle('is-previewing', dsUI.device !== 'desktop');
    dsRestoreFocus(snap);
    dsSyncHover();
    // The part picked on the page comes into view once
    if (dsUI.selected && dsUI.selected !== dsLastSelected) {
      const row = p.querySelector('.ds-row.is-selected');
      if (row) row.scrollIntoView({ block: 'nearest' });
    }
    dsLastSelected = dsUI.selected;
    dsPreviewPost();
  }

  // ---- The outline around the part the pointer rests on ----
  function dsSyncHover() {
    if (!dsPanelEl) return;
    dsPanelEl.querySelectorAll('.ds-row').forEach(r => r.classList.toggle('is-hover', r.dataset.id === dsUI.hover));
  }
  function dsUpdateHighlights() {
    if (!dsUI.open) return;
    let box = document.getElementById('dsHighlight');
    const id = dsUI.hover || dsUI.selected;
    const el = id ? document.querySelector(`[data-part="${CSS.escape(id)}"]`) : null;
    const r = el && !el.closest('#dsPanel') ? el.getBoundingClientRect() : null;
    if (!r || (!r.width && !r.height)) { if (box) box.remove(); return; }
    if (!box) {
      box = dsH('<div id="dsHighlight" aria-hidden="true"><span class="ds-hl-label"></span></div>');
      document.body.appendChild(box);
    }
    box.className = dsUI.hover ? 'is-hover' : 'is-selected';
    box.style.top = r.top + 'px';
    box.style.left = r.left + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    box.querySelector('.ds-hl-label').textContent = id ? dsPartName(getDesign(), id) : '';
  }
  function dsStartHighlightLoop() {
    dsStopHighlightLoop();
    dsHlTimer = setInterval(dsUpdateHighlights, 150);
    dsUpdateHighlights();
  }
  function dsStopHighlightLoop() {
    clearInterval(dsHlTimer);
    dsHlTimer = 0;
  }
  // Resting on a part of the page outlines it
  document.addEventListener('pointerover', (e) => {
    if (!dsUI.open) return;
    const part = e.target.closest('[data-part]');
    const id = part && !part.closest('#dsPanel') ? part.dataset.part : '';
    if (id === dsUI.hover) return;
    dsUI.hover = id;
    dsSyncHover();
    dsUpdateHighlights();
  }, true);
  document.documentElement.addEventListener('mouseleave', () => { if (dsUI.hover) { dsUI.hover = ''; dsSyncHover(); dsUpdateHighlights(); } });

  // ---- Device preview ----
  // A second copy of this very file, shown at tablet or phone width. It is
  // told which design and which page to show and follows every change.
  function dsPreviewSource() {
    let html = '';
    try { html = exportSingleHTMLCore(true) || ''; } catch (err) { console.warn('Preview could not be built:', err); }
    if (!html) return '';
    html = html.replace(/<head([^>]*)>/i, (m, attrs) => '<head' + attrs + '><scr' + 'ipt>window.__LUMEN_PREVIEW__=1</scr' + 'ipt>');
    const boot = '<scr' + 'ipt>(function(){function ready(){var L=window.Lumen;var ld=document.getElementById("loading");'
      + 'if(!L||!ld||!ld.classList.contains("hidden"))return setTimeout(ready,150);'
      + 'try{parent.postMessage({lumenPreviewReady:1},"*");}catch(e){}}ready();})();</scr' + 'ipt>';
    return html.replace(/<\/body>\s*<\/html>\s*$/, boot + '</body></html>');
  }
  function dsRenderPreview() {
    const old = document.getElementById('dsPreview');
    if (dsUI.device === 'desktop') { if (old) old.remove(); return; }
    if (old) old.remove();
    const label = dsUI.device === 'phone' ? 'Phone · 390 px wide' : 'Tablet · 820 px wide';
    const wrap = dsH(`<div id="dsPreview" class="ds-preview" data-device="${dsUI.device}"><div class="ds-device-frame"><iframe title="${label}"></iframe></div><div class="ds-preview-cap">${label}</div></div>`);
    document.body.appendChild(wrap);
    wrap.querySelector('iframe').srcdoc = dsPreviewSource();
  }
  function dsPreviewPost() {
    const frame = document.querySelector('#dsPreview iframe');
    if (!frame || !frame.contentWindow) return;
    try { frame.contentWindow.postMessage({ lumenDesign: state.design || null, lumenPage: state.currentPageId || '' }, '*'); } catch (err) { /* not ready yet */ }
  }
