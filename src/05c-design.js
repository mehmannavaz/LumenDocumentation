
  /* ==================================================================
     v1.3.15 — DESIGN MODE (core)
     ------------------------------------------------------------------
     Every piece of the page chrome — the sidebar button, the brand, the
     page title, the word count, the status bar, the background pattern —
     is a "part". Parts sit in "slots" (places) such as the start of the
     top bar, the page header or the floating corner. A part can be
     switched off, moved to another slot, reordered, removed, and new
     parts can be added (buttons, dates, custom text…). The whole
     arrangement is the document's DESIGN: it is saved with the pages,
     travels inside every export and publish, and is applied again on boot.
     The editing panel lives in 05d-design-panel.js.
     ================================================================== */

  const DS_AREAS = [
    { id: 'topbar', name: 'Top bar' },
    { id: 'sidebar', name: 'Sidebar' },
    { id: 'pagehead', name: 'Page header' },
    { id: 'pagefoot', name: 'Page footer' },
    { id: 'status', name: 'Status bar' },
    { id: 'float', name: 'Floating buttons' },
    { id: 'bg', name: 'Background' },
    { id: 'toc', name: 'On-page outline' },
  ];
  const DS_SLOTS = {
    'topbar.start': { area: 'topbar', name: 'Start' },
    'topbar.center': { area: 'topbar', name: 'Middle' },
    'topbar.end': { area: 'topbar', name: 'End' },
    'sidebar.head': { area: 'sidebar', name: 'Top' },
    'sidebar.foot': { area: 'sidebar', name: 'Bottom' },
    'page.head': { area: 'pagehead', name: 'Header' },
    'page.foot': { area: 'pagefoot', name: 'Footer' },
    'status.start': { area: 'status', name: 'Left' },
    'status.end': { area: 'status', name: 'Right' },
    'float': { area: 'float', name: 'Corner' },
  };
  const DS_SLOT_IDS = Object.keys(DS_SLOTS);
  const DS_TOP = ['topbar.start', 'topbar.center', 'topbar.end'];
  const DS_SIDE = ['sidebar.head', 'sidebar.foot'];
  const DS_PAGE = ['page.head', 'page.foot'];
  const DS_STATUS = ['status.start', 'status.end'];
  const DS_ANY = [...DS_TOP, ...DS_SIDE, ...DS_PAGE, ...DS_STATUS, 'float'];
  const DS_WIDTHS = { narrow: '680px', normal: '880px', wide: '1080px', full: '1360px' };
  const DS_DEFAULT_STYLE = { width: 'normal', font: '', header: 'plain', brightness: 100 };
  const DS_DEFAULT_AREAS = { topbar: true, sidebar: true, pagehead: true, pagefoot: true, status: true, float: true, toc: true };
  const DS_READER_KEY = 'lumen-reader';
  // Instances that make up the default design. `id` is also the data-part
  // attribute of the element, so the static markup in the body carries
  // the same names.
  const DS_BUILTIN = [
    { id: 'top.menu', type: 'top.menu', slot: 'topbar.start' },
    { id: 'top.brand', type: 'top.brand', slot: 'topbar.start' },
    { id: 'top.search', type: 'top.search', slot: 'topbar.center' },
    { id: 'top.tools', type: 'top.tools', slot: 'topbar.end' },
    { id: 'top.nav', type: 'top.nav', slot: 'topbar.end' },
    { id: 'top.secondary', type: 'top.secondary', slot: 'topbar.end' },
    { id: 'top.more', type: 'top.more', slot: 'topbar.end' },
    { id: 'top.design', type: 'action.design', slot: 'topbar.end' },
    { id: 'side.bookmarks', type: 'side.bookmarks', slot: 'sidebar.head' },
    { id: 'side.nav', type: 'side.nav', slot: 'sidebar.head' },
    { id: 'head.breadcrumb', type: 'head.breadcrumb', slot: 'page.head' },
    { id: 'head.title', type: 'head.title', slot: 'page.head' },
    { id: 'head.subtitle', type: 'head.subtitle', slot: 'page.head' },
    { id: 'head.actions', type: 'head.actions', slot: 'page.head' },
    { id: 'meta.number', type: 'meta.number', slot: 'page.head' },
    { id: 'meta.reading', type: 'meta.reading', slot: 'page.head' },
    { id: 'meta.words', type: 'meta.words', slot: 'page.head' },
    { id: 'meta.tags', type: 'meta.tags', slot: 'page.head' },
    { id: 'foot.prev', type: 'foot.prev', slot: 'page.foot' },
    { id: 'foot.next', type: 'foot.next', slot: 'page.foot' },
    { id: 'status.page', type: 'status.page', slot: 'status.start' },
    { id: 'status.words', type: 'status.words', slot: 'status.start' },
    { id: 'status.reading', type: 'status.reading', slot: 'status.start' },
    { id: 'status.progress', type: 'status.progress', slot: 'status.start' },
    { id: 'status.net', type: 'status.net', slot: 'status.end' },
    { id: 'status.visited', type: 'status.visited', slot: 'status.end' },
    { id: 'status.lang', type: 'status.lang', slot: 'status.end' },
    { id: 'status.sync', type: 'status.sync', slot: 'status.end' },
    { id: 'status.shortcuts', type: 'status.shortcuts', slot: 'status.end' },
    { id: 'status.bar', type: 'status.bar', slot: '' },
    { id: 'float.top', type: 'action.top', slot: 'float' },
    { id: 'bg.grid', type: 'bg.grid', slot: '' },
    { id: 'bg.aurora', type: 'bg.aurora', slot: '' },
  ];

  // ---- Icons (16 px, stroke follows the text colour) ----
  const DS_SVG = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const DS_ICON = {
    design: DS_SVG('<path d="M12 3v3"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M12 21v-3"/><circle cx="7" cy="9" r="2"/><circle cx="17" cy="15" r="2"/>'),
    theme: DS_SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>'),
    brightness: DS_SVG('<circle cx="12" cy="12" r="4"/><path d="M12 3v1.5"/><path d="M12 19.5V21"/><path d="M5 5l1 1"/><path d="M18 18l1 1"/><path d="M3 12h1.5"/><path d="M19.5 12H21"/><path d="M5 19l1-1"/><path d="M18 6l1-1"/>'),
    print: DS_SVG('<path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/>'),
    share: DS_SVG('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4"/><path d="m8.6 13.5 6.8 4"/>'),
    fullscreen: DS_SVG('<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>'),
    reading: DS_SVG('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'),
    toc: DS_SVG('<path d="M4 6h16"/><path d="M4 12h10"/><path d="M4 18h14"/>'),
    edit: DS_SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>'),
    plus: DS_SVG('<path d="M12 5v14"/><path d="M5 12h14"/>'),
    star: DS_SVG('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>'),
    grid: DS_SVG('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
    top: DS_SVG('<path d="M18 15l-6-6-6 6"/>'),
    shortcuts: DS_SVG('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01"/><path d="M10 10h.01"/><path d="M14 10h.01"/><path d="M18 10h.01"/><path d="M7 14h10"/>'),
    link: DS_SVG('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
    text: DS_SVG('<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>'),
    button: DS_SVG('<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M8 12h8"/>'),
    calendar: DS_SVG('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>'),
    clock: DS_SVG('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'),
    user: DS_SVG('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
    hash: DS_SVG('<path d="M4 9h16"/><path d="M4 15h16"/><path d="M10 3 8 21"/><path d="M16 3l-2 18"/>'),
    chars: DS_SVG('<path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/>'),
    words: DS_SVG('<path d="M4 7V5h10v2"/><path d="M9 5v14"/><path d="M7 19h4"/><path d="M15 13l2.5 5L20 13"/>'),
    tag: DS_SVG('<path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>'),
    info: DS_SVG('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
    progress: DS_SVG('<path d="M4 20V10"/><path d="M12 20V4"/><path d="M20 20v-7"/>'),
    line: DS_SVG('<path d="M3 17h18"/><path d="M3 17h8" stroke-width="4"/>'),
    eye: DS_SVG('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
    eyeOff: DS_SVG('<path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c6.4 0 10 8 10 8a18.5 18.5 0 0 1-2.2 3.2"/><path d="M6.6 6.6A18.5 18.5 0 0 0 2 12s3.6 8 10 8a10.9 10.9 0 0 0 5.4-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/>'),
    undo: DS_SVG('<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>'),
    redo: DS_SVG('<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 15-6.7L21 13"/>'),
    desktop: DS_SVG('<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>'),
    tablet: DS_SVG('<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M12 18h.01"/>'),
    phone: DS_SVG('<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/>'),
    close: DS_SVG('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    grip: DS_SVG('<circle cx="9" cy="6" r="1.3"/><circle cx="15" cy="6" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="18" r="1.3"/><circle cx="15" cy="18" r="1.3"/>'),
    gear: DS_SVG('<circle cx="12" cy="12" r="3"/><path d="M12 2v3"/><path d="M12 19v3"/><path d="m4.9 4.9 2.1 2.1"/><path d="m17 17 2.1 2.1"/><path d="M2 12h3"/><path d="M19 12h3"/><path d="m4.9 19.1 2.1-2.1"/><path d="m17 7 2.1-2.1"/>'),
    trash: DS_SVG('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
    search: DS_SVG('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
    file: DS_SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'),
    check: DS_SVG('<path d="M20 6 9 17l-5-5"/>'),
  };

  // ---- Small helpers ----
  const dsH = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const dsAttr = (s) => escapeHtml(String(s == null ? '' : s));
  const dsClone = (o) => JSON.parse(JSON.stringify(o));
  const dsPad = (n) => String(n).padStart(2, '0');
  // A date input's value is YYYY-MM-DD: read and write local midnight
  const dsDateToInput = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    return isNaN(d) ? '' : `${d.getFullYear()}-${dsPad(d.getMonth() + 1)}-${dsPad(d.getDate())}`;
  };
  const dsDateFromInput = (v) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return 0;
    const d = new Date(v + 'T00:00:00');
    return isNaN(d) ? 0 : d.getTime();
  };
  // "13 Dec 2026" in the reader's own language and calendar
  const dsFormatDate = (ms, withTime) => {
    const d = new Date(ms);
    if (isNaN(d)) return '';
    try {
      return withTime
        ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return d.toISOString().slice(0, 10); }
  };
  // "today", "yesterday", "3 days ago", "2 weeks ago", "5 months ago", "in 3 days"
  function dsRelativeDate(ms) {
    const diff = Date.now() - ms;
    const day = 86400000;
    const ago = diff >= 0;
    const a = Math.abs(diff);
    if (a < day) {
      const d0 = new Date().setHours(0, 0, 0, 0), d1 = new Date(ms).setHours(0, 0, 0, 0);
      const days = Math.round((d0 - d1) / day);
      if (days === 0) return 'today';
      if (days === 1) return 'yesterday';
      if (days === -1) return 'tomorrow';
    }
    let n, unit;
    if (a < day * 2) { n = 1; unit = 'day'; }
    else if (a < day * 7) { n = Math.round(a / day); unit = 'day'; }
    else if (a < day * 30) { n = Math.round(a / (day * 7)); unit = 'week'; }
    else if (a < day * 365) { n = Math.round(a / (day * 30)); unit = 'month'; }
    else { n = Math.round(a / (day * 365)); unit = 'year'; }
    const label = n === 1 ? `1 ${unit}` : `${n} ${unit}s`;
    return ago ? `${label} ago` : `in ${label}`;
  }
  function dsShowDate(el, ms, item, labelDefault) {
    const s = (item && item.s) || {};
    const format = s.format || 'date';
    const label = s.label !== undefined ? s.label : labelDefault;
    const shown = format === 'relative' ? dsRelativeDate(ms) : dsFormatDate(ms, format === 'datetime');
    if (!shown) { el.hidden = true; return; }
    const text = el.querySelector('.ds-date-text');
    if (text) text.textContent = shown;
    el.title = `${label ? label + ': ' : ''}${dsFormatDate(ms, true)}`;
    el.setAttribute('datetime', new Date(ms).toISOString());
  }

  // ---- The page being shown (for the parts that describe it) ----
  let dsCtx = { page: null, idx: 0, num: '01', total: '01', isCover: false, rtl: false, homeId: null, prev: null, next: null, progress: 0 };
  function setDsPageCtx(ctx) { dsCtx = ctx; }
  // The reading line in the page header follows the same percent as the status bar
  function dsUpdateProgress(pct) {
    dsCtx.progress = pct;
    document.querySelectorAll('.ds-read-progress > span').forEach(bar => { bar.style.width = pct + '%'; });
  }

  // ---- Settings form shared by the date parts ----
  const DS_DATE_SETTINGS = (defaultLabel) => ([
    { key: 'label', label: 'Label', type: 'text', placeholder: defaultLabel },
    { key: 'format', label: 'Format', type: 'select', options: [['date', 'Date (13 Dec 2026)'], ['datetime', 'Date and time'], ['relative', 'Relative (3 days ago)']], def: 'date' },
    { key: 'chip', label: 'Look', type: 'select', options: [['plain', 'Plain text'], ['chip', 'Chip']], def: 'plain' },
  ]);
  const DS_META_LABEL = (name) => ({ key: 'label', label: 'Label', type: 'text', placeholder: name });

  function dsDatePart(kind) {
    return {
      group: 'pagehead',
      name: kind === 'created' ? 'Release date' : 'Last updated',
      desc: kind === 'created' ? 'When this page was first released' : 'When this page was last changed',
      icon: 'calendar',
      slots: [...DS_PAGE, ...DS_STATUS],
      slot: 'page.head',
      kind: 'meta',
      cover: true,
      settings: DS_DATE_SETTINGS(kind === 'created' ? 'Released' : 'Updated'),
      el(item) {
        const s = item.s || {};
        const label = s.label !== undefined ? s.label : (kind === 'created' ? 'Released' : 'Updated');
        const chip = (s.chip || 'plain') === 'chip';
        return dsH(`<span class="ds-date${chip ? ' ds-chip-meta' : ''}" data-ds-dyn="1">${DS_ICON.calendar}<span class="ds-date-label">${dsAttr(label)}</span><time class="ds-date-text"></time></span>`);
      },
      update(el, item) {
        const s = item.s || {};
        // The look can be changed on a part that is already on the page
        el.classList.toggle('ds-chip-meta', (s.chip || 'plain') === 'chip');
        const p = dsCtx.page || {};
        const mine = kind === 'created' ? (p.createdAt || p.updatedAt || 0) : (p.updatedAt || p.createdAt || 0);
        if (!mine) { el.hidden = true; return; }
        const label = s.label !== undefined ? s.label : (kind === 'created' ? 'Released' : 'Updated');
        const labelEl = el.querySelector('.ds-date-label');
        if (labelEl) { labelEl.textContent = label; labelEl.hidden = !label; }
        dsShowDate(el, mine, item);
      },
    };
  }

  // ---- The registry: every kind of part the design can hold ----
  // kind: 'block' (its own line), 'meta' (sits in a meta row), 'icon'
  // (a button), 'chip' (a short inline element), 'bare' (existing chrome
  // that is only switched, moved and ordered).
  const DS_TYPES = {
    // Existing top-bar chrome
    'top.menu': { group: 'topbar', name: 'Sidebar button', desc: 'Shows and hides the list of pages', icon: 'grid', builtin: true, slots: DS_TOP, slot: 'topbar.start', kind: 'bare' },
    'top.brand': { group: 'topbar', name: 'Name and version', desc: 'The document name, its dot and version', icon: 'file', builtin: true, slots: DS_TOP, slot: 'topbar.start', kind: 'bare' },
    'top.search': { group: 'topbar', name: 'Search field', desc: 'Search through every page', icon: 'search', builtin: true, slots: DS_TOP, slot: 'topbar.center', kind: 'bare' },
    'top.tools': { group: 'topbar', name: 'Save, search and new page', desc: 'Three buttons: save a copy, search, new page', icon: 'plus', builtin: true, slots: DS_TOP, slot: 'topbar.end', kind: 'bare' },
    'top.nav': { group: 'topbar', name: 'Outline, viewer mode, theme', desc: 'All-pages outline, viewer mode and theme buttons', icon: 'grid', builtin: true, slots: DS_TOP, slot: 'topbar.end', kind: 'bare' },
    'top.secondary': { group: 'topbar', name: 'Export, import and settings', desc: 'The three right-hand buttons', icon: 'gear', builtin: true, slots: DS_TOP, slot: 'topbar.end', kind: 'bare' },
    'top.more': { group: 'topbar', name: 'More menu', desc: 'The buttons that do not fit on narrow screens', icon: 'plus', builtin: true, slots: DS_TOP, slot: 'topbar.end', kind: 'bare' },
    // Existing sidebar chrome
    'side.bookmarks': { group: 'sidebar', name: 'Bookmarks', desc: 'The starred pages, above the list', icon: 'star', builtin: true, slots: DS_SIDE, slot: 'sidebar.head', kind: 'bare' },
    'side.nav': { group: 'sidebar', name: 'List of pages', desc: 'Every page, grouped by section', icon: 'toc', builtin: true, slots: DS_SIDE, slot: 'sidebar.head', kind: 'bare' },
    // Existing page chrome
    'head.breadcrumb': { group: 'pagehead', name: 'Breadcrumb', desc: 'Home / section / page', icon: 'toc', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'block', cover: false,
      el() {
        const p = dsCtx.page;
        return dsH(`<div class="page-breadcrumb" data-ds-dyn="1"><a class="internal-link" data-page="${dsAttr(dsCtx.homeId)}" href="#${dsAttr(dsCtx.homeId)}">Home</a><span class="sep">/</span><span>${dsAttr(p.section || 'Documentation')}</span><span class="sep">/</span><span class="crumb-current">${dsAttr(p.title)}</span></div>`);
      } },
    'head.icon': { group: 'pagehead', name: 'Page icon', desc: 'The page icon, large, above the title', icon: 'star', slots: DS_PAGE, slot: 'page.head', kind: 'block', cover: true,
      el(item) { return dsH(`<div class="ds-page-icon" data-ds-dyn="1" style="font-size:${26 + (Number(item.s && item.s.size) || 14)}px"></div>`); },
      settings: [{ key: 'size', label: 'Size', type: 'range', min: 0, max: 48, step: 2, def: 14 }],
      update(el) { const icon = (dsCtx.page && dsCtx.page.icon) || '📄'; el.textContent = icon; el.hidden = !icon; } },
    'head.title': { group: 'pagehead', name: 'Title', desc: 'The page title', icon: 'text', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'block', cover: true,
      el() { return dsH(`<h1 class="page-title${dsCtx.isCover ? ' cover-title' : ''}" data-ds-dyn="1">${dsAttr(dsCtx.page.title)}</h1>`); } },
    'head.subtitle': { group: 'pagehead', name: 'Subtitle', desc: 'The page subtitle, when it has one', icon: 'text', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'block', cover: true,
      el() { return dsH(`<div class="page-subtitle" data-ds-dyn="1">${dsAttr(dsCtx.page.subtitle || '')}</div>`); },
      update(el) { el.hidden = !dsCtx.page.subtitle; } },
    'head.actions': { group: 'pagehead', name: 'Edit and delete buttons', desc: 'The two buttons at the top right of the header', icon: 'edit', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'block', cover: true, editOnly: true,
      el() { return dsH(`<div class="page-header-actions" data-ds-dyn="1"><button type="button" class="page-action-btn" data-ds-act="edit" title="Edit this page">${ICON.edit} Edit</button><button type="button" class="page-action-btn page-action-delete" data-ds-act="delete" title="Delete this page">${ICON.trash} Delete</button></div>`); } },
    'head.progress': { group: 'pagehead', name: 'Reading progress line', desc: 'How far down the page you have read', icon: 'progress', slots: DS_PAGE, slot: 'page.head', kind: 'block', cover: true,
      el() { return dsH(`<div class="ds-read-progress" data-ds-dyn="1" aria-hidden="true"><span></span></div>`); },
      update(el) { const bar = el.firstElementChild; if (bar) bar.style.width = (dsCtx.progress || 0) + '%'; } },
    // Existing page meta
    'meta.number': { group: 'pagehead', name: 'Page number', desc: 'Page 3 of 20', icon: 'hash', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'meta', cover: false,
      el() { return dsH(`<span class="page-meta-item" data-ds-dyn="1">${ICON.file} Page ${dsCtx.num} of ${dsCtx.total}</span>`); } },
    'meta.reading': { group: 'pagehead', name: 'Reading time', desc: 'Minutes needed to read the page', icon: 'clock', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'meta', cover: false,
      el() { return dsH(`<span class="page-meta-item" data-ds-dyn="1">${ICON.clock} ${readingTime(dsCtx.page.content || '')} min read</span>`); } },
    'meta.words': { group: 'pagehead', name: 'Word count', desc: 'Words on the page', icon: 'words', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'meta', cover: false,
      el() { return dsH(`<span class="page-meta-item" data-ds-dyn="1">${ICON.pen} ${wordCount(dsCtx.page.content || '')} words</span>`); } },
    'meta.tags': { group: 'pagehead', name: 'Tags', desc: 'The tags of the page', icon: 'tag', builtin: true, slots: DS_PAGE, slot: 'page.head', kind: 'meta', cover: false,
      el() { return dsH(`<span class="page-meta-item ds-tags" data-ds-dyn="1"></span>`); },
      update(el) {
        const tags = (dsCtx.page && dsCtx.page.tags) || [];
        el.innerHTML = tags.map(t => `<span class="badge badge-neutral">${escapeHtml(t)}</span>`).join(' ');
        el.hidden = !tags.length;
      } },
    // Page meta that can be added
    'meta.chars': { group: 'pagehead', name: 'Character count', desc: 'Characters on the page, without spaces', icon: 'chars', slots: [...DS_PAGE, ...DS_STATUS], slot: 'page.head', kind: 'meta', cover: true,
      settings: [DS_META_LABEL('Characters')],
      el(item) { return dsH(`<span class="ds-meta" data-ds-dyn="1"><span class="ds-meta-label"></span><span class="ds-meta-value"></span></span>`); },
      update(el, item) {
        const n = ((dsCtx.page && dsCtx.page.content) || '').replace(/\s/g, '').length;
        const label = item.s && item.s.label !== undefined ? item.s.label : '';
        el.querySelector('.ds-meta-label').textContent = label;
        el.querySelector('.ds-meta-label').hidden = !label;
        el.querySelector('.ds-meta-value').textContent = `${n.toLocaleString()}${label ? '' : ' characters'}`;
      } },
    'meta.author': { group: 'pagehead', name: 'Author', desc: 'The author named in the document settings', icon: 'user', slots: [...DS_PAGE, ...DS_STATUS], slot: 'page.head', kind: 'meta', cover: true,
      settings: [DS_META_LABEL('By')],
      el(item) { return dsH(`<span class="ds-meta" data-ds-dyn="1"><span class="ds-meta-label"></span><span class="ds-meta-value"></span></span>`); },
      update(el, item) {
        const author = (dsCtx.page && dsCtx.page.author) || state.doc.author || '';
        const label = item.s && item.s.label !== undefined ? item.s.label : 'By';
        el.querySelector('.ds-meta-label').textContent = label;
        el.querySelector('.ds-meta-label').hidden = !label;
        el.querySelector('.ds-meta-value').textContent = author;
        if (!author) el.hidden = true;
      } },
    'meta.version': { group: 'pagehead', name: 'Version', desc: 'The version of the document', icon: 'hash', slots: [...DS_PAGE, ...DS_STATUS], slot: 'page.head', kind: 'meta', cover: true,
      settings: [DS_META_LABEL('Version')],
      el(item) { return dsH(`<span class="ds-meta" data-ds-dyn="1"><span class="ds-meta-label"></span><span class="ds-meta-value"></span></span>`); },
      update(el, item) {
        const v = state.doc.version || '';
        const label = item.s && item.s.label !== undefined ? item.s.label : 'Version';
        el.querySelector('.ds-meta-label').textContent = label;
        el.querySelector('.ds-meta-label').hidden = !label;
        el.querySelector('.ds-meta-value').textContent = v ? (label ? v : 'v' + v) : '';
        if (!v) el.hidden = true;
      } },
    'date.created': dsDatePart('created'),
    'date.updated': dsDatePart('updated'),
    // Existing page footer
    'foot.prev': { group: 'pagefoot', name: 'Previous page', desc: 'Link to the page before this one', icon: 'undo', builtin: true, slots: DS_PAGE, slot: 'page.foot', kind: 'block', cover: true,
      el() { return dsH(`<a class="page-nav-link prev" data-ds-dyn="1" href="#${dsAttr(dsCtx.prev ? dsCtx.prev.id : '')}" data-nav="prev"><div class="page-nav-label">${dsCtx.rtl ? '→' : '←'} Previous</div><div class="page-nav-title">${dsAttr(dsCtx.prev ? dsCtx.prev.title : '')}</div></a>`); },
      update(el) { el.hidden = !dsCtx.prev; } },
    'foot.next': { group: 'pagefoot', name: 'Next page', desc: 'Link to the page after this one', icon: 'redo', builtin: true, slots: DS_PAGE, slot: 'page.foot', kind: 'block', cover: true,
      el() { return dsH(`<a class="page-nav-link next" data-ds-dyn="1" href="#${dsAttr(dsCtx.next ? dsCtx.next.id : '')}" data-nav="next"><div class="page-nav-label">Next ${dsCtx.rtl ? '←' : '→'}</div><div class="page-nav-title">${dsAttr(dsCtx.next ? dsCtx.next.title : '')}</div></a>`); },
      update(el) { el.hidden = !dsCtx.next; } },
    // Existing status-bar chrome
    'status.page': { group: 'status', name: 'Page position', desc: '3 / 20 · Page title', icon: 'file', builtin: true, slots: DS_STATUS, slot: 'status.start', kind: 'bare' },
    'status.words': { group: 'status', name: 'Word count', desc: 'Words on the current page', icon: 'words', builtin: true, slots: DS_STATUS, slot: 'status.start', kind: 'bare' },
    'status.reading': { group: 'status', name: 'Reading time', desc: 'Minutes needed for the current page', icon: 'clock', builtin: true, slots: DS_STATUS, slot: 'status.start', kind: 'bare' },
    'status.progress': { group: 'status', name: 'Percent read', desc: 'How much of the page you have read', icon: 'progress', builtin: true, slots: DS_STATUS, slot: 'status.start', kind: 'bare' },
    'status.net': { group: 'status', name: 'Connection state', desc: 'Online or offline', icon: 'info', builtin: true, slots: DS_STATUS, slot: 'status.end', kind: 'bare' },
    'status.visited': { group: 'status', name: 'Last visited', desc: 'When you were last on this page', icon: 'clock', builtin: true, slots: DS_STATUS, slot: 'status.end', kind: 'bare' },
    'status.lang': { group: 'status', name: 'Text direction', desc: 'Auto · RTL, LTR or RTL', icon: 'text', builtin: true, slots: DS_STATUS, slot: 'status.end', kind: 'bare' },
    'status.sync': { group: 'status', name: 'GitHub status', desc: 'Shown while a repository is connected', icon: 'link', builtin: true, slots: DS_STATUS, slot: 'status.end', kind: 'bare' },
    'status.shortcuts': { group: 'status', name: 'Shortcuts button', desc: 'Opens the list of keyboard shortcuts', icon: 'shortcuts', builtin: true, slots: DS_STATUS, slot: 'status.end', kind: 'bare' },
    'status.bar': { group: 'status', name: 'Progress line', desc: 'A thin line along the top of the bar', icon: 'line', builtin: true, slots: [], slot: '', kind: 'bare' },
    // Background
    'bg.grid': { group: 'bg', name: 'Grid pattern', desc: 'The faint grid behind the page (midnight and daylight themes)', icon: 'grid', builtin: true, slots: [], slot: '', kind: 'bare' },
    'bg.aurora': { group: 'bg', name: 'Colour glow', desc: 'The soft coloured lights behind the page (glass theme)', icon: 'theme', builtin: true, slots: [], slot: '', kind: 'bare' },
    // Sidebar parts that can be added
    'side.info': { group: 'sidebar', name: 'Document card', desc: 'Icon, name, version and description of the document', icon: 'info', slots: DS_SIDE, slot: 'sidebar.head', kind: 'block',
      el() { return dsH(`<div class="ds-doc-card" data-ds-dyn="1"></div>`); },
      update(el) {
        const d = state.doc;
        el.innerHTML = `<div class="ds-doc-icon">${dsAttr(d.icon || '📚')}</div><div class="ds-doc-text"><div class="ds-doc-name">${dsAttr(d.name || 'Lumen')}</div>${d.version ? `<div class="ds-doc-version">v${dsAttr(d.version)}</div>` : ''}${d.description ? `<div class="ds-doc-desc">${dsAttr(d.description)}</div>` : ''}${d.author ? `<div class="ds-doc-author">${dsAttr(d.author)}</div>` : ''}</div>`;
      } },
    'side.progress': { group: 'sidebar', name: 'Pages visited', desc: 'How many pages you have opened so far', icon: 'progress', slots: DS_SIDE, slot: 'sidebar.foot', kind: 'block',
      el() { return dsH(`<div class="ds-side-progress" data-ds-dyn="1"><div class="ds-side-progress-text"></div><div class="ds-side-progress-bar"><span></span></div></div>`); },
      update(el) {
        const total = state.pages.length || 1;
        const seen = state.pages.filter(p => state.lastVisited[p.id]).length;
        el.querySelector('.ds-side-progress-text').textContent = `${seen.toLocaleString()} of ${total.toLocaleString()} pages visited`;
        el.querySelector('.ds-side-progress-bar span').style.width = `${Math.round(seen / total * 100)}%`;
      } },
  };

  // ---- Buttons (one type per action; they can sit in the top bar,
  // the sidebar, the page header or footer, the status bar or the corner) ----
  const DS_ACTION_SLOTS = [...DS_TOP, ...DS_SIDE, ...DS_PAGE, ...DS_STATUS, 'float'];
  const DS_ACTIONS = {
    design: { name: 'Design button', desc: 'Opens Design mode', run: () => openDesign() },
    theme: { name: 'Theme button', desc: 'Switches to the next theme', run: () => cycleTheme() },
    brightness: { name: 'Brightness button', desc: 'Dims or brightens the page', popover: 'brightness', run: (el) => dsOpenBrightness(el) },
    textsize: { name: 'Text size buttons', desc: 'A− and A+ around the text size', control: 'textsize' },
    reading: { name: 'Reading mode button', desc: 'Hides the side panels for reading', run: () => toggleReadingMode() },
    toc: { name: 'Outline panel button', desc: 'Shows or hides the on-page outline', run: () => document.body.classList.toggle('toc-collapsed'), areaDep: 'toc' },
    print: { name: 'Print button', desc: 'Prints the page or saves it as PDF', run: () => window.print() },
    share: { name: 'Share button', desc: 'Shares or copies the link to this page', run: () => dsShare() },
    fullscreen: { name: 'Full-screen button', desc: 'Fills the whole screen', run: () => dsFullscreen() },
    edit: { name: 'Edit page button', desc: 'Opens the current page in the editor', editOnly: true, run: () => openEditor(state.currentPageId) },
    newpage: { name: 'New page button', desc: 'Opens the editor on a new page', editOnly: true, run: () => openEditor() },
    bookmark: { name: 'Bookmark button', desc: 'Stars or unstars the current page', run: () => toggleBookmark(state.currentPageId) },
    outline: { name: 'All pages button', desc: 'Opens the outline of every page', run: () => openGrid() },
    shortcuts: { name: 'Shortcuts button', desc: 'Opens the list of keyboard shortcuts', run: () => openShortcuts() },
    top: { name: 'Back to top', desc: 'Scrolls back to the top of the page', run: () => $('#content').scrollTo({ top: 0, behavior: 'smooth' }) },
  };
  // How a button part looks depends on where it sits: a plain icon in the top
  // bar and the status bar, a row with its name in the sidebar, a small button
  // in the page header and footer, a round button in the floating corner
  const dsActionSkin = (key, slot) => {
    const area = DS_SLOTS[slot] ? DS_SLOTS[slot].area : '';
    if (area === 'sidebar') return 'ds-side-btn';
    if (area === 'pagehead' || area === 'pagefoot') return 'ds-inline-btn';
    if (area === 'status') return 'ds-chip ds-icon-chip';
    if (area === 'float') return 'ds-float-btn';
    return 'icon-btn';
  };
  const dsActionContent = (key, skin) => {
    const withName = skin === 'ds-side-btn' || skin === 'ds-inline-btn';
    const name = DS_ACTIONS[key].name;
    return `${DS_ICON[key]}${withName ? `<span>${dsAttr(name)}</span>` : ''}`;
  };
  for (const key in DS_ACTIONS) {
    const a = DS_ACTIONS[key];
    const type = { group: key === 'top' ? 'pagefoot' : 'topbar', name: a.name, desc: a.desc, icon: key, slots: DS_ACTION_SLOTS, slot: key === 'top' ? 'page.foot' : 'topbar.end', kind: 'icon', cover: true, action: key };
    if (a.editOnly) type.editOnly = true;
    if (a.areaDep) type.areaDep = a.areaDep;
    if (key === 'top') type.builtin = true;
    // Every button part builds itself and takes on the look of its place again when it moves
    if (!type.el) type.el = function (item) {
      const skin = dsActionSkin(key, item.slot);
      return dsH(`<button type="button" class="${skin}" data-ds-act="${key}" title="${dsAttr(a.name)}" aria-label="${dsAttr(a.name)}">${dsActionContent(key, skin)}</button>`);
    };
    if (!type.update) type.update = function (el, item) {
      const skin = dsActionSkin(key, item.slot);
      el.className = skin;
      el.innerHTML = dsActionContent(key, skin);
    };
    DS_TYPES['action.' + key] = type;
  }
  DS_TYPES['action.design'].builtin = true;
  // The text-size control is not a click but two buttons; it keeps its own look in every place
  DS_TYPES['action.textsize'].el = function () {
    return dsH(`<span class="ds-textsize ds-ctrl" data-ds-dyn="1" title="Text size"><button type="button" data-ds-act="font" data-delta="-1" aria-label="Smaller text">A−</button><button type="button" data-ds-act="font" data-delta="1" aria-label="Larger text">A+</button></span>`);
  };
  DS_TYPES['action.textsize'].update = function () {};
  // The brightness button wears the look of its place, like every other button part,
  // and shows the current value in its corner
  const dsBrightnessBtn = (item) => {
    const skin = dsActionSkin('brightness', item.slot);
    const name = DS_ACTIONS.brightness.name;
    return `<button type="button" class="ds-brightness-btn ${skin}" data-ds-act="brightness" title="${dsAttr(name)}" aria-label="${dsAttr(name)}" aria-haspopup="dialog">${DS_ICON.brightness}${skin === 'ds-side-btn' || skin === 'ds-inline-btn' ? `<span>${dsAttr(name)}</span>` : ''}<span class="ds-bright-val" data-ds-bright-val></span></button>`;
  };
  DS_TYPES['action.brightness'].el = function (item) { return dsH(dsBrightnessBtn(item)); };
  DS_TYPES['action.brightness'].update = function (el, item) {
    const tmp = dsH(dsBrightnessBtn(item));
    el.className = tmp.className;
    el.innerHTML = tmp.innerHTML;
    el.title = tmp.title;
    el.setAttribute('aria-label', tmp.title);
    const v = dsBrightness();
    const out = el.querySelector('[data-ds-bright-val]');
    if (out) out.textContent = v === 100 ? '' : v + '%';
  };

  // ---- Custom parts: as many as you like ----
  DS_TYPES['custom.text'] = {
    group: 'sidebar', name: 'Custom text', desc: 'Your own words, with markdown (links, bold, lists…)', icon: 'text',
    slots: [...DS_TOP, ...DS_SIDE, ...DS_PAGE, ...DS_STATUS], slot: 'sidebar.foot', kind: 'block', cover: true, multiple: true,
    settings: [{ key: 'text', label: 'Text (markdown)', type: 'textarea', placeholder: 'Write anything…', def: '' }],
    el() { return dsH(`<div class="ds-custom-text" data-ds-dyn="1"></div>`); },
    update(el, item) {
      const text = (item.s && item.s.text) || '';
      const area = DS_SLOTS[item.slot] ? DS_SLOTS[item.slot].area : '';
      if (area === 'topbar' || area === 'status') {
        // a short line has no room for rich text there
        el.className = 'ds-chip ds-custom-text';
        el.textContent = text.replace(/[*_`#>]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split('\n')[0];
      } else {
        el.className = 'ds-custom-text ds-custom-block';
        el.innerHTML = text ? renderMarkdown(text) : '<p class="ds-placeholder">Custom text — open the settings to write it</p>';
      }
      el.hidden = !text;
    },
  };
  DS_TYPES['custom.link'] = {
    group: 'topbar', name: 'Custom link', desc: 'A link to any address or page', icon: 'link',
    slots: DS_ANY, slot: 'topbar.end', kind: 'icon', cover: true, multiple: true,
    settings: [
      { key: 'label', label: 'Label', type: 'text', placeholder: 'Link', def: '' },
      { key: 'url', label: 'Address', type: 'text', placeholder: 'https://… or #page-id', def: '' },
    ],
    el() { return dsH(`<a class="ds-chip ds-custom-link" data-ds-dyn="1" data-ds-link="1"></a>`); },
    update(el, item) {
      const s = item.s || {};
      const area = DS_SLOTS[item.slot] ? DS_SLOTS[item.slot].area : '';
      el.className = (area === 'sidebar' || area === 'pagehead' || area === 'pagefoot' || area === 'float' ? 'ds-row-link ds-custom-link' : 'ds-chip ds-custom-link') + (area === 'float' ? ' ds-float-link' : '');
      el.innerHTML = `${DS_ICON.link}<span>${dsAttr(s.label || 'Link')}</span>`;
      el.href = s.url || '#';
      el.hidden = !s.label && !s.url;
    },
  };
  DS_TYPES['custom.button'] = {
    group: 'topbar', name: 'Custom button', desc: 'A coloured button that opens an address', icon: 'button',
    slots: DS_ANY, slot: 'page.head', kind: 'icon', cover: true, multiple: true,
    settings: [
      { key: 'label', label: 'Label', type: 'text', placeholder: 'Get started', def: '' },
      { key: 'url', label: 'Address', type: 'text', placeholder: 'https://… or #page-id', def: '' },
    ],
    el() { return dsH(`<a class="btn btn-primary ds-custom-button" data-ds-dyn="1" data-ds-link="1"></a>`); },
    update(el, item) {
      const s = item.s || {};
      el.textContent = s.label || 'Button';
      el.href = s.url || '#';
      el.hidden = !s.label;
    },
  };

  // ---- The design record ----
  function dsValidSetting(type, key, value) {
    const def = type.settings.find(s => s.key === key);
    if (!def) return undefined;
    if (def.type === 'range') { const n = Number(value); return isNaN(n) ? def.def : Math.max(def.min, Math.min(def.max, n)); }
    if (def.type === 'toggle') return !!value;
    if (def.type === 'select') return def.options.some(o => o[0] === value) ? value : def.def;
    return String(value == null ? '' : value).slice(0, def.max || 5000);
  }
  // Fills in whatever an older or hand-edited record leaves out, and drops
  // what no longer exists. A design that comes from another file (import,
  // publish) goes through here too, so nothing unknown can reach the page.
  function normalizeDesign(raw) {
    const d = { v: 1, items: {}, order: {}, removed: {}, areas: { ...DS_DEFAULT_AREAS }, style: { ...DS_DEFAULT_STYLE } };
    const src = raw && typeof raw === 'object' ? raw : {};
    for (const k in d.areas) if (typeof src.areas === 'object' && src.areas && typeof src.areas[k] === 'boolean') d.areas[k] = src.areas[k];
    if (src.style && typeof src.style === 'object') {
      const st = src.style;
      if (DS_WIDTHS[st.width]) d.style.width = st.width;
      if (['', 'serif', 'sans', 'mono', 'persian'].includes(st.font)) d.style.font = st.font;
      if (['plain', 'card', 'banner'].includes(st.header)) d.style.header = st.header;
      const b = Number(st.brightness);
      if (!isNaN(b)) d.style.brightness = Math.max(60, Math.min(130, Math.round(b / 5) * 5));
    }
    const items = src.items && typeof src.items === 'object' ? src.items : {};
    const seen = new Set();
    for (const id of Object.keys(items)) {
      if (!id || id === '__proto__' || id === 'constructor' || id === 'prototype' || seen.size > 400) continue;
      const it = items[id];
      const type = it && DS_TYPES[it.type];
      if (!type) continue;
      const builtin = DS_BUILTIN.find(b => b.id === id);
      if (builtin && builtin.type !== it.type) continue;
      if (!builtin && !type.multiple && DS_BUILTIN.some(b => b.type === it.type)) continue;
      let slot = it.slot;
      if (!type.slots.includes(slot)) slot = builtin ? builtin.slot : (type.slot || '');
      const s = {};
      if (it.s && typeof it.s === 'object') {
        // "Show on the cover page too" is kept for every part, with or without other settings
        if (it.s.cover === true) s.cover = true;
        if (type.settings) {
          for (const def of type.settings) {
            if (it.s[def.key] !== undefined) { const v = dsValidSetting(type, def.key, it.s[def.key]); if (v !== undefined) s[def.key] = v; }
          }
        }
      }
      d.items[id] = { type: it.type, on: it.on !== false, slot, s };
      seen.add(id);
    }
    for (const b of DS_BUILTIN) {
      if (d.items[b.id]) continue;
      if (src.removed && src.removed[b.id]) { d.removed[b.id] = 1; continue; }
      d.items[b.id] = { type: b.type, on: true, slot: b.slot, s: {} };
    }
    const listed = new Set();
    for (const slot of DS_SLOT_IDS) {
      const want = src.order && Array.isArray(src.order[slot]) ? src.order[slot] : [];
      const ids = [];
      for (const id of want) {
        const it = d.items[id];
        if (it && it.slot === slot && !listed.has(id)) { ids.push(id); listed.add(id); }
      }
      // anything that belongs here but is not listed yet follows in registry order
      for (const b of DS_BUILTIN) {
        const it = d.items[b.id];
        if (it && it.slot === slot && !listed.has(b.id)) { ids.push(b.id); listed.add(b.id); }
      }
      for (const id of Object.keys(d.items)) {
        const it = d.items[id];
        if (it.slot === slot && !listed.has(id)) { ids.push(id); listed.add(id); }
      }
      d.order[slot] = ids;
    }
    return d;
  }
  const DS_DEFAULT = normalizeDesign(null);
  // A design that came from another file (import, publish, an older version)
  // is completed here, so nothing unknown reaches the page
  const getDesign = () => (state.design ? normalizeDesign(state.design) : DS_DEFAULT);
  const designIsOpen = () => document.body.classList.contains('design-mode');

  // ---- Mounting: put every part where the design says, or hide it ----
  const dsElCache = {};
  function dsFind(id) {
    let el = dsElCache[id];
    if (!el || !el.isConnected) {
      el = document.querySelector(`[data-part="${id}"]`);
      dsElCache[id] = el;
    }
    return el;
  }
  let dsFloatHolder = null;
  function dsHolders() {
    if (!dsFloatHolder || !dsFloatHolder.isConnected) {
      // A copy of this file that was exported while designing already has one
      dsFloatHolder = document.querySelector('.ds-float[data-slot="float"]');
      if (!dsFloatHolder) {
        dsFloatHolder = dsH('<div class="ds-float" data-slot="float" aria-label="Floating buttons"></div>');
        document.body.appendChild(dsFloatHolder);
      }
    }
  }
  function dsIsOn(d, item, type) {
    if (item.on === false) return false;
    // The copy shown inside the device preview has no use for it
    if (window.__LUMEN_PREVIEW__ && item.type === 'action.design') return false;
    if (type.areaDep && d.areas[type.areaDep] === false) return false;
    // A cover page is a title slide: the small print stays off it unless
    // the part itself says otherwise
    if (dsCtx.isCover && type.cover === false && !(item.s && item.s.cover)) return false;
    return true;
  }
  function mountSlot(d, slot) {
    const holder = document.querySelector(`[data-slot="${slot}"]`);
    if (!holder) return;
    const ids = d.order[slot] || [];
    const area = DS_SLOTS[slot].area;
    const grouped = area === 'pagehead' || area === 'pagefoot' || area === 'sidebar';
    const groupClass = area === 'sidebar' ? 'ds-meta-group ds-side-meta' : 'page-meta ds-meta-group';
    let group = null;
    for (const id of ids) {
      const item = d.items[id];
      const type = item && DS_TYPES[item.type];
      if (!type) continue;
      let el = dsFind(id);
      if (!el) {
        if (!type.el) continue;
        try { el = type.el(item, slot); } catch (err) { console.warn('Design part could not be built:', id, err); }
        if (!el) continue;
        el.setAttribute('data-part', id);
        dsElCache[id] = el;
      }
      if (type.editOnly) el.classList.add('editor-only');
      // A meta part borrows the look of the row it sits in
      el.classList.toggle('status-item', area === 'status' && type.kind === 'meta');
      el.classList.toggle('page-meta-item', (area === 'pagehead' || area === 'pagefoot') && type.kind === 'meta' && !el.classList.contains('ds-date'));
      // The design switches a part off through its own attribute. "hidden"
      // stays with the part itself: a date on a page without a date, or the
      // GitHub button without a repository.
      if (dsIsOn(d, item, type)) el.removeAttribute('data-ds-off');
      else el.setAttribute('data-ds-off', '1');
      if (grouped && type.kind === 'meta') {
        if (!group || !group.isConnected) {
          group = document.createElement('div');
          group.className = groupClass;
          holder.appendChild(group);
        }
        group.appendChild(el);
      } else {
        group = null;
        holder.appendChild(el);
      }
      if (type.update) { try { type.update(el, item, dsCtx); } catch (err) { console.warn('Design part failed:', id, err); } }
    }
    if (grouped) {
      holder.querySelectorAll(':scope > .ds-meta-group').forEach(g => {
        // a row left empty by an earlier pass is taken out; a row whose parts
        // are all hidden must not keep its margin
        if (!g.firstElementChild) g.remove();
        else g.hidden = !g.querySelector(':scope > :not([hidden]):not([data-ds-off])');
      });
    }
  }
  function mountDesign() {
    const d = getDesign();
    dsHolders();
    for (const slot of DS_SLOT_IDS) mountSlot(d, slot);
    for (const id of Object.keys(d.items)) {
      const item = d.items[id];
      const type = DS_TYPES[item.type];
      if (!type || type.slots.length) continue;
      const el = dsFind(id);
      if (el) { if (item.on === false) el.setAttribute('data-ds-off', '1'); else el.removeAttribute('data-ds-off'); }
    }
    // A part that is no longer in the design (taken out with the cross) leaves
    // the page. A built-in part is only switched off, so it comes back
    // unchanged; an added one is taken out of the page.
    document.querySelectorAll('[data-part]').forEach((el) => {
      if (el.closest('#dsPanel')) return;
      const id = el.getAttribute('data-part');
      if (d.items[id]) return;
      if (DS_BUILTIN.some(b => b.id === id)) el.setAttribute('data-ds-off', '1');
      else { el.remove(); delete dsElCache[id]; }
    });
    // The header and the footer disappear when nothing is shown in them
    const head = document.querySelector('#page .page-header');
    if (head) head.hidden = !head.querySelector('[data-slot="page.head"] > :not([hidden]):not([data-ds-off])');
    const foot = document.querySelector('#page .page-nav');
    if (foot) foot.hidden = !foot.querySelector('[data-slot="page.foot"] > :not([hidden]):not([data-ds-off])');
    if (typeof dsUpdateHighlights === 'function') dsUpdateHighlights();
  }

  // ---- Brightness ----
  // The value a reader picks for themselves is kept apart from the
  // document; the document's default is used until they do.
  function dsReader() {
    try { return JSON.parse(localStorage.getItem(DS_READER_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function dsSetReader(patch) {
    try {
      const r = dsReader();
      Object.assign(r, patch);
      localStorage.setItem(DS_READER_KEY, JSON.stringify(r));
    } catch (e) { /* storage blocked: the choice lasts for this visit */ }
  }
  let dsBrightOverride = null;
  function dsBrightness() {
    const own = dsBrightOverride !== null ? dsBrightOverride : dsReader().bright;
    const v = own === undefined || own === null || own === '' ? getDesign().style.brightness : Number(own);
    return isNaN(v) ? 100 : Math.max(60, Math.min(130, v));
  }
  function dsApplyBrightness() {
    let el = document.getElementById('dsBright');
    const v = dsBrightness();
    if (v === 100) { if (el) el.remove(); }
    else {
      if (!el) { el = document.createElement('div'); el.id = 'dsBright'; el.setAttribute('aria-hidden', 'true'); document.body.appendChild(el); }
      // Below 100% a black veil multiplies every colour; above, a white
      // veil blended with "screen" lifts them toward white
      el.style.background = v < 100 ? `rgba(0,0,0,${(100 - v) / 100})` : `rgba(255,255,255,${(v - 100) / 100 * 0.9})`;
      el.style.mixBlendMode = v < 100 ? 'normal' : 'screen';
    }
    document.querySelectorAll('[data-ds-bright-val]').forEach(n => { n.textContent = v === 100 ? '' : v + '%'; });
    const pop = document.getElementById('dsPop');
    if (pop && pop.dataset.kind === 'brightness') {
      const range = pop.querySelector('input[type="range"]');
      if (range && document.activeElement !== range) range.value = v;
      pop.querySelector('.ds-pop-val').textContent = v + '%';
    }
    return v;
  }
  function dsSetBrightness(v, own) {
    v = Math.max(60, Math.min(130, Math.round(v / 5) * 5));
    if (own) { dsBrightOverride = v; dsSetReader({ bright: v }); }
    else {
      // The author is setting the document's default: their own earlier
      // choice would hide it, so it is dropped
      dsBrightOverride = null;
      try { const r = dsReader(); delete r.bright; localStorage.setItem(DS_READER_KEY, JSON.stringify(r)); } catch (err) { /* ignore */ }
      dsCommit((d) => { d.style.brightness = v; }, 'Brightness');
    }
    dsApplyBrightness();
  }
  function dsResetBrightness() {
    dsBrightOverride = null;
    try { const r = dsReader(); delete r.bright; localStorage.setItem(DS_READER_KEY, JSON.stringify(r)); } catch (e) { /* ignore */ }
    dsApplyBrightness();
  }

  // ---- Small floating box (brightness slider) ----
  function dsClosePop() {
    const pop = document.getElementById('dsPop');
    if (pop) pop.remove();
  }
  function dsOpenPop(anchor, kind, build) {
    dsClosePop();
    const pop = dsH('<div class="ds-pop" id="dsPop" role="dialog"></div>');
    pop.dataset.kind = kind;
    build(pop);
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const below = r.bottom + 8;
    pop.style.top = (below + pop.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - pop.offsetHeight - 8) : below) + 'px';
    const rightEdge = document.body.classList.contains('design-mode') && r.right > window.innerWidth - 360 ? window.innerWidth - 352 : window.innerWidth - 8;
    pop.style.left = Math.max(8, Math.min(r.left, rightEdge - pop.offsetWidth)) + 'px';
    const range = pop.querySelector('input[type="range"]');
    if (range) range.focus({ preventScroll: true });
    // The next click anywhere else closes it
    setTimeout(() => document.addEventListener('pointerdown', dsPopAway), 0);
    return pop;
  }
  function dsPopAway(e) {
    const pop = document.getElementById('dsPop');
    if (pop && !pop.contains(e.target)) dsClosePop();
  }
  function dsOpenBrightness(anchor) {
    dsOpenPop(anchor, 'brightness', (pop) => {
      pop.innerHTML = `<div class="ds-pop-title">Brightness</div>
        <div class="ds-pop-row"><span>60%</span><input type="range" min="60" max="130" step="5" value="${dsBrightness()}" aria-label="Brightness"><span>130%</span></div>
        <div class="ds-pop-foot"><span class="ds-pop-val">${dsBrightness()}%</span><button type="button" class="ds-pop-reset">Reset</button></div>`;
      const range = pop.querySelector('input');
      // While the slider moves only the look changes; on release the choice is kept
      range.addEventListener('input', () => { dsBrightOverride = Number(range.value); dsApplyBrightness(); });
      range.addEventListener('change', () => dsSetBrightness(Number(range.value), !designIsOpen()));
      pop.querySelector('.ds-pop-reset').addEventListener('click', dsResetBrightness);
    });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dsClosePop(); }, true);

  // ---- Actions of the button parts ----
  async function dsShare() {
    const page = state.pages.find(p => p.id === state.currentPageId);
    const url = location.href.split('#')[0] + '#' + (state.currentPageId || '');
    const title = `${page ? page.title + ' — ' : ''}${state.doc.name || 'Lumen'}`;
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('Link copied to the clipboard', '🔗'); }
    catch (e) { toast('Could not copy the link', '⚠'); }
  }
  function dsFullscreen() {
    if (document.fullscreenElement) { document.exitFullscreen && document.exitFullscreen(); return; }
    const root = document.documentElement;
    if (root.requestFullscreen) root.requestFullscreen().catch(() => toast('Full screen is not available here', '⚠'));
    else toast('Full screen is not available here', '⚠');
  }
  // A custom address: "#page-id" opens a page of this document, anything
  // else opens in a new tab
  function dsOpenUrl(url) {
    const m = String(url || '').match(/^#([A-Za-z0-9_-]+)$/);
    if (m && state.pages.some(p => p.id === m[1])) { go(m[1]); return; }
    if (/^(https?:|mailto:|tel:)/i.test(url || '')) window.open(url, '_blank', 'noopener,noreferrer');
    else if (url) toast('This address cannot be opened from here', '⚠');
  }
  function dsRunAction(act, el, e) {
    const type = DS_TYPES['action.' + act];
    const a = DS_ACTIONS[act];
    if (!a) return;
    if (a.popover) { a.run(el); return; }
    if (a.control === 'textsize') return;
    a.run(el, e);
  }
  // While the panel is open a click on the page picks the part it landed on
  // instead of pressing it (so "Delete page" is never hit by accident).
  // Moving around stays possible: links between pages, the brand and the
  // search field keep working.
  // Returns true when the click was swallowed.
  function dsDesignClick(e) {
    if (e._ds) return true;
    const part = e.target.closest('[data-part]');
    if (!part || part.closest('#dsPanel')) return false;
    e._ds = 1;
    dsSelect(part.dataset.part);
    // The Design button itself leaves Design mode again
    if (part.dataset.part === 'top.design') { closeDesign(); return true; }
    if (e.target.closest('a[data-page], a.internal-link, .page-nav-link, #brandHome, input, .ds-float a')) return true;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  const dsDesignSwallow = (e) => dsUI.open && !e.target.closest('#dsPanel') && dsDesignClick(e);
  // One listener for every button part (they are created and moved all the time)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ds-act]');
    if (!btn) return;
    if (dsDesignSwallow(e)) return;
    const act = btn.dataset.dsAct;
    if (act === 'edit') { e.preventDefault(); openEditor(state.currentPageId); return; }
    if (act === 'delete') { e.preventDefault(); deletePage(state.currentPageId); return; }
    if (act === 'font') { e.preventDefault(); setFont(Math.max(13, Math.min(22, state.settings.font + Number(btn.dataset.delta)))); return; }
    if (act === 'brightness') { e.preventDefault(); dsOpenBrightness(btn); return; }
    e.preventDefault();
    e._ds = 1;            // handled here: the listeners below must not take it again
    dsRunAction(act, btn, e);
  }, true);
  // Links of the custom and page-footer parts
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ds-link], .page-nav-link[data-nav], .page-breadcrumb .internal-link');
    if (!a) return;
    if (dsDesignSwallow(e)) return;
    const nav = a.dataset.nav;
    if (nav) {
      e.preventDefault();
      const idx = state.pages.findIndex(p => p.id === state.currentPageId);
      const target = state.pages[idx + (nav === 'next' ? 1 : -1)];
      if (target) go(target.id);
      return;
    }
    if (a.classList.contains('internal-link')) { e.preventDefault(); go(a.dataset.page); return; }
    e.preventDefault();
    dsOpenUrl(a.getAttribute('href'));
  }, true);
  // Everything else on the page (titles, the list of pages, the background…)
  document.addEventListener('click', (e) => { dsDesignSwallow(e); }, true);
  // Enter on a focused button part would press it just like a click
  document.addEventListener('keydown', (e) => {
    if (!dsUI.open || (e.key !== 'Enter' && e.key !== ' ')) return;
    const part = e.target.closest && e.target.closest('[data-part]');
    if (part && !part.closest('#dsPanel') && e.target.closest('[data-ds-act], button')) { e.preventDefault(); e.stopPropagation(); dsSelect(part.dataset.part); }
  }, true);
  // Wheel over the brightness button adjusts it, as on a photo viewer
  document.addEventListener('wheel', (e) => {
    const btn = e.target.closest('[data-ds-act="brightness"]');
    if (!btn || e.deltaY === 0) return;
    e.preventDefault();
    const range = document.getElementById('dsPop') && document.getElementById('dsPop').dataset.kind === 'brightness' ? document.getElementById('dsPop').querySelector('input') : null;
    if (range) { range.value = Number(range.value) - Math.sign(e.deltaY) * 5; dsBrightOverride = Number(range.value); dsApplyBrightness(); return; }
    dsSetBrightness(dsBrightness() - Math.sign(e.deltaY) * 5, !designIsOpen());
  }, { passive: false, capture: true });

  // ---- Dates in the editor ----
  function fillEditorDates(page) {
    const c = document.getElementById('editorCreated');
    const u = document.getElementById('editorUpdated');
    if (!c || !u) return;
    c.value = dsDateToInput(page && page.createdAt);
    u.value = dsDateToInput(page && page.updatedAt);
  }
  // Called by saveEditorPage: keeps what the author typed, and stamps
  // "updated" with the save itself
  function applyEditorDates(p, isNew) {
    const c = document.getElementById('editorCreated');
    const u = document.getElementById('editorUpdated');
    if (!c || !u) return;
    const now = Date.now();
    const typedCreated = dsDateFromInput(c.value);
    if (typedCreated) p.createdAt = typedCreated;        // typed: that is the date
    else if (isNew) p.createdAt = now;                   // a new page starts now
    else if (dsDateToInput(p.createdAt)) delete p.createdAt; // cleared on purpose
    // "Updated" follows the save, unless the author typed a date
    p.updatedAt = dsDateFromInput(u.value) || now;
  }

  // ---- Applying the design to the page ----
  const DS_AREA_KEYS = ['topbar', 'sidebar', 'pagehead', 'pagefoot', 'status', 'float', 'toc'];
  function applyDesign(repanel) {
    const d = getDesign();
    const body = document.body;
    for (const a of DS_AREA_KEYS) body.setAttribute('data-ds-area-' + a, d.areas[a] === false ? '0' : '1');
    const st = d.style;
    document.documentElement.style.setProperty('--content-max', DS_WIDTHS[st.width] || DS_WIDTHS.normal);
    body.setAttribute('data-ds-font', st.font || '');
    body.setAttribute('data-ds-header', st.header || 'plain');
    mountDesign();
    dsApplyBrightness();
    if (repanel !== false && dsUI.open && typeof renderDesignPanel === 'function') renderDesignPanel();
  }

  // ---- Changes (each one can be undone) ----
  const dsUI = { open: false, tab: 'layout', selected: '', hover: '', device: 'desktop', query: '' };
  const dsHistory = [];
  const dsFuture = [];
  const DS_HISTORY_MAX = 80;
  function dsPushHistory() {
    dsHistory.push(JSON.stringify(state.design || null));
    if (dsHistory.length > DS_HISTORY_MAX) dsHistory.shift();
    dsFuture.length = 0;
  }
  // `change(d)` edits a working copy; the result is saved and shown at once
  function dsCommit(change, label) {
    dsPushHistory();
    const d = normalizeDesign(state.design);
    change(d);
    state.design = normalizeDesign(d);
    save();
    applyDesign();
    if (label && typeof toast === 'function') toast(label);
  }
  function dsUndo() {
    if (!dsHistory.length) { toast('Nothing to undo'); return; }
    dsFuture.push(JSON.stringify(state.design || null));
    state.design = JSON.parse(dsHistory.pop());
    state.design = state.design ? normalizeDesign(state.design) : null;
    save();
    applyDesign();
  }
  function dsRedo() {
    if (!dsFuture.length) { toast('Nothing to redo'); return; }
    dsHistory.push(JSON.stringify(state.design || null));
    state.design = normalizeDesign(JSON.parse(dsFuture.pop()));
    save();
    applyDesign();
  }
  function dsSelect(id) {
    dsUI.selected = id || '';
    if (typeof renderDesignPanel === 'function') renderDesignPanel();
    if (typeof dsUpdateHighlights === 'function') dsUpdateHighlights();
  }

  // ---- Open / close ----
  function openDesign() {
    if (designIsOpen()) return;
    const editor = $('#editorOverlay');
    if (editor.classList.contains('open')) {
      if (editorIsDirty()) { toast('Save or discard the page before designing', '✏'); return; }
      closeEditor(true);
    }
    // the page underneath should be fully visible
    document.body.classList.remove('reading-mode');
    const modal = document.querySelector('.modal-overlay.open');
    if (modal) closeModal(modal.id);
    if ($('#cmdOverlay').classList.contains('open')) closeCmd();
    if ($('#gridView').classList.contains('open')) closeGrid();
    toggleMoreMenu(false);
    closeSearch();
    dsUI.open = true;
    document.body.classList.add('design-mode');
    if (typeof ensureDesignPanel === 'function') ensureDesignPanel();
    if (typeof renderDesignPanel === 'function') renderDesignPanel();
    if (typeof dsStartHighlightLoop === 'function') dsStartHighlightLoop();
    const first = document.querySelector('#dsPanel [data-ds-tab]');
    if (first) first.focus({ preventScroll: true });
  }
  function closeDesign() {
    if (!designIsOpen()) return;
    dsUI.open = false;
    dsUI.hover = '';
    dsUI.selected = '';
    dsUI.device = 'desktop';
    document.body.classList.remove('design-mode');
    dsClosePop();
    document.querySelectorAll('#dsHighlight, #dsPreview').forEach(n => n.remove());
    if (typeof dsStopHighlightLoop === 'function') dsStopHighlightLoop();
    const btn = document.querySelector('[data-part="top.design"] button, [data-part="top.design"]');
    if (btn) btn.focus({ preventScroll: true });
  }
  function toggleDesign() { if (designIsOpen()) closeDesign(); else openDesign(); }

  // ---- Live updates inside the device preview ----
  // The preview is a second copy of this file in a frame (see the panel).
  // It listens for the design and the page to show, so it follows every
  // change without being reloaded.
  if (window.__LUMEN_PREVIEW__) {
    window.addEventListener('message', (e) => {
      const data = e.data || {};
      if (data.lumenDesign) {
        state.design = data.lumenDesign ? normalizeDesign(data.lumenDesign) : null;
        save();
        applyDesign();
      }
      if (data.lumenPage && data.lumenPage !== state.currentPageId && state.pages.some(p => p.id === data.lumenPage)) go(data.lumenPage);
    });
  }
