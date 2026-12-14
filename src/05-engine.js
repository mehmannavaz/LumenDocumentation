/* ============================================================
   LUMEN ENGINE
   ============================================================ */

const Lumen = (() => {
  const STORAGE_KEY = 'lumen-docs-v1';
  const SETTINGS_KEY = 'lumen-settings';
  const VERSIONS_KEY = 'lumen-versions';
  const MAX_VERSIONS = 15;

  // -------- Default documentation content (substantial demo) --------
  // Read lazily from window.__LUMEN_DEFAULT_PAGES__ which is set by a script
  // tag further down the document. Reading lazily (not at IIFE parse time)
  // is essential because the pages script runs AFTER this engine script.
  const getDefaultDocs = () => (window.__LUMEN_DEFAULT_PAGES__ || []);
  // Which Lumen build this file is. A published copy of the application is
  // uploaded again only when the build changes (see the publish module).
  const LUMEN_BUILD = '1.3.15';

  // -------- State --------
  const state = {
    pages: [],
    currentPageId: null,
    settings: {
      theme: 'midnight',
      font: 16,
      // v1.3.10 — Auto (per block) is the default: every paragraph follows its
      // own text, Persian/Arabic blocks read right-to-left, the rest LTR.
      dir: 'auto',
      // false until the profile has been moved to that default once (see load)
      autoDirDefault: false,
      density: 'comfortable',
      // --- new settings (v1.1) ---
      viewMode: false,          // read-only mode for viewers
      accent: '',               // custom accent color ('' = theme default)
      customCss: '',            // user CSS applied on top of everything
      compressImages: true,     // downscale large images on upload
      dateOrder: 'auto',        // D/M vs M/D for ambiguous dates like 12/10/2026
      dates: true,              // recognise dates in page text (v1.3)
      // v1.3.8 — private / pages / publishedAt drive the one-click publish; the token never leaves this browser
      sync: { repo: '', branch: 'main', path: 'lumen-data.json', token: '', auto: false, private: false, pages: true, publishedAt: '' },
      ai: { endpoint: '', model: '', key: '' },
    },
    doc: {
      name: 'Lumen',
      description: 'A single-file static documentation engine',
      version: '1.3.15',
      author: '',
      icon: '✦',
    },
    bookmarks: [],
    history: [],
    annotations: {},
    lastVisited: {},
    // v1.3.15 — Design mode: which parts are shown, where and how (see 05b-design.js)
    design: null,
    // v1.3.15 — what GitHub last held and which look this browser had then.
    // They tell "the published version is newer" apart from "edited here".
    syncBase: '',
    lookBase: '',
    freshBoot: false,      // this browser has no stored pages: it follows the published version
    prevVisit: 0,           // time of the visit before this one (status bar)
    searchIndex: [],
  };

  // -------- Version snapshots (document history) --------
  let versions = [];

  // -------- DOM refs --------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  // -------- Utilities --------
  const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const slugify = (s) => s.toLowerCase().trim().replace(/[^\w\u0600-\u06FF\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '') || 'page-' + Date.now();
  const toPersian = (n) => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const wordCount = (text) => (text.match(/\S+/g) || []).length;
  const readingTime = (text) => Math.max(1, Math.ceil(wordCount(text) / 220));
  const escapeHtml = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // Inline icons for the page header and meta row — they inherit the text colour
  const svgIcon = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const ICON = {
    file: svgIcon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'),
    clock: svgIcon('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
    pen: svgIcon('<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>'),
    trash: svgIcon('<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
  };
  ICON.edit = ICON.pen;

  // Auto-detect text direction based on character content.
  // Returns 'rtl' if the text has more RTL characters (Persian/Arabic/Hebrew) than LTR, else 'ltr'.
  function detectDirection(text) {
    const rtlChars = text.match(/[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g);
    const ltrChars = text.match(/[a-zA-Z]/g);
    const rtlCount = rtlChars ? rtlChars.length : 0;
    const ltrCount = ltrChars ? ltrChars.length : 0;
    return rtlCount > ltrCount ? 'rtl' : 'ltr';
  }

  // -------- Persistence --------
  // Pages/bookmarks/settings live in localStorage (small).
  // Uploaded files (base64 media) live in IndexedDB (large, ~unlimited quota)
  // and are mirrored into the in-memory `fileStore` map for fast rendering.
  // This split fixes the old "uploads blow the 5MB localStorage limit" bug.

  // ---- IndexedDB file store ----
  const FileDB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
        const req = indexedDB.open('lumen-files', 1);
        req.onupgradeneeded = () => { req.result.createObjectStore('files'); };
        req.onsuccess = () => { this._db = req.result; resolve(this._db); };
        req.onerror = () => reject(req.error);
      });
    },
    async put(id, rec) {
      try {
        const db = await this.open();
        await new Promise((resolve, reject) => {
          const r = db.transaction('files', 'readwrite').objectStore('files').put(rec, id);
          r.onsuccess = () => resolve();
          r.onerror = () => reject(r.error);
        });
      } catch (e) { console.warn('FileDB.put failed:', e); }
    },
    async del(id) {
      try {
        const db = await this.open();
        await new Promise((resolve, reject) => {
          const r = db.transaction('files', 'readwrite').objectStore('files').delete(id);
          r.onsuccess = () => resolve();
          r.onerror = () => reject(r.error);
        });
      } catch (e) { /* best-effort */ }
    },
    async clear() {
      try {
        const db = await this.open();
        await new Promise((resolve, reject) => {
          const r = db.transaction('files', 'readwrite').objectStore('files').clear();
          r.onsuccess = () => resolve();
          r.onerror = () => reject(r.error);
        });
      } catch (e) { /* best-effort */ }
    },
    async all() {
      try {
        const db = await this.open();
        return await new Promise((resolve, reject) => {
          const out = {};
          const r = db.transaction('files', 'readonly').objectStore('files').openCursor();
          r.onsuccess = () => {
            const cur = r.result;
            if (cur) { out[cur.key] = cur.value; cur.continue(); }
            else resolve(out);
          };
          r.onerror = () => reject(r.error);
        });
      } catch (e) { return {}; }
    },
  };

  let saveWarned = false;
  function save() {
    // v1.3.15 — the copy shown inside the device preview never writes to the storage
    if (window.__LUMEN_PREVIEW__) return;
    try {
      // v1.3.15 — the settings go first. They are small and they hold the
      // keys; when the storage is full, the pages below are what fails,
      // never the token.
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        pages: state.pages,
        bookmarks: state.bookmarks,
        annotations: state.annotations,
        lastVisited: state.lastVisited,
        doc: state.doc,
        design: state.design || null,
        syncBase: state.syncBase || '',
        lookBase: state.lookBase || '',
        // NOTE: fileStore intentionally NOT here anymore — it lives in IndexedDB.
      }));
      saveWarned = false;
    } catch (e) {
      console.warn('Save failed:', e);
      if (!saveWarned) {
        saveWarned = true;
        toast('⚠ Could not save — browser storage is full. Export a backup and remove large pages.', '⚠');
      }
    }
  }

  function load() {
    // localStorage can throw on opaque origins (blob: previews, sandboxed
    // iframes) — read it separately so the EMBEDDED boot path (exported
    // HTML files) still works when storage is blocked.
    let data = {};
    try { data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
    catch (e) { data = {}; }
    try {
      // If no saved pages, check for embedded doc meta (from an exported HTML)
      if (!data.pages || !data.pages.length) {
        if (window.__LUMEN_DOC_META__) Object.assign(state.doc, window.__LUMEN_DOC_META__);
        if (window.__LUMEN_DEFAULT_SETTINGS__) Object.assign(state.settings, window.__LUMEN_DEFAULT_SETTINGS__);
        if (window.__LUMEN_FILE_STORE__) {
          Object.assign(fileStore, window.__LUMEN_FILE_STORE__);
          fileStoreHydration = persistFileStore(); // move embedded files into IndexedDB
        }
        state.pages = getDefaultDocs().slice();
      } else {
        state.pages = data.pages;
      }
      state.bookmarks = data.bookmarks || [];
      state.annotations = data.annotations || {};
      state.lastVisited = data.lastVisited || {};
      if (data.doc) Object.assign(state.doc, data.doc);
      // v1.3.15 — the design travels with the pages: the saved one, else the one embedded in this file
      state.design = data.design && typeof data.design === 'object' ? data.design
        : (window.__LUMEN_DESIGN__ && typeof window.__LUMEN_DESIGN__ === 'object' ? JSON.parse(JSON.stringify(window.__LUMEN_DESIGN__)) : null);
      state.syncBase = data.syncBase || '';
      state.lookBase = data.lookBase || '';
      // No stored pages: this browser starts from what is embedded in this
      // file (or from the published version, see bootSiteSync).
      state.freshBoot = !data.pages || !data.pages.length;
      // MIGRATION: older versions kept base64 files inside localStorage —
      // move them to IndexedDB once, then strip them from the localStorage copy.
      if (data.fileStore && Object.keys(data.fileStore).length) {
        Object.assign(fileStore, data.fileStore);
        fileStoreHydration = persistFileStore().then(() => {
          try {
            const clean = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
            delete clean.fileStore;
            localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
          } catch (e) { /* best-effort */ }
        });
      }
    } catch (e) {
      console.warn('Load failed, using defaults:', e);
      state.pages = getDefaultDocs().slice();
    }
    // Settings load separately — blocked storage must not wipe them
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      // Deep-merge the nested setting groups so partial stored settings don't wipe defaults
      ['sync', 'ai'].forEach(k => {
        if (s[k] && typeof s[k] === 'object') s[k] = { ...state.settings[k], ...s[k] };
      });
      Object.assign(state.settings, s);
    } catch (e) { /* storage blocked — keep defaults / embedded settings */ }
    // A key that a failed or partial write lost comes back from its own copy
    restoreSecrets();
    // v1.3.10 — Auto (per block) replaced LTR as the default direction. A
    // profile written by an older version cannot tell a chosen LTR from the
    // old default, so it is moved to Auto once (the same goes for the
    // settings embedded in a file exported by one). RTL is never a default:
    // it was picked on purpose and is kept. A fresh profile is already Auto.
    if (!state.settings.autoDirDefault) {
      if (state.settings.dir !== 'rtl') state.settings.dir = 'auto';
      state.settings.autoDirDefault = true;
    }
  }

  // Write every in-memory file into IndexedDB (used on import / migration / embedded boot)
  async function persistFileStore() {
    const ids = Object.keys(fileStore);
    for (const id of ids) await FileDB.put(id, fileStore[id]);
  }

  // Remove files that are no longer referenced by any page (garbage collection)
  async function gcFiles() {
    const used = new Set();
    state.pages.forEach(p => {
      const m = (p.content || '').match(/file:\/\/([a-z0-9]+)/g) || [];
      m.forEach(ref => used.add(ref.slice(7)));
    });
    const ids = Object.keys(fileStore);
    for (const id of ids) {
      if (!used.has(id)) {
        delete fileStore[id];
        await FileDB.del(id);
      }
    }
  }

  // -------- Version snapshots (documents act like code) --------
  function loadVersions() {
    try { versions = JSON.parse(localStorage.getItem(VERSIONS_KEY) || '[]'); }
    catch (e) { versions = []; }
  }
  function saveVersions() {
    // Quota-safe: if it doesn't fit, drop the oldest snapshot and retry
    while (true) {
      try { localStorage.setItem(VERSIONS_KEY, JSON.stringify(versions)); return; }
      catch (e) {
        if (versions.length > 1) versions.pop();
        else { try { localStorage.removeItem(VERSIONS_KEY); } catch (_) {} versions = []; return; }
      }
    }
  }
  function snapshot(label) {
    loadVersions();
    versions.unshift({
      id: 'v' + Date.now().toString(36),
      ts: Date.now(),
      label: label || 'Manual snapshot',
      pageCount: state.pages.length,
      wordCount: state.pages.reduce((s, p) => s + wordCount(p.content || ''), 0),
      data: {
        pages: JSON.parse(JSON.stringify(state.pages)),
        doc: { ...state.doc },
        bookmarks: [...state.bookmarks],
        design: state.design ? JSON.parse(JSON.stringify(state.design)) : null,
      },
    });
    if (versions.length > MAX_VERSIONS) versions.length = MAX_VERSIONS;
    saveVersions();
  }
  function openVersions() {
    loadVersions();
    const list = $('#versionsList');
    if (!list) return;
    if (!versions.length) {
      list.innerHTML = '<div class="version-empty">No snapshots yet. Snapshots are created automatically before destructive actions (delete, import, reset, apply remote update), or manually with the button above.</div>';
    } else {
      list.innerHTML = versions.map(v => `
        <div class="version-item" data-id="${v.id}">
          <div class="version-info">
            <div class="version-label">${escapeHtml(v.label)}</div>
            <div class="version-meta">${timeAgo(v.ts)} · ${v.pageCount} pages · ${v.wordCount.toLocaleString()} words</div>
          </div>
          <div class="version-actions">
            <button class="btn" data-restore="${v.id}">Restore</button>
            <button class="btn" data-delversion="${v.id}" title="Delete snapshot" aria-label="Delete snapshot">✕</button>
          </div>
        </div>`).join('');
      list.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', () => restoreVersion(b.dataset.restore)));
      list.querySelectorAll('[data-delversion]').forEach(b => b.addEventListener('click', () => {
        versions = versions.filter(v => v.id !== b.dataset.delversion);
        saveVersions();
        openVersions();
      }));
    }
    openModal('versionsModal');
  }
  async function restoreVersion(id) {
    const v = versions.find(x => x.id === id);
    if (!v) return;
    const ok = await uiConfirm({
      title: 'Restore this snapshot?',
      message: `“${v.label}” (${v.pageCount} pages) will replace the current pages. The current state is snapshotted first, so nothing is lost.`,
      okLabel: 'Restore',
    });
    if (!ok) return;
    snapshot('Auto — before restore');
    state.pages = JSON.parse(JSON.stringify(v.data.pages));
    if (v.data.doc) state.doc = { ...v.data.doc };
    state.bookmarks = (v.data.bookmarks || []).slice();
    // v1.3.15 — a snapshot from before Design mode has no design: the current one stays
    if (v.data.design !== undefined) state.design = v.data.design ? JSON.parse(JSON.stringify(v.data.design)) : null;
    applyDocSettings();
    applyDesign();
    buildSearchIndex();
    save();
    gcFiles();
    renderSidebar();
    go(state.pages[0] ? state.pages[0].id : null);
    closeModal('versionsModal');
    toast('Restored: ' + v.label, '⏱');
  }

  // -------- Document metadata --------
  function applyDocSettings() {
    const brandText = document.querySelector('.brand-text');
    const brandVersion = document.querySelector('.brand-version');
    const brandDot = document.querySelector('.brand-dot');
    if (brandText) brandText.textContent = state.doc.name || 'Lumen';
    if (brandVersion) brandVersion.textContent = state.doc.version ? 'v' + state.doc.version : '';
    const brandHome = document.getElementById('brandHome');
    if (brandHome) brandHome.href = state.pages[0] ? '#' + state.pages[0].id : '#';
    // brand-dot is a colored circle, leave it alone
    document.title = state.doc.name + (state.doc.description ? ' · ' + state.doc.description : '');
    let metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', state.doc.description || state.doc.name);
    const loadingText = document.querySelector('.loading-text');
    if (loadingText) loadingText.textContent = 'Loading ' + (state.doc.name || 'Lumen');
    const loaderBrand = document.querySelector('.loader-brand');
    if (loaderBrand) loaderBrand.textContent = (state.doc.name || 'LUMEN').toUpperCase() + ' · DOCUMENTATION';
    // Update settings inputs if they exist
    const docNameInput = $('#docName');
    const docDescInput = $('#docDesc');
    const docVersionInput = $('#docVersion');
    const docAuthorInput = $('#docAuthor');
    const docIconInput = $('#docIcon');
    if (docNameInput) docNameInput.value = state.doc.name;
    if (docDescInput) docDescInput.value = state.doc.description;
    if (docVersionInput) docVersionInput.value = state.doc.version;
    if (docAuthorInput) docAuthorInput.value = state.doc.author;
    if (docIconInput) docIconInput.value = state.doc.icon;
  }

  function setDocField(field, value) {
    state.doc[field] = value;
    applyDocSettings();
    save();
  }

  // -------- Markdown rendering with custom extensions --------
  function configureMarked() {
    const renderer = new marked.Renderer();
    renderer.heading = (text, level, raw, slugger) => {
      // marked v4 passes a Slugger as 4th arg — it dedupes repeated headings
      const id = slugger ? slugger.slug(raw) : slugify(raw);
      // Anchor links carry "pageId,anchor" so they also work from the editor
      // preview and in shared / exported copies
      const pid = state.currentPageId || '';
      return `<h${level} id="${id}"><a class="anchor" href="#${pid},${id}" aria-label="Link to this section"></a>${text}</h${level}>`;
    };
    const originalLink = renderer.link.bind(renderer);
    renderer.link = (href, title, text) => {
      if (href && href.startsWith('page://')) {
        const id = href.slice(7);
        return `<a href="#${id}" class="internal-link" data-page="${id}">${text}</a>`;
      }
      if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
        return `<a href="${href}" title="${title || ''}" target="_blank" rel="noopener" class="external-link">${text}<span class="ext-icon"> ↗</span></a>`;
      }
      return originalLink(href, title, text);
    };
    const originalCode = renderer.code.bind(renderer);
    renderer.code = (code, lang) => {
      if (lang === 'mermaid') {
        return `<div class="mermaid">${code}</div>`;
      }
      if (lang === 'datatable') {
        return `<div class="datatable" data-csv="${encodeURIComponent(code)}"></div>`;
      }
      // v1.3.2 — executable curl: ```curl blocks become fetch runners
      if (lang === 'curl') {
        return curlRunnerHtml(code);
      }
      const language = lang && window.hljs && hljs.getLanguage(lang) ? lang : 'plaintext';
      try {
        const highlighted = window.hljs ? hljs.highlight(code, { language, ignoreIllegals: true }).value : escapeHtml(code);
        const label = lang ? `<span class="code-lang">${lang}</span>` : '';
        return `<pre><code class="hljs language-${language}">${highlighted}</code>${label}<button class="copy-btn" data-code="${encodeURIComponent(code)}" title="Copy">⎘</button></pre>`;
      } catch (e) {
        return `<pre><code>${escapeHtml(code)}</code></pre>`;
      }
    };
    const originalParagraph = renderer.paragraph.bind(renderer);
    renderer.paragraph = (text) => {
      // v1.3.2 — explicit date/time wrappers become chips.
      // The source text itself holds Date(12/1/01) / Time(13:00) — written
      // there by the auto-pattern editor pass, or by hand. Removing the
      // wrapper in the source removes the special rendering.
      text = text.replace(/\bDate\(([^()\n]{2,32})\)/g, (m, inner) => smartDateChip(inner));
      text = text.replace(/\bTime\(([^()\n]{2,32})\)/g, (m, inner) => smartTimeChip(inner));
      // Convert inline badges: [badge:success:Label]
      text = text.replace(/\[badge:(success|info|warning|danger|neutral):([^\]]+)\]/g, (m, type, label) => `<span class="badge badge-${type}">${label}</span>`);
      // Convert inline kbd: [kbd:Ctrl+K]
      text = text.replace(/\[kbd:([^\]]+)\]/g, (m, keys) => `<span class="kbd-group">${keys.split('+').map(k => `<kbd>${k}</kbd>`).join('')}</span>`);
      return originalParagraph(text);
    };
    marked.setOptions({
      renderer,
      breaks: true,
      gfm: true,
      headerIds: false,
      mangle: false,
      smartLists: true,
    });
  }

  // Pre-process markdown for custom blocks (callouts, details, cards)
  // Storage for math equations extracted during preprocessing
  // (so marked doesn't touch them, and KaTeX can render them after)
  const mathStore = [];
  let mathStoreIdx = 0;

  function preprocessMarkdown(md) {
    // Reset math store on each render
    mathStore.length = 0;
    mathStoreIdx = 0;

    // ---- STEP 1: protect code FIRST ----
    // Fenced code blocks and inline code spans are extracted before any block
    // transformation runs, so :::syntax shown inside code examples (like the
    // "Syntax" sections of the docs) is displayed verbatim instead of being
    // rendered as a real block.
    const codeBlocks = [];
    md = md.replace(/```[\s\S]*?```/g, (m) => {
      const idx = codeBlocks.length;
      codeBlocks.push(m);
      return `\u0000CODEBLOCK${idx}\u0000`;
    });
    const codeSpans = [];
    md = md.replace(/`[^`\n]+`/g, (m) => {
      const idx = codeSpans.length;
      codeSpans.push(m);
      return `\u0000CODESPAN${idx}\u0000`;
    });

    // ---- STEP 2: block extensions ----
    // All block openers are anchored to the start of a line (^... with /gm),
    // so mentioning ":::flow" in a heading or mid-sentence never triggers a block.

    // v1.3.6 — PDF embed: :::pdf\nfile://ID\n::: → a viewer frame.
    // The src stays a short data-pdf reference; initializePdfViewers()
    // resolves it to a blob URL for the iframe (data: PDFs don't load
    // inside <embed> in Chromium, and file: is stripped by the sanitizer).
    md = md.replace(/^:::pdf[ \t]*\n[ \t]*(file:\/\/[a-z0-9]+)[ \t]*\n(?:^:::[ \t]*(.*)$)?/gm, (m, ref) => {
      const nm = (window.fileStoreNameForPdf && window.fileStoreNameForPdf(ref)) || 'document.pdf';
      return `<div class="pdf-viewer" data-pdf="${ref}"><div class="pdf-bar"><span class="pdf-name">📄 ${nm}</span><button type="button" class="pdf-open">↗ Open</button><button type="button" class="pdf-save">⬇ Save</button></div><iframe class="pdf-frame" title="PDF document"></iframe></div>`;
    });

    // v1.3.7 — one-line form: :::pdf file://ID ::: (typed by hand)
    md = md.replace(/^:::pdf[ \t]+(file:\/\/[a-z0-9]+)[ \t]*:::[ \t]*$/gm, (m, ref) => {
      const nm = (window.fileStoreNameForPdf && window.fileStoreNameForPdf(ref)) || 'document.pdf';
      return `<div class="pdf-viewer" data-pdf="${ref}"><div class="pdf-bar"><span class="pdf-name">📄 ${escapeHtml(nm)}</span><button type="button" class="pdf-open">↗ Open</button><button type="button" class="pdf-save">⬇ Save</button></div><iframe class="pdf-frame" title="PDF document"></iframe></div>`;
    });

    // Callouts: :::tip / :::info / :::warning / :::danger / :::quote
    md = md.replace(/^:::(tip|info|warning|danger|quote)[ \t]*\n([\s\S]*?)^:::[ \t]*$/gm, (m, type, body) => {
      const icons = { tip: '✓', info: 'i', warning: '!', danger: '✕', quote: '"' };
      const titles = { tip: 'Tip', info: 'Note', warning: 'Warning', danger: 'Important', quote: 'Quote' };
      const b = (body || '').trim();
      return `<div class="callout callout-${type}"><div class="callout-title"><span class="callout-icon">${icons[type]}</span>${titles[type]}</div><div class="callout-body">${marked.parseInline ? marked.parseInline(b) : b}</div></div>`;
    });

    // Cards: :::card-grid\n:::card Title\n...body...\n:::\n:::
    md = md.replace(/^:::card-grid[ \t]*\n([\s\S]*?)\n:::[ \t]*\n:::(?![ \t]*card)/gm, (m, inner) => {
      const fullInner = inner + '\n:::';
      const cards = fullInner.match(/:::card\s+([^\n]+)\s*\n([\s\S]*?):::/g) || [];
      const cardsHtml = cards.map(c => {
        const match = c.match(/:::card\s+([^\n]+)\s*\n([\s\S]*?):::/);
        if (!match) return '';
        const title = match[1].trim();
        const body = match[2].trim();
        return `<div class="card"><div class="card-title">${title}</div><div class="card-body">${marked.parse(body)}</div></div>`;
      }).join('');
      return `<div class="card-grid">${cardsHtml}</div>`;
    });

    // Swagger / OpenAPI: :::swagger\n{json or url}\n:::
    md = md.replace(/^:::swagger[ \t]*\n([\s\S]*?)^:::[ \t]*$/gm, (m, body) => {
      const trimmed = (body || '').trim();
      if (!trimmed) return '<div class="swagger-error">Empty swagger block</div>';
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return `<div class="swagger-container" data-spec-url="${escapeHtml(trimmed)}"><div class="swagger-loading">Loading API spec…</div></div>`;
      }
      return `<div class="swagger-container" data-spec="${encodeURIComponent(trimmed)}"><div class="swagger-loading">Loading API spec…</div></div>`;
    });

    // Image slider: :::slider\n![alt](url)\n:::
    md = md.replace(/^:::slider[ \t]*\n([\s\S]*?)^:::[ \t]*$/gm, (m, body) => {
      const lines = (body || '').trim().split('\n').filter(l => l.trim());
      const slides = lines.map(line => {
        const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)/);
        if (imgMatch) {
          const alt = imgMatch[1] || '';
          const url = imgMatch[2];
          return `<div class="slider-slide"><img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}">${alt ? '<figcaption>' + escapeHtml(alt) + '</figcaption>' : ''}</div>`;
        }
        return '';
      }).join('');
      if (!slides) return '<div class="swagger-error">Empty slider — add images with ![alt](url)</div>';
      return `<div class="slider" data-slider="1"><div class="slider-track">${slides}</div><button class="slider-btn prev" onclick="Lumen.sliderGo(this,-1)">‹</button><button class="slider-btn next" onclick="Lumen.sliderGo(this,1)">›</button><div class="slider-dots"></div></div>`;
    });

    // Interactive screenshot walkthrough: :::tour
    // Each line: ![alt](url) followed by optional hotspots:  x%,y% -> stepNumber
    // Clicking a hotspot jumps to that step. Shows an app "in work" using only images.
    md = md.replace(/^:::tour[ \t]*\n([\s\S]*?)^:::[ \t]*$/gm, (m, body) => {
      // JSON body form: { "steps": [ { "url": ..., "alt": ..., "hotspots": [...] } ] }
      const trimmedBody = (body || '').trim();
      if (trimmedBody.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmedBody);
          const js = (parsed && parsed.steps && parsed.steps.length) ? parsed.steps : [];
          if (js.length) {
            const steps = js.map(s => ({ alt: s.alt || '', url: s.url || '', hotspots: Array.isArray(s.hotspots) ? s.hotspots : [] }));
            return `<div class="tour" data-tour="${encodeURIComponent(JSON.stringify(steps))}"><div class="tour-loading">Loading walkthrough…</div></div>`;
          }
        } catch (e) { /* fall through to the line syntax */ }
      }
      const lines = (body || '').trim().split('\n').filter(l => l.trim());
      const steps = [];
      lines.forEach(line => {
        const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)(.*)$/);
        if (!imgMatch) return;
        const hotspots = [];
        const rest = imgMatch[3] || '';
        let hm;
        const hre = /(\d+(?:\.\d+)?)\s*%?,\s*(\d+(?:\.\d+)?)\s*%?\s*->\s*(\d+)/g;
        while ((hm = hre.exec(rest)) !== null) {
          hotspots.push({ x: parseFloat(hm[1]), y: parseFloat(hm[2]), to: parseInt(hm[3]) });
        }
        steps.push({ alt: imgMatch[1] || '', url: imgMatch[2], hotspots });
      });
      if (!steps.length) return '<div class="swagger-error">Empty tour — add steps with ![alt](url) and optional hotspots: 40%,62 -> 2</div>';
      return `<div class="tour" data-tour="${encodeURIComponent(JSON.stringify(steps))}"><div class="tour-loading">Loading walkthrough…</div></div>`;
    });

    // Flowchart: :::flow — 4 shapes, 4 directions, auto-organize
    //   A[Square]  B(Circle)  C{Diamond}  D<Hexagon>
    //   A > B   (B to the right of A)     A < B   (B to the left)
    //   A ^ B   (B above A)               A v B   (B below A)
    //   Optional edge label:  A > B | yes
    md = md.replace(/^:::flow[ \t]*\n([\s\S]*?)^:::[ \t]*$/gm, (m, body) => {
      return `<div class="flow-chart" data-flow="${encodeURIComponent(body || '')}"><div class="tour-loading">Drawing flowchart…</div></div>`;
    });

    // Embed: :::embed\nhttps://...\n:::            (external page, sandboxed iframe)
    //        :::embed\nfile://ID\n:::              (dropped .html file — LIVE preview)
    // Dropping a .html file into the editor writes the file:// form automatically.
    md = md.replace(/^:::embed[ \t]*\n([\s\S]*?)^:::[ \t]*$/gm, (m, body) => {
      const first = (body || '').trim().split('\n')[0].trim();
      // Local HTML file from the file store → live sandboxed page (srcdoc),
      // with open-in-new-tab and download actions bound after render.
      if (/^file:\/\//i.test(first)) {
        const id = first.slice(7);
        const rec = fileStore[id];
        if (!rec || !rec.dataUrl) {
          return '<div class="swagger-error">Embedded HTML file is not available — drop the .html file into the editor again.</div>';
        }
        const htmlText = decodeDataUrl(rec.dataUrl);
        if (!htmlText) {
          return '<div class="swagger-error">Could not read the embedded HTML file.</div>';
        }
        return `<div class="embed-wrap embed-local" data-embed-id="${escapeHtml(id)}">`
          + `<div class="embed-local-bar">`
          + `<span class="embed-local-name" title="${escapeHtml(rec.name)}">🌐 ${escapeHtml(rec.name)} · live page</span>`
          + `<span class="embed-local-actions">`
          + `<button type="button" class="embed-local-btn" data-embed-act="open" title="Open in a new tab">↗ Open</button>`
          + `<button type="button" class="embed-local-btn" data-embed-act="download" title="Download this HTML file">⬇ Save</button>`
          + `</span></div>`
          + `<iframe srcdoc="${escapeHtml(htmlText)}" loading="lazy" sandbox="allow-scripts allow-popups allow-forms allow-modals" referrerpolicy="no-referrer"></iframe>`
          + `</div>`;
      }
      if (!/^https:\/\//i.test(first)) {
        return '<div class="swagger-error">Embed needs an https:// URL — or drop a .html file into the editor to embed it as a live page.</div>';
      }
      return `<div class="embed-wrap"><iframe src="${escapeHtml(first)}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerpolicy="no-referrer" allowfullscreen></iframe></div>`;
    });

    // ---- STEP 3: math ----
    // Protect $$...$$ (display) and $...$ (inline) from marked by replacing with
    // placeholders. KaTeX renders them after marked finishes. Code was already
    // extracted in step 1, so math inside code never matches.

    // Display math first (greedy, multi-line)
    md = md.replace(/\$\$([\s\S]+?)\$\$/g, (m, eq) => {
      const idx = mathStoreIdx++;
      mathStore[idx] = { display: true, eq: eq };
      return `\n\n@@MATH${idx}@@\n\n`;
    });
    // Inline math — only match $...$ that is NOT preceded/followed by $ (to avoid $$)
    md = md.replace(/(?<![\\$])\$([^\$\n]+?)\$(?!\$)/g, (m, eq) => {
      // Skip if the equation is empty or looks like money ($5)
      if (/^\d+(\.\d+)?$/.test(eq.trim())) return m;
      const idx = mathStoreIdx++;
      mathStore[idx] = { display: false, eq: eq };
      return `@@MATH${idx}@@`;
    });

    // ---- STEP 4: restore code so marked can highlight it ----
    md = md.replace(/\u0000CODESPAN(\d+)\u0000/g, (m, idx) => codeSpans[parseInt(idx)]);
    md = md.replace(/\u0000CODEBLOCK(\d+)\u0000/g, (m, idx) => codeBlocks[parseInt(idx)]);

    return md;
  }

  // After marked produces HTML, restore math placeholders and render with KaTeX.
  // Returns HTML string. KaTeX is called lazily — if not loaded, leaves placeholders
  // that will be rendered when KaTeX arrives.
  function restoreMath(html) {
    return html.replace(/@@MATH(\d+)@@/g, (m, idx) => {
      const item = mathStore[parseInt(idx)];
      if (!item) return '';
      if (window.katex) {
        try {
          return window.katex.renderToString(item.eq, { displayMode: item.display, throwOnError: false });
        } catch (e) {
          return '<span style="color:#f87171">[math error]</span>';
        }
      }
      // KaTeX not loaded yet — leave a placeholder span for later rendering
      const tag = item.display ? 'div' : 'span';
      return `<${tag} class="math-placeholder" data-math-idx="${idx}" data-display="${item.display}">${escapeHtml(item.display ? '$$' + item.eq + '$$' : '$' + item.eq + '$')}</${tag}>`;
    });
  }

  // Render any leftover math-placeholder elements with KaTeX (called after lazy load completes)
  function renderMathPlaceholders(rootEl) {
    if (!window.katex) return;
    rootEl.querySelectorAll('.math-placeholder').forEach(el => {
      const idx = parseInt(el.dataset.mathIdx);
      const item = mathStore[idx];
      if (!item) return;
      try {
        const rendered = window.katex.renderToString(item.eq, { displayMode: item.display === 'true' || item.display === true, throwOnError: false });
        // v1.3.3 — LTR island so the bidi algorithm never reorders the
        // formula run inside RTL paragraphs (E=mc² stays E=mc²).
        el.outerHTML = rendered.replace(/(<span class="katex")/, '$1 dir="ltr"');
      } catch (e) {
        el.textContent = '[math error]';
      }
    });
  }

  // ---- v1.3.2: smart chips from explicit wrappers ----
  // Date(12/1/01) / Time(13:00) in the SOURCE become chips here.
  // Unknown content falls back to plain escaped text (no chip).
  function smartDateChip(inner) {
    const hit = parseSmartDate(inner.trim());
    if (!hit || hit.timeOnly || hit.date.getFullYear() <= 1999 || hit.date.getFullYear() >= 2100) return escapeHtml('Date(' + inner + ')');
    const iso = hit.date.getFullYear() + '-' + String(hit.date.getMonth() + 1).padStart(2, '0') + '-' + String(hit.date.getDate()).padStart(2, '0');
    const amb = hit.ambiguous ? ' data-ambiguous="1"' : '';
    return `<time class="smart-date" datetime="${iso}" data-iso="${iso}"${amb} tabindex="0" title="Date — click for details">Date(${escapeHtml(inner)})</time>`;
  }
  function smartTimeChip(inner) {
    const hit = parseSmartDate(inner.trim());
    if (!hit || !hit.timeOnly) return escapeHtml('Time(' + inner + ')');
    const hh = String(hit.date.getHours()).padStart(2, '0');
    const mm = String(hit.date.getMinutes()).padStart(2, '0');
    const ss = hit.date.getSeconds() ? ':' + String(hit.date.getSeconds()).padStart(2, '0') : '';
    return `<time class="smart-date smart-time" datetime="${hh}:${mm}${ss}" data-time="${hh}:${mm}${ss}" tabindex="0" title="Time — click for details">Time(${escapeHtml(inner)})</time>`;
  }

  // ---- v1.3.2: curl → fetch converter + executable runner ----
  // Parses the common curl flags into a fetch call. Flags we can't map
  // are kept as comments so nothing is silently dropped.
  function curlToFetch(cmd) {
    const lines = cmd.replace(/\\\n/g, ' ').replace(/^\s*\$\s*/gm, '').split('\n').join(' ');
    const toks = [];
    const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = re.exec(lines)) !== null) toks.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
    let i = toks.indexOf('curl');
    if (i === -1) i = toks.findIndex(t => /^curl/.test(t));
    if (i === -1) return null;
    let url = null, method = null;
    const headers = [], ignores = [];
    let body = null, bodyType = 'raw';
    for (let k = i + 1; k < toks.length; k++) {
      const t = toks[k];
      if (t === 'curl' || t.startsWith('curl ')) continue;
      if (t === '-X' || t === '--request') { method = toks[++k]; continue; }
      if (t === '-H' || t === '--header') { headers.push(toks[++k]); continue; }
      if (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary') { body = toks[++k]; bodyType = 'raw'; continue; }
      if (t === '--data-urlencode') { body = toks[++k]; bodyType = 'urlencoded'; continue; }
      if (t === '-F' || t === '--form') { body = toks[++k]; bodyType = 'form'; continue; }
      if (t === '-u' || t === '--user') { ignores.push('auth (HTTP Basic)'); k++; continue; }
      if (t === '-o' || t === '--output' || t === '-O') { k++; continue; }
      if (t === '-L' || t === '--location' || t === '-s' || t === '--silent' || t === '-i' || t === '--include' || t === '-k' || t === '--insecure' || t === '--compressed' || t === '-v' || t === '--verbose') { continue; }
      if (t === '-A' || t === '--user-agent') { headers.push('User-Agent: ' + toks[++k]); continue; }
      if (t === '-e' || t === '--referer') { headers.push('Referer: ' + toks[++k]); continue; }
      if (t === '-b' || t === '--cookie') { headers.push('Cookie: ' + toks[++k]); continue; }
      if (t.startsWith('--')) { ignores.push(t); continue; }
      if (t.startsWith('-')) { continue; }
      if (!url) url = t;
    }
    if (!url) return null;
    if (body && !method) method = 'POST';
    if (!method) method = 'GET';
    // headers object
    const hObj = {};
    headers.forEach(h => {
      const c = h.indexOf(':');
      if (c < 0) return;
      hObj[h.slice(0, c).trim()] = h.slice(c + 1).trim();
    });
    if (body && !hObj['Content-Type']) hObj['Content-Type'] = bodyType === 'urlencoded' ? 'application/x-www-form-urlencoded' : bodyType === 'form' ? 'multipart/form-data' : 'application/json';
    const note = ignores.length ? ' // NOTE: ' + ignores.join(', ') + ' not mapped to fetch (browser handles auth/Cookies itself)' : '';
    const parts = [
      'const res = await fetch(' + JSON.stringify(url, null, 0) + ', {',
      '  method: ' + JSON.stringify(method) + ',',
      Object.keys(hObj).length ? '  headers: ' + JSON.stringify(hObj, null, 0).replace(/\n\s*/g, ' ') + ',' : null,
      body ? '  body: ' + JSON.stringify(body) + ',' : null,
      '});',
      note,
    ].filter(Boolean);
    return parts.join('\n');
  }

  function curlRunnerHtml(code) {
    // v1.3.5 — a compact action bar above the command: ▶ Run and ⎘ Copy
    // as real labelled buttons, the command below, response under it.
    const esc = encodeURIComponent(code);
    return `<div class="curl-runner" data-curl="${esc}">
<div class="curl-bar">
  <button class="curl-run" type="button">▶ Run</button>
  <button class="copy-btn curl-copy" data-code="${esc}" type="button" title="Copy command">⎘ Copy</button>
</div>
<pre><code class="hljs language-bash">${escapeHtml(code)}</code></pre>
<div class="curl-out" aria-live="polite"></div>
</div>`;
  }

  function initializeCurlRunners(rootEl) {
    rootEl.querySelectorAll('.curl-runner').forEach(runner => {
      if (runner.dataset.ready) return;
      runner.dataset.ready = '1';
      const src = decodeURIComponent(runner.dataset.curl);
      const fetchCode = curlToFetch(src);
      const out = runner.querySelector('.curl-out');
      const run = async () => {
        const t0 = performance.now();
        out.innerHTML = '<div class="curl-out-run">…</div>';
        const show = (res, text, viaProxy) => {
          const ms = Math.round(performance.now() - t0);
          const ct = res.headers.get('content-type') || '';
          let body = text;
          if (ct.includes('json')) { try { body = JSON.stringify(JSON.parse(text), null, 2); } catch (e) {} }
          out.innerHTML =
            '<div class="curl-status ' + (res.ok ? 'ok' : 'err') + '">' + res.status + ' ' + escapeHtml(res.statusText || '') + ' · ' + ms + ' ms · ' + (text.length / 1024).toFixed(1) + ' KB' + (viaProxy ? ' · via proxy' : '') + '</div>' +
            '<pre class="curl-body">' + escapeHtml(body.slice(0, 2000)) + (body.length > 2000 ? '\n…' : '') + '</pre>';
        };
        try {
          const fn = new Function('fetch', 'return (async () => {' + fetchCode + '\n;return res;\n})();');
          const res = await fn(fetch);
          show(res, await res.text(), false);
        } catch (e) {
          // CORS (or network) blocked the direct request — retry through a
          // public proxy so the reader still sees a real response.
          const url = (src.match(/https?:\/\/[^\s'"]+/) || [])[0];
          if (url && /^https?:/.test(url)) {
            try {
              const res = await fetch('https://corsproxy.io/?url=' + encodeURIComponent(url));
              show(res, await res.text(), true);
              return;
            } catch (e2) {}
          }
          const ms = Math.round(performance.now() - t0);
          out.innerHTML = '<div class="curl-status err">failed · ' + ms + ' ms</div><pre class="curl-body">' + escapeHtml(String(e && e.message || e)) + '\n\nThe browser blocked this request (no CORS on the server) and the proxy fallback also failed — try an API with CORS enabled.</pre>';
        }
      };
      runner.querySelector('.curl-run').addEventListener('click', run);
    });
  }

  function renderMarkdown(md) {
    const processed = preprocessMarkdown(md);
    let html = marked.parse(processed);
    html = restoreMath(html);
    // v1.3.3 — math inside RTL text must stay a single LTR island: the
    // Unicode bidi algorithm otherwise reorders the Latin formula run
    // (E=mc² read as 'mc2 E='). Isolate every KaTeX node.
    html = html.replace(/(<span class="katex")/g, '$1 dir="ltr"');
    // v1.3.6 — heal the old broken pdf-embed markup from earlier docs:
    // it rendered as one dead line because the sanitizer strips file:
    // src URIs. Swap the whole div for the real viewer (data-pdf ref).
    html = html.replace(/<div class="pdf-embed"><embed src="file:\/\/([a-z0-9]+)"[^>]*><\/div>/g, (m, id) => {
      const nm = fileStore[id] ? fileStore[id].name : 'document.pdf';
      return `<div class="pdf-viewer" data-pdf="file://${id}"><div class="pdf-bar"><span class="pdf-name">📄 ${escapeHtml(nm)}</span><button type="button" class="pdf-open">↗ Open</button><button type="button" class="pdf-save">⬇ Save</button></div><iframe class="pdf-frame" title="PDF document"></iframe></div>`;
    });
    // Resolve file:// references to their stored data URLs (so the editor source stays short)
    html = resolveFileRefs(html);
    // Wide tables scroll inside their own wrapper instead of stretching the page
    html = html.replace(/(<table\b[\s\S]*?<\/table>)/g, '<div class="table-wrap">$1</div>');
    return window.DOMPurify ? DOMPurify.sanitize(html, {
      ADD_TAGS: ['div', 'span', 'audio', 'video', 'source', 'embed', 'figure', 'figcaption', 'iframe', 'details', 'summary'],
      ADD_ATTR: ['class', 'dir', 'data-page', 'data-code', 'data-spec', 'data-spec-url', 'data-endpoint', 'data-method', 'data-path', 'data-scheme', 'data-math-idx', 'data-display', 'data-tour', 'data-flow', 'data-slider', 'data-embed-id', 'data-embed-act', 'data-pdf', 'data-ready', 'title', 'id', 'target', 'rel', 'aria-hidden', 'controls', 'src', 'srcdoc', 'type', 'width', 'height', 'style', 'sandbox', 'loading', 'allowfullscreen', 'referrerpolicy', 'open'],
    }) : html;
  }

  // -------- File store --------
  // Dropped files are stored here (in memory, persisted to IndexedDB).
  // The editor source references them as file://ID — short and clean.
  // At render time, resolveFileRefs() swaps them back to data URLs.
  const fileStore = {};  // { id: { name, type, dataUrl } }
  window.fileStoreNameForPdf = (ref) => {
    const m = String(ref).match(/file:\/\/([a-z0-9]+)/);
    return m && fileStore[m[1]] ? fileStore[m[1]].name : null;
  };
  // (defined early so save()/load() can reference it)
  let fileStoreHydration = null; // tracks persistFileStore() so init() can await it

  function resolveFileRefs(html) {
    // Replace file://ID in src="..." and href="..." attributes with the stored data URL.
    // v1.3.6 — data-pdf="file://ID" keeps its reference: the PDF viewer
    // resolves it at init time (a data: URL there breaks the viewer lookup).
    // Protect data-pdf attributes first, resolve the rest, restore them.
    const kept = [];
    html = html.replace(/data-pdf="file:\/\/[a-z0-9]+"/g, (m) => {
      kept.push(m);
      return '\u0001PDF' + (kept.length - 1) + '\u0001';
    });
    html = html.replace(/\bfile:\/\/([a-z0-9]+)/g, (m, id) => {
      const f = fileStore[id];
      return f ? f.dataUrl : m;
    });
    return html.replace(/\u0001PDF(\d+)\u0001/g, (m, i) => kept[+i]);
  }

  // Resolve a single file://ID url to its data URL (used by tour images etc.)
  function resolveFileUrl(url) {
    const m = String(url || '').match(/^file:\/\/([a-z0-9]+)$/);
    if (m && fileStore[m[1]]) return fileStore[m[1]].dataUrl;
    return url;
  }

  function saveFileToStore(name, type, dataUrl) {
    const id = 'f' + Math.random().toString(36).slice(2, 10);
    fileStore[id] = { name, type, dataUrl };
    FileDB.put(id, fileStore[id]); // async, fire-and-forget
    return id;
  }

  // Decode a stored data: URL back to plain text (used by local HTML embeds)
  // v1.3.7 — binary-safe data: URL decode (PDFs and other media).
  function decodeDataUrlBytes(dataUrl) {
    try {
      const s = String(dataUrl || '');
      const comma = s.indexOf(',');
      if (comma < 0) return new Uint8Array(0);
      const meta = s.slice(5, comma);
      const payload = s.slice(comma + 1);
      if (/;base64/i.test(meta)) {
        const bin = atob(payload);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
      }
      const text = decodeURIComponent(payload);
      return new TextEncoder().encode(text);
    } catch (e) { return new Uint8Array(0); }
  }

  function decodeDataUrl(dataUrl) {
    try {
      const s = String(dataUrl || '');
      const comma = s.indexOf(',');
      if (comma < 0) return '';
      const meta = s.slice(5, comma);
      const payload = s.slice(comma + 1);
      if (/;base64/i.test(meta)) {
        const bin = atob(payload);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new TextDecoder('utf-8').decode(bytes);
      }
      return decodeURIComponent(payload);
    } catch (e) { return ''; }
  }

  // -------- Search index --------
  function buildSearchIndex() {
    state.searchIndex = [];
    state.pages.forEach(page => {
      // Index whole page
      state.searchIndex.push({
        type: 'page',
        pageId: page.id,
        title: page.title,
        snippet: (page.content || '').slice(0, 200).replace(/[#*`]/g, ''),
        score: 1,
      });
      // Index headings
      const headings = (page.content || '').match(/^#{1,6}\s+.+$/gm) || [];
      headings.forEach(h => {
        const level = h.match(/^#+/)[0].length;
        const text = h.replace(/^#+\s+/, '');
        state.searchIndex.push({
          type: level === 1 ? 'h1' : level === 2 ? 'h2' : 'heading',
          pageId: page.id,
          title: text,
          snippet: 'Section heading',
          score: 0.7,
        });
      });
    });
  }

  function search(query) {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    const terms = q.split(/\s+/);
    const results = [];
    state.searchIndex.forEach(item => {
      const titleMatch = item.title.toLowerCase().includes(q);
      const termsMatch = terms.every(t => item.title.toLowerCase().includes(t) || (item.snippet && item.snippet.toLowerCase().includes(t)));
      if (titleMatch || termsMatch) {
        const page = state.pages.find(p => p.id === item.pageId);
        if (page) {
          results.push({
            ...item,
            pageTitle: page.title,
            pageIcon: page.icon || '📄',
            score: item.score + (titleMatch ? 1 : 0),
          });
        }
      }
    });
    return results.sort((a, b) => b.score - a.score).slice(0, 12);
  }

  // -------- Routing --------
  function go(pageId, anchor) {
    if (!pageId) return;
    state.currentPageId = pageId;
    state.history.push(pageId);
    if (state.history.length > 50) state.history.shift();
    // Keep the time of the previous visit (shown in the status bar), then record this one
    state.prevVisit = state.lastVisited[pageId] || 0;
    state.lastVisited[pageId] = Date.now();
    save();
    renderPage(pageId, anchor);
    renderSidebar();
    renderStatusbar();
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.getElementById('content').scrollTop = 0;
    updateActiveTOC();
  }

  function goNext() {
    const idx = state.pages.findIndex(p => p.id === state.currentPageId);
    if (idx < state.pages.length - 1) go(state.pages[idx + 1].id);
  }
  function goPrev() {
    const idx = state.pages.findIndex(p => p.id === state.currentPageId);
    if (idx > 0) go(state.pages[idx - 1].id);
  }

  // -------- Rendering --------
  function renderPage(pageId, anchor) {
    const page = state.pages.find(p => p.id === pageId);
    if (!page) return;
    const idx = state.pages.findIndex(p => p.id === pageId);
    const num = String(idx + 1).padStart(2, '0');
    const total = String(state.pages.length).padStart(2, '0');
    const isCover = page.layout === 'cover';

    const html = renderMarkdown(page.content || '');
    const subtitle = page.subtitle ? `<div class="page-subtitle">${escapeHtml(page.subtitle)}</div>` : '';
    const tags = (page.tags || []).map(t => `<span class="badge badge-neutral">${escapeHtml(t)}</span>`).join(' ');

    const prev = state.pages[idx - 1];
    const next = state.pages[idx + 1];
    // v1.3.2 — direction: in ltr/rtl modes the page's stored direction wins;
    // setting 'auto' means the content container and each top-level block
    // carry dir="auto", so Persian/Arabic paragraphs align RTL by their own
    // content and the rest stays LTR. Interface stays LTR in auto mode.
    // v1.3.10 — in auto mode the stored direction no longer wins. It is never
    // picked for a single page: it is the direction the page was saved with,
    // and every page saved under the old default carries 'ltr'. As Auto is
    // the default now, that pin would keep the Persian lines of those pages
    // on the left until each page had been opened and saved again.
    const pageDir = state.settings.dir === 'auto' ? 'auto'
      : (page.dir || detectDirection(page.content || '') || state.settings.dir);
    const dirAttr = pageDir === 'rtl' ? 'dir="rtl"' : (pageDir === 'auto' ? 'dir="auto"' : 'dir="ltr"');
    // Arrows follow the reading direction: "previous" sits at the start edge
    const rtl = pageDir === 'rtl';
    const backArrow = rtl ? '→' : '←';
    const fwdArrow = rtl ? '←' : '→';
    // v1.3.15 — the header and the footer come from the document's design:
    // mountDesign() places the parts (breadcrumb, title, dates, the links to
    // the previous and the next page…) into the two slots below. With the
    // default design the result is the header and the footer as before.
    setDsPageCtx({
      page, idx, num, total, isCover, rtl,
      homeId: state.pages[0] ? state.pages[0].id : pageId,
      prev: prev ? { id: prev.id, title: prev.title } : null,
      next: next ? { id: next.id, title: next.title } : null,
    });

    // A video that is playing on the page that goes away is stopped, and it
    // remembers its place (the mini player lives outside the page and plays on)
    $$('#page video').forEach(v => { if (!v.paused) v.pause(); });
    $('#page').innerHTML = `
      <div class="page-header${isCover ? ' cover-header' : ''}"><div class="ds-slot" data-slot="page.head"></div></div>
      <div class="markdown" ${dirAttr}>${html}</div>
      <nav class="page-nav"><div class="ds-slot" data-slot="page.foot"></div></nav>
    `;
    mountDesign();
    // KaTeX — math is already rendered to HTML in renderMarkdown() via restoreMath().
    // If KaTeX wasn't loaded at render time, math-placeholder elements exist — load KaTeX and render them.
    const pageEl = $('#page');
    if (pageEl.querySelector('.math-placeholder')) {
      ensureKatexLoaded().then(() => renderMathPlaceholders(pageEl));
    }

    // Mermaid
    const mermaidEls = $$('#page .mermaid');
    if (mermaidEls.length && window.mermaid) {
      try {
        window.mermaid.run({ nodes: mermaidEls });
      } catch (e) {}
    }

    // Swagger / OpenAPI
    const swaggerEls = $$('#page .swagger-container');
    if (swaggerEls.length) {
      swaggerEls.forEach(el => initializeSwagger(el));
    }

    // Sliders — build dots and set initial position
    $$('#page .slider').forEach(slider => initializeSlider(slider));

    // v1.3.2 — per-block auto direction (Persian blocks → RTL on their own)
    if (pageDir === 'auto') applyAutoDirection($('#page'));
    // Interactive walkthroughs + flowcharts
    initializeTours($('#page'));
    initializeCurlRunners($('#page'));
    initializeFlows($('#page'));
    initializeEmbeds($('#page'));
    initializePdfViewers($('#page'));

    // v1.3 — smart dates in this page's text
    // v1.3.2 — chips come only from explicit Date()/Time() wrappers in the
    // source (written by the auto-pattern pass); no free-text scanning.
    bindSmartDates($('#page .markdown'));
    // v1.3 — interactive data tables (```datatable blocks)
    $$('#page .datatable').forEach(dt => {
      if (!dt.dataset.done) { initDataTable(dt, decodeURIComponent(dt.dataset.csv)); dt.dataset.done = '1'; }
    });

    // Copy buttons
    $$('#page .copy-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const code = decodeURIComponent(btn.dataset.code);
        navigator.clipboard.writeText(code).then(() => {
          btn.classList.add('copied');
          btn.innerText = '✓';
          setTimeout(() => { btn.classList.remove('copied'); btn.innerText = '⎘'; }, 1500);
          toast('Code copied to clipboard');
        });
      });
    });

    // Image zoom: click, or Enter / Space when the image has focus
    $$('#page img').forEach(img => {
      img.addEventListener('click', () => zoomImage(img.src));
      if (img.closest('.slider')) return; // carousel slides belong to the slider
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', 'Zoom image' + (img.alt ? ': ' + img.alt : ''));
      img.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zoomImage(img.src); }
      });
    });

    // Internal links
    $$('#page a.internal-link').forEach(a => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        go(a.dataset.page);
      });
    });

    // Build TOC from headings (h2-h4), then reset the reading progress for this page
    renderTOC();
    updateActiveTOC();

    // v1.3.13 — custom video player around every <video> on the page
    $$('#page video').forEach(v => enhanceVideoPlayer(v));

    // Update URL hash. Inside a framed copy of the file (the device preview
    // in Design mode) the browser refuses to change the address: the page
    // is shown all the same.
    if (window.location.hash !== '#' + pageId) {
      try { history.replaceState(null, '', '#' + pageId + (anchor ? ',' + anchor : '')); } catch (e) { /* not allowed here */ }
    }

    // Scroll to anchor if specified
    if (anchor) {
      setTimeout(() => {
        const el = document.getElementById(anchor);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }

  // ================================================================
  // v1.3.14 — CUSTOM VIDEO PLAYER (overlay design)
  // A YouTube-style surface built on the native <video> element:
  //  - controls overlay the video, fade out after 2.5 s of stillness and
  //    come back on any mouse move / touch / key
  //  - big center play button + spinner while the file loads
  //  - seek bar grows on hover with a time tooltip at the pointer
  //  - double-click left/right thirds of the video skips ±10 s
  //  - one Settings menu (speed, loop, frame step, scale, controls mode)
  //  - per-video size: width/height attributes on the tag are honored
  //    (px or %); the scale control multiplies on top (25–150%)
  //  - native-controls mode really switches, and shows a small
  //    "Lumen controls" pill so it can always be switched back
  //  - everything the old bar had: volume + mute, PiP, fullscreen,
  //    keyboard shortcuts, persisted speed/scale/volume/mute/loop
  // v1.3.15 — the second round:
  //  - resume: the place you stopped is kept per video and offered back
  //  - mini player: the video keeps playing in a small floating window
  //    while you read on (or open another page)
  //  - A–B loop, bookmarks on the timeline, a frame preview while scrubbing
  //  - picture: brightness, contrast, saturation, rotate, mirror
  //  - frame capture (copy or save as PNG), an info panel, a clear error
  //    state with a retry, on-screen hints for every change
  // ================================================================

  // persisted per-video preferences: { [key]: { scale, speed, volume, muted, loop, time, marks, pic } }
  const videoPrefsKey = 'lumen.videoPrefs.v2';
  // The one mini player that may be open: { key, wrap, leave }
  let lumenMini = null;
  // Set when the mini player had to be closed by drawing the page again:
  // the player built in its place continues the film where it was
  let lumenResumeNow = null;
  function loadVideoPrefs() {
    try { return JSON.parse(localStorage.getItem(videoPrefsKey)) || {}; }
    catch (e) { return {}; }
  }
  function saveVideoPrefs(prefs) {
    try { localStorage.setItem(videoPrefsKey, JSON.stringify(prefs)); } catch (e) {}
  }
  // stable key for a video: the src (file://ID or URL), short enough to store
  function videoKey(v) {
    const src = v.currentSrc || v.src || '';
    return 'v' + src.slice(-64);
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec % 60);
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
  }

  // Parse a width/height attribute value: "480", "480px" → px number;
  // "75%" → percent string. Returns null for garbage.
  function parseSizeAttr(val) {
    const m = String(val || '').trim().match(/^(\d+(?:\.\d+)?)\s*(px|%)?$/i);
    if (!m) return null;
    return m[2] === '%' ? { pct: parseFloat(m[1]) } : { px: parseFloat(m[1]) };
  }

  function enhanceVideoPlayer(video) {
    if (video.dataset.lumenPlayer === '1') return;
    video.dataset.lumenPlayer = '1';
    // never double-wrap, and leave videos inside our own template alone
    if (video.closest('.lvp')) return;

    const prefs = loadVideoPrefs();
    const key = videoKey(video);
    const mine = prefs[key] || {};
    const wantedNative = false;   // v1.3.14: the custom player is the default
    // (a <video controls> tag no longer forces the browser bar — "controls"
    // stays a switch inside the ⚙ menu, one click away)
    video.controls = false;              // we render our own surface

    // The same video may already be playing in the mini player (its page was
    // shown again): that window stays, and the page shows a button that
    // brings the player back to its place
    if (lumenMini && lumenMini.key === key) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'lvp-backlink';
      back.textContent = '▭ This video is in the mini player — put it back here';
      back.addEventListener('click', () => lumenMini.leave());
      video.replaceWith(back);
      return;
    }

    // ---- markup ----
    const wrap = document.createElement('div');
    wrap.className = 'lvp';
    video.parentNode.insertBefore(wrap, video);
    // The empty place the player returns to when it leaves the mini window
    const hole = document.createElement('div');
    hole.className = 'lvp-hole';
    wrap.parentNode.insertBefore(hole, wrap);

    const shell = document.createElement('div');   // scales + scrolls
    shell.className = 'lvp-shell';
    wrap.appendChild(shell);

    const stage = document.createElement('div');   // the visible box
    stage.className = 'lvp-stage';
    shell.appendChild(stage);
    stage.appendChild(video);

    // fill: shown while no frame is decoded yet
    const fill = document.createElement('div');
    fill.className = 'lvp-fill';
    fill.textContent = '🎬';
    stage.appendChild(fill);

    const ui = document.createElement('div');      // the overlay surface
    ui.className = 'lvp-ui';
    stage.appendChild(ui);

    // gradient + control stack
    ui.innerHTML =
      '<div class="lvp-gradient"></div>' +
      '<div class="lvp-center"><button type="button" class="lvp-bigplay" title="Play (K)" aria-label="Play">▶</button>' +
        '<div class="lvp-spinner" hidden></div></div>' +
      '<button type="button" class="lvp-resume" hidden title="Continue from where you stopped"></button>' +
      '<button type="button" class="lvp-skip lvp-skipb" title="Double left: back 10 s">« 10</button>' +
      '<button type="button" class="lvp-skip lvp-skipf" title="Double right: forward 10 s">10 »</button>' +
      '<div class="lvp-bar">' +
        '<div class="lvp-seek" role="slider" aria-label="Seek" tabindex="0">' +
          '<div class="lvp-track"><div class="lvp-buffer"></div><div class="lvp-played"><div class="lvp-knob"></div></div>' +
            '<div class="lvp-abrange" hidden></div><div class="lvp-marks"></div></div>' +
          '<div class="lvp-hovertime" hidden><div class="lvp-hoverthumb"></div><span class="lvp-hovertxt"></span></div>' +
        '</div>' +
        '<div class="lvp-row">' +
          '<button type="button" class="lvp-btn lvp-play" title="Play (K)" aria-label="Play">▶</button>' +
          '<button type="button" class="lvp-btn lvp-back" title="Back 10 s (J)" aria-label="Back 10 seconds">«</button>' +
          '<button type="button" class="lvp-btn lvp-fwd" title="Forward 10 s (L)" aria-label="Forward 10 seconds">»</button>' +
          '<div class="lvp-time"><span class="lvp-cur">00:00</span><span class="lvp-dur"> / 00:00</span></div>' +
          '<div class="lvp-volume"><button type="button" class="lvp-btn lvp-mute" title="Mute (M)" aria-label="Mute">🔊</button>' +
            '<input type="range" class="lvp-vol" min="0" max="1" step="0.05" value="1" aria-label="Volume"></div>' +
          '<div class="lvp-spacer"></div>' +
          '<button type="button" class="lvp-btn lvp-text lvp-ab" title="A–B loop (A): press for the start, again for the end, once more to clear" aria-label="A to B loop">A–B</button>' +
          '<button type="button" class="lvp-btn lvp-markbtn" title="Bookmark this moment (B)" aria-label="Bookmark this moment">⚑</button>' +
          '<button type="button" class="lvp-btn lvp-pip" title="Picture-in-picture (P)" aria-label="Picture in picture">⧉</button>' +
          '<button type="button" class="lvp-btn lvp-mini-toggle" title="Mini player: keep the video in a small window while you read on" aria-label="Mini player">▭</button>' +
          '<button type="button" class="lvp-btn lvp-expand" title="Back into the page" aria-label="Back into the page">⤢</button>' +
          '<button type="button" class="lvp-btn lvp-close" title="Close the mini player" aria-label="Close the mini player">×</button>' +
          '<button type="button" class="lvp-btn lvp-settings" title="Settings" aria-label="Settings" aria-haspopup="menu">⚙</button>' +
          '<button type="button" class="lvp-btn lvp-fs" title="Fullscreen (F)" aria-label="Fullscreen">⛶</button>' +
        '</div>' +
      '</div>';

    // v1.3.15 — info panel (top left) and the error state (fills the stage)
    const stats = document.createElement('div');
    stats.className = 'lvp-stats';
    stats.hidden = true;
    ui.appendChild(stats);
    const errorBox = document.createElement('div');
    errorBox.className = 'lvp-error';
    errorBox.hidden = true;
    errorBox.innerHTML = '<div class="lvp-error-title">This video could not be played</div>' +
      '<div class="lvp-error-msg"></div><button type="button" class="lvp-retry">Try again</button>';
    stage.appendChild(errorBox);

    // settings menu (speed / loop / frame step / scale / native mode)
    const menu = document.createElement('div');
    menu.className = 'lvp-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    ui.appendChild(menu);

    // native mode pill — always visible when native controls are on, so the
    // custom surface can always be brought back
    const nativePill = document.createElement('button');
    nativePill.type = 'button';
    nativePill.className = 'lvp-nativepill';
    nativePill.textContent = '⚙ Lumen controls';
    nativePill.title = 'Switch back to the custom controls';
    nativePill.hidden = true;
    stage.appendChild(nativePill);

    const q = (sel) => stage.querySelector(sel);
    const els = {
      fill, ui, bigplay: q('.lvp-bigplay'), spinner: q('.lvp-spinner'),
      skipb: q('.lvp-skipb'), skipf: q('.lvp-skipf'),
      play: q('.lvp-play'), back: q('.lvp-back'), fwd: q('.lvp-fwd'),
      cur: q('.lvp-cur'), dur: q('.lvp-dur'), seek: q('.lvp-seek'),
      track: q('.lvp-track'), buffer: q('.lvp-buffer'), played: q('.lvp-played'),
      hovertime: q('.lvp-hovertime'), hovertxt: q('.lvp-hovertxt'), hoverthumb: q('.lvp-hoverthumb'),
      vol: q('.lvp-vol'), mute: q('.lvp-mute'),
      pip: q('.lvp-pip'), fs: q('.lvp-fs'), settings: q('.lvp-settings'),
      gradient: q('.lvp-gradient'), center: q('.lvp-center'),
      // v1.3.15
      abrange: q('.lvp-abrange'), marks: q('.lvp-marks'), resume: q('.lvp-resume'),
      ab: q('.lvp-ab'), markbtn: q('.lvp-markbtn'), miniToggle: q('.lvp-mini-toggle'),
      expand: q('.lvp-expand'), closeBtn: q('.lvp-close'),
      stats, errorBox, errmsg: errorBox.querySelector('.lvp-error-msg'), retry: errorBox.querySelector('.lvp-retry'),
    };

    let scale = mine.scale || 100;
    let nativeMode = false;    // true = the browser's own controls
    // v1.3.15 state: the place to resume from, bookmarks, the A–B loop and
    // the picture settings (all but the loop are kept per video)
    let resumeAt = (typeof mine.time === 'number' && mine.time > 0) ? mine.time : 0;
    let marks = Array.isArray(mine.marks) ? mine.marks.filter(t => typeof t === 'number' && t >= 0).sort((a, b) => a - b) : [];
    const pic = Object.assign({ bri: 100, con: 100, sat: 100, rot: 0, mirror: false }, mine.pic && typeof mine.pic === 'object' ? mine.pic : {});
    let abA = null, abB = null;
    let miniOn = false;
    let statsOn = false;

    // ---- size: honor width/height attributes, then scale on top ----
    // A "75%" width makes the video 3/4 of the column; "480" pins pixels.
    // The scale control multiplies (a 480-wide video at 150% shows 720 px
    // wide). The stage gets the computed size so the control overlay and the
    // seek bar always match the visible box, and anything wider than the
    // column scrolls sideways inside .lvp-shell instead of stretching the
    // page or being clipped by it.
    const attrW = parseSizeAttr(video.getAttribute('width'));
    const attrH = parseSizeAttr(video.getAttribute('height'));
    function applySize() {
      scale = Math.max(25, Math.min(150, Math.round(scale / 5) * 5));
      let w, h;
      if (attrW) {
        w = attrW.pct !== undefined ? attrW.pct + '%' : (attrW.px * scale / 100) + 'px';
        if (attrH && attrH.px) h = (attrH.px * scale / 100) + 'px';
        else if (attrH && attrH.pct) h = attrH.pct + '%';
      } else {
        // no width attribute: scale relative to the column
        w = (scale === 100) ? '100%' : 'calc(' + scale + '% * (var(--lvp-base, 100)))';
        w = scale + '%'; // percentage of the stage's parent box
      }
      stage.style.width = w || '';
      stage.style.height = h || '';
      if (scale !== 100 || (attrW && attrW.px)) stage.classList.add('lvp-sized');
      else stage.classList.remove('lvp-sized');
      stage.dataset.scale = scale;
      stage.dataset.width = video.getAttribute('width') || '';
      persist();
    }

    function persist() {
      const p = loadVideoPrefs();
      p[key] = Object.assign(p[key] || {}, {
        scale, speed: video.playbackRate, volume: video.volume,
        muted: video.muted, loop: video.loop, marks, pic,
      });
      saveVideoPrefs(p);
    }
    // The place to offer next time. It is written on its own (when the video
    // stops, every few seconds while it plays, and when the page goes away),
    // never from persist(): the player is sized before the video is loaded,
    // and that must not overwrite the saved place with zero.
    function storeTime(t) {
      lastSaved = t;
      try {
        const p = loadVideoPrefs();
        p[key] = Object.assign(p[key] || {}, { time: t });
        saveVideoPrefs(p);
      } catch (e) {}
    }
    function saveTime() { storeTime(Math.round(video.currentTime * 10) / 10); }

    // v1.3.15 — "Resume 0:42": the place where the film was stopped is
    // offered when it comes back, if it is not right at the start or the end
    function offerResume() {
      const d = video.duration;
      if (!isFinite(d) || resumeAt < 5 || d - resumeAt < 3) { els.resume.hidden = true; return; }
      els.resume.textContent = '▶ Resume ' + fmtTime(resumeAt);
      els.resume.hidden = false;
    }
    function hideResume() { els.resume.hidden = true; }
    els.resume.addEventListener('click', () => {
      video.currentTime = resumeAt;
      els.resume.hidden = true;
      video.play().catch(() => {});
    });
    function setPlayIcons() {
      const t = video.paused ? '▶' : '⏸';
      els.play.textContent = t;
      els.bigplay.textContent = t;
      els.center.classList.toggle('playing', !video.paused);
    }

    // restore saved preferences for this video
    if (mine.speed) video.playbackRate = mine.speed;
    if (typeof mine.volume === 'number') video.volume = mine.volume;
    if (typeof mine.muted === 'boolean') video.muted = mine.muted;
    if (mine.loop) video.loop = true;
    els.vol.value = video.muted ? 0 : video.volume;
    applySize();
    applyPicture();
    drawMarks();
    // Coming back from the mini window (see setMini): continue right where
    // the film was, playing if it was playing
    if (lumenResumeNow && lumenResumeNow.key === key) {
      const again = lumenResumeNow;
      lumenResumeNow = null;
      const go = () => {
        if (!isFinite(video.duration)) return;
        video.currentTime = Math.max(0, Math.min(resumeAt, video.duration - 0.1));
        if (again.play) video.play().catch(() => {});
      };
      if (video.readyState >= 1) go();
      else video.addEventListener('loadedmetadata', go, { once: true });
    }

    // ---- auto-hiding overlay ----
    let hideTimer = null;
    function wake() {
      ui.classList.add('lvp-awake');
      ui.classList.remove('lvp-idle');
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        // keep the surface while paused-with-no-frame, in menus, or when the
        // pointer still sits over the bar
        if (!video.paused && !menuOpen && !ui.matches(':hover')) {
          ui.classList.add('lvp-idle');
          ui.classList.remove('lvp-awake');
        } else wake();
      }, 2500);
    }
    stage.addEventListener('pointermove', wake);
    stage.addEventListener('pointerdown', wake);
    stage.addEventListener('focusin', wake);

    // ---- loading / first frame ----
    video.addEventListener('waiting', () => { els.spinner.hidden = false; });
    video.addEventListener('playing', () => { els.spinner.hidden = true; });
    // The shape of the stage follows the film, turned by a quarter when the
    // picture is rotated (a landscape film shown upright becomes portrait)
    function applyAspect() {
      if (!video.videoWidth || !video.videoHeight) return;
      const w = video.videoWidth, h = video.videoHeight;
      stage.style.aspectRatio = (pic.rot % 180 ? h + '/' + w : w + '/' + h);
      fitRotated();
    }
    video.addEventListener('loadedmetadata', () => {
      offerResume();
      applyAspect();
      drawMarks();
      drawAB();
    });
    video.addEventListener('loadeddata', () => {
      els.fill.hidden = true;
      els.errorBox.hidden = true;
      applyAspect();
      updTime();
    });
    video.addEventListener('error', showError);

    // v1.3.15 — a clear error state with a way to try again. The browser
    // only says why with a code; the text names the usual causes.
    function showError() {
      const code = video.error ? video.error.code : 0;
      const why = {
        1: 'Loading was stopped before it finished.',
        2: 'A network error interrupted the download.',
        3: 'The file was found but could not be decoded — its format or codec is not supported by this browser.',
        4: 'The file could not be found or is not a video this browser can play.',
      }[code] || 'The file could not be loaded.';
      const src = (video.currentSrc || video.getAttribute('src') || '').replace(/^data:[^,]{0,40},.*$/, 'embedded data');
      els.errmsg.textContent = why + (src && src.length < 120 ? ' Source: ' + src : src ? ' Source: ' + src.slice(0, 117) + '…' : '');
      els.errorBox.hidden = false;
      els.fill.hidden = true;
      els.spinner.hidden = true;
      els.resume.hidden = true;
    }
    els.retry.addEventListener('click', () => {
      els.errorBox.hidden = true;
      els.spinner.hidden = false;
      video.load();
    });

    // ---- media events → UI ----
    let lastSaved = -99;
    const updTime = () => {
      els.cur.textContent = fmtTime(video.currentTime);
      els.dur.textContent = ' / ' + fmtTime(video.duration);
      if (isFinite(video.duration) && video.duration > 0) {
        els.played.style.width = (video.currentTime / video.duration * 100) + '%';
      }
      // the place to resume from is kept every three seconds of playback
      if (Math.abs(video.currentTime - lastSaved) >= 3) saveTime();
    };
    video.addEventListener('timeupdate', updTime);
    video.addEventListener('progress', () => {
      let end = 0;
      try { for (let i = 0; i < video.buffered.length; i++) end = Math.max(end, video.buffered.end(i)); } catch (e) {}
      if (isFinite(video.duration) && video.duration > 0) els.buffer.style.width = (end / video.duration * 100) + '%';
    });
    video.addEventListener('play', () => { setPlayIcons(); wake(); hideResume(); if (abB !== null && !abRAF) abTick(); });
    video.addEventListener('pause', () => { setPlayIcons(); wake(); saveTime(); });
    video.addEventListener('ended', () => { setPlayIcons(); storeTime(0); });
    video.addEventListener('seeked', () => { if (!video.paused) hideResume(); });
    video.addEventListener('volumechange', () => {
      els.mute.textContent = (video.muted || video.volume === 0) ? '🔇' : (video.volume < .5 ? '🔉' : '🔊');
      els.vol.value = video.muted ? 0 : video.volume;
      persist();
    });
    video.addEventListener('ratechange', () => persist());
    updTime();
    setPlayIcons();
    els.mute.textContent = (video.muted || video.volume === 0) ? '🔇' : '🔊';

    // ---- seeking (pointer + keyboard + hover tooltip) ----
    function seekTo(clientX) {
      const r = els.track.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      if (isFinite(video.duration)) video.currentTime = pct * video.duration;
    }
    let seeking = false;
    const pctAt = (clientX) => {
      const r = els.track.getBoundingClientRect();
      return r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
    };
    els.track.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.lvp-mark')) return;     // a bookmark is a button of its own
      seeking = true; els.track.setPointerCapture(e.pointerId); seekTo(e.clientX);
    });
    els.track.addEventListener('pointermove', (e) => {
      if (seeking) seekTo(e.clientX);
      // hover tooltip follows the pointer with the time (and the frame) under it
      if (isFinite(video.duration)) {
        const r = els.track.getBoundingClientRect();
        const pct = pctAt(e.clientX);
        showHover(r.left + pct * r.width, pct * video.duration, pct);
        previewFrame(pct * video.duration);
      }
    });
    els.track.addEventListener('pointerleave', () => { els.hovertime.hidden = true; });
    els.track.addEventListener('pointerup', (e) => { seeking = false; try { els.track.releasePointerCapture(e.pointerId); } catch (err) {} });
    // The tooltip is kept inside the player: at both ends of the timeline it
    // slides in instead of hanging over the edge (where the shell would
    // start scrolling sideways to reach it)
    function showHover(x, t, pct) {
      els.hovertxt.textContent = fmtTime(t);
      els.hovertime.hidden = false;
      const tw = els.hovertime.offsetWidth;
      const sr = stage.getBoundingClientRect();
      const half = tw / 2 + 2;
      const px = x - sr.left;
      // in the middle of the timeline the box simply follows the pointer
      if (px >= half && px <= sr.width - half) els.hovertime.style.left = (pct * 100) + '%';
      else els.hovertime.style.left = Math.max(half, Math.min(sr.width - half, px)) + 'px';
    }
    // v1.3.15 — the frame under the pointer, from a second silent copy of the
    // film that is only loaded the first time the timeline is hovered
    let preview = null, previewFailed = false, previewBusy = false, lastPreviewT = -1, previewWant = null;
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 168; previewCanvas.height = 94;
    function previewFrame(t) {
      if (previewFailed || !video.duration) return;
      if (!preview) {
        try {
          preview = document.createElement('video');
          preview.muted = true; preview.preload = 'auto'; preview.playsInline = true;
          preview.addEventListener('seeked', () => {
            previewBusy = false;
            if (!preview || !preview.videoWidth) return;
            const w = previewCanvas.width, h = previewCanvas.height;
            const s = Math.max(w / preview.videoWidth, h / preview.videoHeight);
            const dw = preview.videoWidth * s, dh = preview.videoHeight * s;
            try {
              previewCanvas.getContext('2d').drawImage(preview, (w - dw) / 2, (h - dh) / 2, dw, dh);
              els.hoverthumb.style.backgroundImage = 'url(' + previewCanvas.toDataURL('image/jpeg', 0.7) + ')';
              els.hovertime.classList.add('has-thumb');
            } catch (e) { previewFailed = true; }
          });
          preview.addEventListener('error', () => { previewFailed = true; });
          // the frame asked for before the copy was ready is shown now
          preview.addEventListener('loadeddata', () => {
            if (previewWant === null) return;
            const t = previewWant;
            previewWant = null;
            previewFrame(t);
          });
          preview.src = video.currentSrc || video.src;
        } catch (e) { previewFailed = true; return; }
      }
      if (!preview.readyState) { previewWant = t; return; }   // shown as soon as the copy is ready
      if (previewBusy || Math.abs(t - lastPreviewT) < 0.4) return;
      lastPreviewT = t; previewBusy = true;
      preview.currentTime = t;
      setTimeout(() => { previewBusy = false; }, 400);   // a seek that never lands must not block the next
    }
    els.seek.addEventListener('keydown', (e) => {
      if (!isFinite(video.duration)) return;
      const step = { ArrowLeft: -5, ArrowRight: 5, ArrowUp: 60, ArrowDown: -60 }[e.key];
      if (step !== undefined) { e.preventDefault(); video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + step)); }
    });

    // ---- play + skip gestures ----
    const togglePlay = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
    els.play.addEventListener('click', togglePlay);
    els.bigplay.addEventListener('click', togglePlay);
    // click on the video area (not on the bar) toggles play; dblclick
    // left/right thirds skips ±10 s; dblclick center is fullscreen
    let clickTimer = null;
    stage.addEventListener('click', (e) => {
      if (nativeMode) return;                      // the browser bar owns clicks
      if (e.target.closest('.lvp-bar, .lvp-menu, .lvp-bigplay, .lvp-nativepill, .lvp-skip, .lvp-resume, .lvp-error, .lvp-stats')) return;
      if (justDragged) { justDragged = false; return; }   // the mini window was moved, not clicked
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; return; } // a dblclick is coming
      clickTimer = setTimeout(() => { clickTimer = null; togglePlay(); }, 220);
    });
    stage.addEventListener('dblclick', (e) => {
      if (nativeMode) return;
      if (e.target.closest('.lvp-bar, .lvp-menu, .lvp-bigplay, .lvp-nativepill, .lvp-skip, .lvp-resume, .lvp-error, .lvp-stats')) return;
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
      const r = stage.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (x < 0.33) { video.currentTime = Math.max(0, video.currentTime - 10); flash('« 10s'); }
      else if (x > 0.67) { video.currentTime += 10; flash('10s »'); }
      else toggleFS();
    });
    // the visible skip buttons act as one-shot hints on the thirds
    function flash(txt) {
      const f = document.createElement('div');
      f.className = 'lvp-flash';
      f.textContent = txt;
      stage.appendChild(f);
      setTimeout(() => f.remove(), 600);
    }
    els.skipb.addEventListener('click', () => { video.currentTime = Math.max(0, video.currentTime - 10); });
    els.skipf.addEventListener('click', () => { video.currentTime += 10; });

    // ---- volume ----
    els.mute.addEventListener('click', () => { video.muted = !video.muted; });
    els.vol.addEventListener('input', () => { video.volume = +els.vol.value; video.muted = false; });

    // ---- v1.3.15 — A–B loop ----
    // Press A at the start and again at the end: the film repeats that part
    // until A is pressed a third time. The range is drawn on the timeline.
    let abRAF = 0;
    function abTick() {
      if (abB === null || !stage.isConnected) { abRAF = 0; return; }
      // timeupdate only comes four times a second: a loop needs better aim
      if (!video.paused && !video.seeking && video.currentTime >= abB - 0.005) video.currentTime = abA;
      abRAF = requestAnimationFrame(abTick);
    }
    function drawAB() {
      const d = video.duration;
      if (abA === null || !isFinite(d) || d <= 0) { els.abrange.hidden = true; return; }
      els.abrange.hidden = false;
      els.abrange.style.left = (abA / d * 100) + '%';
      els.abrange.style.width = Math.max(0, (abB === null ? abA : abB) - abA) / d * 100 + '%';
    }
    function setAB() {
      const t = video.currentTime;
      if (abA === null) { abA = t; flash('A  ' + fmtTime(t)); }
      else if (abB === null) {
        if (t <= abA + 0.05) { flash('B comes after A'); return; }
        abB = t; flash('A–B  ' + fmtTime(abA) + ' – ' + fmtTime(abB));
        if (!video.paused && !abRAF) abTick();
      } else {
        abA = abB = null;
        if (abRAF) { cancelAnimationFrame(abRAF); abRAF = 0; }
        flash('A–B loop off');
      }
      els.ab.classList.toggle('on', abA !== null);
      els.ab.setAttribute('aria-pressed', abA !== null ? 'true' : 'false');
      drawAB();
    }
    els.ab.addEventListener('click', setAB);

    // ---- v1.3.15 — bookmarks ----
    // A bookmark is a moment worth coming back to: a dot on the timeline,
    // kept for this film. Pressing B at a bookmark takes it away again.
    function drawMarks() {
      const d = video.duration;
      els.marks.innerHTML = '';
      marks.forEach((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lvp-mark';
        b.title = fmtTime(t);
        b.setAttribute('aria-label', 'Bookmark ' + fmtTime(t));
        if (isFinite(d) && d > 0) b.style.left = Math.min(100, t / d * 100) + '%';
        b.addEventListener('click', (e) => { e.stopPropagation(); video.currentTime = t; flash('⚑ ' + fmtTime(t)); });
        els.marks.appendChild(b);
      });
    }
    function toggleMark() {
      const t = Math.round(video.currentTime * 10) / 10;
      const near = marks.find((m) => Math.abs(m - t) < 1);
      if (near !== undefined) { marks = marks.filter((m) => m !== near); flash('Bookmark removed'); }
      else { marks.push(t); marks.sort((a, b) => a - b); flash('⚑  ' + fmtTime(t)); }
      persist();
      drawMarks();
      if (menuOpen) renderMenu();
    }
    function jumpMark(dir) {
      if (!marks.length) { flash('No bookmarks yet — press B'); return; }
      const t = video.currentTime + (dir > 0 ? 0.5 : -0.5);
      let next;
      if (dir > 0) next = marks.find((m) => m > t);
      else next = marks.filter((m) => m < t).pop();
      if (next === undefined) { flash(dir > 0 ? 'No bookmark after this point' : 'No bookmark before this point'); return; }
      video.currentTime = next;
      flash('⚑  ' + fmtTime(next));
    }
    els.markbtn.addEventListener('click', toggleMark);

    // ---- v1.3.15 — the mini player ----
    // The player leaves its place in the page and becomes a small window in
    // a corner of the screen. It can be dragged anywhere, it stays while
    // other pages are opened, and it goes back into the page on request.
    let justDragged = false;
    function setMini(on) {
      if (on === miniOn) return;
      miniOn = on;
      menuOpen = false; menu.hidden = true;
      wrap.classList.toggle('lvp-mini', on);
      if (on) {
        wrap.dataset.corner = 'br';
        delete wrap.style.left;
        delete wrap.style.top;
        document.body.appendChild(wrap);
        lumenMini = { key, wrap, leave: () => setMini(false) };
        flash('Mini player — drag it anywhere');
      } else {
        if (lumenMini && lumenMini.wrap === wrap) lumenMini = null;
        delete wrap.dataset.corner;
        if (hole.isConnected) hole.parentNode.insertBefore(wrap, hole);
        else {
          // The page was drawn again in the meantime and its place is gone:
          // the film stops here (so its place is kept), the page is drawn
          // once more and the player is built in place, where it continues
          const wasPlaying = !video.paused;
          video.pause();
          saveTime();
          wrap.remove();
          lumenResumeNow = { key, play: wasPlaying };
          if (state.currentPageId) renderPage(state.currentPageId);
          return;
        }
      }
      applyAspect();
      wake();
    }
    els.miniToggle.addEventListener('click', () => setMini(true));
    els.expand.addEventListener('click', () => setMini(false));
    els.closeBtn.addEventListener('click', () => { video.pause(); setMini(false); });
    // Dragging the small window: a movement of more than four pixels moves
    // it; a plain click still plays and pauses
    let drag = null;
    stage.addEventListener('pointerdown', (e) => {
      if (!miniOn || e.button !== 0 || e.target.closest('.lvp-bar, .lvp-menu, .lvp-bigplay, .lvp-nativepill, .lvp-error')) return;
      const r = wrap.getBoundingClientRect();
      drag = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        wrap.classList.add('lvp-dragging');
        delete wrap.dataset.corner;
      }
      wrap.style.left = Math.max(0, Math.min(window.innerWidth - wrap.offsetWidth, drag.left + dx)) + 'px';
      wrap.style.top = Math.max(0, Math.min(window.innerHeight - wrap.offsetHeight, drag.top + dy)) + 'px';
    });
    const endDrag = () => {
      if (drag && drag.moved) justDragged = true;
      drag = null;
      wrap.classList.remove('lvp-dragging');
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    // ---- v1.3.15 — the picture ----
    // Brightness, contrast and colour are a filter on the film; turning by a
    // quarter swaps the shape of the stage; mirroring flips it left to right.
    function applyPicture() {
      pic.bri = clampNum(pic.bri, 50, 150, 100);
      pic.con = clampNum(pic.con, 50, 150, 100);
      pic.sat = clampNum(pic.sat, 0, 200, 100);
      pic.rot = ((Math.round(pic.rot / 90) * 90) % 360 + 360) % 360;
      pic.mirror = !!pic.mirror;
      video.style.filter = (pic.bri === 100 && pic.con === 100 && pic.sat === 100) ? '' :
        'brightness(' + pic.bri + '%) contrast(' + pic.con + '%) saturate(' + pic.sat + '%)';
      stage.classList.toggle('lvp-rot90', pic.rot === 90);
      stage.classList.toggle('lvp-rot180', pic.rot === 180);
      stage.classList.toggle('lvp-rot270', pic.rot === 270);
      stage.classList.toggle('lvp-mirror', pic.mirror);
      applyAspect();
    }
    // A film turned by a quarter takes the height of the stage as its width
    // and the other way round; the numbers are kept current on every change
    // of size (fullscreen, the mini window, a narrower window)
    function fitRotated() {
      if (pic.rot % 180 === 0) { video.style.width = ''; video.style.height = ''; return; }
      const w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      video.style.width = h + 'px';
      video.style.height = w + 'px';
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (pic.rot % 180) fitRotated(); }).observe(stage);

    // ---- v1.3.15 — frame capture ----
    function captureFrame(copy) {
      if (!video.videoWidth) { toast('There is no frame to capture yet', '📷'); return; }
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      try { c.getContext('2d').drawImage(video, 0, 0); }
      catch (e) { toast('This video does not allow frame capture', '📷'); return; }
      const page = state.pages.find((pg) => pg.id === state.currentPageId);
      const name = ((page && page.title ? page.title : 'Lumen') + ' ' + fmtTime(video.currentTime))
        .replace(/:/g, '-').replace(/[^\w\- ]+/g, '').trim().replace(/ +/g, '-');
      const saveFile = (instead) => {
        const url = URL.createObjectURL(instead.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        toast(instead.ofClipboard ? 'The clipboard did not take the image — the frame was saved as a PNG file instead' : 'Frame saved as a PNG file', '📷');
      };
      try {
        c.toBlob((blob) => {
          if (!blob) { toast('This video does not allow frame capture', '📷'); return; }
          if (!copy) { saveFile({ blob }); return; }
          // Copying goes through the clipboard, which a browser may refuse
          // (or leave waiting): the frame is saved as a file instead of
          // being lost
          const write = (navigator.clipboard && window.ClipboardItem)
            ? navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })])
            : Promise.reject(new Error('no clipboard images here'));
          Promise.race([write, new Promise((_, no) => setTimeout(() => no(new Error('clipboard slow')), 1500))])
            .then(() => toast('Frame copied — paste it where you want it', '📷'))
            .catch(() => saveFile({ blob, ofClipboard: true }));
        }, 'image/png');
      } catch (e) { toast('This video does not allow frame capture', '📷'); }
    }
    // a number inside its range (the default when the saved value is not one)
    function clampNum(v, lo, hi, d) { return (typeof v === 'number' && isFinite(v)) ? Math.max(lo, Math.min(hi, v)) : d; }

    // ---- v1.3.15 — the info panel ----
    let statsTimer = 0;
    function updStats() {
      if (!stage.isConnected) { setStats(false); return; }
      let end = 0;
      try { for (let i = 0; i < video.buffered.length; i++) end = Math.max(end, video.buffered.end(i)); } catch (e) {}
      const buf = (isFinite(video.duration) && video.duration > 0) ? Math.round(end / video.duration * 100) : 0;
      let frames = '';
      try {
        const q = video.getVideoPlaybackQuality();
        frames = '  ·  ' + q.totalVideoFrames + ' frames' + (q.droppedVideoFrames ? ' (' + q.droppedVideoFrames + ' dropped)' : '');
      } catch (e) {}
      const src = video.currentSrc || '';
      const kind = src.startsWith('data:') ? 'embedded in the page' : src.startsWith('blob:') ? 'in memory' : src.startsWith('http') ? 'the web' : 'a local file';
      els.stats.textContent =
        video.videoWidth + ' × ' + video.videoHeight + '   shown ' + stage.clientWidth + ' × ' + stage.clientHeight + '\n' +
        fmtTime(video.currentTime) + ' / ' + fmtTime(video.duration) + '   ·   ' + video.playbackRate + '×   ·   ' +
        (video.muted ? 'muted' : Math.round(video.volume * 100) + '%') + '\n' +
        'buffer ' + buf + '%' + frames + '\n' +
        'source: ' + kind +
        (abB !== null ? '\nA–B  ' + fmtTime(abA) + ' – ' + fmtTime(abB) : '') +
        (marks.length ? '\nbookmarks  ' + marks.length : '');
    }
    function setStats(on) {
      statsOn = on;
      els.stats.hidden = !on;
      if (statsTimer) { clearInterval(statsTimer); statsTimer = 0; }
      if (on) { updStats(); statsTimer = setInterval(updStats, 500); }
    }

    // ---- fullscreen & PiP ----
    const toggleFS = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (wrap.requestFullscreen) wrap.requestFullscreen().catch(() => {});
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      else toast('Fullscreen unavailable', '⛶');
    };
    els.fs.addEventListener('click', toggleFS);
    // PiP: hide the button only when the API is genuinely unavailable
    const pipOK = 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled && (video.disablePictureInPicture !== true);
    if (!pipOK) els.pip.style.display = 'none';
    else els.pip.addEventListener('click', async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await video.requestPictureInPicture();
      } catch (e) { toast('Picture-in-picture unavailable here', '⧉'); }
    });

    // ---- settings menu ----
    let menuOpen = false;
    // On a wide stage the menu has two columns (playback on the left, the
    // picture, the frame, the bookmarks and the info on the right); on a
    // small one they follow each other and the menu scrolls inside the player
    function renderMenu() {
      const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
      const wide = !miniOn && stage.clientWidth >= 560;
      menu.classList.toggle('wide', wide);
      const sec = (extra, inner) => '<div class="lvp-msec ' + extra + '">' + inner + '</div>';
      const picRow = (key, label, min, max) =>
        '<label class="lvp-menu-row lvp-pic"><span class="lvp-mlab">' + label + '</span>' +
          '<input type="range" class="lvp-mslider lvp-mpic" data-pic="' + key + '" min="' + min + '" max="' + max + '" step="5" value="' + pic[key] + '" aria-label="' + label + '">' +
          '<span class="lvp-mval2">' + pic[key] + '%</span></label>';
      const colA =
        '<div class="lvp-menu-title">Speed</div>' +
        '<div class="lvp-menu-row">' + rates.map(r =>
          '<button type="button" class="lvp-mrate' + (video.playbackRate === r ? ' on' : '') + '" data-r="' + r + '">' + r + '×</button>').join('') + '</div>' +
        '<div class="lvp-menu-title">Scale' + (stage.dataset.width ? ' (on ' + stage.dataset.width + ' width)' : '') + '</div>' +
        '<div class="lvp-menu-row lvp-scale-row">' +
          '<button type="button" class="lvp-mrate lvp-mscale" data-s="-10">−</button>' +
          '<input type="range" class="lvp-mslider" min="25" max="150" step="5" value="' + scale + '" aria-label="Scale percent">' +
          '<span class="lvp-mval">' + scale + '%</span>' +
          '<button type="button" class="lvp-mrate lvp-mscale" data-s="10">+</button>' +
          '<button type="button" class="lvp-mrate lvp-mscale" data-s="100">Fit</button>' +
        '</div>' +
        '<div class="lvp-menu-row">' +
          '<label class="lvp-mlabel"><input type="checkbox" class="lvp-mloop"' + (video.loop ? ' checked' : '') + '> Loop</label>' +
          '<label class="lvp-mlabel"><input type="checkbox" class="lvp-mnative"' + (nativeMode ? ' checked' : '') + '> Native controls</label>' +
        '</div>' +
        '<div class="lvp-menu-title">Frame step</div>' +
        '<div class="lvp-menu-row">' +
          '<button type="button" class="lvp-mrate lvp-mstep" data-d="-1">|◀ prev</button>' +
          '<button type="button" class="lvp-mrate lvp-mstep" data-d="1">next ▶|</button>' +
          '<span class="lvp-mhint">also , and . keys</span>' +
        '</div>';
      const colB =
        '<div class="lvp-menu-title">Picture</div>' +
        picRow('bri', 'Brightness', 50, 150) + picRow('con', 'Contrast', 50, 150) + picRow('sat', 'Colour', 0, 200) +
        '<div class="lvp-menu-row">' +
          '<button type="button" class="lvp-mrate lvp-mrot" title="Turn the picture by a quarter turn">↻ ' + pic.rot + '°</button>' +
          '<button type="button" class="lvp-mrate lvp-mmirror"' + (pic.mirror ? ' aria-pressed="true"' : '') + '>⇔ Mirror</button>' +
          '<button type="button" class="lvp-mrate lvp-mreset">Reset</button>' +
        '</div>' +
        '<div class="lvp-menu-title">This frame</div>' +
        '<div class="lvp-menu-row">' +
          '<button type="button" class="lvp-mrate lvp-mcopy" title="Copy the frame shown (C)">Copy frame</button>' +
          '<button type="button" class="lvp-mrate lvp-msave" title="Save the frame shown as a PNG file">Save PNG</button>' +
        '</div>' +
        '<div class="lvp-menu-title">Bookmarks</div>' +
        (marks.length
          ? '<div class="lvp-marks-list">' + marks.map((t) =>
              '<div class="lvp-mk"><button type="button" class="lvp-mrate lvp-mmark" data-t="' + t + '">' + fmtTime(t) + '</button>' +
              '<button type="button" class="lvp-mrate lvp-mkdel" data-t="' + t + '" title="Remove this bookmark" aria-label="Remove the bookmark at ' + fmtTime(t) + '">×</button></div>').join('') + '</div>'
          : '<div class="lvp-marks-empty">None yet — press B at a moment you want to find again.</div>') +
        '<div class="lvp-menu-title">Window</div>' +
        '<div class="lvp-menu-row">' +
          '<label class="lvp-mlabel"><input type="checkbox" class="lvp-mstats"' + (statsOn ? ' checked' : '') + '> Info</label>' +
          '<button type="button" class="lvp-mrate lvp-mmini"' + (miniOn ? ' aria-pressed="true"' : '') + '>▭ Mini player</button>' +
        '</div>';
      menu.innerHTML = sec('lvp-only-full', colA) + sec('', colB);
      // wire
      menu.querySelectorAll('.lvp-mrate[data-r]').forEach(b => b.addEventListener('click', () => {
        video.playbackRate = +b.dataset.r; flash(b.dataset.r + '×'); renderMenu();
      }));
      const slider = menu.querySelector('.lvp-scale-row .lvp-mslider');
      slider.addEventListener('input', () => { scale = +slider.value; applySize(); menu.querySelector('.lvp-mval').textContent = scale + '%'; });
      menu.querySelectorAll('.lvp-mscale').forEach(b => b.addEventListener('click', () => {
        scale = b.dataset.s === '100' ? 100 : scale + (+b.dataset.s);
        applySize(); renderMenu();
      }));
      menu.querySelector('.lvp-mloop').addEventListener('change', (e) => { video.loop = e.target.checked; persist(); });
      menu.querySelector('.lvp-mnative').addEventListener('change', (e) => { setNative(e.target.checked); });
      menu.querySelectorAll('.lvp-mstep').forEach(b => b.addEventListener('click', () => {
        video.pause();
        video.currentTime = Math.max(0, video.currentTime + (+b.dataset.d) / 30);
      }));
      // the picture
      menu.querySelectorAll('.lvp-mpic').forEach(b => b.addEventListener('input', () => {
        pic[b.dataset.pic] = +b.value;
        applyPicture(); persist();
        b.nextElementSibling.textContent = b.value + '%';
      }));
      menu.querySelector('.lvp-mrot').addEventListener('click', () => {
        pic.rot = (pic.rot + 90) % 360; applyPicture(); persist(); renderMenu(); flash('Turned ' + pic.rot + '°');
      });
      menu.querySelector('.lvp-mmirror').addEventListener('click', () => {
        pic.mirror = !pic.mirror; applyPicture(); persist(); renderMenu(); flash(pic.mirror ? 'Mirror on' : 'Mirror off');
      });
      menu.querySelector('.lvp-mreset').addEventListener('click', () => {
        Object.assign(pic, { bri: 100, con: 100, sat: 100, rot: 0, mirror: false });
        applyPicture(); persist(); renderMenu(); flash('Picture reset');
      });
      // the frame
      menu.querySelector('.lvp-mcopy').addEventListener('click', () => captureFrame(true));
      menu.querySelector('.lvp-msave').addEventListener('click', () => captureFrame(false));
      // the bookmarks
      menu.querySelectorAll('.lvp-mmark').forEach(b => b.addEventListener('click', () => { video.currentTime = +b.dataset.t; flash('⚑  ' + fmtTime(+b.dataset.t)); }));
      menu.querySelectorAll('.lvp-mkdel').forEach(b => b.addEventListener('click', () => {
        marks = marks.filter((t) => t !== +b.dataset.t);
        persist(); drawMarks(); renderMenu();
      }));
      // the window
      menu.querySelector('.lvp-mstats').addEventListener('change', (e) => setStats(e.target.checked));
      menu.querySelector('.lvp-mmini').addEventListener('click', () => setMini(true));
    }
    els.settings.addEventListener('click', () => {
      menuOpen = !menuOpen;
      renderMenu();
      menu.hidden = !menuOpen;
    });
    // close the menu on outside clicks / Esc
    document.addEventListener('pointerdown', (e) => {
      if (menuOpen && !stage.contains(e.target) && e.target !== els.settings) { menuOpen = false; menu.hidden = true; }
    });

    // ---- native ↔ custom switching (the v1.3.13 bug: one-way, bar hidden) ----
    function setNative(on) {
      nativeMode = on;
      video.controls = on;
      ui.classList.toggle('lvp-hidden', on);
      nativePill.hidden = !on;
      // in native mode the browser owns gestures: no custom clicks
      stage.classList.toggle('lvp-nativemode', on);
      if (on) wake();
    }
    nativePill.addEventListener('click', () => { setNative(false); menuOpen = false; menu.hidden = true; });
    if (wantedNative) setNative(true);   // kept for future use — never true now

    // ---- keyboard shortcuts (target = video/stage, keys bubble here) ----
    stage.tabIndex = 0;
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-label', 'Video player');
    stage.addEventListener('keydown', (e) => {
      if (e.target !== stage && e.target !== video) return;
      const k = e.key.toLowerCase();
      let used = true;
      if (e.code === 'Space' || k === 'k') { if (video.paused) video.play().catch(() => {}); else video.pause(); }
      else if (k === 'j') video.currentTime = Math.max(0, video.currentTime - 10);
      else if (k === 'l') video.currentTime += 10;
      else if (e.shiftKey && e.key === 'ArrowLeft') jumpMark(-1);
      else if (e.shiftKey && e.key === 'ArrowRight') jumpMark(1);
      else if (e.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - 5);
      else if (e.key === 'ArrowRight') video.currentTime += 5;
      else if (e.key === 'ArrowUp') { video.volume = Math.min(1, video.volume + .1); video.muted = false; flash('Volume ' + Math.round(video.volume * 100) + '%'); }
      else if (e.key === 'ArrowDown') { video.volume = Math.max(0, video.volume - .1); flash('Volume ' + Math.round(video.volume * 100) + '%'); }
      else if (k === 'm') { video.muted = !video.muted; flash(video.muted ? 'Muted' : 'Sound on'); }
      else if (k === 'f') toggleFS();
      else if (k === 'p' && pipOK) {
        (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(() => {});
      }
      else if (k === 'r') { video.loop = !video.loop; persist(); toast(video.loop ? 'Loop on' : 'Loop off', '↻'); }
      else if (e.key === ',') { video.pause(); video.currentTime = Math.max(0, video.currentTime - 1 / 30); }
      else if (e.key === '.') { video.pause(); video.currentTime += 1 / 30; }
      else if (e.key === '+' || e.key === '=') { scale += 10; applyScaleFromKeys(); }
      else if (e.key === '-') { scale -= 10; applyScaleFromKeys(); }
      else if (/^[0-9]$/.test(e.key) && isFinite(video.duration)) { video.currentTime = video.duration * (+e.key / 10); flash(fmtTime(video.currentTime)); }
      // v1.3.15
      else if (k === 'a') setAB();
      else if (k === 'b') toggleMark();
      else if (k === 'c') captureFrame(true);
      else if (k === 'i') { setStats(!statsOn); if (menuOpen) renderMenu(); }
      // Esc closes the menu first, then leaves the mini window; with neither
      // open the key goes on to the page (it closes the top dialog there)
      else if (e.key === 'Escape') {
        if (menuOpen) { menuOpen = false; menu.hidden = true; }
        else if (miniOn) setMini(false);
        else used = false;
      }
      else used = false;
      if (used) { e.preventDefault(); e.stopPropagation(); }
    });
    function applyScaleFromKeys() { applySize(); flash(scale + '%'); }
  }


  // -------- Swagger / OpenAPI renderer --------
  // Credentials are stored per-spec in memory only — never persisted to localStorage.
  const swaggerCredentials = new Map();

  async function initializeSwagger(container) {
    const url = container.dataset.specUrl;
    const inline = container.dataset.spec;
    let spec;
    try {
      if (url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        try { spec = JSON.parse(text); }
        catch { spec = window.jsyaml ? jsyaml.load(text) : null; if (!spec) throw new Error('Failed to parse (install js-yaml for YAML support)'); }
      } else {
        const raw = decodeURIComponent(inline);
        try { spec = JSON.parse(raw); }
        catch { spec = window.jsyaml ? jsyaml.load(raw) : null; if (!spec) throw new Error('Invalid JSON'); }
      }
      if (!spec || !spec.paths) throw new Error('Not a valid OpenAPI spec (missing paths)');
      renderSwagger(container, spec);
    } catch (e) {
      container.innerHTML = '<div class="swagger-error">⚠ Failed to load API spec: ' + escapeHtml(e.message) + '</div>';
    }
  }

  function renderSwagger(container, spec) {
    const info = spec.info || {};
    const servers = spec.servers || [];
    const paths = spec.paths || {};
    const components = spec.components || {};
    const securitySchemes = components.securitySchemes || {};
    const specId = 'sw-' + Math.random().toString(36).slice(2, 8);
    container.dataset.specId = specId;

    // Initialize credential store for this spec
    if (!swaggerCredentials.has(specId)) {
      const creds = {};
      Object.keys(securitySchemes).forEach(name => { creds[name] = { type: securitySchemes[name].type, value: '' }; });
      swaggerCredentials.set(specId, creds);
    }

    let html = '<div class="swagger">';

    // Info section
    html += '<div class="swagger-info">';
    html += '<span class="swagger-title">' + escapeHtml(info.title || 'API') + '</span>';
    if (info.version) html += '<span class="swagger-version">v' + escapeHtml(info.version) + '</span>';
    if (info.description) html += '<div class="swagger-desc">' + escapeHtml(info.description) + '</div>';
    if (servers.length) {
      html += '<div class="swagger-servers">Base URL: <code>' + escapeHtml(servers[0].url) + '</code>';
      if (servers.length > 1) html += ' <span>(' + servers.length + ' servers available)</span>';
      html += '</div>';
    }
    html += '</div>';

    // Auth panel
    const schemeKeys = Object.keys(securitySchemes);
    if (schemeKeys.length) {
      html += '<div class="swagger-auth">';
      html += '<div class="swagger-auth-header">🔐 Authentication — credentials stored in memory only</div>';
      schemeKeys.forEach(name => {
        const scheme = securitySchemes[name];
        html += renderAuthInput(specId, name, scheme);
      });
      html += '</div>';
    }

    // Group endpoints by tag
    const tags = {};
    const tagOrder = [];
    Object.keys(paths).forEach(path => {
      const methods = paths[path] || {};
      ['get','post','put','delete','patch','options','head'].forEach(method => {
        const op = methods[method];
        if (!op) return;
        const tag = (op.tags && op.tags[0]) || 'Default';
        if (!tags[tag]) { tags[tag] = []; tagOrder.push(tag); }
        tags[tag].push({ path, method, op });
      });
    });

    tagOrder.forEach(tag => {
      html += '<div class="swagger-tag">';
      html += '<div class="swagger-tag-title">' + escapeHtml(tag) + '</div>';
      tags[tag].forEach(({ path, method, op }) => {
        html += renderEndpoint(specId, path, method, op, servers, securitySchemes);
      });
      html += '</div>';
    });

    html += '</div>';
    container.innerHTML = html;

    // Attach handlers
    attachSwaggerHandlers(container, spec, specId);
  }

  function renderAuthInput(specId, name, scheme) {
    const type = scheme.type;
    let label, placeholder, html = '';
    html += '<div class="swagger-auth-scheme">';
    html += '<div class="swagger-auth-scheme-label"><strong>' + escapeHtml(name) + '</strong> — ' + escapeHtml(type);
    if (scheme.description) html += ' · ' + escapeHtml(scheme.description);
    html += '</div>';
    if (type === 'http' && scheme.scheme === 'bearer') {
      html += '<input type="password" class="swagger-auth-input" data-auth="' + escapeHtml(specId) + ':' + escapeHtml(name) + '" data-auth-type="bearer" placeholder="Bearer token" autocomplete="off">';
    } else if (type === 'apiKey') {
      const loc = scheme.in || 'header';
      html += '<input type="text" class="swagger-auth-input" data-auth="' + escapeHtml(specId) + ':' + escapeHtml(name) + '" data-auth-type="apikey" data-auth-in="' + escapeHtml(loc) + '" data-auth-name="' + escapeHtml(scheme.name || 'X-API-Key') + '" placeholder="' + escapeHtml(scheme.name || 'API Key') + ' value" autocomplete="off">';
    } else if (type === 'http' && scheme.scheme === 'basic') {
      html += '<div class="swagger-auth-row"><input type="text" class="swagger-auth-input" data-auth="' + escapeHtml(specId) + ':' + escapeHtml(name) + ':user" data-auth-type="basic-user" placeholder="Username" autocomplete="off"><input type="password" class="swagger-auth-input" data-auth="' + escapeHtml(specId) + ':' + escapeHtml(name) + ':pass" data-auth-type="basic-pass" placeholder="Password" autocomplete="off"></div>';
    } else {
      html += '<div class="swagger-auth-scheme-label">Auth type "' + escapeHtml(type) + '" not supported for try-it-out</div>';
    }
    html += '</div>';
    return html;
  }

  function renderEndpoint(specId, path, method, op, servers, securitySchemes) {
    const params = op.parameters || [];
    const requestBody = op.requestBody;
    const responses = op.responses || {};
    const security = op.security || [];
    const baseUrl = (servers && servers[0]) ? servers[0].url : '';
    const methodUpper = method.toUpperCase();

    let html = '<div class="swagger-endpoint" data-endpoint="' + escapeHtml(specId + ':' + method + path) + '">';
    // Summary row (click to expand)
    html += '<div class="swagger-endpoint-summary">';
    html += '<span class="swagger-method-badge swagger-method-' + method + '">' + methodUpper + '</span>';
    html += '<span class="swagger-path">' + escapeHtml(path) + '</span>';
    if (op.summary) html += '<span class="swagger-summary-text">' + escapeHtml(op.summary) + '</span>';
    html += '<span class="swagger-endpoint-toggle">▶</span>';
    html += '</div>';

    // Details
    html += '<div class="swagger-endpoint-details">';

    // Description
    if (op.description) html += '<div class="swagger-desc-text">' + escapeHtml(op.description) + '</div>';

    // Parameters reference table
    if (params.length) {
      html += '<div class="swagger-section-label">Parameters</div>';
      html += '<table class="swagger-params"><thead><tr><th>Name</th><th>In</th><th>Type</th><th>Description</th></tr></thead><tbody>';
      params.forEach(p => {
        const schema = p.schema || {};
        html += '<tr>';
        html += '<td class="swagger-param-name">' + escapeHtml(p.name) + (p.required ? '<span class="swagger-param-required">*</span>' : '') + '</td>';
        html += '<td class="swagger-param-in">' + escapeHtml(p.in) + '</td>';
        html += '<td class="swagger-param-type">' + escapeHtml(schema.type || '') + '</td>';
        html += '<td class="swagger-param-desc">' + escapeHtml(p.description || '') + '</td>';
        html += '</tr>';
      });
      html += '</tbody></table>';
    }

    // Try-it-out form
    html += '<div class="swagger-section-label">Try it out</div>';
    html += '<div class="swagger-tryout">';
    // Path/query params as inputs
    if (params.length) {
      params.forEach(p => {
        const schema = p.schema || {};
        const required = p.required ? '<span class="swagger-req">*</span>' : '';
        html += '<div class="swagger-input-row">';
        html += '<label class="swagger-input-label">' + escapeHtml(p.name) + required + ' <span class="swagger-param-in">(' + escapeHtml(p.in) + ')</span></label>';
        html += '<input type="text" class="swagger-input-field" data-param="' + escapeHtml(p.in) + ':' + escapeHtml(p.name) + '" placeholder="' + escapeHtml(schema.type || 'string') + '" autocomplete="off">';
        html += '</div>';
      });
    }
    // Request body
    if (requestBody && requestBody.content) {
      const content = requestBody.content['application/json'] || requestBody.content[Object.keys(requestBody.content)[0]];
      if (content) {
        const example = content.example ? JSON.stringify(content.example, null, 2) : (content.schema ? '{}' : '');
        html += '<div class="swagger-input-row"><label class="swagger-input-label">body</label></div>';
        html += '<textarea class="swagger-textarea" data-body="1" placeholder="Request body (JSON)">' + escapeHtml(example) + '</textarea>';
      }
    }
    // Auth indicator
    if (security.length && Object.keys(securitySchemes).length) {
      const schemeNames = security.map(s => Object.keys(s)[0]).filter(n => securitySchemes[n]);
      if (schemeNames.length) {
        html += '<div class="swagger-response-meta">🔒 Uses auth: ' + escapeHtml(schemeNames.join(', ')) + ' — set credentials above</div>';
      }
    }
    // Try button
    html += '<button class="swagger-try-btn" data-try="' + escapeHtml(specId + ':' + method + path) + '">⚡ Send request</button>';
    // Response area
    html += '<div class="swagger-response" data-response="' + escapeHtml(specId + ':' + method + path) + '"></div>';
    html += '</div>'; // tryout

    // Responses reference
    const respKeys = Object.keys(responses);
    if (respKeys.length) {
      html += '<div class="swagger-section-label">Responses</div>';
      respKeys.forEach(code => {
        const r = responses[code];
        const colorClass = (code >= 200 && code < 300) ? 'success' : (code >= 400) ? 'error' : (code >= 300 && code < 400) ? 'redirect' : '';
        html += '<div class="swagger-response-meta"><span class="swagger-response-status ' + colorClass + '">' + escapeHtml(code) + '</span> ' + escapeHtml(r.description || '') + '</div>';
      });
    }

    html += '</div>'; // details
    html += '</div>'; // endpoint
    return html;
  }

  function attachSwaggerHandlers(container, spec, specId) {
    const servers = spec.servers || [];
    const securitySchemes = (spec.components || {}).securitySchemes || {};

    // Expand/collapse endpoints
    container.querySelectorAll('.swagger-endpoint-summary').forEach(summary => {
      summary.addEventListener('click', () => {
        summary.parentElement.classList.toggle('open');
      });
    });

    // Auth inputs — store in memory
    container.querySelectorAll('.swagger-auth-input').forEach(input => {
      input.addEventListener('input', () => {
        const creds = swaggerCredentials.get(specId) || {};
        const key = input.dataset.auth.split(':')[1];
        const authType = input.dataset.authType;
        if (authType === 'bearer') {
          creds[key] = { type: 'bearer', value: input.value };
        } else if (authType === 'apikey') {
          creds[key] = { type: 'apikey', value: input.value, in: input.dataset.authIn, name: input.dataset.authName };
        } else if (authType === 'basic-user') {
          creds[key] = creds[key] || { type: 'basic', user: '', pass: '' };
          creds[key].user = input.value;
          creds[key].type = 'basic';
        } else if (authType === 'basic-pass') {
          creds[key] = creds[key] || { type: 'basic', user: '', pass: '' };
          creds[key].pass = input.value;
          creds[key].type = 'basic';
        }
        swaggerCredentials.set(specId, creds);
      });
    });

    // Try-it-out buttons
    container.querySelectorAll('.swagger-try-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const endpointId = btn.dataset.try;
        const match = endpointId.match(/^[^:]+:([^:]+):(.*)$/);
        if (!match) return;
        const method = match[1];
        const path = match[2];
        const endpointEl = btn.closest('.swagger-endpoint');
        if (!endpointEl) return;
        executeSwaggerRequest(specId, method, path, endpointEl, servers, spec.paths[path][method], spec.security || []);
      });
    });
  }

  async function executeSwaggerRequest(specId, method, path, endpointEl, servers, op, globalSecurity) {
    const responseEl = endpointEl.querySelector('.swagger-response');
    const btn = endpointEl.querySelector('.swagger-try-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Sending…';
    responseEl.classList.add('show');

    const baseUrl = (servers && servers[0]) ? servers[0].url.replace(/\/$/, '') : '';
    let url = path;
    const headers = {};
    const queryParams = [];

    // Collect parameter values
    endpointEl.querySelectorAll('.swagger-input-field[data-param]').forEach(input => {
      const val = input.value.trim();
      if (!val) return;
      const [loc, name] = input.dataset.param.split(':');
      if (loc === 'path') {
        url = url.replace('{' + name + '}', encodeURIComponent(val));
      } else if (loc === 'query') {
        queryParams.push(encodeURIComponent(name) + '=' + encodeURIComponent(val));
      } else if (loc === 'header') {
        headers[name] = val;
      }
    });
    if (queryParams.length) url += '?' + queryParams.join('&');

    // Body
    let body = null;
    const bodyEl = endpointEl.querySelector('.swagger-textarea[data-body]');
    if (bodyEl && bodyEl.value.trim()) {
      body = bodyEl.value.trim();
      headers['Content-Type'] = 'application/json';
    }

    // Auth
    const creds = swaggerCredentials.get(specId) || {};
    const security = op.security || globalSecurity || [];
    if (security.length) {
      security.forEach(sec => {
        const schemeName = Object.keys(sec)[0];
        const cred = creds[schemeName];
        if (!cred || !cred.value) return;
        if (cred.type === 'bearer') {
          headers['Authorization'] = 'Bearer ' + cred.value;
        } else if (cred.type === 'apikey') {
          if (cred.in === 'header') headers[cred.name] = cred.value;
          else if (cred.in === 'query') url += (url.includes('?') ? '&' : '?') + encodeURIComponent(cred.name) + '=' + encodeURIComponent(cred.value);
        } else if (cred.type === 'basic') {
          if (cred.user !== undefined && cred.pass !== undefined) {
            headers['Authorization'] = 'Basic ' + btoa(cred.user + ':' + cred.pass);
          }
        }
      });
    }

    // Build full URL after auth (apiKey-in-query may have modified url)
    const fullUrl = baseUrl + url;

    // Build curl for display
    let curl = 'curl -X ' + method.toUpperCase() + ' "' + fullUrl + '"';
    Object.keys(headers).forEach(h => { curl += ' \\\n  -H "' + h + ': ' + headers[h] + '"'; });
    if (body) curl += ' \\\n  -d \'' + body.replace(/'/g, "'\\''") + "'";

    // Execute
    const startTime = Date.now();
    try {
      const res = await fetch(fullUrl, { method: method.toUpperCase(), headers, body: body || undefined });
      const elapsed = Date.now() - startTime;
      const text = await res.text();
      let bodyDisplay = text;
      try { bodyDisplay = JSON.stringify(JSON.parse(text), null, 2); } catch (e) {}

      const statusClass = (res.status >= 200 && res.status < 300) ? 'success' : (res.status >= 400) ? 'error' : (res.status >= 300 && res.status < 400) ? 'redirect' : '';
      responseEl.innerHTML =
        '<div class="swagger-response-status ' + statusClass + '">Status: ' + res.status + ' ' + (res.statusText || '') + ' · ' + elapsed + 'ms</div>' +
        '<div class="swagger-response-body">' + escapeHtml(bodyDisplay || '(empty response)') + '</div>' +
        '<div class="swagger-response-meta">Response size: ' + (text.length).toLocaleString() + ' bytes</div>' +
        '<div class="swagger-curl" title="Click to copy">📋 ' + escapeHtml(curl) + '</div>';
      // Click curl to copy
      responseEl.querySelector('.swagger-curl').addEventListener('click', () => {
        navigator.clipboard.writeText(curl).then(() => toast('cURL copied'));
      });
    } catch (e) {
      responseEl.innerHTML =
        '<div class="swagger-response-status error">⚠ Request failed: ' + escapeHtml(e.message) + '</div>' +
        '<div class="swagger-response-body">' + escapeHtml(e.stack || e.message) + '</div>' +
        '<div class="swagger-response-meta">This is likely a CORS restriction. The API server must allow cross-origin requests from this domain, or you must run Lumen from the same origin as the API.</div>' +
        '<div class="swagger-curl" title="Click to copy">📋 ' + escapeHtml(curl) + '</div>';
      responseEl.querySelector('.swagger-curl').addEventListener('click', () => {
        navigator.clipboard.writeText(curl).then(() => toast('cURL copied'));
      });
    }
    btn.disabled = false;
    btn.textContent = '⚡ Send request';
  }

  // -------- Image slider --------
  function initializeSlider(slider) {
    const track = slider.querySelector('.slider-track');
    const slides = slider.querySelectorAll('.slider-slide');
    const dotsContainer = slider.querySelector('.slider-dots');
    if (!track || !slides.length) return;
    slider.dataset.current = '0';
    // Build dots
    if (dotsContainer) {
      dotsContainer.innerHTML = Array.from(slides).map((_, i) =>
        `<div class="slider-dot${i === 0 ? ' active' : ''}" data-idx="${i}"></div>`
      ).join('');
      dotsContainer.querySelectorAll('.slider-dot').forEach(dot => {
        dot.addEventListener('click', () => sliderGoTo(slider, parseInt(dot.dataset.idx)));
      });
    }
    // Touch / swipe support
    let startX = 0, isDown = false;
    track.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; isDown = true; }, { passive: true });
    track.addEventListener('touchend', (e) => {
      if (!isDown) return;
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 50) sliderGo(slider.querySelector('.slider-btn'), dx < 0 ? 1 : -1);
      isDown = false;
    }, { passive: true });
  }

  function sliderGo(btn, direction) {
    const slider = btn.closest('.slider');
    if (!slider) return;
    const current = parseInt(slider.dataset.current || '0');
    const slides = slider.querySelectorAll('.slider-slide');
    const total = slides.length;
    let next = current + direction;
    if (next < 0) next = total - 1;
    if (next >= total) next = 0;
    sliderGoTo(slider, next);
  }

  function sliderGoTo(slider, idx) {
    const track = slider.querySelector('.slider-track');
    const slides = slider.querySelectorAll('.slider-slide');
    const dots = slider.querySelectorAll('.slider-dot');
    if (!track || !slides.length) return;
    const isRTL = document.documentElement.getAttribute('dir') === 'rtl';
    const offset = isRTL ? idx * 100 : -idx * 100;
    track.style.transform = `translateX(${offset}%)`;
    slider.dataset.current = idx;
    dots.forEach((d, i) => d.classList.toggle('active', i === idx));
  }

  // -------- PDF viewers (:::pdf file://ID) --------
  // The iframe loads the stored PDF through a blob URL; the bar offers
  // Open (new tab) and Save. data: PDFs don't render in <embed> in
  // Chromium, so the blob + iframe path is the reliable one.
  function initializePdfViewers(rootEl) {
    rootEl.querySelectorAll('.pdf-viewer').forEach(wrap => {
      if (wrap.dataset.ready) return;
      wrap.dataset.ready = '1';
      const ref = wrap.dataset.pdf || '';
      const m = ref.match(/file:\/\/([a-z0-9]+)/);
      const rec = m ? fileStore[m[1]] : null;
      if (!rec) {
        wrap.innerHTML = '<div class="pdf-missing">PDF not found in this document (re-upload the file to fix the embed)</div>';
        return;
      }
      // v1.3.7 — decode to real BYTES: a string through new Blob([s]) would
      // UTF-8 re-encode every byte >= 0x80 and corrupt the file (the old
      // blank-frame bug in real browsers).
      const bytes = decodeDataUrlBytes(rec.dataUrl);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const frame = wrap.querySelector('.pdf-frame');
      if (frame) {
        frame.src = url;
        frame.removeAttribute('srcdoc');
        // v1.3.7 — webviews without a PDF plugin show a blank white frame;
        // after a moment, if the frame is still empty, swap in a fallback
        // page with the Open / Save actions (which always work).
        setTimeout(() => {
          try {
            const d = frame.contentDocument;
            if (d && d.body && !d.body.childElementCount) {
              frame.removeAttribute('src');
              frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><style>'
                + 'body{font:13px/1.5 system-ui,Arial;margin:0;display:grid;place-items:center;height:100vh;color:#444;background:#fafafa}'
                + 'button{margin:0 4px;padding:8px 14px;border:1px solid #ccc;border-radius:6px;background:#fff;cursor:pointer;font-size:13px}'
                + '</style></head><body>'
                + '<div style="text-align:center">'
                + '<div style="font-size:34px">📄</div>'
                + '<div style="margin:6px 0 14px">' + escapeHtml(rec.name || 'document.pdf') + '</div>'
                + '<button onclick="window.open(\''
                + url + '\',\'_blank\')">↗ Open PDF</button>'
                + '<button onclick="location.href=\''
                + url + '\'">⬇ Save PDF</button>'
                + '</div></body></html>';
            }
          } catch (e) { /* cross-origin frame — plugin is showing the PDF */ }
        }, 700);
      }
      const name = wrap.querySelector('.pdf-name');
      if (name && rec.name) name.textContent = '📄 ' + rec.name;
      wrap.querySelectorAll('.pdf-open,.pdf-save').forEach(btn => {
        btn.addEventListener('click', () => {
          if (btn.classList.contains('pdf-open')) {
            const w = window.open(url, '_blank');
            if (!w) toast('Pop-up blocked — allow pop-ups to open the PDF', '⚠');
          } else {
            const a = document.createElement('a');
            a.href = url; a.download = rec.name || 'document.pdf';
            document.body.appendChild(a); a.click(); a.remove();
          }
        });
      });
    });
  }

  // -------- Local HTML embeds (:::embed file://ID) --------
  // Binds the “Open in new tab” / “Save” actions on live-embedded HTML files.
  function initializeEmbeds(rootEl) {
    rootEl.querySelectorAll('.embed-local').forEach(wrap => {
      if (wrap.dataset.ready) return;
      wrap.dataset.ready = '1';
      const id = wrap.dataset.embedId;
      wrap.querySelectorAll('.embed-local-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const rec = fileStore[id];
          if (!rec || !rec.dataUrl) { toast('Embedded file is no longer available', '⚠'); return; }
          const htmlText = decodeDataUrl(rec.dataUrl);
          const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          if (btn.dataset.embedAct === 'open') {
            const w = window.open(url, '_blank');
            if (!w) toast('Pop-up blocked — allow pop-ups to open the embed', '⚠');
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          } else {
            const a = document.createElement('a');
            a.href = url;
            a.download = rec.name || 'embedded.html';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
          }
        });
      });
    });
  }

  // v1.3.2 — when direction is 'auto', each top-level block in the content
  // area gets dir="auto": the browser aligns each block by its own first
  // strong character. Persian/Arabic text → RTL, everything else → LTR.
  // v1.3.10 — the script of the first letter in a text: the rule the browser
  // applies to dir="auto" (letters only — digits and punctuation are neutral).
  function firstStrongDirection(text) {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if ((c >= 0x590 && c <= 0x8FF) || (c >= 0xFB50 && c <= 0xFEFF)) return 'rtl';
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0xC0 && c <= 0x24F) || (c >= 0x370 && c <= 0x52F)) return 'ltr';
    }
    return '';
  }
  function applyAutoDirection(container) {
    if (!container) return;
    // the element that holds the blocks: the container itself when it is the
    // text area (the editor preview), otherwise the text area inside it
    const area = container.matches('.markdown, .page-content') ? container
      : (container.querySelector('.markdown, .page-content') || container);
    [...area.children].forEach(el => {
      if (/^(STYLE|SCRIPT|BUTTON|INPUT|TEXTAREA|SELECT|IFRAME|SVG|CANVAS)$/.test(el.tagName)) return;
      // v1.3.10 — a callout opens with a title the app writes ("Tip",
      // "Warning") and a data table with its search bar. Read by dir="auto",
      // those English words decided the direction and a Persian callout
      // stayed on the left. The author's text decides instead: the body of
      // the callout, the CSV of the data table.
      const body = el.querySelector(':scope > .callout-body');
      let own = body ? body.textContent : '';
      if (!own && el.classList.contains('datatable') && el.dataset.csv) {
        try { own = decodeURIComponent(el.dataset.csv); } catch (e) { /* not decodable: leave it to the browser */ }
      }
      if (own) { el.setAttribute('dir', firstStrongDirection(own) || 'auto'); return; }
      if (!el.hasAttribute('dir')) el.setAttribute('dir', 'auto');
    });
  }

  // -------- Interactive screenshot walkthrough (:::tour) --------
  // Shows an app "in work" using only images: each step is a screenshot,
  // hotspots (x%,y% -> step) are clickable circles that jump between steps.
  function initializeTours(rootEl) {
    rootEl.querySelectorAll('.tour').forEach(tour => {
      if (tour.dataset.ready) return;
      tour.dataset.ready = '1';
      let steps;
      try { steps = JSON.parse(decodeURIComponent(tour.dataset.tour)); }
      catch (e) { tour.innerHTML = '<div class="swagger-error">Invalid tour data</div>'; return; }
      if (!steps.length) return;

      const stage = document.createElement('div');
      stage.className = 'tour-stage';
      const img = document.createElement('img');
      img.className = 'tour-img';
      img.alt = steps[0].alt || '';
      img.src = resolveFileUrl(steps[0].url);
      stage.appendChild(img);

      const caption = document.createElement('div');
      caption.className = 'tour-caption';

      const controls = document.createElement('div');
      controls.className = 'tour-controls';
      // v1.3.1 — the counter is now an editable input: type a step number
      // and press Enter to jump. Clicking arrows/dots still works too.
      controls.innerHTML =
        '<button class="tour-btn prev" type="button" title="Previous step" aria-label="Previous step">‹</button>' +
        '<div class="tour-dots">' + steps.map((_, i) => `<button type="button" class="tour-dot${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="Go to step ${i + 1}"></button>`).join('') + '</div>' +
        '<input class="tour-jump" type="text" inputmode="numeric" pattern="[0-9]*" value="1" aria-label="Step number — type and press Enter" title="Type a step number and press Enter">' +
        '<span class="tour-counter" aria-live="polite">/ ' + steps.length + '</span>' +
        '<button class="tour-btn next" type="button" title="Next step" aria-label="Next step">›</button>';
      tour.innerHTML = '';
      tour.appendChild(stage);
      tour.appendChild(caption);
      tour.appendChild(controls);

      let current = 0;
      function renderHotspots() {
        stage.querySelectorAll('.tour-hotspot').forEach(h => h.remove());
        (steps[current].hotspots || []).forEach(h => {
          if (h.to < 1 || h.to > steps.length) return;
          const btn = document.createElement('button');
          btn.className = 'tour-hotspot';
          btn.style.left = h.x + '%';
          btn.style.top = h.y + '%';
          btn.title = 'Go to step ' + h.to;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            show(h.to - 1, true);
          });
          stage.appendChild(btn);
        });
      }
      function show(i, viaHotspot) {
        current = Math.max(0, Math.min(steps.length - 1, i));
        const s = steps[current];
        img.src = resolveFileUrl(s.url);
        img.alt = s.alt || '';
        caption.textContent = (current + 1) + '. ' + (s.alt || '');
        caption.style.display = s.alt ? '' : 'none';
        controls.querySelector('.tour-counter').textContent = '/ ' + steps.length;
        const jump = controls.querySelector('.tour-jump');
        if (jump && document.activeElement !== jump) jump.value = String(current + 1);
        // The arrows fade out at the first / last step
        controls.querySelector('.prev').disabled = current === 0;
        controls.querySelector('.next').disabled = current === steps.length - 1;
        controls.querySelectorAll('.tour-dot').forEach((d, di) => d.classList.toggle('active', di === current));
        renderHotspots();
        if (viaHotspot) {
          stage.classList.remove('pulse');
          void stage.offsetWidth; // restart animation
          stage.classList.add('pulse');
        }
      }
      controls.querySelector('.prev').addEventListener('click', () => show(current - 1));
      controls.querySelector('.next').addEventListener('click', () => show(current + 1));
      controls.querySelectorAll('.tour-dot').forEach(d => d.addEventListener('click', () => show(parseInt(d.dataset.i))));
      // v1.3.1 — keyboard jump: number + Enter (also accepts arrows while focused)
      const jump = controls.querySelector('.tour-jump');
      jump.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const n = parseInt(jump.value, 10);
          if (!isNaN(n) && n >= 1 && n <= steps.length) {
            show(n - 1);
            jump.blur();
          } else {
            // out of range: flash the input and restore the current step
            jump.classList.add('tour-jump-bad');
            setTimeout(() => jump.classList.remove('tour-jump-bad'), 500);
            jump.value = String(current + 1);
          }
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); show(current + 1); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1); }
      });
      jump.addEventListener('focus', () => jump.select());
      show(0);
    });
  }

  // -------- Flowchart engine (:::flow) --------
  // 4 shapes (square / circle / diamond / hexagon), 4 directions (> < ^ v),
  // auto-organize via direction-constrained grid relaxation, rendered as SVG.
  function parseFlow(src) {
    const nodes = new Map(); // id -> { id, label, shape }
    const edges = [];        // { from, to, dir, label }
    (src || '').split('\n').forEach(line => {
      const l = line.trim();
      if (!l || l.startsWith('#') || l.startsWith('//')) return;
      // Node: ID[Label] | ID(Label) | ID{Label} | ID<Label>
      const nm = l.match(/^([A-Za-z0-9_-]+)\s*([\[\(\{<])([^)\]\}>]*)[\]\)\}>]$/);
      if (nm) {
        const label = nm[3].trim() || nm[1];
        nodes.set(nm[1], { id: nm[1], label, shape: nm[2] });
        return;
      }
      // Edge: A > B | label   (also ->, <, ^, v)
      const em = l.match(/^([A-Za-z0-9_-]+)\s*(->|>|<|\^|v|V)\s*([A-Za-z0-9_-]+)(?:\s*\|\s*(.+))?$/);
      if (em) {
        let dir = em[2] === '->' ? '>' : (em[2] === 'V' ? 'v' : em[2]);
        // "A -> B" and "A > B" both mean B sits to the RIGHT of A
        edges.push({ from: em[1], to: em[3], dir, label: (em[4] || '').trim() });
        if (!nodes.has(em[1])) nodes.set(em[1], { id: em[1], label: em[1], shape: '[' });
        if (!nodes.has(em[3])) nodes.set(em[3], { id: em[3], label: em[3], shape: '[' });
        return;
      }
    });
    return { nodes, edges };
  }

  function layoutFlow(nodes, edges) {
    const DELTA = { '>': [1, 0], '<': [-1, 0], '^': [0, -1], 'v': [0, 1] };
    const ids = [...nodes.keys()];
    const pos = new Map();
    if (!ids.length) return pos;

    // roots = nodes with no incoming edges
    const inc = new Map(ids.map(i => [i, 0]));
    edges.forEach(e => inc.set(e.to, (inc.get(e.to) || 0) + 1));
    const roots = ids.filter(i => !inc.get(i));
    if (!roots.length) roots.push(ids[0]);

    // BFS processing order
    const order = [];
    const seen = new Set();
    const q = [...roots];
    while (q.length) {
      const n = q.shift();
      if (seen.has(n)) continue;
      seen.add(n);
      order.push(n);
      edges.filter(e => e.from === n).forEach(e => q.push(e.to));
    }
    ids.forEach(i => { if (!seen.has(i)) order.push(i); });

    // Initial placement: roots stacked vertically at column 0
    roots.forEach((r, i) => pos.set(r, { x: 0, y: i * 2 }));

    // Pass 1 — place unplaced nodes at the desired spot of their first incoming edge
    for (const e of edges) {
      if (!pos.has(e.from)) pos.set(e.from, { x: 0, y: pos.size * 2 });
      if (!pos.has(e.to)) {
        const d = DELTA[e.dir] || DELTA['>'];
        const p = pos.get(e.from);
        let x = p.x + d[0], y = p.y + d[1];
        // collision shove: move down until the cell is free
        while ([...pos.values()].some(c => c.x === x && c.y === y)) y += 1;
        pos.set(e.to, { x, y });
      }
    }
    ids.forEach(i => { if (!pos.has(i)) pos.set(i, { x: 0, y: pos.size * 2 }); });

    // Pass 2 — relaxation: pull nodes toward their direction targets, then
    // snap to a grid and resolve collisions. Repeated a few times so the
    // layout settles into a tidy arrangement that honors all 4 directions.
    const occupied = (p, skipId) => {
      for (const [id, c] of pos) { if (id !== skipId && c.x === p.x && c.y === p.y) return true; }
      return false;
    };
    for (let it = 0; it < 8; it++) {
      for (const e of edges) {
        if (roots.includes(e.to)) continue; // anchors stay put
        const a = pos.get(e.from), b = pos.get(e.to);
        const d = DELTA[e.dir] || DELTA['>'];
        const tx = a.x + d[0], ty = a.y + d[1];
        b.x += (tx - b.x) * 0.45;
        b.y += (ty - b.y) * 0.45;
      }
      // snap + de-collide in a stable order
      order.forEach(id => {
        const p = pos.get(id);
        p.x = Math.round(p.x); p.y = Math.round(p.y);
        while (occupied(p, id)) p.y += 1;
      });
    }

    // Normalize to 0-based
    const minX = Math.min(...[...pos.values()].map(p => p.x));
    const minY = Math.min(...[...pos.values()].map(p => p.y));
    pos.forEach(p => { p.x -= minX; p.y -= minY; });
    return pos;
  }

  function initializeFlows(rootEl) {
    // TODO(v1.3): Better flow system — redesigned flow experience
    // (requirements to be defined by the maintainer; keep the current
    // 4-shape / 4-direction engine as the fallback).
    rootEl.querySelectorAll('.flow-chart').forEach(el => {
      if (el.dataset.ready) return;
      el.dataset.ready = '1';
      let parsed;
      try { parsed = parseFlow(decodeURIComponent(el.dataset.flow)); }
      catch (e) { el.innerHTML = '<div class="swagger-error">Invalid flow data</div>'; return; }
      const { nodes, edges } = parsed;
      if (!nodes.size) { el.innerHTML = '<div class="swagger-error">Empty flowchart</div>'; return; }

      const pos = layoutFlow(nodes, edges);

      // --- geometry ---
      const pad = 16;
      const nodeW = (label) => Math.max(96, Math.min(240, label.length * 8.2 + 36));
      const H_SQUARE = 46, H_HEX = 46, H_CIRCLE = 52, H_DIAMOND = 74;
      const heightFor = (shape) => shape === '{' ? H_DIAMOND : shape === '(' ? H_CIRCLE : H_SQUARE;
      const colW = Math.max(...[...nodes.values()].map(n => nodeW(n.label))) + 64;
      const rowH = 84;
      const W = (id) => nodeW(nodes.get(id).label);
      const cx = (id) => pos.get(id).x * colW + colW / 2;
      const cy = (id) => pos.get(id).y * rowH + heightFor(nodes.get(id).shape) / 2;
      const maxX = Math.max(...[...pos.values()].map(p => p.x));
      const maxY = Math.max(...[...pos.values()].map(p => p.y));
      const svgW = (maxX + 1) * colW + pad * 2;
      const svgH = (maxY + 1) * rowH + Math.max(...[...nodes.values()].map(n => heightFor(n.shape))) + pad;

      let svg = `<svg viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" role="img" style="max-width:100%;height:auto;">`;
      svg += `<defs><marker id="lfa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--accent)"/></marker></defs>`;

      // edges first (under nodes)
      edges.forEach(e => {
        const a = { x: cx(e.from), y: cy(e.from) };
        const b = { x: cx(e.to), y: cy(e.to) };
        const dx = b.x - a.x, dy = b.y - a.y;
        // pick anchor sides based on dominant direction
        let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y;
        if (Math.abs(dx) >= Math.abs(dy)) { x1 = a.x + Math.sign(dx) * W(e.from) / 2; x2 = b.x - Math.sign(dx) * W(e.to) / 2; }
        else { y1 = a.y + Math.sign(dy) * heightFor(nodes.get(e.from).shape) / 2; y2 = b.y - Math.sign(dy) * heightFor(nodes.get(e.to).shape) / 2; }
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const c1x = x1 + (mx - x1) * 0.5, c1y = y1, c2x = mx + (x2 - mx) * 0.5, c2y = y2;
        svg += `<path class="flow-edge" d="M${x1},${y1} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}" marker-end="url(#lfa)"/>`;
        if (e.label) {
          svg += `<rect class="flow-edge-label-bg" x="${mx - e.label.length * 3.4 - 4}" y="${my - 9}" width="${e.label.length * 6.8 + 8}" height="18" rx="4"/>`;
          svg += `<text class="flow-edge-label" x="${mx}" y="${my + 4}" text-anchor="middle">${escapeHtml(e.label)}</text>`;
        }
      });

      // nodes
      nodes.forEach(n => {
        const p = pos.get(n.id);
        const w = W(n.id), h = heightFor(n.shape);
        const x = p.x * colW + (colW - w) / 2 + pad;
        const y = p.y * rowH + (h === H_DIAMOND ? 12 : 6);
        const cxx = x + w / 2, cyy = y + h / 2;
        if (n.shape === '(') {
          svg += `<ellipse class="flow-node" cx="${cxx}" cy="${cyy}" rx="${w / 2}" ry="${h / 2}"/>`;
        } else if (n.shape === '{') {
          svg += `<polygon class="flow-node" points="${cxx},${y} ${x + w},${cyy} ${cxx},${y + h} ${x},${cyy}"/>`;
        } else if (n.shape === '<') {
          const cut = 14;
          svg += `<polygon class="flow-node" points="${x + cut},${y} ${x + w - cut},${y} ${x + w},${cyy} ${x + w - cut},${y + h} ${x + cut},${y + h} ${x},${cyy}"/>`;
        } else {
          svg += `<rect class="flow-node" x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/>`;
        }
        // wrap long labels into two lines
        const words = n.label.split(/\s+/);
        let lines = [], cur = '';
        words.forEach(wd => {
          if ((cur + ' ' + wd).trim().length > Math.floor(w / 8.2) && cur) { lines.push(cur); cur = wd; }
          else cur = (cur + ' ' + wd).trim();
        });
        if (cur) lines.push(cur);
        if (lines.length > 2) { lines = [lines[0], lines[1] + '…']; }
        lines.forEach((ln, li) => {
          svg += `<text class="flow-label" x="${cxx}" y="${cyy - (lines.length - 1) * 8 + li * 16 + 5}" text-anchor="middle">${escapeHtml(ln)}</text>`;
        });
      });

      svg += '</svg>';
      el.innerHTML = svg;
    });
  }

  let tocScrollBound = false;
  function renderTOC() {
    const headings = $$('#page .markdown h2, #page .markdown h3, #page .markdown h4');
    const list = $('#tocList');
    if (!headings.length) { list.innerHTML = '<li class="toc-empty">No sections on this page.</li>'; return; }
    list.innerHTML = Array.from(headings).map(h => {
      const level = h.tagName.toLowerCase();
      const id = h.id;
      const text = h.textContent;
      return `<li><a class="toc-link level-${level.replace('h','')}" data-anchor="${id}" href="#${state.currentPageId},${id}" onclick="Lumen.scrollToAnchor('${id}'); return false;">${escapeHtml(text)}</a></li>`;
    }).join('');

    // Active heading on scroll — bind ONCE (rebinding on every render leaked listeners)
    if (!tocScrollBound) {
      const content = $('#content');
      content.addEventListener('scroll', debounce(updateActiveTOC, 80), { passive: true });
      tocScrollBound = true;
    }
  }

  function updateActiveTOC() {
    // Reading progress — shown on every page, with or without headings
    const contentEl = $('#content');
    const total = contentEl.scrollHeight - contentEl.clientHeight;
    const pct = total > 0 ? Math.min(100, Math.round((contentEl.scrollTop / total) * 100)) : 100;
    $('#statusProgressBar').style.width = pct + '%';
    if (typeof dsUpdateProgress === 'function') dsUpdateProgress(pct);
    const pctLabel = $('#statusProgress');
    if (pctLabel) pctLabel.textContent = pct + '%';
    const headings = $$('#page .markdown h2, #page .markdown h3, #page .markdown h4');
    if (!headings.length) return;
    const scrollY = contentEl.scrollTop + 100;
    let active = headings[0];
    for (const h of headings) {
      if (h.offsetTop <= scrollY) active = h;
      else break;
    }
    $$('.toc-link').forEach(l => l.classList.toggle('active', l.dataset.anchor === active.id));
  }

  function scrollToAnchor(id) {
    const el = document.getElementById(id);
    if (el) {
      const offsetTop = el.offsetTop - 80;
      $('#content').scrollTo({ top: offsetTop, behavior: 'smooth' });
    }
  }

  function renderSidebar() {
    const sidebar = $('#sidebar');
    // Captured before the re-render: a focused nav item is about to be replaced
    const hadFocus = sidebar.contains(document.activeElement);
    // Group pages by section
    const sections = {};
    state.pages.forEach(p => {
      const s = p.section || 'Documentation';
      if (!sections[s]) sections[s] = [];
      sections[s].push(p);
    });

    // v1.3.15 — both blocks are parts of the design ("side.bookmarks", "side.nav");
    // the two slots take the parts added in Design mode
    let html = '<div class="ds-slot" data-slot="sidebar.head">';
    // Bookmarks section
    if (state.bookmarks.length) {
      html += `<div class="sidebar-section" data-part="side.bookmarks">
        <div class="sidebar-section-title"><span>★ Bookmarks</span><span class="count">${state.bookmarks.length}</span></div>`;
      state.bookmarks.forEach(id => {
        const p = state.pages.find(x => x.id === id);
        if (p) html += navItemHTML(p, true);
      });
      html += `</div>`;
    }

    // Sections
    html += '<div class="ds-nav" data-part="side.nav">';
    Object.entries(sections).forEach(([section, pages]) => {
      html += `<div class="sidebar-section">
        <div class="sidebar-section-title"><span>${escapeHtml(section)}</span><span class="count">${pages.length}</span></div>`;
      pages.forEach(p => html += navItemHTML(p, false));
      html += `</div>`;
    });

    html += '</div></div><div class="ds-slot" data-slot="sidebar.foot"></div>';
    sidebar.innerHTML = html;
    mountDesign();

    // Keep the current page in view in a long list, and keep keyboard focus on it
    const active = sidebar.querySelector('.nav-item.active');
    if (active) {
      active.scrollIntoView({ block: 'nearest' });
      if (hadFocus) active.focus({ preventScroll: true });
    }

    // Click handlers — every item is a real link; navigation goes through go()
    $$('.nav-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        go(item.dataset.page);
        if (isPhone()) toggleSidebar(false); // close the drawer after choosing a page
      });
    });
    // v1.3.13 — drag-and-drop reordering of the table of contents. Every
    // page item is draggable; dropping it on another item moves the page in
    // state.pages (which also re-flows the section it belongs to when the
    // section field is unchanged — reordering NEVER changes a page's section
    // text, only its position). Alt+↑/↓ on a focused item does the same
    // for keyboard users. The order persists through save().
    $$('.nav-item[data-page]').forEach(item => {
      item.setAttribute('draggable', 'true');
      item.addEventListener('dragstart', (e) => {
        dragPageId = item.dataset.page;
        item.classList.add('dragging');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        try { if (e.dataTransfer) e.dataTransfer.setData('text/plain', item.dataset.page); } catch (err) {}
      });
      item.addEventListener('dragend', () => {
        item.classList.remove('dragging');
        sidebarDropTarget = null;
        $$('.nav-item').forEach(n => n.classList.remove('drop-above', 'drop-below'));
      });
      item.addEventListener('dragover', (e) => {
        if (!dragPageId || dragPageId === item.dataset.page) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const below = e.clientY > item.getBoundingClientRect().top + item.offsetHeight / 2;
        sidebarDropTarget = { id: item.dataset.page, below };
        $$('.nav-item').forEach(n => n.classList.remove('drop-above', 'drop-below'));
        item.classList.add(below ? 'drop-below' : 'drop-above');
      });
      item.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragPageId && sidebarDropTarget && dragPageId !== sidebarDropTarget.id) {
          movePage(dragPageId, sidebarDropTarget.id, sidebarDropTarget.below);
        }
        dragPageId = null;
      });
      // keyboard reorder: Alt+Arrow moves the focused page up/down
      item.addEventListener('keydown', (e) => {
        if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        e.stopPropagation();
        const idx = state.pages.findIndex(p => p.id === item.dataset.page);
        if (idx < 0) return;
        const to = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
        if (to < 0 || to >= state.pages.length) return;
        const [pg] = state.pages.splice(idx, 1);
        state.pages.splice(to, 0, pg);
        save();
        renderSidebar();
        renderStatusbar();
        toast('Moved "' + pg.title + '" ' + (e.key === 'ArrowUp' ? 'up' : 'down'), '↕');
        const moved = sidebar.querySelector('.nav-item[data-page="' + pg.id + '"]');
        if (moved) moved.focus();
      });
    });
    syncSidebarBtn();
  }

  // v1.3.13 — move a page in state.pages so it sits above/below the target
  // page, keeping its own section (position flows across sections; the
  // section text itself is never edited here).
  let dragPageId = null;
  let sidebarDropTarget = null;
  function movePage(pageId, targetId, below) {
    const from = state.pages.findIndex(p => p.id === pageId);
    const to = state.pages.findIndex(p => p.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    const [pg] = state.pages.splice(from, 1);
    let at = state.pages.findIndex(p => p.id === targetId);
    if (below) at += 1;
    state.pages.splice(at, 0, pg);
    save();
    renderSidebar();
    renderStatusbar();
    toast('Reordered: "' + pg.title + '"', '↕');
  }

  function navItemHTML(p, isBookmark) {
    const active = p.id === state.currentPageId ? ' active' : '';
    const bookmarked = state.bookmarks.includes(p.id) ? ' bookmarked' : '';
    const tag = p.tag ? `<span class="nav-tag">${escapeHtml(p.tag)}</span>` : '';
    return `<a class="nav-item${active}${bookmarked}" href="#${p.id}" data-page="${p.id}" title="${escapeHtml(p.title)}"${active ? ' aria-current="page"' : ''}>
      <span class="nav-icon">${p.icon || '📄'}</span>
      <span class="nav-label">${escapeHtml(p.title)}</span>
      ${tag}
    </a>`;
  }

  function renderStatusbar() {
    const page = state.pages.find(p => p.id === state.currentPageId);
    if (!page) return;
    const idx = state.pages.findIndex(p => p.id === state.currentPageId);
    const total = state.pages.length;
    const pageEl = $('#statusPage');
    pageEl.textContent = `${idx + 1} / ${total} · ${page.title}`;
    pageEl.title = page.title; // full title on hover, in case it is truncated
    $('#statusWords').textContent = `${wordCount(page.content || '').toLocaleString()} words`;
    $('#statusReading').textContent = `${readingTime(page.content || '')} min read`;
    // v1.3.10 — Auto (per block) is the default; the chip then also names
    // the direction the page mostly reads in. A page's stored direction is
    // only read in ltr/rtl modes — the same rule the page is rendered by.
    const dirLabel = state.settings.dir === 'auto' ? 'auto' : (page.dir || state.settings.dir);
    $('#statusLang').textContent = dirLabel === 'auto'
      ? 'Auto · ' + detectDirection(page.content || '').toUpperCase()
      : dirLabel.toUpperCase();
    // "Last visited" is the visit before this one — nothing to show on a first visit
    const prev = state.prevVisit;
    $('#statusLastVisited').textContent = prev ? `Last visited ${timeAgo(prev)}` : '';
    $('#statusVisitedWrap').style.display = prev ? '' : 'none';
    mountDesign();
  }

  function timeAgo(ts) {
    const diff = Date.now() - ts;
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const d = Math.floor(hr / 24);
    return `${d}d ago`;
  }

  // -------- Themes --------
  const THEMES = ['midnight', 'glass', 'daylight', 'sepia', 'terminal'];
  const themeLabel = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  function setTheme(theme) {
    state.settings.theme = theme;
    document.body.setAttribute('data-theme', theme);
    $('#themeVal').textContent = themeLabel(theme);
    save();
    applyAccent(); // a custom accent is re-fitted to the new background
    renderThemeGrid();
    // Keep Mermaid diagrams in sync with light/dark themes
    if (window.mermaid) {
      const light = theme === 'daylight' || theme === 'sepia';
      try {
        window.mermaid.initialize({ startOnLoad: false, securityLevel: 'loose', theme: light ? 'default' : 'dark' });
        if (state.currentPageId && $('#page .mermaid')) renderPage(state.currentPageId);
      } catch (e) { /* non-fatal */ }
    }
  }
  function cycleTheme() {
    const i = THEMES.indexOf(state.settings.theme);
    const next = THEMES[(i + 1) % THEMES.length];
    setTheme(next);
    toast(`Theme: ${themeLabel(next)}`, '🎨');
  }
  function renderThemeGrid() {
    const grid = $('#themeGrid');
    const swatches = {
      midnight: 'linear-gradient(135deg, #0e0e12, #18181d)',
      glass: 'linear-gradient(135deg, #0f0c29, #302b63)',
      daylight: 'linear-gradient(135deg, #fafaf7, #ffffff)',
      sepia: 'linear-gradient(135deg, #f4ecd8, #fbf3df)',
      terminal: 'linear-gradient(135deg, #000, #0a1a0a)',
    };
    grid.innerHTML = THEMES.map(t => `
      <button type="button" class="theme-card ${state.settings.theme === t ? 'active' : ''}" data-theme="${t}" aria-pressed="${state.settings.theme === t}">
        <span class="swatch" style="background: ${swatches[t]}; border: 1px solid var(--border);"></span>
        <span>${themeLabel(t)}</span>
      </button>
    `).join('');
    $$('.theme-card').forEach(c => c.addEventListener('click', () => setTheme(c.dataset.theme)));
  }

  // -------- Settings --------
  function applySettings() {
    document.body.setAttribute('data-theme', state.settings.theme);
    document.documentElement.setAttribute('dir', state.settings.dir);
    document.documentElement.style.setProperty('--base-font-size', state.settings.font + 'px');
    // Density: always set BOTH values (previously switching back to comfortable
    // never reset the compact value — a small but real bug)
    const compact = state.settings.density === 'compact';
    document.documentElement.style.setProperty('--density-pad', compact ? '0.7em' : '1em');
    document.documentElement.style.setProperty('--density-gap', compact ? '0.7em' : '1em');
    applyAccent();
    applyCustomCss();
    applyViewMode();
    $('#themeVal').textContent = themeLabel(state.settings.theme);
    $('#fontVal').textContent = state.settings.font + 'px';
    $('#dirVal').textContent = state.settings.dir === 'auto' ? 'Auto' : state.settings.dir.toUpperCase();
    $('#densityVal').textContent = state.settings.density;
    $('#fontSlider').value = state.settings.font;
    // v1.3 — date order (D/M vs M/D) for ambiguous numeric dates
    const dateOrder = state.settings.dateOrder === 'dm' ? 'dm' : 'md';
    $$('[data-date-order]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dateOrder === dateOrder)));
    const dOpts = $('#dateOrderVal');
    if (dOpts) dOpts.textContent = dateOrder === 'dm' ? 'D/M/Y' : 'M/D/Y';

    // Segmented buttons show the active option (also for screen readers)
    $$('[data-dir]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dir === state.settings.dir)));
    // v1.3.2 — 'auto': document stays LTR; each rendered BLOCK gets
    // dir=auto so Persian/Arabic paragraphs align RTL automatically.
    document.documentElement.setAttribute('dir', state.settings.dir === 'auto' ? 'ltr' : state.settings.dir);
    document.documentElement.classList.toggle('dir-auto', state.settings.dir === 'auto');
    $$('[data-density]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.density === state.settings.density)));
    renderThemeGrid();
  }

  // -------- Customization: accent color + custom CSS --------
  // A custom accent is often too dark or too light to be used as text on the
  // theme background, so a readable "accent text" variant is derived from it
  // (same hue, adjusted lightness), plus the best text colour for the accent itself.
  function parseColor(str) {
    const s = String(str || '').trim();
    let m = s.match(/^#([0-9a-f]{3})$/i);
    if (m) return m[1].split('').map(c => parseInt(c + c, 16));
    m = s.match(/^#([0-9a-f]{6})$/i);
    if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?/i);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    return null;
  }
  const toHex = (rgb) => '#' + rgb.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  function luminance(rgb) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mixRgb = (a, b, t) => a.slice(0, 3).map((v, i) => v + (b[i] - v) * t);
  // The surface that cards and inputs use, composited over the page background
  function themeSurface() {
    const cs = getComputedStyle(document.body);
    const bg = parseColor(cs.getPropertyValue('--bg')) || [14, 14, 18];
    const el = parseColor(cs.getPropertyValue('--bg-elevated'));
    return el && el[3] < 1 ? mixRgb(bg, el, el[3]) : (el || bg);
  }
  // Nudge the accent toward white (dark themes) or near-black (light themes)
  // until it reads well on both the surface and its own 18% tint.
  function readableAccent(accent, bg) {
    const light = luminance(bg) > 0.4;
    const goal = light ? [26, 26, 31] : [255, 255, 255];
    const tint = mixRgb(bg, accent, 0.18);
    const score = (c) => Math.min(contrast(c, bg), contrast(c, tint));
    let best = accent, bestScore = score(accent);
    for (let t = 0.1; t <= 1.0001; t += 0.05) {
      const cand = mixRgb(accent, goal, t);
      const s = score(cand);
      if (s > bestScore) { best = cand; bestScore = s; }
      if (s >= 7) break;
    }
    return toHex(best);
  }
  function applyAccent() {
    const c = state.settings.accent;
    const root = document.documentElement;
    const rgb = parseColor(c);
    if (!rgb) {
      // reset to theme defaults
      ['--accent', '--accent-bright', '--accent-dim', '--accent-glow', '--accent-text', '--on-accent'].forEach(p => root.style.removeProperty(p));
    } else {
      const hex = toHex(rgb);
      root.style.setProperty('--accent', hex);
      root.style.setProperty('--accent-bright', hex);
      root.style.setProperty('--accent-dim', `color-mix(in srgb, ${hex} 18%, transparent)`);
      root.style.setProperty('--accent-glow', `color-mix(in srgb, ${hex} 35%, transparent)`);
      root.style.setProperty('--accent-text', readableAccent(rgb, themeSurface()));
      root.style.setProperty('--on-accent', contrast(rgb, [0, 0, 0]) >= contrast(rgb, [255, 255, 255]) ? '#000000' : '#ffffff');
    }
    const picker = $('#accentColor');
    if (picker) picker.value = rgb ? toHex(rgb) : '#d4af7f';
  }

  function applyCustomCss() {
    let el = document.getElementById('lumenCustomCss');
    if (!el) {
      el = document.createElement('style');
      el.id = 'lumenCustomCss';
      document.head.appendChild(el);
    }
    el.textContent = state.settings.customCss || '';
  }

  function setAccent(color) {
    // TODO(v1.3): Color palette selection — offer curated palette presets
    // (bg / text / accent / border sets) instead of a single accent color,
    // so a whole look can be picked in one click.
    state.settings.accent = color || '';
    applyAccent();
    save();
  }

  function setCustomCss(css) {
    state.settings.customCss = css || '';
    applyCustomCss();
    save();
  }

  // -------- Viewer mode (read-only for people who just read) --------
  function applyViewMode() {
    document.body.classList.toggle('view-mode', !!state.settings.viewMode);
    const btn = $('#toggleViewMode');
    if (btn) {
      btn.classList.toggle('is-on', !!state.settings.viewMode);
      btn.setAttribute('aria-pressed', String(!!state.settings.viewMode));
      btn.title = state.settings.viewMode ? 'Viewer mode is ON — click to enable editing [V]' : 'Toggle viewer mode (hide all editing UI) [V]';
    }
  }

  function toggleViewMode() {
    state.settings.viewMode = !state.settings.viewMode;
    applyViewMode();
    save();
    renderCmd($('#cmdInput').value || '');
    toast(state.settings.viewMode ? '🔒 Viewer mode — editing hidden. Press V to get it back.' : '🔓 Editor mode enabled', state.settings.viewMode ? '🔒' : '🔓');
  }

  function setDir(dir) {
    state.settings.dir = dir;
    applySettings();
    save();
    // v1.3.10 — the open page follows the new direction at once. It used to
    // keep the direction it was rendered with until another page was opened,
    // and the status bar kept naming the old one.
    if (state.currentPageId) {
      renderPage(state.currentPageId);
      renderStatusbar();
    }
    if ($('#editorOverlay').classList.contains('open')) updateEditorPreview();
  }

  function setFont(val) {
    state.settings.font = parseInt(val);
    applySettings();
    save();
  }

  function setDateOrder(order) {
    if (order !== 'dm' && order !== 'md') return;
    state.settings.dateOrder = order;
    save();
    applySettings();
    // re-render the current page so ambiguous dates adopt the new reading
    if (state.currentPageId) renderPage(state.currentPageId);
    toast('Ambiguous dates now read as ' + (order === 'dm' ? 'day/month (13/4/2026)' : 'month/day (4/13/2026)'));
  }

  function setDensity(d) {
    state.settings.density = d;
    applySettings();
    save();
  }

  // -------- Export / Import --------
  async function exportMarkdown() {
    if (!window.JSZip) { toast('JSZip not loaded'); return; }
    const zip = new JSZip();
    const docsFolder = zip.folder('docs');
    const assetsFolder = zip.folder('assets');

    // Build index
    let indexText = `# ${document.title}\n\nExported: ${new Date().toISOString()}\n\n## Contents\n\n`;
    state.pages.forEach((p, i) => {
      const num = String(i + 1).padStart(2, '0');
      const slug = slugify(p.title);
      const filename = `${num}-${slug}.md`;
      const frontmatter = `---\ntitle: ${p.title}\nsection: ${p.section || ''}\nicon: ${p.icon || '📄'}\ntags: ${(p.tags || []).join(', ')}\ndir: ${p.dir || state.settings.dir}\norder: ${i + 1}\n---\n\n`;
      docsFolder.file(filename, frontmatter + (p.content || ''));
      indexText += `${i + 1}. [${p.title}](${filename})\n`;
    });

    // Extract images embedded as data URLs into assets folder
    let assetCount = 0;
    state.pages.forEach(p => {
      const matches = (p.content || '').match(/!\[[^\]]*\]\(data:image[^)]+\)/g) || [];
      matches.forEach((m, idx) => {
        const dataMatch = m.match(/data:image\/(\w+);base64,([^)]+)/);
        if (dataMatch) {
          const ext = dataMatch[1] === 'jpeg' ? 'jpg' : dataMatch[1];
          const b64 = dataMatch[2];
          const assetName = `${slugify(p.title)}-${idx + 1}.${ext}`;
          assetsFolder.file(assetName, b64, { base64: true });
          assetCount++;
        }
      });
    });

    // README
    docsFolder.file('README.md', `# Lumen Documentation Export\n\nThis folder contains ${state.pages.length} markdown pages exported from a Lumen single-file documentation.\n\n## Structure\n\n- \`docs/\` — All pages as numbered .md files with frontmatter\n- \`assets/\` — Embedded images extracted as files\n\n## Re-import\n\nYou can drag these .md files back into Lumen to restore the documentation.\n\nGenerated: ${new Date().toISOString()}\n`);

    zip.file('INDEX.md', indexText);
    zip.file('lumen-data.json', JSON.stringify({
      pages: state.pages,
      bookmarks: state.bookmarks,
      annotations: state.annotations,
      version: 1,
      exportedAt: new Date().toISOString(),
    }, null, 2));

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumen-docs-${new Date().toISOString().slice(0,10)}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast(`Exported ${state.pages.length} pages, ${assetCount} assets`);
  }

  function exportJSON() {
    const data = { pages: state.pages, bookmarks: state.bookmarks, annotations: state.annotations, design: state.design || null, doc: state.doc, fileStore: fileStore, version: 1, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumen-data-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Exported JSON backup');
  }

  function importJSON() { $('#jsonInput').click(); }

  // -------- Export single standalone HTML --------
  // Produces a complete .html file with the user's pages + metadata embedded.
  // The exported file is a runnable Lumen instance — open it anywhere.
  function exportSingleHTMLCore(quiet) {
    if (!quiet) toast('Building standalone HTML…');

    // 1) Build a CLEAN clone of the current document (no transient UI state,
    //    no runtime-injected nodes) so the export is a pristine boot file.
    const clone = document.documentElement.cloneNode(true);
    // remove dynamic nodes that will be re-created at boot
    clone.querySelectorAll('#fileProgressOverlay, #lumenCustomCss, style[data-lumen-lib-css], script[data-lumen-lib]').forEach(n => n.remove());
    // v1.3.15 — Design mode leaves its panel, the brightness veil, its popover, the outline and the device preview behind;
    // the parts it created are rebuilt on boot, and a part switched off by the design is switched on again there
    clone.querySelectorAll('#dsPanel, #dsBright, #dsPop, #dsHighlight, #dsPreview, [data-ds-dyn]').forEach(n => n.remove());
    clone.querySelectorAll('[data-ds-off]').forEach(n => n.removeAttribute('data-ds-off'));
    // Runtime custom properties (font size, density, accent) are re-applied on boot
    clone.removeAttribute('style');
    // reset body state classes
    const cloneBody = clone.querySelector('body');
    if (cloneBody) cloneBody.removeAttribute('class');
    if (cloneBody) ['data-ds-area-topbar', 'data-ds-area-sidebar', 'data-ds-area-pagehead', 'data-ds-area-pagefoot', 'data-ds-area-status', 'data-ds-area-float', 'data-ds-area-toc', 'data-ds-font', 'data-ds-header'].forEach(a => cloneBody.removeAttribute(a));
    // reset overlays + loading screen
    clone.querySelectorAll('.modal-overlay, .cmd-overlay, .grid-view, .editor-overlay, .zoom-overlay, .search-results, .editor-drophint, .more-menu')
      .forEach(el => el.classList.remove('open'));
    clone.querySelectorAll('.is-dirty, .is-shown').forEach(el => el.classList.remove('is-dirty', 'is-shown'));
    const loading = clone.querySelector('#loading');
    if (loading) loading.classList.remove('hidden');
    // clear runtime-rendered content (it is rebuilt from the embedded pages)
    ['page', 'sidebar', 'tocList', 'gridContainer', 'editorPreview', 'versionsList', 'cmdResults', 'searchResults', 'moreMenu', 'shortcutsBody', 'sectionList', 'mathBoxInput', 'mathBoxPreview'].forEach(id => {
      const el = clone.querySelector('#' + id);
      if (el) el.innerHTML = '';
    });
    const editorText = clone.querySelector('#editorText');
    if (editorText) editorText.textContent = '';
    // reset scroll-dependent attributes on dynamic widgets
    clone.querySelectorAll('[data-slider]').forEach(el => el.remove());
    // drop transient UI-state classes (dirty markers, collapsed sidebar, hidden
    // toolbar, editor pane choice) so the export boots in its default layout
    clone.querySelectorAll('.is-dirty, .is-shown, .editor-show-preview, .sidebar-collapsed').forEach(el => {
      el.classList.remove('is-dirty', 'is-shown', 'editor-show-preview', 'sidebar-collapsed');
    });
    clone.querySelectorAll('.editor-toolbar').forEach(el => el.classList.remove('hidden'));
    clone.querySelectorAll('.tour, .flow-chart').forEach(el => el.remove());

    let fullHtml = '<!DOCTYPE html>\n' + clone.outerHTML;

    // 2) Build the embedded content block
    const pagesToEmbed = state.pages.map(p => ({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle || '',
      section: p.section || 'Documentation',
      icon: p.icon || '📄',
      tags: p.tags || [],
      dir: p.dir || state.settings.dir,
      layout: p.layout,
      createdAt: p.createdAt || 0,
      updatedAt: p.updatedAt || 0,
      content: p.content || '',
    }));
    const docMeta = { ...state.doc };
    // v1.3.8 — secrets never leave this browser: the GitHub token and the AI
    // key are stripped from every exported (and published) copy. The rest of
    // the sync settings travel along, so a published page knows which
    // repository to check for updates.
    const settingsToEmbed = {
      ...state.settings,
      sync: { ...state.settings.sync },
      ai: { ...state.settings.ai },
    };
    delete settingsToEmbed.sync.token;
    delete settingsToEmbed.ai.key;
    const fileStoreToEmbed = { ...fileStore };

    // IMPORTANT: escape any literal closing-script sequence inside the JSON
    // payloads, otherwise one written in a page would terminate the embedded
    // script tag early and corrupt the export. (The escaped form is identical
    // once JS parses the string.)
    const safe = (json) => json.replace(/<\x2fscript/gi, '<\\/script');
    const pagesJson = safe(JSON.stringify(pagesToEmbed, null, 2));
    const docMetaJson = safe(JSON.stringify(docMeta, null, 2));
    const settingsJson = safe(JSON.stringify(settingsToEmbed, null, 2));
    const fileStoreJson = safe(JSON.stringify(fileStoreToEmbed, null, 2));
    const designJson = safe(JSON.stringify(state.design || null, null, 2));

    // Build replacement script block. Split the closing tag so the HTML parser
    // does not prematurely close our own script.
    const replacementBlock = '<!-- EMBEDDED DOCUMENTATION CONTENT (generated by Lumen export) -->\n'
      + '<scr' + 'ipt>\n'
      + 'window.__LUMEN_DEFAULT_PAGES__ = ' + pagesJson + ';\n'
      + 'window.__LUMEN_DOC_META__ = ' + docMetaJson + ';\n'
      + 'window.__LUMEN_DEFAULT_SETTINGS__ = ' + settingsJson + ';\n'
      + 'window.__LUMEN_FILE_STORE__ = ' + fileStoreJson + ';\n'
      + 'window.__LUMEN_DESIGN__ = ' + designJson + ';\n'
      + '</scr' + 'ipt>';

    // 3) Replace the documentation content block (handles both original and previously-exported markers)
    // The pattern below uses an escaped slash in the closing-tag part so the
    // HTML parser never sees a real terminator inside this engine script.
    const markerRegex = /<!-- (?:DEFAULT|EMBEDDED) DOCUMENTATION CONTENT[^>]*-->\s*<script>[\s\S]*?<\x2fscript>/;
    let newHtml = fullHtml;
    if (!markerRegex.test(newHtml)) {
      toast('Export failed: documentation block not found', '⚠');
      return;
    }
    newHtml = newHtml.replace(markerRegex, () => replacementBlock);

    // 4) Update static fallback text (visible before JS runs)
    newHtml = newHtml.replace(/<title>[^<]*<\/title>/,
      '<title>' + escapeHtml(state.doc.name + (state.doc.description ? ' · ' + state.doc.description : '')) + '<\/title>');
    newHtml = newHtml.replace(/<meta name="description" content="[^"]*">/,
      '<meta name="description" content="' + escapeHtml(state.doc.description || state.doc.name) + '">');
    newHtml = newHtml.replace(/<span class="brand-text">[^<]*<\/span>/,
      '<span class="brand-text">' + escapeHtml(state.doc.name) + '<\/span>');
    newHtml = newHtml.replace(/<span class="brand-version">[^<]*<\/span>/,
      '<span class="brand-version">' + escapeHtml(state.doc.version ? 'v' + state.doc.version : '') + '<\/span>');
    newHtml = newHtml.replace(/<div class="loading-text">[^<]*<\/div>/,
      '<div class="loading-text">' + escapeHtml('Loading ' + state.doc.name) + '<\/div>');
    newHtml = newHtml.replace(/<div class="loader-brand">[^<]*<\/div>/,
      '<div class="loader-brand">' + escapeHtml((state.doc.name || 'LUMEN').toUpperCase() + ' · DOCUMENTATION') + '<\/div>');

    // 5) Trigger download (skipped in the quiet path used by the encrypted export)
    if (!quiet) {
      const blob = new Blob([newHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = slugify(state.doc.name || 'documentation') + '.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      const kb = Math.round(newHtml.length / 1024);
      toast('Exported standalone HTML (' + (kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB') + ')');
    }
    return newHtml;
  }

  function exportSingleHTML() { return exportSingleHTMLCore(false); }

  // Quiet builder for the encrypted export path (v1.3): identical markup,
  // but without the toast and the download side effect.
  function buildStandaloneHTML() {
    return exportSingleHTMLCore(true);
  }


  // -------- New document from scratch --------
  function openNewDocModal() {
    // TODO(v1.3): AI-ready empty document — ship a structured starter doc
    // (clearly-marked placeholders, one section per topic, machine-readable
    // headings) that can be handed to an AI assistant to fill in one pass.
    // Pre-fill with defaults if user hasn't customized, else current values
    $('#newDocName').value = state.doc.name !== 'Lumen' ? state.doc.name : 'My Documentation';
    $('#newDocDesc').value = state.doc.description !== 'A single-file static documentation engine' ? state.doc.description : '';
    $('#newDocVersion').value = state.doc.version !== '1.0' ? state.doc.version : '1.0';
    $('#newDocIcon').value = state.doc.icon !== '✦' ? state.doc.icon : '📚';
    openModal('newDocModal');
    setTimeout(() => { const n = $('#newDocName'); n.focus(); n.select(); }, 80);
  }

  function confirmNewDoc() {
    const name = $('#newDocName').value.trim() || 'My Documentation';
    const desc = $('#newDocDesc').value.trim();
    const version = $('#newDocVersion').value.trim() || '1.0';
    const icon = $('#newDocIcon').value.trim() || '📚';

    if (state.pages.length) snapshot('Before new document "' + name + '"');
    state.doc = { name, description: desc, version, author: state.doc.author || '', icon };
    state.pages = [{
      id: 'cover',
      title: name,
      subtitle: desc,
      section: 'Start',
      icon: icon,
      tags: [],
      dir: state.settings.dir,
      layout: 'cover',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      content: '> ' + (desc || 'Welcome to your new documentation.') + '\n\n'
        + 'This is the cover page. Edit it with the pencil icon, or delete it and start fresh.\n\n'
        + '## Get started\n\n'
        + '- Press [kbd:E] to create a new page\n'
        + '- Press [kbd:⌘K] to open the command palette\n'
        + '- Press [kbd:⌘S] to save in the editor\n'
        + '- Click the gear icon for settings, themes, and document metadata\n'
        + '- Press [kbd:G] to see all pages in the grid view\n\n'
        + ':::tip\n'
        + 'Everything you write is saved to your browser automatically. Use **Export** in the top bar to save your work as a standalone HTML file or a zip of markdown.\n'
        + ':::\n',
    }];
    state.bookmarks = [];
    state.annotations = {};
    state.lastVisited = {};
    state.currentPageId = null;

    applyDocSettings();
    buildSearchIndex();
    save();
    renderSidebar();
    go('cover');
    closeModal('newDocModal');
    toast('Created new document: ' + name);
  }

  // -------- Universal delete page --------
  // Used by the editor, the grid view, and the command palette. Asks first
  // (in-app dialog) and resolves to true when the page was deleted.
  async function deletePage(pageId) {
    if (!pageId) return false;
    const page = state.pages.find(p => p.id === pageId);
    if (!page) return false;
    const ok = await uiConfirm({
      title: 'Delete this page?',
      message: `“${page.title}” will be removed. A snapshot is taken first, so it can be restored from Version history.`,
      okLabel: 'Delete page',
      danger: true,
    });
    if (!ok) return false;
    snapshot('Before deleting "' + page.title + '"');
    // Remove from pages
    state.pages = state.pages.filter(p => p.id !== pageId);
    // Remove from bookmarks
    const bmIdx = state.bookmarks.indexOf(pageId);
    if (bmIdx >= 0) state.bookmarks.splice(bmIdx, 1);
    // Remove from last visited
    delete state.lastVisited[pageId];
    // Clean up files no longer referenced
    gcFiles();
    // Rebuild search index
    buildSearchIndex();
    save();
    renderSidebar();
    // Navigate away if we're on the deleted page
    if (state.currentPageId === pageId) {
      if (state.pages.length > 0) {
        go(state.pages[0].id);
      } else {
        // No pages left — create a default cover
        state.pages.push({
          id: 'cover',
          title: state.doc.name || 'Untitled',
          section: 'Start',
          icon: state.doc.icon || '📄',
          dir: state.settings.dir,
          layout: 'cover',
          content: '# ' + (state.doc.name || 'Untitled') + '\n\nNo pages yet. Press N to create one.\n',
        });
        save();
        renderSidebar();
        go('cover');
      }
    }
    toast('Page deleted — restore it anytime from Version history (H)');
    return true;
  }

  async function handleFileImport(files) {
    const newPages = [];
    for (const file of files) {
      if (file.name.endsWith('.md') || file.name.endsWith('.markdown') || file.name.endsWith('.txt')) {
        const text = await file.text();
        const { meta, body } = parseFrontmatter(text);
        const title = meta.title || file.name.replace(/\.(md|markdown|txt)$/, '');
        newPages.push({
          id: slugify(title) + '-' + Math.random().toString(36).slice(2, 6),
          title,
          section: meta.section || 'Imported',
          icon: meta.icon || '📄',
          tags: meta.tags ? meta.tags.split(',').map(s => s.trim()).filter(Boolean) : [],
          dir: meta.dir || state.settings.dir,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          content: body,
        });
      }
    }
    if (newPages.length === 0) {
      const other = files.length && !/\.(md|markdown|txt)$/i.test(files[0].name);
      toast(other ? 'Only .md / .txt pages import here — drop media files into the editor (E) instead' : 'No .md files found');
      return;
    }
    state.pages.push(...newPages);
    buildSearchIndex();
    save();
    renderSidebar();
    toast(`Imported ${newPages.length} pages`);
  }

  function parseFrontmatter(text) {
    const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!m) return { meta: {}, body: text };
    const meta = {};
    m[1].split('\n').forEach(line => {
      const idx = line.indexOf(':');
      if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    });
    return { meta, body: m[2] };
  }


  // ================================================================
  // v1.3 — SMART DATES: recognise dates & times in page text and make
  // them interactive. No external library; a hand-rolled parser covers
  // the common formats people actually write in documentation.
  // ================================================================
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  function parseSmartDate(s) {
    // Returns { date: Date, matched: string, ambiguous?: 'dm'|'md', iso?: bool } or null
    const str = String(s || '').trim();
    // times can be as short as 4 chars ("9:15"); dates need >= 6
    if (!str || str.length < 4 || str.length > 44) return null;
    const now = new Date();
    let m;
    // ISO first — unambiguous: 2026-12-09, 2026-12-09T14:30, 2026-12-09 14:30
    m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m) {
      if (+m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
      const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
      if (d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null; // reject 2026-02-31
      return { date: d, matched: str, iso: true };
    }
    // Numeric slash/dot formats: 12/10/2026, 12.10.2026, 12-10-2026
    m = str.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:[ ,]+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i);
    if (m) {
      let a = +m[1], b = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      if (a > 12 && b <= 12) return mk(a, b, y, 'dm');   // 13/4/2026 → day/month
      if (b > 12 && a <= 12) return mk(a, b, y, 'md');   // 4/13/2026 → month/day
      if (a > 12 && b > 12) return null;
      // both <= 12: genuinely ambiguous (12/10/2026). Read it with the
      // user's preferred order; remember the other reading for the popover.
      const pref = state.settings.dateOrder === 'md' ? 'md' : state.settings.dateOrder === 'dm' ? 'dm' : 'md';
      return mk(a, b, y, pref, pref === 'dm' ? 'md' : 'dm');
    }
    // 12/10/26 short year
    m = str.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2})(?:\s+(\d{1,2}):(\d{2}))?$/);
    if (m) {
      let a = +m[1], b = +m[2];
      const y = +m[3] + 2000;
      if (a > 12 && b <= 12) return mk(a, b, y, 'dm');
      if (b > 12 && a <= 12) return mk(a, b, y, 'md');
      if (a > 12 && b > 12) return null;
      const pref = state.settings.dateOrder === 'md' ? 'md' : state.settings.dateOrder === 'dm' ? 'dm' : 'md';
      return mk(a, b, y, pref, pref === 'dm' ? 'md' : 'dm');
    }
    // Written forms: 10 Dec 2026 / Dec 10, 2026 / December 10 2026 (time optional)
    // 'token' here still has the trailing comma from the sentence ("10 Dec 2026,")
    // so both patterns allow an optional trailing comma.
    m = str.match(/^(\d{1,2})\s+(?:of\s+)?([A-Za-z]{3,9})\.?,?\s+(\d{4}),?$/);
    if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo !== undefined) return mk(+m[1], mo + 1, +m[3]); }
    m = str.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}),?$/);
    if (m) { const mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; if (mo !== undefined) return mk(+m[2], mo + 1, +m[3]); }
    // Time only — broad match: 13:00, 14:30:05, 2:30pm, 9 am, 01:00AM,
    // 1 A.M., 12 noon, 12 midnight (dots, spaces or none before the meridiem).
    m = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(a|p)\.?m\.?|\s*noon|\s*midnight)?$/i);
    if (m) {
      let h = +m[1];
      const mer = (m[4] || '').toLowerCase();
      const special = (m[3] === undefined && !m[4]) ? null : null;
      const word = (str.match(/noon|midnight/i) || [])[0];
      const isNoon = word === 'noon', isMid = word === 'midnight';
      if (isNoon) h = 12;
      else if (isMid) h = 0;
      else if (mer) { h = h % 12; if (mer === 'p') h += 12; }
      else h = h % 24;
      if (h > 23 || +m[2] > 59 || (m[3] !== undefined && +m[3] > 59)) return null;
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, +m[2], +(m[3] || 0));
      return { date: d, matched: str, timeOnly: true };
    }
    m = str.match(/^(\d{1,2})\s*(a|p)\.?m\.?$/i);
    if (m) { let h = +m[1] % 12; if (m[2].toLowerCase() === 'p') h += 12; const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 0); return { date: d, matched: str, timeOnly: true }; }
    m = str.match(/^\d{1,2}\s*(noon|midnight)$/i);
    if (m) { const h = m[1].toLowerCase() === 'noon' ? 12 : 0; const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 0); return { date: d, matched: str, timeOnly: true }; }
    return null;

    function mk(a, b, yy, kind, otherKind) {
      // kind tells how the numbers were read: 'dm' → a=day b=month,
      // 'md' → a=month b=day. otherKind is the alternative reading.
      const dd = kind === 'md' ? b : a;
      const mm = kind === 'md' ? a : b;
      if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
      const d = new Date(yy, mm - 1, dd);
      if (d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
      const r = { date: d, matched: str };
      if (otherKind) {
        const dd2 = otherKind === 'md' ? b : a;
        const mm2 = otherKind === 'md' ? a : b;
        const d2 = new Date(yy, mm2 - 1, dd2);
        r.ambiguous = true;
        r.other = { date: d2, reading: otherKind === 'dm' ? 'D/M/Y' : 'M/D/Y' };
      }
      return r;
    }
  }

  // Wrap recognised dates in a <time class="smart-date"> element with data-*
  // attributes; a click opens a small popover with the full, unambiguous
  // value in every useful form.
  function enhanceDates(rootEl) {
    if (!rootEl || !state.settings.dates) return;
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    const touched = [];
    let n;
    while ((n = walker.nextNode())) {
      const parent = n.parentElement;
      if (!parent || parent.closest('pre, code, a, button, .smart-date, .no-dates, script, style, textarea, .hljs, .katex')) continue;
      if (!/[0-9]/.test(n.nodeValue)) continue;
      touched.push(n);
    }
    // multiword date windows: also join 2–4 consecutive words so written
    // forms ("10 Dec 2026", "December 25, 2026") are recognised as ONE date.
    touched.forEach(node => {
      const frag = document.createDocumentFragment();
      const src = node.nodeValue;
      const parts = src.split(/(\s+)/); // odd indexes are the separators
      let i = 0;
      while (i < parts.length) {
        const tok = parts[i];
        if (tok === undefined || /^\s*$/.test(tok)) {
          if (tok !== undefined) frag.appendChild(document.createTextNode(tok));
          i++;
          continue;
        }
        let matched = false;
        const maxWords = 4;
        for (let w = maxWords; w >= 1 && !matched; w--) {
          const need = i + (w - 1) * 2; // index of the w-th word
          if (need >= parts.length) continue;
          const words = [];
          for (let k = 0; k < w; k++) words.push(parts[i + k * 2]);
          const phrase = words.join(' ');
          const clean = phrase.replace(/^[({["“'‘]+|[\s.,;:!?)"”'’]+$/g, '');
          const hit = parseSmartDate(clean);
          if (hit && ((hit.timeOnly) || (hit.date.getFullYear() > 1999 && hit.date.getFullYear() < 2100))) {
            const span = document.createElement('time');
            if (hit.timeOnly) {
              // Time badge: Time(13:00) — a visible chip with a clock label
              const hh = String(hit.date.getHours()).padStart(2, '0');
              const mm = String(hit.date.getMinutes()).padStart(2, '0');
              const ss = hit.date.getSeconds() ? ':' + String(hit.date.getSeconds()).padStart(2, '0') : '';
              span.className = 'smart-date smart-time';
              span.dateTime = hh + ':' + mm + ss;
              span.textContent = 'Time(' + phrase + ')';
              span.title = 'Time — click for details';
              span.dataset.time = hh + ':' + mm + ss;
            } else {
              const iso = hit.date.getFullYear() + '-' + String(hit.date.getMonth() + 1).padStart(2, '0') + '-' + String(hit.date.getDate()).padStart(2, '0');
              span.className = 'smart-date';
              span.dateTime = iso;
              span.textContent = 'Date(' + phrase + ')';
              span.title = 'Date — click for details';
              span.dataset.iso = iso;
              if (hit.ambiguous) span.dataset.ambiguous = '1';
            }
            span.tabIndex = 0;
            frag.appendChild(span);
            i = need + 1; // move past the last word (its separator is the next index)
            matched = true;
          }
        }
        if (!matched) {
          frag.appendChild(document.createTextNode(tok));
          i++;
        }
      }
      node.replaceWith(frag);
    });
  }

  function formatDatePopover(iso) {
    const d = new Date(iso + 'T00:00:00');
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const rel = relativeFromNow(d);
    const pd = state.settings.dateOrder === 'md' ? (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear() : d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
    return {
      weekday: days[d.getDay()], long: months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear(),
      numeric: pd, iso: iso, rel,
    };
  }

  function relativeFromNow(d) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const target = new Date(d); target.setHours(0, 0, 0, 0);
    const diff = Math.round((target - today) / 86400000);
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    if (diff === -1) return 'yesterday';
    if (diff > 1 && diff < 7) return 'in ' + diff + ' days';
    if (diff < -1 && diff > -7) return Math.abs(diff) + ' days ago';
    return null;
  }

  let datePopoverEl = null;
  function closeDatePopover() {
    if (datePopoverEl) { datePopoverEl.remove(); datePopoverEl = null; }
    document.removeEventListener('click', dateOutsideClick);
    document.removeEventListener('keydown', dateEsc);
  }
  function dateOutsideClick(e) { if (datePopoverEl && !e.target.closest('.date-popover')) closeDatePopover(); }
  function dateEsc(e) { if (e.key === 'Escape') closeDatePopover(); }

  function formatTimePopover(hhmmss) {
    const parts = hhmmss.split(':');
    const h = +parts[0], m = +parts[1], s = +(parts[2] || 0);
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const mer = h < 12 ? 'AM' : 'PM';
    const two = (n) => String(n).padStart(2, '0');
    return {
      h24: two(h) + ':' + two(m) + (s ? ':' + two(s) : ''),
      h12: h12 + ':' + two(m) + (s ? ':' + two(s) : '') + ' ' + mer,
      minutes: h * 60 + m,
      seconds: h * 3600 + m * 60 + s,
    };
  }

  function openTimePopover(el) {
    closeDatePopover();
    const t = formatTimePopover(el.dataset.time);
    datePopoverEl = document.createElement('div');
    datePopoverEl.className = 'date-popover';
    datePopoverEl.setAttribute('role', 'dialog');
    datePopoverEl.innerHTML =
      '<div class="dp-head">Time</div>' +
      '<div class="dp-long">' + escapeHtml(t.h24) + '</div>' +
      '<table class="dp-table"><tbody>' +
      '<tr><th>24h</th><td>' + escapeHtml(t.h24) + '</td></tr>' +
      '<tr><th>12h</th><td>' + escapeHtml(t.h12) + '</td></tr>' +
      '<tr><th>Min</th><td>' + t.minutes + ' since midnight</td></tr>' +
      '</tbody></table>' +
      '<div class="dp-actions"><button type="button" class="dp-btn" data-act="copytime">Copy ' + escapeHtml(t.h24) + '</button></div>';
    document.body.appendChild(datePopoverEl);
    const r = el.getBoundingClientRect();
    const pw = 300;
    let left = Math.min(Math.max(8, r.left + window.scrollX), document.documentElement.scrollWidth - pw - 8);
    let top = r.bottom + window.scrollY + 6;
    if (top + 240 > window.scrollY + window.innerHeight) top = r.top + window.scrollY - 246;
    datePopoverEl.style.left = left + 'px';
    datePopoverEl.style.top = top + 'px';
    datePopoverEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.dp-btn');
      if (!btn) return;
      e.stopPropagation();
      if (btn.dataset.act === 'copytime') { navigator.clipboard && navigator.clipboard.writeText(t.h24); toast('Copied ' + t.h24, '🕐'); }
    });
    setTimeout(() => document.addEventListener('click', dateOutsideClick), 0);
    document.addEventListener('keydown', dateEsc);
  }

  function openDatePopover(el) {
    closeDatePopover();
    if (el.dataset.time) { openTimePopover(el); return; }
    const info = formatDatePopover(el.dataset.iso);
    const amb = el.dataset.ambiguous;

    const rel = info.rel ? '<div class="dp-rel">' + escapeHtml(info.rel) + '</div>' : '';
    const ambNote = amb ? '<div class="dp-amb">This date is written ambiguously (like 12/10/2026). Lumen reads it as <b>' + escapeHtml(info.iso) + '</b> — the other reading is one click away.</div>' : '';
    datePopoverEl = document.createElement('div');
    datePopoverEl.className = 'date-popover';
    datePopoverEl.setAttribute('role', 'dialog');
    datePopoverEl.innerHTML =
      '<div class="dp-head">' + escapeHtml(info.weekday) + '</div>' +
      '<div class="dp-long">' + escapeHtml(info.long) + '</div>' +
      rel + ambNote +
      '<table class="dp-table"><tbody>' +
      '<tr><th>ISO</th><td>' + escapeHtml(info.iso) + '</td></tr>' +
      '<tr><th>' + (state.settings.dateOrder === 'md' ? 'M/D/Y' : 'D/M/Y') + '</th><td>' + escapeHtml(info.numeric) + '</td></tr>' +
      '</tbody></table>' +
      '<div class="dp-actions"><button type="button" class="dp-btn" data-act="copy">Copy ISO date</button>' +
      (amb ? '<button type="button" class="dp-btn" data-act="flip">Read as ' + (state.settings.dateOrder === 'md' ? 'D/M' : 'M/D') + '</button>' : '') +
      '</div>';
    document.body.appendChild(datePopoverEl);
    const r = el.getBoundingClientRect();
    const pw = 300;
    let left = Math.min(Math.max(8, r.left + window.scrollX), document.documentElement.scrollWidth - pw - 8);
    let top = r.bottom + window.scrollY + 6;
    if (top + 240 > window.scrollY + window.innerHeight) top = r.top + window.scrollY - 246;
    datePopoverEl.style.left = left + 'px';
    datePopoverEl.style.top = top + 'px';
    datePopoverEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.dp-btn');
      if (!btn) return;
      e.stopPropagation();
      if (btn.dataset.act === 'copy') { navigator.clipboard && navigator.clipboard.writeText(info.iso); toast('Copied ' + info.iso, '📅'); }
      if (btn.dataset.act === 'flip') {
        // swap month/day if both are <= 12 (a valid flip), else show a note
        const p = el.dataset.iso.split('-');
        const y2 = +p[0], m2 = +p[1], d2 = +p[2];
        if (m2 <= 12 && d2 <= 12) {
          const nd = new Date(y2, d2 - 1, m2);
          el.dataset.iso = y2 + '-' + String(nd.getMonth() + 1).padStart(2, '0') + '-' + String(nd.getDate()).padStart(2, '0');
          el.dataset.ambiguous = '';
          delete el.dataset.ambiguous;
          openDatePopover(el);
        } else {
          toast('The other reading of this date is not valid', '📅');
        }
      }
    });
    setTimeout(() => document.addEventListener('click', dateOutsideClick), 0);
    document.addEventListener('keydown', dateEsc);
  }

  function bindSmartDates(rootEl) {
    rootEl.querySelectorAll('.smart-date').forEach(el => {
      el.addEventListener('click', () => openDatePopover(el));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDatePopover(el); } });
    });
  }

  // ================================================================
  // v1.3 — DATA TABLES (```datatable CSV) : sortable, filterable,
  // searchable, hideable columns, per-column stats, formulas
  // (=A1+B2, =SUM(A), =AVG(B), MIN/MAX/COUNT), data bars, CSV
  // copy/download, column resize, keyboard navigation. Pure JS.
  // ================================================================
  function initDataTable(wrapper, csvText) {
    // Parse CSV (quoted fields, \t if no commas)
    const rows = parseCSV(csvText.trim());
    if (!rows.length) return;
    const head = rows[0];
    const body = rows.slice(1);
    // helpers first (colType needs num; st needs colType) — declaration
    // order matters because these are const arrow functions.
    const colIndex = (letters) => { let n = 0; for (const ch of letters.toUpperCase()) { n = n * 26 + (ch.charCodeAt(0) - 64); } return n - 1; };
    const colLetters = (i) => { let s = ''; i = +i + 1; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
    const round2 = (v) => Math.round(v * 100) / 100;
    const num = (v) => { if (typeof v === 'number') return v; const s = String(v || '').replace(/[$€£,%\s]/g, ''); if (s === '' || isNaN(+s)) return null; return +s; };
    function colType(rowsData, i) {
      let nums = 0, dates = 0, total = 0;
      rowsData.forEach(r => { const v = r[i]; if (v === undefined || v === '') return; total++; if (num(v) !== null) nums++; const d = parseSmartDate(String(v).replace(/^[({["]+|[\s.,)]+$/g, '')); if (d && !d.timeOnly) dates++; });
      if (total && dates / total > 0.8) return 'date';
      if (total && nums / total > 0.8) return 'num';
      return 'text';
    }
    // formulas FIRST (so column typing sees their numeric results)
    body.forEach((row, ri) => row.forEach((cell, i) => {
      if (typeof cell === 'string' && cell.startsWith('=') && !cell.startsWith('==')) {
        const v = evalCell(cell, ri);
        row[i] = v === null ? cell : String(v);
        row['__f' + i] = { formula: cell, value: String(v) };
      }
    }));

    const st = {
      sort: null,        // { col: index, dir: 'asc'|'desc' }
      filter: '',
      hidden: new Set(), // column indexes
      types: head.map((_, i) => colType(body, i)),
    };
    // --- formulas: compute any cell that starts with '=' ---
    function evalCell(expr, rowIdx) {
      const cleaned = String(expr || '').replace(/^=/, '').trim();
      if (!cleaned) return null;
      // range functions: SUM(A) AVG(B) MIN(C) MAX(D) COUNT(E) over whole column,
      // EXCLUDING the row that owns the formula (a Total row's =SUM(C) must not
      // include its own cell — circular, and Excel does not allow it either).
      let m = cleaned.match(/^(SUM|AVG|MIN|MAX|COUNT|STDEV)\(\s*([A-Za-z]+)\s*\)$/i);
      if (m) {
        const col = colIndex(m[2]);
        if (col < 0) return '#REF!';
        const nums = body.filter((r, ri) => ri !== rowIdx).map(r => num(r[col])).filter(v => v !== null && !isNaN(v));
        if (!nums.length) return m[1].toUpperCase() === 'COUNT' ? 0 : '#DIV/0!';
        switch (m[1].toUpperCase()) {
          case 'SUM': return round2(nums.reduce((a, b) => a + b, 0));
          case 'AVG': return round2(nums.reduce((a, b) => a + b, 0) / nums.length);
          case 'MIN': return Math.min(...nums);
          case 'MAX': return Math.max(...nums);
          case 'COUNT': return nums.length;
          case 'STDEV': if (nums.length < 2) return '#DIV/0!';
            const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
            return round2(Math.sqrt(nums.reduce((a, b) => a + (b - avg) ** 2, 0) / (nums.length - 1)));
        }
      }
      // cell refs & arithmetic: =A2*10, =(A1+A2)/2
      let expr2 = cleaned.replace(/([A-Za-z]+)(\d+)/g, (mm, colL, rowN) => {
        const ci = colIndex(colL);
        const ri = parseInt(rowN) - 1; // A1 = first DATA row
        if (ci < 0 || ri < 0 || ri >= body.length) return 'NaN';
        const v = num(body[ri][ci]);
        return v === null || isNaN(v) ? 'NaN' : String(v);
      });
      if (/[^0-9+\-*/(). %]/.test(expr2)) return null; // unknown function/text
      try {
        // eslint-disable-next-line no-new-func
        const v = Function('"use strict";return (' + expr2 + ')')();
        return (typeof v === 'number' && isFinite(v)) ? round2(v) : null;
      } catch (e) { return '#ERR'; }
    }
    function render() {
      const visCols = head.map((_, i) => i).filter(i => !st.hidden.has(i));
      // filter + sort a copy
      let data = body;
      if (st.filter) {
        const q = st.filter.toLowerCase();
        data = data.filter(r => r.some(c => String(c).toLowerCase().includes(q)));
      }
      if (st.sort) {
        const { col, dir } = st.sort;
        const t = st.types[col];
        const sign = dir === 'asc' ? 1 : -1;
        const strip = (v) => String(v).replace(/^[({["]+|[\s.,)]+$/g, '');
        data = data.slice().sort((a, b) => {
          let x = a[col], y = b[col];
          if (t === 'num') {
            const nx = num(x), ny = num(y);
            const px = nx === null || isNaN(nx) ? Infinity : nx;
            const py = ny === null || isNaN(ny) ? Infinity : ny;
            return (px === py ? 0 : px < py ? -1 : 1) * sign;
          }
          if (t === 'date') {
            const dx = parseSmartDate(strip(x)), dy = parseSmartDate(strip(y));
            if (dx && dy && !dx.timeOnly && !dy.timeOnly) return (dx.date - dy.date) * sign;
            return strip(x).localeCompare(strip(y), undefined, { numeric: true }) * sign;
          }
          return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * sign;
        });
      }
      // stats row per numeric column
      const stats = visCols.map(i => {
        if (st.types[i] !== 'num' || !body.length) return '';
        const nums = body.map(r => num(r[i])).filter(v => v !== null && !isNaN(v));
        if (!nums.length) return '';
        const sum = nums.reduce((a, b) => a + b, 0);
        const min = Math.min(...nums), max = Math.max(...nums);
        return 'Σ ' + fmtNum(round2(sum)) + ' · avg ' + fmtNum(round2(sum / nums.length)) + ' · ' + fmtNum(min) + '–' + fmtNum(max);
      });
      const hasStats = stats.some(Boolean);
      // build DOM
      const table = document.createElement('table');
      table.className = 'dt-table';
      const colgroup = '<colgroup>' + visCols.map(i => '<col data-col="' + i + '">').join('') + '</colgroup>';
      const thead = '<thead><tr>' + visCols.map(i => {
        const sortable = true;
        const arrow = st.sort && st.sort.col === i ? (st.sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
        return '<th data-col="' + i + '" data-type="' + st.types[i] + '" scope="col" tabindex="0" aria-sort="' + (st.sort && st.sort.col === i ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') + '">' +
          '<span class="dt-th-label">' + escapeHtml(head[i]) + '</span><span class="dt-arrow">' + arrow + '</span></th>';
      }).join('') + '</tr></thead>';
      const tbody = '<tbody>' + data.map(r => '<tr>' + visCols.map(i => {
        const v = r[i] === undefined ? '' : r[i];
        let cls = '', attrs = '';
        if (st.types[i] === 'num') {
          const n = num(v);
          if (n !== null && !isNaN(n)) {
            const nums = body.map(x => num(x[i])).filter(x2 => x2 !== null && !isNaN(x2));
            const min = Math.min(...nums), max = Math.max(...nums);
            if (max > min) { const w = Math.round((n - min) / (max - min) * 100); attrs = ' data-bar="' + w + '"'; }
          }
          cls = 'dt-num';
        } else if (st.types[i] === 'date') {
          const iso = toISODate(v); if (iso) { cls = 'dt-date'; attrs = ' data-iso="' + iso + '"'; }
        }
        const formula = r['__f' + i] ? ' title="Formula: ' + escapeHtml(r['__f' + i].formula) + ' = ' + escapeHtml(r['__f' + i].value) + '"' : '';
        return '<td class="' + cls + '"' + attrs + formula + '>' + escapeHtml(String(v)) + '</td>';
      }).join('') + '</tr>').join('') + '</tbody>';
      table.innerHTML = colgroup + thead + (hasStats ? '' : tbody) + (hasStats ? tbody : '');

      const box = wrapper.querySelector('.dt-box') || document.createElement('div');
      box.className = 'dt-box';
      box.innerHTML = '';
      // toolbar
      const bar = document.createElement('div');
      bar.className = 'dt-bar';
      bar.innerHTML =
        '<span class="dt-count">' + data.length + ' of ' + body.length + ' rows</span>' +
        '<input class="dt-search" type="search" placeholder="Filter rows…" value="' + escapeHtml(st.filter) + '" aria-label="Filter table rows">' +
        '<span class="dt-actions">' +
        '<button type="button" class="dt-btn" data-act="cols">Columns</button>' +
        '<button type="button" class="dt-btn" data-act="copy">Copy CSV</button>' +
        '<button type="button" class="dt-btn" data-act="csv">Download CSV</button>' +
        '</span>';
      box.appendChild(bar);
      // columns menu
      const menu = document.createElement('div');
      menu.className = 'dt-cols-menu';
      menu.style.display = 'none';
      menu.innerHTML = '<div class="dt-cols-title">Show columns</div>' + head.map((h, i) =>
        '<label class="dt-cols-item"><input type="checkbox" data-col="' + i + '"' + (st.hidden.has(i) ? '' : ' checked') + '> ' + escapeHtml(h) + '</label>').join('');
      box.appendChild(menu);
      const scroll = document.createElement('div');
      scroll.className = 'table-wrap';
      scroll.appendChild(table);
      box.appendChild(scroll);
      if (hasStats) {
        const foot = document.createElement('div');
        foot.className = 'dt-stats';
        foot.innerHTML = visCols.map(i => '<div class="dt-stat"' + (stats[i] ? '' : ' style="visibility:hidden"') + '>' + stats[i] + '</div>').join('');
        box.appendChild(foot);
      }
      if (!wrapper.contains(box)) wrapper.appendChild(box);

      // ---- events ----
      table.querySelectorAll('th').forEach(th => {
        const i = +th.dataset.col;
        th.addEventListener('click', () => { toggleSort(i); });
        th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSort(i); } });
      });
      function toggleSort(i) {
        if (st.sort && st.sort.col === i) { st.sort.dir = st.sort.dir === 'asc' ? 'desc' : (st.sort.dir === 'desc' ? null : 'asc'); if (!st.sort.dir) st.sort = null; else render(); if (!st.sort) render(); }
        else { st.sort = { col: i, dir: 'asc' }; }
        render();
      }
      // Filter input: re-render and then restore focus + caret so typing
      // is never interrupted (the simplest correct approach).
      const searchInput = bar.querySelector('.dt-search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          st.filter = e.target.value;
          render();
          const si = box.querySelector('.dt-search');
          if (si) { si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
        });
      }
      bar.querySelector('[data-act="cols"]').addEventListener('click', (e) => { e.stopPropagation(); menu.style.display = menu.style.display === 'none' ? 'block' : 'none'; });
      bar.querySelector('[data-act="copy"]').addEventListener('click', () => {
        const csv = tableToCSV(table, visCols);
        navigator.clipboard && navigator.clipboard.writeText(csv);
        toast('Copied ' + (data.length) + ' rows as CSV', '📋');
      });
      bar.querySelector('[data-act="csv"]').addEventListener('click', () => {
        const csv = tableToCSV(table, visCols);
        downloadText(csv, 'table.csv', 'text/csv');
        toast('Downloaded CSV', '⬇');
      });
      menu.querySelectorAll('input[type=checkbox]').forEach(cb => {
        cb.addEventListener('change', () => {
          const i = +cb.dataset.col;
          if (cb.checked) st.hidden.delete(i); else st.hidden.add(i);
          render();
        });
      });
      // column resize via the <col> element edges is complex; keep simple:
      // make tables horizontally scrollable (.table-wrap) and columns width:auto.
      box.querySelectorAll('.dt-date').forEach(td => {
        td.addEventListener('click', () => openDatePopover(td));
      });
    }
    function toISODate(v) {
      const d = parseSmartDate(String(v).replace(/^[({["]+|[\s.,)]+$/g, ''));
      return d && !d.timeOnly ? (d.date.getFullYear() + '-' + String(d.date.getMonth() + 1).padStart(2, '0') + '-' + String(d.date.getDate()).padStart(2, '0')) : '';
    }
    render();
  }

  function parseCSV(text) {
    // tab-separated if there is no comma at all
    if (!text.includes(',')) return text.split('\n').filter(l => l.trim()).map(l => l.split('\t').map(c => c.trim()));
    const rows = []; let row = []; let cur = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }

  function tableToCSV(table, visCols) {
    const lines = [];
    table.querySelectorAll('tr').forEach(tr => {
      const cells = [...tr.querySelectorAll('th, td')];
      const vals = visCols ? visCols.map(i => { const c = cells[i] || cells[visCols.indexOf(i)]; return c ? c.textContent : ''; }) : cells.map(c => c.textContent);
      lines.push(vals.map(v => { v = String(v).trim(); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','));
    });
    return lines.join('\n');
  }

  function downloadText(text, name, mime) {
    const blob = new Blob([text], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function fmtNum(v) { return Number(v).toLocaleString(); }

  // ================================================================
  // v1.3 — MATH FORMULA BOX: a dialog with a live KaTeX preview, a
  // symbol palette and insert-to-editor. Opened from the editor toolbar
  // (∑ long-press → replaced by Σ button) or ⌘M / Ctrl+M.
  // ================================================================
  let mathBoxOpen = false;
  function openMathBox() {
    if (!state || state.settings.viewMode) return;
    const overlay = $('#mathBoxOverlay');
    if (!overlay) return;
    if (overlay.classList.contains('open')) { closeModal('mathBoxOverlay'); return; }
    const ta = $('#editorText');
    const sel = ta && document.activeElement === ta ? ta.value.substring(ta.selectionStart, ta.selectionEnd) : '';
    $('#mathBoxInput').value = sel && /[\\^_{}]/.test(sel) ? sel : '';
    openModal('mathBoxOverlay');
    mathBoxOpen = true;
    renderMathPreview();
    setTimeout(() => $('#mathBoxInput').focus(), 60);
  }
  function renderMathPreview() {
    const eq = $('#mathBoxInput').value;
    const out = $('#mathBoxPreview');
    if (!eq.trim()) { out.innerHTML = '<span class="mp-empty">Type a LaTeX formula — the preview renders as you type. Try \\frac{a}{b} or E=mc^2.</span>'; return; }
    if (!window.katex) { ensureKatexLoaded().then(renderMathPreview); out.innerHTML = '<span class="mp-empty">Loading KaTeX…</span>'; return; }
    try {
      const display = $('#mathBoxDisplay').checked;
      out.innerHTML = window.katex.renderToString(eq, { displayMode: display, throwOnError: true });
    } catch (err) {
      out.innerHTML = '<span class="mp-error"></span>';
      const em = out.querySelector('.mp-error');
      em.textContent = '⚠ ' + (err && err.message ? String(err.message).slice(0, 200) : 'Parse error');
    }
  }
  function insertMathBox() {
    const eq = $('#mathBoxInput').value.trim();
    if (!eq) { toast('Type a formula first', '∑'); return; }
    const display = $('#mathBoxDisplay').checked;
    const ta = $('#editorText');
    const snippet = display ? '$$\n' + eq + '\n$$' : '$' + eq + '$';
    if (ta) {
      const start = ta.selectionStart, end = ta.selectionEnd;
      ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = start + snippet.length;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
    closeModal('mathBoxOverlay');
    toast(display ? 'Inserted display formula' : 'Inserted inline formula', '∑');
  }

  // ================================================================
  // v1.3 — PASSWORD PROTECTION: AES-GCM + PBKDF2 via the native
  // WebCrypto API. The exported HTML (and the JSON backup) is
  // encrypted with a password; the file itself contains only
  // ciphertext + salt + iv. Opening it asks for the password, derives
  // the same key and decrypts the embedded document in place.
  // ================================================================
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let cryptoKeyCache = null;

  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // Chunked base64: spreading a 460KB typed array into String.fromCharCode
  // overflows the call stack, so encode in 32KB slices.
  function b64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    }
    return btoa(s);
  }
  function unb64(s) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }

  async function encryptHTML(html, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, 310000);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(html));
    // Payload format: JSON {v:1, salt, iv, iter, data} — self-describing.
    const payload = JSON.stringify({ v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: 310000, salt: b64(salt), iv: b64(iv), data: b64(ct) });
    // Build a small gate page that decrypts the embedded payload and swaps
    // the whole document in place, fully offline, no external code.
    const gate = '<!DOCTYPE html>\n<!-- LUMEN ENCRYPTED DOCUMENT v1 -->\n' + gatePage(payload);
    return gate;
  }

  function gatePage(payload) {
    // A minimal self-contained unlock page. It decrypts the payload and
    // document.write()s it, replacing itself with the real documentation.
    // payload may arrive as a JSON string (from encryptHTML) or an object;
    // normalise to an object, then stringify ONCE. Double-stringifying was
    // the "right password reported wrong" bug: P became a string, P.salt
    // was undefined, and every decrypt failed.
    const obj = (typeof payload === 'string') ? JSON.parse(payload) : payload;
    const p = JSON.stringify(obj).replace(/<\x2fscript/gi, '<\\/script');
    // NOTE: the inner script tags are split ('</scr'+'ipt>') so this engine code
    // never terminates its own <script> block in the built single HTML file.
    return `<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>🔒 Encrypted Lumen document</title>
<style>
:root{--bg:#0b0d12;--fg:#c7ccd6;--acc:#d4af7f;--err:#f87171;font-family:system-ui,sans-serif}
body{background:var(--bg);color:var(--fg);display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
.box{width:min(92vw,360px);text-align:center;padding:2rem}
h1{font-size:1.1rem;font-weight:600;margin:0 0 .4rem}
p{font-size:.85rem;opacity:.7;margin:0 0 1.4rem}
input{width:100%;box-sizing:border-box;padding:.8rem .9rem;font-size:1rem;border-radius:8px;border:1px solid #333a46;background:#12151d;color:var(--fg);outline:none}
input:focus{border-color:var(--acc)}
button{width:100%;margin-top:.8rem;padding:.75rem;font-size:.95rem;border-radius:8px;border:0;background:var(--acc);color:#141008;font-weight:600;cursor:pointer}
button:hover{filter:brightness(1.07)}
.err{color:var(--err);font-size:.85rem;min-height:1.2em;margin-top:.7rem}
.lock{font-size:2rem;margin-bottom:.6rem}
</style></head><body><div class="box">
<div class="lock">🔒</div>
<h1>This document is password-protected</h1>
<p>Enter the password to decrypt and open it. The content never leaves this file.</p>
<input id="pw" type="password" placeholder="Password" autocomplete="current-password" autofocus>
<button id="go">Unlock</button><div class="err" id="err"></div></div>
<scr`+`ipt>
var P = ${p};
var KEY = null, tries = 0;
function unb64(s){return Uint8Array.from(atob(s),function(c){return c.charCodeAt(0);});}
function go(){
  var pw = document.getElementById('pw').value;
  var err = document.getElementById('err');
  err.textContent = 'Decrypting…';
  crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']).then(function(base){
    return crypto.subtle.deriveKey({name:'PBKDF2', salt: unb64(P.salt), iterations: P.iter, hash:'SHA-256'}, base, {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
  }).then(function(k){
    KEY = k;
    return crypto.subtle.decrypt({name:'AES-GCM', iv: unb64(P.iv)}, k, unb64(P.data));
  }).then(function(pt){
    var html = new TextDecoder().decode(pt);
    document.open(); document.write(html); document.close();
  }).catch(function(e){
    tries++;
    err.textContent = tries >= 2 ? 'Wrong password — attempts: ' + tries : 'Wrong password';
    document.getElementById('pw').select();
  });
}
document.getElementById('go').addEventListener('click', go);
document.getElementById('pw').addEventListener('keydown', function(e){ if(e.key === 'Enter') go(); });
</scr`+`ipt></body></html>`;
  }

  // ---- password prompt via a small dialog (never window.prompt) ----
  let pwResolve = null;
  let confirmRequiredForPw = false;
  function promptPassword(title, confirm) {
    const overlay = $('#pwModal');
    if (!overlay) return Promise.resolve(null);
    confirmRequiredForPw = !!confirm;
    $('#pwTitle').textContent = title || 'Enter the password';
    $('#pwInput').value = '';
    $('#pwConfirm').value = '';
    $('#pwConfirm').style.display = confirm ? 'block' : 'none';
    $('#pwOk').textContent = confirm ? 'Set password & export' : 'Unlock';
    $('#pwError').textContent = '';
    $('#pwStrength').textContent = '';
    $('#pwInput').oninput = confirm ? () => {
      const v = $('#pwInput').value;
      const bits = v.length >= 4 ? 1 : 0;
      const mixed = /[a-z]/.test(v) && /[A-Z0-9!@#$%^&*()_+\-=]/.test(v) ? 1 : 0;
      const len = v.length >= 10 ? 2 : v.length >= 6 ? 1 : 0;
      const score = bits + mixed + len;
      $('#pwStrength').textContent = v ? ('Strength: ' + (score >= 3 ? 'good' : score === 2 ? 'fair' : 'weak')) : '';
    } : null;
    openModal('pwModal');
    setTimeout(() => $('#pwInput').focus(), 60);
    return new Promise((resolve) => { pwResolve = resolve; });
  }
  function settlePassword(ok) {
    const v = ok ? $('#pwInput').value : null;
    if (ok && confirmRequiredForPw && v !== $('#pwConfirm').value) { $('#pwError').textContent = 'The passwords do not match'; return; }
    closeModal('pwModal');
    if (pwResolve) { pwResolve(v); pwResolve = null; }
  }
  // ---- Encrypt the exported standalone HTML ----
  async function exportSingleHTMLSecure() {
    const pw = await promptPassword('Password for the exported HTML file', true);
    if (pw === null) return;
    if (pw.length < 4) { toast('Password too short (4+ characters)', '⚠'); return; }
    toast('Encrypting…', '🔒');
    // build the plain HTML quietly (no download), then encrypt it
    const html = await buildStandaloneHTML();
    if (!html || typeof html !== 'string') { toast('Export failed', '⚠'); return; }
    const out = await encryptHTML(html, pw);
    const blob = new Blob([out], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = slugify(state.doc.name || 'documentation') + '-locked.html';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Exported encrypted HTML (' + Math.round(out.length / 1024) + ' KB, AES-GCM)', '🔒');
  }

  // -------- Editor --------
  let editingPageId = null;
  let katexLoaded = false;

  // Lazy-load KaTeX only when math content is detected (through the offline-capable loader)
  function ensureKatexLoaded() {
    if (katexLoaded || window.katex) { katexLoaded = true; return Promise.resolve(); }
    if (window.LumenLibs) {
      return window.LumenLibs.ensure(['katex-js', 'katex-css']).then(() => {
        katexLoaded = !!window.katex;
        if (!katexLoaded) console.warn('KaTeX failed to load');
      });
    }
    return Promise.resolve();
  }

  // "Dirty" means the form differs from what is stored — closing asks first.
  let editorBaseline = '';
  const editorSignature = () => JSON.stringify([$('#editorIcon').value, $('#editorTitle').value, $('#editorSection').value, $('#editorText').value, $('#editorCreated').value, $('#editorUpdated').value]);
  const editorIsDirty = () => $('#editorOverlay').classList.contains('is-dirty');
  function refreshEditorDirty() {
    const dirty = editorSignature() !== editorBaseline;
    $('#editorOverlay').classList.toggle('is-dirty', dirty);
    $('#editorStatusText').textContent = dirty ? 'Unsaved changes' : 'All changes saved';
  }
  function markEditorClean() {
    editorBaseline = editorSignature();
    refreshEditorDirty();
  }
  function confirmDiscardEdits(message) {
    return uiConfirm({ title: 'Discard unsaved changes?', message, okLabel: 'Discard changes', danger: true });
  }
  // The toolbar can be hidden to give the text more room (phones)
  function hideToolbar(hidden) {
    $('#editorToolbar').classList.toggle('hidden', hidden);
    $('#tbHideToolbar').setAttribute('aria-expanded', String(!hidden));
    $('#tbShowToolbar').classList.toggle('is-shown', hidden);
  }
  // Phones show one pane at a time: Write (source) or Preview
  function setEditorPane(pane) {
    const preview = pane === 'preview';
    document.body.classList.toggle('editor-show-preview', preview);
    $$('.mode-btn').forEach(b => {
      const on = b.dataset.pane === pane;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    if (!preview) $('#editorText').focus();
  }
  // Place an editor dropdown under its toolbar button, kept inside the window
  // and opening from the correct side in right-to-left layouts.
  function placeEditorMenu(menu, btn) {
    const overlayRect = $('#editorOverlay').getBoundingClientRect();
    const rect = btn.getBoundingClientRect();
    menu.style.top = (rect.bottom - overlayRect.top + 6) + 'px';
    const width = menu.offsetWidth; // measurable even while the menu is invisible
    const rtl = document.documentElement.dir === 'rtl';
    let left = rtl ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    menu.style.left = (left - overlayRect.left) + 'px';
  }

  function openEditor(pageId, force) {
    if (state.settings.viewMode) { toast('Viewer mode is on — press V to enable editing', '🔒'); return; }
    if (designIsOpen()) closeDesign();   // the editor takes the whole window
    const overlay = $('#editorOverlay');
    if (overlay.classList.contains('open')) {
      if ((editingPageId || null) === (pageId || null)) { $('#editorText').focus(); return; }
      // Never silently drop edits when another page is opened from a shortcut or the palette
      if (!force && editorIsDirty()) {
        confirmDiscardEdits('The changes to this page are not saved yet. Open another page and lose them?')
          .then((ok) => { if (ok) openEditor(pageId, true); });
        return;
      }
    }
    editingPageId = pageId || null;
    const page = pageId ? state.pages.find(p => p.id === pageId) : null;
    $('#editorTitle').value = page ? page.title : '';
    $('#editorIcon').value = page ? (page.icon || '📄') : '📄';
    $('#editorSection').value = page ? (page.section || '') : '';
    fillEditorDates(page);
    $('#editorText').value = page ? (page.content || '') : '# New Page\n\nStart writing markdown…\n';
    $('#editorDelete').style.display = page ? 'inline-flex' : 'none';
    // The section field suggests the sections already in use
    const used = [...new Set(state.pages.map(p => (p.section || '').trim()).filter(Boolean))];
    $('#sectionList').innerHTML = used.map(s => `<option value="${escapeHtml(s)}"></option>`).join('');
    hideToolbar(false);
    setEditorPane('write');
    if (!overlay.classList.contains('open')) overlay._trigger = document.activeElement;
    overlay.classList.add('open');
    updateEditorPreview();
    markEditorClean();
    // Use oninput to avoid stacking listeners
    $('#editorText').oninput = debounce(() => {
      updateEditorPreview();
      // Lazy-load KaTeX if math is detected
      const text = $('#editorText').value;
      if ((text.includes('$$') || text.includes('\\(') || text.includes('\\[')) && !katexLoaded) {
        ensureKatexLoaded().then(updateEditorPreview);
      }
    }, 200);
    // Unless the pointer already opened a toolbar panel, which takes the focus itself
    setTimeout(() => { if (!$('#insertGallery').classList.contains('open')) $('#editorTitle').focus(); }, 50);
  }
  function closeEditor(force) {
    // Without `force`, unsaved edits are confirmed first
    if (!force && editorIsDirty()) { requestCloseEditor(); return; }
    const overlay = $('#editorOverlay');
    overlay.classList.remove('open', 'is-dirty');
    $('#pageLinkDropdown').classList.remove('open');
    $('#aiMenu').classList.remove('open');
    closeInsertGallery(false);
    editingPageId = null;
    document.body.classList.remove('editor-show-preview');
    restoreFocus(overlay);
  }
  async function requestCloseEditor() {
    if (editorIsDirty() && !(await confirmDiscardEdits('The changes to this page are not saved yet. Close the editor and lose them?'))) return;
    closeEditor(true);
  }
  // ---- v1.3.3: auto-pattern as a SUGGESTION (autocomplete) ----
  // When the caret sits right after a recognised pattern (a date, a time,
  // or a line starting with `curl`), a ghost hint appears under the caret:
  // Tab accepts it ONCE and writes the wrapper into the text; Esc or just
  // typing on dismisses it. Nothing is ever rewritten automatically, so
  // deleting a wrapper means it stays deleted.
  // v1.3.4 — a LIST of up to three suggestions under the caret, exactly
  // like autocomplete: every row starts with a ⇥ Tab icon so it is obvious
  // Tab triggers it. Row 1: the pattern (Date/Time wrapper or a ```curl
  // fence). Rows 2–3: for words — completion of a word used elsewhere in
  // this document, and a spelling fix when the word looks misspelled.
  let apSuggestion = null;   // { start, end, insert, label }
  let apItems = [];          // [{ start, end, insert, label, kind, hint }]
  let apCaret = null;        // caret x/y from the textarea's corner, unscrolled
  let apIndex = 0;           // highlighted row
  let apApplied = -1;        // row already applied (Tab cycling); -1 = none
  let apAnchor = null;       // where the last Tab inserted, so a second
                             // Tab can SWAP that insert for the next row

  // v1.3.10 — the token in front of the caret, found by walking backwards
  // from the caret. The old way sliced everything before the caret and
  // matched the end of that slice, so every keystroke cost more on a longer
  // page; this costs the same on a 2 KB note and a 200 KB manual.
  //   tok       the run of pattern characters (A-Z a-z 0-9 / : - .) before
  //             the caret, with any whitespace between them and the caret skipped
  //   word      the Latin-letter tail of that run, when it touches the caret
  function tokenBeforeCaret(v, pos) {
    const isSpace = (c) => c === 32 || (c >= 9 && c <= 13) || c === 160 || c === 65279 ||
      c === 8232 || c === 8233 || c === 8239 || c === 8287 || c === 12288 || (c >= 8192 && c <= 8207);
    const isToken = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ||
      c === 47 || c === 58 || c === 45 || c === 46;         // / : - .
    const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    let end = pos;
    while (end > 0 && isSpace(v.charCodeAt(end - 1))) end--;
    let start = end;
    while (start > 0 && isToken(v.charCodeAt(start - 1))) start--;
    let wordStart = end;
    while (wordStart > start && isLetter(v.charCodeAt(wordStart - 1))) wordStart--;
    return { tok: v.slice(start, end), start, word: v.slice(wordStart, end) };
  }

  function computeAutoPattern() {
    if (state.settings.autoPattern === false) return null;
    const ta = $('#editorText');
    const pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) return null; // selection active — no hint
    const v = ta.value;
    // the token immediately before the caret
    const before = tokenBeforeCaret(v, pos);
    const tok = before.tok;
    if (!tok) return null;
    const start = before.start;
    // curl line suggestion: whole line starts with curl
    const lineStart = v.lastIndexOf('\n', pos - 1) + 1;
    const line = v.slice(lineStart, pos);
    if (/^\s*curl\s/.test(line) && !/`/.test(line)) {
      return { start: lineStart, end: v.indexOf('\n', pos) === -1 ? v.length : v.indexOf('\n', pos), insert: null, label: '```curl block ( runnable )', kind: 'curl' };
    }
    // guard: code spans/fences, links, existing wrappers
    if (/^(Date|Time)\(/.test(tok)) return null;
    if (/https?:\/\//.test(tok)) return null;
    if (!/[0-9]/.test(tok)) return null;
    const hit = parseSmartDate(tok);
    if (!hit) return null;
    if (hit.timeOnly) return { start, end: pos, insert: 'Time(' + tok + ')', label: 'Time(' + tok + ')', kind: 'time' };
    if (hit.date.getFullYear() > 1999 && hit.date.getFullYear() < 2100) return { start, end: pos, insert: 'Date(' + tok + ')', label: 'Date(' + tok + ')', kind: 'date' };
    return null;
  }

  // ---- word suggestions (rows 2 and 3) ----
  // The dictionary = a built-in list of common English words (AP_WORDS_FILE,
  // src/data/words.js — the ~9,900 most frequent English words, weight 1)
  // merged with every word of the current document (weight 3, so document
  // words always outrank generic ones). Works even in a brand-new empty
  // document. v1.3.12 — the old hand-written ~250-word list missed most
  // common words; the generated list covers everyday English properly.
  const AP_WORDS = AP_WORDS_FILE; // Set<string>, defined in src/data/words.js

  // v1.3.10 — the page's words are counted once and reused while the user
  // keeps typing. Reading the whole page again on every keystroke was most
  // of the delay on a long page. The list is read again after a short pause
  // (scheduleDictRefresh), at once when the text did not change by plain
  // typing (paste, drop, undo — that text is complete, nothing in it is
  // half-typed), and as a safety net when the text changed size abruptly.
  const AP_BASE_FREQ = {};
  AP_WORDS.forEach(w => { AP_BASE_FREQ[w] = 1; });
  let apDict = null;        // { text, freq } — built from `text`
  let apDictTimer = 0;

  function scheduleDictRefresh() {
    clearTimeout(apDictTimer);
    apDictTimer = setTimeout(() => { apDictTimer = 0; apDict = null; }, 300);
  }

  function rereadDocDictionary() {
    clearTimeout(apDictTimer);
    apDictTimer = 0;
    apDict = null;
    docDictionary($('#editorText').value, -1);
  }

  const AP_WORD_RE = /[A-Za-z][A-Za-z'\u00C0-\u024F-]{1,}/g;

  function docDictionary(v, pos) {
    if (!apDict || Math.abs(v.length - apDict.text.length) > 64) {
      const freq = Object.assign({}, AP_BASE_FREQ);
      const words = v.match(AP_WORD_RE) || [];
      for (let i = 0; i < words.length; i++) {
        const k = words[i].toLowerCase();
        freq[k] = (freq[k] || 0) + 3;
      }
      // While the user types, the word the caret is in is still being
      // written: take it back out, so a half-written word never comes back
      // as a completion. (pos < 0: the text is complete, keep every word.)
      if (pos >= 0) {
        const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
        // the run of word characters around the caret (the characters the
        // pattern above accepts), counted from its first Latin letter
        const isWordChar = (c) => isLetter(c) || c === 39 || c === 45 || (c >= 192 && c <= 591);
        let a = pos, b = pos;
        while (a > 0 && isWordChar(v.charCodeAt(a - 1))) a--;
        while (b < v.length && isWordChar(v.charCodeAt(b))) b++;
        while (a < pos && !isLetter(v.charCodeAt(a))) a++;
        const k = v.slice(a, b).toLowerCase();
        if (b - a >= 2 && freq[k]) { freq[k] -= 3; if (freq[k] <= 0) delete freq[k]; }
      }
      // v1.3.12 — build the prefix buckets together with the dictionary so
      // completion scans a ~1/30 bucket, not all 9,865 words, per keystroke
      apDict = { text: v, freq, indexed: true };
      buildPrefixIndex(freq);
    }
    return apDict.freq;
  }

  // edit-distance ≤ 2 words from the dictionary, sized for tiny typos
  function wordEditDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  // v1.3.12 — the dictionary grew from ~250 to 9,865 words, and scanning
  // every word per keystroke pushed a key's cost past a frame on long pages.
  // A prefix bucket index fixes it: words grouped by their first two letters,
  // built once per dictionary build. Completing 'documen' scans only the
  // 'do' bucket (~1/30 of the dictionary) instead of all of it.
  const apPrefixIndex = {};
  function buildPrefixIndex(freq) {
    for (const k in apPrefixIndex) delete apPrefixIndex[k];
    for (const w in freq) {
      if (w.length >= 3) {
        const b = w.slice(0, 2);
        (apPrefixIndex[b] || (apPrefixIndex[b] = [])).push(w);
      }
    }
  }
  function bucketWords(lower) {
    // completion candidates: the bucket of the stem's first two letters
    // (every completion necessarily starts with them), plus words from the
    // current document shorter than three letters.
    return apPrefixIndex[lower.slice(0, 2)] || [];
  }

  function computeWordSuggestions(tok, start) {
    if (!/^[A-Za-z]{2,}$/.test(tok)) return [];
    const lower = tok.toLowerCase();
    const ta = $('#editorText');
    const freq = docDictionary(ta.value, start + tok.length);
    // v1.3.12 — prefix-bucket candidates (the index is rebuilt together
    // with the dictionary; docDictionary returns its freq map)
    const cand = (apDict && apDict.indexed) ? bucketWords(lower) : Object.keys(freq).filter(w => w !== lower && w.length >= 3);
    if (!cand.length) return [];
    // v1.3.6 — clean autocomplete, ranked like a real editor:
    // frequency first, then the SHORTEST word (typing 'th' shows 'the'
    // before 'their'), never a longer word when a short one fits.
    const compls = cand.filter(w => w !== lower && w.startsWith(lower) && w.length > lower.length)
      .sort((a, b) => (freq[b] - freq[a]) || (a.length - b.length) || a.localeCompare(b)).slice(0, 3);
    const items = compls.map(w => ({ start, end: start + tok.length, insert: w, label: w, kind: 'word' }));
    if (items.length < 3) {
      // one spelling fix for a free row, still label-only. v1.3.10 — only
      // for a stem of four letters or more: every short word is one letter
      // away from a two-letter stem ('can', 'man' for 'an'), which is noise
      // rather than a fix. And never a word that is already one of the rows.
      // v1.3.12 — the fix scan also uses the bucket (a typo of 'documen'
      // lives in the 'do' bucket) plus, for very short stems, the words of
      // the document itself (freq from the page).
      if (lower.length >= 4) {
        const fixCand = cand.map(w => ({ w, d: wordEditDistance(lower, w), f: freq[w] }));
        const fix = fixCand
          .filter(x => x.d > 0 && x.d <= (lower.length > 6 ? 2 : 1) && !compls.includes(x.w))
          .sort((a, b) => (a.d - b.d) || (b.f - a.f) || (a.w.length - b.w.length) || a.w.localeCompare(b.w))[0];
        if (fix) items.push({ start, end: start + tok.length, insert: fix.w, label: fix.w, kind: 'word' });
      }
    }
    return items.slice(0, 3);
  }

  function refreshAutoPattern() {
    const ta = $('#editorText');
    const ghost = $('#apGhost');
    if (!ta || !ghost) return;
    apSuggestion = computeAutoPattern();
    apItems = apSuggestion ? [apSuggestion] : [];
    if (!apSuggestion) {
      // no pattern at the caret — offer word rows instead (a word that ends
      // exactly at the caret, two letters or more)
      const pos = ta.selectionStart;
      const before = tokenBeforeCaret(ta.value, pos);
      if (before.word.length >= 2 && before.start + before.tok.length === pos && state.settings.autoPattern !== false) {
        apItems = computeWordSuggestions(before.word, pos - before.word.length);
      }
    }
    apIndex = 0;
    apApplied = -1; // nothing applied yet
    if (!apItems.length) { ghost.classList.remove('show'); ghost.innerHTML = ''; return; }
    // measure caret position for the suggestion list
    const mirror = buildCaretMirror(ta);
    apCaret = mirror.caretPos(ta.selectionStart);
    // ONE ⇥ Tab title above the box — the rows themselves stay plain
    ghost.innerHTML = '<div class="ap-title">⇥ Tab</div>' + apItems.map((it, i) =>
      '<button type="button" class="ap-item" data-i="' + i + '">' +
      '<span class="ap-label">' + escapeHtml(it.label) + '</span>' +
      '</button>').join('');
    ghost.querySelectorAll('.ap-item').forEach(btn => {
      btn.addEventListener('mousedown', (e) => { e.preventDefault(); apIndex = +btn.dataset.i; acceptAutoPattern(); });
    });
    placeAutoPatternList();
  }

  // the list floats next to the caret.  caret x/y count from the textarea's top-left
  // corner (unscrolled), so scrolling and the textarea's own place inside its pane
  // are added here.  Runs again on scroll / resize, and while the editor is still
  // settling into place after it opens.
  function placeAutoPatternList() {
    const ta = $('#editorText');
    const ghost = $('#apGhost');
    if (!ta || !ghost || !apCaret || !apItems.length) return;
    // shown first: a display:none box has no offset parent to measure against
    ghost.style.left = '0px';
    ghost.style.top = '0px';
    ghost.classList.add('show');
    const taRect = ta.getBoundingClientRect();
    const parent = ghost.offsetParent;
    const pr = parent ? parent.getBoundingClientRect() : { left: 0, top: 0 };
    const ox = taRect.left - pr.left - (parent ? parent.clientLeft : 0);
    const oy = taRect.top - pr.top - (parent ? parent.clientTop : 0);
    const gw = ghost.offsetWidth, gh = ghost.offsetHeight;
    const line = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    const cx = apCaret.x - ta.scrollLeft, cy = apCaret.y - ta.scrollTop;
    ghost.style.left = Math.max(0, Math.min(cx + ox, ta.clientWidth - gw - 4)) + 'px';
    // under the caret line, or above it when that line is at the bottom edge
    const below = cy + line + 4;
    const top = (below + gh > ta.clientHeight && cy >= gh + 4) ? cy - gh - 4 : below;
    ghost.style.top = (top + oy) + 'px';
  }

  function apMove(delta) {
    if (!apItems.length) return;
    apIndex = (apIndex + delta + apItems.length) % apItems.length;
    const ghost = $('#apGhost');
    ghost.querySelectorAll('.ap-item').forEach((el, i) => el.classList.toggle('sel', i === apIndex));
  }

  // caret x/y measured with a hidden mirror div that mimics the textarea.
  // v1.3.10 — a keystroke lays out only the caret's own line. The place of
  // that line (the height of everything above it) is measured once and
  // reused while that text is unchanged, so a measurement costs the same on
  // a short note and on a 200 KB manual; it used to grow with the text in
  // front of the caret (about 50 ms there) and was the largest part of the
  // delay. The position is the same as laying out all the text at once.
  function buildCaretMirror(ta) {
    let mirror = ta.__caretMirror;
    let line = ta.__caretLine;
    if (!mirror) {
      mirror = document.createElement('div');
      mirror.style.cssText = 'position:absolute;visibility:hidden;white-space:pre-wrap;word-wrap:break-word;top:0;left:0;overflow:hidden;pointer-events:none;box-sizing:content-box;';
      document.body.appendChild(mirror);
      ta.__caretMirror = mirror;
      line = ta.__caretLine = { above: null, width: '', top: 0 };
    }
    const cs = getComputedStyle(ta);
    ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'paddingBottom', 'width', 'borderWidth'].forEach(p => { try { mirror.style[p] = cs[p]; } catch (e) {} });
    // The mirror reads its text the way the textarea does. The source box
    // has dir="auto", so it lays out every line by its own first letter; a
    // mirror that did not do the same would put the list on the left of a
    // Persian line although the caret is on its right.
    mirror.style.unicodeBidi = cs.unicodeBidi;
    mirror.style.direction = cs.direction;
    // same content width as the textarea, so long lines wrap at the same word
    mirror.style.width = (ta.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth)) + 'px';
    const measure = (content, next) => {
      mirror.textContent = content;
      const marker = document.createElement('span');
      marker.textContent = next || 'x';
      mirror.appendChild(marker);
      // the mirror sits at the page origin and copies the textarea's padding and
      // border, so distances are taken from the mirror itself.  The mirror never
      // scrolls, so this is the caret's place in the unscrolled text.
      const mi = mirror.getBoundingClientRect();
      const mRect = marker.getBoundingClientRect();
      return { x: mRect.left - mi.left, y: mRect.top - mi.top };
    };
    return {
      caretPos: (caretIdx) => {
        const v = ta.value;
        const lineStart = v.lastIndexOf('\n', caretIdx - 1) + 1;
        const above = v.slice(0, lineStart);
        // Top of the current line = a marker placed right behind the text
        // above (so on the next line) minus that same marker alone on a line.
        if (line.above !== above || line.width !== mirror.style.width) {
          line = ta.__caretLine = {
            above,
            width: mirror.style.width,
            top: measure(above, '').y - measure('', '').y,
          };
        }
        const inLine = measure(v.slice(lineStart, caretIdx), v.slice(caretIdx, caretIdx + 1));
        return { x: inLine.x, y: line.top + inLine.y };
      }
    };
  }

  function acceptAutoPattern() {
    const ta = $('#editorText');
    const s = apItems[apIndex];
    if (!s) return false;
    let start = s.start, end = s.end;
    // Tab cycling: if a previous Tab already inserted a row at the same
    // spot, SWAP that text for this row instead of inserting again.
    if (apAnchor && apAnchor.start === s.start && apAnchor.insert) {
      ta.value = ta.value.slice(0, apAnchor.start) + apAnchor.insert + ta.value.slice(apAnchor.start + apAnchor.insert.length);
      start = apAnchor.start;
      end = start + apAnchor.insert.length; // remove the old insert
    }
    if (s.kind === 'curl') {
      // fence the whole current line into a ```curl block
      const v = ta.value;
      const lineEnd = s.end;
      const line = v.slice(s.start, lineEnd);
      const fenced = '```curl\n' + line.trim() + '\n```';
      ta.value = v.slice(0, s.start) + fenced + v.slice(lineEnd);
      ta.selectionStart = ta.selectionEnd = s.start + fenced.length;
      apAnchor = null; // curl fence does not cycle
    } else {
      // wrap the token: replace [start,end) with the wrapper
      const v = ta.value;
      ta.value = v.slice(0, start) + s.insert + v.slice(end);
      ta.selectionStart = ta.selectionEnd = start + s.insert.length;
      apAnchor = { start, insert: s.insert };
    }
    apApplied = apIndex;
    apIndex = (apIndex + 1) % apItems.length; // next Tab swaps to next row
    refreshEditorDirty();
    updateEditorPreview();
    // keep the box open while cycling; close it when only one row existed
    if (apItems.length < 2) { dismissAutoPattern(); }
    return true;
  }

  function dismissAutoPattern() {
    apSuggestion = null;
    apItems = [];
    apApplied = -1;
    apAnchor = null;
    const ghost = $('#apGhost');
    if (ghost) { ghost.classList.remove('show'); ghost.innerHTML = ''; }
  }

  function updateEditorPreview() {
    const text = $('#editorText').value;
    // v1.3.4 — the preview follows the direction of the text being edited:
    // editing the Persian page shows the preview right-to-left, exactly
    // like the saved page renders.
    // v1.3.10 — the text decides, never the direction the page was saved
    // with. Pages saved under the old default carry an 'ltr' pin, and that
    // pin used to keep a Persian edit on the left although the page itself
    // renders it right-to-left. With Auto (the default) the preview gets
    // the same per-block direction as the saved page.
    const auto = state.settings.dir === 'auto';
    // The pane itself stays plain LTR; each block gets its own direction
    // below. (dir="auto" on the pane would make the browser work out the
    // pane's direction again after every block it receives — that doubled
    // the time of a redraw on a 200 KB page.)
    const edDir = auto ? 'ltr' : detectDirection(text);
    const prev = $('#editorPreview');
    prev.setAttribute('dir', edDir);
    prev.innerHTML = renderMarkdown(text);
    if (auto) applyAutoDirection(prev);
    // Initialize sliders in preview
    $('#editorPreview').querySelectorAll('.slider').forEach(s => initializeSlider(s));
    // Walkthroughs + flowcharts + local embeds in preview
    initializeTours($('#editorPreview'));
    initializeFlows($('#editorPreview'));
    initializeEmbeds($('#editorPreview'));
    initializeCurlRunners($('#editorPreview'));
    initializePdfViewers($('#editorPreview'));
    // v1.3 — data tables + smart dates inside the editor preview
    $('#editorPreview').querySelectorAll('.datatable').forEach(dt => {
      if (!dt.dataset.done) { initDataTable(dt, decodeURIComponent(dt.dataset.csv)); dt.dataset.done = '1'; }
    });
    // v1.3.2 — same: wrappers only, no free-text scan in the preview.
    bindSmartDates($('#editorPreview'));
    // If KaTeX was not loaded at render time, math-placeholder elements exist — load KaTeX and render them
    const preview = $('#editorPreview');
    if (preview.querySelector('.math-placeholder')) {
      ensureKatexLoaded().then(() => renderMathPlaceholders(preview));
    }
    refreshEditorDirty();
  }
  function saveEditorPage() {
    const title = $('#editorTitle').value.trim() || 'Untitled';
    const icon = $('#editorIcon').value.trim() || '📄';
    const section = $('#editorSection').value.trim() || 'Documentation';
    const content = $('#editorText').value;
    // Direction: in 'auto' mode pages stay unpinned so each block decides
    // its own direction at render; in ltr/rtl modes keep the page pin.
    const detectedDir = state.settings.dir === 'auto' ? null : detectDirection(content);
    let isNew = false;
    if (editingPageId) {
      const p = state.pages.find(x => x.id === editingPageId);
      if (p) { p.title = title; p.icon = icon; p.section = section; p.content = content; p.dir = detectedDir; }
      // v1.3.2 — in auto mode a page must not keep an old ltr/rtl pin:
      // blocks decide their own direction at render time.
      const saved = state.pages.find(x => x.id === editingPageId);
      if (saved && state.settings.dir === 'auto') saved.dir = null;
    } else {
      const id = slugify(title) + '-' + Math.random().toString(36).slice(2, 6);
      state.pages.push({ id, title, icon, section, content, tags: [], dir: detectedDir });
      editingPageId = id;
      isNew = true;
    }
    // v1.3.15 — the release and update dates typed in the editor bar
    { const savedPage = state.pages.find(x => x.id === editingPageId); if (savedPage) applyEditorDates(savedPage, isNew); }
    buildSearchIndex();
    save();
    renderSidebar();
    if (isNew) go(editingPageId);              // navigate to the newly created page
    else if (state.currentPageId === editingPageId || !state.currentPageId) {
      renderPage(editingPageId);
      // v1.3.10 — the status bar (words, reading time, direction) belongs
      // to the page as it is now, not as it was before the save
      renderStatusbar();
    }
    toast('Page saved');
    markEditorClean();
    closeEditor(true);
  }
  async function deleteEditorPage() {
    if (!editingPageId) return;
    const pageIdToDelete = editingPageId;
    closeEditor(true);
    await deletePage(pageIdToDelete);
  }

  // -------- Formatting toolbar --------
  function applyFormat(fmt) {
    const ta = $('#editorText');
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = ta.value.substring(start, end);
    const before = ta.value.substring(0, start);
    const after = ta.value.substring(end);
    let snippet = '';
    let placeholder = '';
    let cursorAtEnd = false;

    switch (fmt) {
      case 'h1': snippet = `\n# ${selected || 'Heading 1'}\n`; placeholder = 'Heading 1'; break;
      case 'h2': snippet = `\n## ${selected || 'Heading 2'}\n`; placeholder = 'Heading 2'; break;
      case 'h3': snippet = `\n### ${selected || 'Heading 3'}\n`; placeholder = 'Heading 3'; break;
      case 'bold': snippet = `**${selected || 'bold text'}**`; placeholder = 'bold text'; break;
      case 'italic': snippet = `*${selected || 'italic text'}*`; placeholder = 'italic text'; break;
      case 'strike': snippet = `~~${selected || 'strikethrough'}~~`; placeholder = 'strikethrough'; break;
      case 'code': snippet = `\`${selected || 'code'}\``; placeholder = 'code'; break;
      case 'link': snippet = `[${selected || 'link text'}](https://)`; placeholder = 'link text'; break;
      case 'image': snippet = `![${selected || 'alt text'}](https://)`; placeholder = 'alt text'; break;
      case 'codeblock': snippet = `\n\`\`\`js\n${selected || '// code here'}\n\`\`\`\n`; placeholder = '// code here'; break;
      case 'quote': snippet = `\n> ${selected || 'Quote text'}\n`; placeholder = 'Quote text'; break;
      case 'hr': snippet = `\n---\n`; cursorAtEnd = true; break;
      case 'table': snippet = `\n| Header 1 | Header 2 | Header 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n| Cell 4   | Cell 5   | Cell 6   |\n`; cursorAtEnd = true; break;
      case 'math': snippet = `$$\n${selected || 'E = mc^2'}\n$$`; placeholder = 'E = mc^2'; if (!katexLoaded) ensureKatexLoaded().then(updateEditorPreview); break;
      case 'callout-tip': snippet = `\n:::tip\n${selected || 'Helpful tip here'}\n:::\n`; placeholder = 'Helpful tip here'; break;
      case 'callout-warning': snippet = `\n:::warning\n${selected || 'Warning text here'}\n:::\n`; placeholder = 'Warning text here'; break;
      case 'badge': snippet = `[badge:success:${selected || 'Label'}]`; placeholder = 'Label'; break;
      case 'slider': snippet = `\n:::slider\n![Image 1](https://picsum.photos/800/400?random=1)\n![Image 2](https://picsum.photos/800/400?random=2)\n![Image 3](https://picsum.photos/800/400?random=3)\n:::\n`; cursorAtEnd = true; break;
      case 'mermaid': snippet = `\n\`\`\`mermaid\ngraph TD\n  A[Start] --> B{Decision}\n  B -->|Yes| C[Action 1]\n  B -->|No| D[Action 2]\n  C --> E[End]\n  D --> E\n\`\`\`\n`; cursorAtEnd = true; break;
      case 'flow': snippet = `\n:::flow\nSTART[Start]\nCHECK{Ready?}\nLOAD<Load config>\nSAVE(Save result)\nSTART > CHECK\nCHECK v LOAD | yes\nCHECK > SAVE | no\nLOAD > SAVE\n:::\n`; cursorAtEnd = true; break;
      case 'tour': snippet = `\n:::tour\n![Step 1 — click the gear icon](https://picsum.photos/800/450?random=10) 88%,12% -> 2\n![Step 2 — the settings panel](https://picsum.photos/800/450?random=11)\n:::\n`; cursorAtEnd = true; break;
      case 'embed': snippet = `\n:::embed\nhttps://www.youtube.com/embed/aqz-KE-bpKQ\n:::\n`; cursorAtEnd = true; break;
    }

    ta.value = before + snippet + after;
    // Position cursor
    if (selected) {
      // If there was a selection, place cursor after the inserted snippet
      ta.selectionStart = ta.selectionEnd = start + snippet.length;
    } else if (cursorAtEnd) {
      ta.selectionStart = ta.selectionEnd = start + snippet.length;
    } else if (placeholder) {
      // Select the placeholder text so user can type to replace it
      const phIdx = snippet.indexOf(placeholder);
      if (phIdx >= 0) {
        ta.selectionStart = start + phIdx;
        ta.selectionEnd = start + phIdx + placeholder.length;
      }
    }
    ta.focus();
    updateEditorPreview();
  }

  // -------- Page link dropdown --------
  function togglePageLinkDropdown() {
    const dropdown = $('#pageLinkDropdown');
    const btn = $('#tbPageLink');
    if (dropdown.classList.contains('open')) {
      dropdown.classList.remove('open');
      return;
    }
    // Build list of pages (excluding the one being edited)
    const pages = state.pages.filter(p => p.id !== editingPageId);
    if (!pages.length) {
      dropdown.innerHTML = '<div class="page-link-item" style="color: var(--text-muted);">No other pages yet</div>';
    } else {
      dropdown.innerHTML = pages.map(p =>
        `<div class="page-link-item" data-page-id="${p.id}" data-page-title="${escapeHtml(p.title)}">
          <span class="pl-icon">${p.icon || '📄'}</span>
          <span>${escapeHtml(p.title)}</span>
          <span class="pl-section">${escapeHtml(p.section || '')}</span>
        </div>`
      ).join('');
      dropdown.querySelectorAll('.page-link-item').forEach(item => {
        item.addEventListener('click', () => {
          const title = item.dataset.pageTitle;
          const id = item.dataset.pageId;
          insertPageLink(title, id);
          dropdown.classList.remove('open');
        });
      });
    }
    placeEditorMenu(dropdown, btn);
    dropdown.classList.add('open');
  }

  function insertPageLink(title, pageId) {
    const ta = $('#editorText');
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = ta.value.substring(start, end);
    const linkText = selected || title;
    const snippet = `[${linkText}](page://${pageId})`;
    ta.value = ta.value.substring(0, start) + snippet + ta.value.substring(end);
    ta.selectionStart = ta.selectionEnd = start + snippet.length;
    ta.focus();
    updateEditorPreview();
  }

  // -------- Drag-and-drop file upload --------
  // Dropped files are stored in fileStore (in memory + IndexedDB).
  // The editor source gets a SHORT reference like ![name](file://abc123) — no base64 clutter.
  // At render time, resolveFileRefs() swaps file:// back to the data URL.
  // ================================================================
  // v1.3.1 — EMOJI PICKER for the three icon fields
  // v1.3.12 — complete catalog. The old hand-picked palette of ~137 emoji
  // missed thousands (a handful of animals, no food, no flags, no skin
  // tones…). The picker now uses the generated EMOJI_GROUPS (src/data/
  // emoji-catalog.js): EVERY fully-qualified emoji of Unicode 15.1 — the
  // same keyboard set an iPhone shows — with category tabs and keyword
  // search from CLDR. The glyphs themselves come from the platform font,
  // so on Apple devices they render as the iOS designs.
  // EMOJI_GROUPS is defined in its own <script> block before the engine.

  // flat lookups built once at load: emoji → keywords, and a lowercase
  // search row per emoji (the emoji itself + its keywords)
  const EMOJI_KW = {};
  EMOJI_GROUPS.forEach(g => g.emoji.forEach(([em, kw]) => { EMOJI_KW[em] = kw; }));
  const EMOJI_ALL = Object.keys(EMOJI_KW);
  const EMOJI_SEARCH = EMOJI_ALL.map(em => (em + ' ' + (EMOJI_KW[em] || '')).toLowerCase());

  let emojiPickerEl = null;
  function closeEmojiPicker() {
    if (emojiPickerEl) { emojiPickerEl.remove(); emojiPickerEl = null; }
    document.removeEventListener('mousedown', emojiOutside, true);
  }
  function emojiOutside(e) {
    if (emojiPickerEl && !e.target.closest('.emoji-picker') && !e.target.closest('.emoji-anchor')) closeEmojiPicker();
  }
  function emojiOptHtml(em) {
    const kw = EMOJI_KW[em] || em;
    return '<button type="button" class="emoji-opt" data-emoji="' + em + '" role="option" aria-label="' + kw + '" title="' + kw + '">' + em + '</button>';
  }
  function openEmojiPicker(input) {
    closeEmojiPicker();
    emojiPickerEl = document.createElement('div');
    emojiPickerEl.className = 'emoji-picker';
    emojiPickerEl.innerHTML =
      '<input type="search" class="emoji-search" placeholder="Search emoji — try grinning, rocket, flag…" aria-label="Search emoji">' +
      '<div class="emoji-tabs" role="tablist" aria-label="Emoji categories"></div>' +
      '<div class="emoji-scroll" role="listbox" aria-label="Emoji"></div>';
    document.body.appendChild(emojiPickerEl);
    const r = input.getBoundingClientRect();
    emojiPickerEl.style.left = Math.max(8, Math.min(r.left, window.scrollX + window.innerWidth - 296)) + 'px';
    emojiPickerEl.style.top = Math.min(r.bottom + window.scrollY + 4, window.scrollY + window.innerHeight - 360) + 'px';

    const tabsEl = emojiPickerEl.querySelector('.emoji-tabs');
    const scrollEl = emojiPickerEl.querySelector('.emoji-scroll');
    const search = emojiPickerEl.querySelector('.emoji-search');
    let activeGroup = null;    // null = all groups

    function sectionHtml(g) {
      return '<div class="emoji-section"><div class="emoji-section-title">' + g.icon + ' ' + g.label + '</div><div class="emoji-grid">'
        + g.emoji.map(([em]) => emojiOptHtml(em)).join('')
        + '</div></div>';
    }
    function bindClicks() {
      scrollEl.querySelectorAll('.emoji-opt').forEach(btn => {
        btn.addEventListener('click', () => {
          input.value = btn.dataset.emoji;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
          closeEmojiPicker();
        });
      });
    }
    function renderTabs() {
      tabsEl.innerHTML =
        '<button type="button" class="emoji-tab' + (activeGroup === null ? ' active' : '') + '" data-g="" title="All categories">ALL</button>'
        + EMOJI_GROUPS.map(g =>
          '<button type="button" class="emoji-tab' + (activeGroup === g.label ? ' active' : '') + '" data-g="' + g.label + '" title="' + g.label + '">' + g.icon + '</button>'
        ).join('');
      tabsEl.querySelectorAll('.emoji-tab').forEach(tab => {
        tab.addEventListener('click', () => {
          activeGroup = tab.dataset.g || null;
          search.value = '';
          renderTabs();
          renderBody();
        });
      });
    }
    function renderBody() {
      const q = search.value.trim().toLowerCase();
      if (!q) {
        // browse: every category as its own labelled section
        const groups = activeGroup ? EMOJI_GROUPS.filter(g => g.label === activeGroup) : EMOJI_GROUPS;
        scrollEl.innerHTML = groups.map(sectionHtml).join('') || '<div class="emoji-empty">No emoji in this category.</div>';
      } else {
        // search: every emoji whose text (emoji + CLDR keywords) contains ALL
        // query words. Hits are capped so the picker stays instant; results
        // are grouped under their category names.
        const words = q.split(/\s+/);
        const hits = [];
        for (let i = 0; i < EMOJI_SEARCH.length; i++) {
          if (words.every(w => EMOJI_SEARCH[i].includes(w))) {
            hits.push(EMOJI_ALL[i]);
            if (hits.length >= 400) break;
          }
        }
        let html = '';
        EMOJI_GROUPS.forEach(g => {
          const inGroup = new Set(g.emoji.map(([em]) => em));
          const ems = hits.filter(em => inGroup.has(em));
          if (ems.length) {
            html += '<div class="emoji-section"><div class="emoji-section-title">' + g.icon + ' ' + g.label + '</div><div class="emoji-grid">'
              + ems.map(emojiOptHtml).join('') + '</div></div>';
          }
        });
        scrollEl.innerHTML = html || '<div class="emoji-empty">No match — type a word like “rocket” or clear the search.</div>';
      }
      bindClicks();
    }
    search.addEventListener('input', renderBody);
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeEmojiPicker(); input.focus(); }
      if (e.key === 'Enter') { e.preventDefault(); const first = scrollEl.querySelector('.emoji-opt'); if (first) first.click(); }
    });
    renderTabs();
    renderBody();
    setTimeout(() => { search.focus(); document.addEventListener('mousedown', emojiOutside, true); }, 0);
  }

  function attachEmojiPicker(input) {
    if (!input) return;
    input.classList.add('emoji-anchor');
    input.autocomplete = 'off';
    // a small button to the right of the field
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'emoji-btn';
    btn.title = 'Pick an emoji';
    btn.setAttribute('aria-label', 'Pick an emoji');
    btn.textContent = '🙂';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (emojiPickerEl) closeEmojiPicker(); else openEmojiPicker(input);
    });
    // wrap field + button in a flex row without breaking existing layout
    if (input.parentNode && getComputedStyle(input.parentNode).display !== 'flex') {
      const wrap = document.createElement('span');
      wrap.className = 'emoji-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      wrap.appendChild(btn);
    } else {
      input.insertAdjacentElement('afterend', btn);
    }
  }

  function insertAtCursor(ta, text) {
    const start = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
    const caret = start + text.length;
    ta.selectionStart = ta.selectionEnd = caret;
    ta.focus();
  }

  async function handleFileDrop(files) {
    const ta = $('#editorText');
    const fileArr = Array.from(files);
    // Show progress overlay
    showFileProgress(fileArr.length);
    for (let i = 0; i < fileArr.length; i++) {
      const file = fileArr[i];
      updateFileProgress(i, fileArr.length, file.name, 0);
      try {
        const snippet = await fileToMarkdownSnippet(file, (pct) => updateFileProgress(i, fileArr.length, file.name, pct));
        if (snippet) {
          const start = ta.selectionStart;
          const end = ta.selectionEnd;
          ta.value = ta.value.substring(0, start) + '\n' + snippet + '\n' + ta.value.substring(end);
          ta.selectionStart = ta.selectionEnd = start + snippet.length + 2;
        }
      } catch (e) {
        toast('Failed to process ' + file.name + ': ' + e.message, '⚠');
      }
      updateFileProgress(i + 1, fileArr.length, file.name, 100);
    }
    hideFileProgress();
    ta.focus();
    updateEditorPreview();
    save(); // persist docs (files persist to IndexedDB via saveFileToStore)
    updateStorageStats();
  }

  // Downscale big raster images (screenshots, photos) so uploads stay small.
  // Returns a smaller JPEG data URL, or null if compression isn't wanted/won't help.
  async function compressImage(file) {
    if (state.settings.compressImages === false) return null;
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return null;      // gif/svg keep animation/vectors
    if (file.size < 300 * 1024) return null;                              // already small
    const MAX_W = 1600;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, MAX_W / bmp.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);                    // flatten transparency for JPEG
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      if (bmp.close) bmp.close();
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      return dataUrl.length < file.size ? dataUrl : null;                 // keep original if no gain
    } catch (e) { return null; }
  }

  async function fileToMarkdownSnippet(file, onProgress) {
    const name = file.name;
    const ext = name.split('.').pop().toLowerCase();
    const baseName = name.replace(/\.[^.]+$/, '');
    const sizeKB = Math.round(file.size / 1024);

    // Warn for very large files — they now go to IndexedDB (large quota),
    // but exports and page loads will still feel their weight.
    if (file.size > 8 * 1024 * 1024) {
      toast('⚠ ' + name + ' is ' + Math.round(sizeKB / 1024) + 'MB — consider trimming large media', '⚠');
    }

    // Binary media files (image/audio/video/pdf) — store in fileStore, return short reference
    const imageExts = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico'];
    const audioExts = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'];
    const videoExts = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'ogv'];

    if (imageExts.includes(ext) || audioExts.includes(ext) || videoExts.includes(ext) || ext === 'pdf') {
      let dataUrl = await fileToDataUrl(file, onProgress);
      // Try to shrink big images first (fixes the "too large uploads" problem at the source)
      const compressed = await compressImage(file);
      if (compressed && imageExts.includes(ext)) {
        const saved = Math.round((1 - compressed.length / dataUrl.length) * 100);
        if (saved > 10) {
          dataUrl = compressed;
          toast('Compressed ' + name + ' by ' + saved + '%', '🗜');
        }
      }
      const id = saveFileToStore(name, ext, dataUrl);
      const fileRef = 'file://' + id;
      if (imageExts.includes(ext)) {
        return `![${baseName}](${fileRef})`;
      } else if (audioExts.includes(ext)) {
        return `<audio controls src="${fileRef}"></audio>`;
      } else if (videoExts.includes(ext)) {
        return `<video controls src="${fileRef}"></video>`;
      } else if (ext === 'pdf') {
        // v1.3.6 — a :::pdf block renders a real viewer (see
        // preprocessMarkdown); the old <embed> HTML never survived
        // sanitizing with a usable src.
        return `:::pdf\nfile://${id}\n:::`;
      }
    }

    // CSV — render as a markdown table (text-based, no need for fileStore)
    if (ext === 'csv' || ext === 'tsv') {
      const text = await file.text();
      const delimiter = ext === 'tsv' ? '\t' : ',';
      const rows = text.trim().split('\n').map(r => r.split(delimiter));
      if (rows.length < 2) return '```csv\n' + text + '\n```';
      const header = rows[0];
      const separator = header.map(() => '---');
      let table = '| ' + header.join(' | ') + ' |\n';
      table += '| ' + separator.join(' | ') + ' |\n';
      rows.slice(1).forEach(row => {
        while (row.length < header.length) row.push('');
        table += '| ' + row.join(' | ') + ' |\n';
      });
      return table;
    }

    // LaTeX (.tex) — embed as display math, lazy-load KaTeX
    if (ext === 'tex' || ext === 'latex') {
      const text = await file.text();
      if (!katexLoaded) ensureKatexLoaded().then(updateEditorPreview);
      return `$$\n${text.trim()}\n$$`;
    }

    // Markdown / text — insert as content
    if (['md', 'markdown', 'txt'].includes(ext)) {
      const text = await file.text();
      return text;
    }

    // JSON — insert as code block
    if (ext === 'json') {
      const text = await file.text();
      return '```json\n' + text + '\n```';
    }

    // HTML — embed as a LIVE page, not as code. The file goes to the store
    // and the page gets a :::embed file://ID block that renders it in a
    // sandboxed iframe (with Open / Save actions). Exports carry it along.
    if (ext === 'html' || ext === 'htm') {
      const dataUrl = await fileToDataUrl(file, onProgress);
      const id = saveFileToStore(name, 'html', dataUrl);
      toast('Embedded ' + name + ' as a live page', '🌐');
      return `:::embed\nfile://${id}\n:::`;
    }

    // Code files — insert as code block with language hint
    const codeExts = { 'js': 'javascript', 'ts': 'typescript', 'py': 'python', 'rb': 'ruby', 'go': 'go', 'rs': 'rust', 'java': 'java', 'c': 'c', 'cpp': 'cpp', 'cs': 'csharp', 'php': 'php', 'sh': 'bash', 'yml': 'yaml', 'yaml': 'yaml', 'xml': 'xml', 'html': 'html', 'css': 'css', 'sql': 'sql' };
    if (codeExts[ext]) {
      const text = await file.text();
      return '```' + codeExts[ext] + '\n' + text + '\n```';
    }

    // Unknown — insert as plain text
    const text = await file.text();
    return '```\n' + text + '\n```';
  }

  // Read a file as a data URL with progress reporting
  function fileToDataUrl(file, onProgress) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      reader.onload = () => {
        if (onProgress) onProgress(100);
        resolve(reader.result);
      };
      reader.onerror = () => reject(new Error('File read failed'));
      reader.readAsDataURL(file);
    });
  }

  // -------- File progress overlay --------
  function showFileProgress(fileCount) {
    let overlay = document.getElementById('fileProgressOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'fileProgressOverlay';
      overlay.className = 'file-progress-overlay';
      overlay.innerHTML = `
        <div class="file-progress-card">
          <div class="file-progress-icon">📎</div>
          <div class="file-progress-text" id="fileProgressText">Processing files…</div>
          <div class="file-progress-bar-bg"><div class="file-progress-bar" id="fileProgressBar"></div></div>
          <div class="file-progress-meta" id="fileProgressMeta"></div>
        </div>
      `;
      document.body.appendChild(overlay);
    }
    overlay.classList.add('open');
    overlay.querySelector('#fileProgressBar').style.width = '0%';
    overlay.querySelector('#fileProgressText').textContent = fileCount === 1 ? 'Processing file…' : `Processing ${fileCount} files…`;
    overlay.querySelector('#fileProgressMeta').textContent = '';
  }

  function updateFileProgress(current, total, fileName, pct) {
    const overlay = document.getElementById('fileProgressOverlay');
    if (!overlay) return;
    const overallPct = total === 1 ? pct : Math.round(((current + pct / 100) / total) * 100);
    overlay.querySelector('#fileProgressBar').style.width = overallPct + '%';
    overlay.querySelector('#fileProgressText').textContent = total === 1 ? 'Processing ' + fileName : `File ${current + 1} of ${total}: ${fileName}`;
    overlay.querySelector('#fileProgressMeta').textContent = overallPct + '%';
  }

  function hideFileProgress() {
    const overlay = document.getElementById('fileProgressOverlay');
    if (overlay) {
      overlay.querySelector('#fileProgressBar').style.width = '100%';
      setTimeout(() => overlay.classList.remove('open'), 400);
    }
  }

  // -------- Grid view (organized by sections, with delete + edit on each card) --------
  function openGrid() {
    const container = $('#gridContainer');
    const view = $('#gridView');
    // Group pages by section, preserving order
    const sections = {};
    const sectionOrder = [];
    state.pages.forEach(p => {
      const s = p.section || 'Documentation';
      if (!sections[s]) { sections[s] = []; sectionOrder.push(s); }
      sections[s].push(p);
    });

    const totalPages = state.pages.length;
    const totalWords = state.pages.reduce((sum, p) => sum + wordCount(p.content || ''), 0);
    const totalReading = state.pages.reduce((sum, p) => sum + readingTime(p.content || ''), 0);

    let html = '<div class="grid-header">' +
      '<div class="grid-header-title">⊞ All Pages</div>' +
      '<div class="grid-header-stats">' + totalPages + ' pages · ' + sectionOrder.length + ' sections · ' +
      totalWords.toLocaleString() + ' words · ' + totalReading + ' min read</div>' +
      '<button type="button" class="btn btn-primary" id="gridNewPageBtn">+ New page</button>' +
      '</div>';

    if (!state.pages.length) html += '<div class="grid-empty">No pages yet.</div>';
    sectionOrder.forEach(section => {
      const pages = sections[section];
      html += '<div class="grid-section">' +
        '<div class="grid-section-title">' + escapeHtml(section) +
        '<span class="grid-section-count">' + pages.length + '</span></div>' +
        '<div class="grid-section-cards">';
      pages.forEach(p => {
        const num = String(state.pages.indexOf(p) + 1).padStart(2, '0');
        const desc = (p.content || '').replace(/[#*`>\-\[\]]/g, '').split('\n').find(l => l.trim()) || 'No preview';
        html += '<div class="grid-card" role="link" tabindex="0" data-page="' + p.id + '" aria-label="Open ' + escapeHtml(p.title) + '">' +
          '<div class="grid-card-actions">' +
            '<button type="button" class="grid-card-btn" data-action="edit" data-page="' + p.id + '" title="Edit page" aria-label="Edit ' + escapeHtml(p.title) + '">✎</button>' +
            '<button type="button" class="grid-card-btn grid-card-delete" data-action="delete" data-page="' + p.id + '" title="Delete page" aria-label="Delete ' + escapeHtml(p.title) + '">✕</button>' +
          '</div>' +
          '<div class="grid-card-num">' + (p.icon || '📄') + ' · ' + num + '</div>' +
          '<div class="grid-card-title">' + escapeHtml(p.title) + '</div>' +
          '<div class="grid-card-desc">' + escapeHtml(desc.slice(0, 120)) + (desc.length > 120 ? '…' : '') + '</div>' +
        '</div>';
      });
      html += '</div></div>';
    });

    container.innerHTML = html;

    // Card: click, Enter or Space opens the page. The buttons handle themselves.
    const openCard = (card) => { closeGrid(); go(card.dataset.page); };
    $$('.grid-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.grid-card-btn')) return;
        openCard(card);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(card); }
      });
    });
    $$('.grid-card-btn[data-action="edit"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeGrid();
        openEditor(btn.dataset.page);
      });
    });
    $$('.grid-card-btn[data-action="delete"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        deletePage(btn.dataset.page).then((deleted) => {
          if (deleted && view.classList.contains('open')) openGrid(); // refresh the remaining cards
        });
      });
    });
    const newBtn = $('#gridNewPageBtn');
    if (newBtn) newBtn.addEventListener('click', () => {
      closeGrid();
      openEditor();
    });

    // v1.3.13 — reorder cards by drag-and-drop, the same move as the
    // sidebar (drop on a card's top/bottom half puts the page there)
    $$('.grid-card').forEach(card => {
      card.setAttribute('draggable', 'true');
      card.addEventListener('dragstart', (e) => {
        dragPageId = card.dataset.page;
        card.classList.add('dragging');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        try { if (e.dataTransfer) e.dataTransfer.setData('text/plain', card.dataset.page); } catch (err) {}
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        $$('.grid-card').forEach(c => c.classList.remove('drop-above', 'drop-below'));
      });
      card.addEventListener('dragover', (e) => {
        if (!dragPageId || dragPageId === card.dataset.page) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const below = e.clientY > card.getBoundingClientRect().top + card.offsetHeight / 2;
        $$('.grid-card').forEach(c => c.classList.remove('drop-above', 'drop-below'));
        card.classList.add(below ? 'drop-below' : 'drop-above');
        card._dropBelow = below;
      });
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragPageId && dragPageId !== card.dataset.page) {
          movePage(dragPageId, card.dataset.page, !!card._dropBelow);
          openGrid(); // re-render with the new order
        }
        dragPageId = null;
      });
    });

    if (!view.classList.contains('open')) view._trigger = document.activeElement;
    view.classList.add('open');
    // Keyboard users start on the first card
    const firstCard = view.querySelector('.grid-card');
    setTimeout(() => { if (firstCard && view.classList.contains('open')) firstCard.focus({ preventScroll: true }); }, 60);
  }
  function closeGrid() {
    const view = $('#gridView');
    if (!view.classList.contains('open')) return;
    view.classList.remove('open');
    restoreFocus(view);
  }

  // -------- Storage stats (shown in Settings → Data management) --------
  function fmtBytes(n) {
    if (n > 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    if (n > 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }

  // v1.3.11 — the real byte size of a stored file. The data: URL is base64,
  // so the payload is 3/4 of the characters after the comma; the overhead of
  // the prefix (a few dozen bytes) does not change what any row shows.
  function dataUrlBytes(dataUrl) {
    const s = String(dataUrl || '');
    const comma = s.indexOf(',');
    const payload = comma >= 0 ? s.slice(comma + 1) : s;
    const padding = (payload.match(/=+$/) || [''])[0].length;
    return Math.floor(payload.length * 3 / 4) - padding;
  }

  // v1.3.11 — gzip a stored file's bytes with the browser's own compressor
  // (CompressionStream) and report the compressed size. Returns null when the
  // browser has no CompressionStream (old webviews): the row then shows the
  // raw size only, never a wrong number.
  async function gzipSize(dataUrl) {
    if (typeof CompressionStream !== 'function') return null;
    try {
      const bytes = decodeDataUrlBytes(dataUrl);
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      const buf = await new Response(stream).arrayBuffer();
      return buf.byteLength;
    } catch (e) { return null; }
  }

  // v1.3.11 — every page that references a given file id (file://ID appears
  // in its content). Used by the files manager and the delete confirm.
  function pagesUsingFile(id) {
    const needle = 'file://' + id;
    return state.pages.filter(p => (p.content || '').includes(needle));
  }

  // v1.3.11 — the rows of the files manager, one per uploaded file.
  // raw = exact bytes, zip = gzip size (null when unavailable), used = pages
  // referencing it. Sorted: unused first, then by raw size descending.
  async function buildFileRows() {
    const ids = Object.keys(fileStore);
    const rows = await Promise.all(ids.map(async (id) => {
      const rec = fileStore[id] || {};
      const raw = dataUrlBytes(rec.dataUrl);
      const zip = await gzipSize(rec.dataUrl);
      const pages = pagesUsingFile(id);
      return { id, name: rec.name || id, type: rec.type || '', raw, zip, pages };
    }));
    rows.sort((a, b) => (a.pages.length - b.pages.length) || (b.raw - a.raw) || a.name.localeCompare(b.name));
    return rows;
  }

  // v1.3.11 — the numbers line of the files manager: totals for files and
  // pages, raw and zipped, plus the share of the files among everything the
  // browser holds for this origin (best-effort; quota APIs are Chrome-only).
  async function buildStorageOverview(filesRows) {
    const rawTotal = filesRows.reduce((s, r) => s + r.raw, 0);
    const zipTotal = filesRows.reduce((s, r) => s + (r.zip == null ? r.raw : r.zip), 0);
    const docsSize = new Blob([localStorage.getItem(STORAGE_KEY) || '']).size;
    const settingsSize = new Blob([localStorage.getItem(SETTINGS_KEY) || '']).size;
    loadVersions();
    const versionsSize = new Blob([localStorage.getItem(VERSIONS_KEY) || '']).size;
    let quota = null;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.usage != null) quota = { usage: est.usage, quota: est.quota || null };
      }
    } catch (e) { /* private mode / unsupported: the line stays without it */ }
    return { rawTotal, zipTotal, docsSize, settingsSize, versionsSize, count: filesRows.length, quota };
  }

  function updateStorageStats() {
    const el = $('#storageStats');
    if (!el) return;
    try {
      const docsSize = new Blob([localStorage.getItem(STORAGE_KEY) || '']).size;
      const files = Object.values(fileStore);
      const fileSize = files.reduce((s, f) => s + dataUrlBytes(f && f.dataUrl), 0);
      loadVersions();
      el.textContent = `Docs: ${fmtBytes(docsSize)} in localStorage · Media: ${files.length} files (${fmtBytes(fileSize)}) in IndexedDB · Snapshots: ${versions.length}/${MAX_VERSIONS}`;
    } catch (e) { /* non-fatal */ }
  }

  // -------- Files manager (v1.3.11) --------
  // One list of every uploaded file: name, kind, exact raw size, gzip size,
  // the pages that reference it, and delete / clean-unused actions. The
  // storage line above the list shows both raw and zipped totals, plus the
  // browser's own quota usage when it reports one.
  let filesRows = [];            // last built rows (kept for re-render on delete)
  let filesQuery = '';
  let filesSort = 'unused';      // 'unused' | 'size' | 'name'

  // v1.3.11 — the store records the file's EXTENSION as `type` ('png'), while
  // files imported through JSON/embedded stores carry a MIME type
  // ('image/png'). Both forms are recognised everywhere here.
  const FILE_KINDS = {
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico'],
    audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'],
    video: ['mp4', 'webm', 'mov', 'avi', 'mkv', 'ogv'],
  };
  function fileKindOf(rec, name) {
    const t = String(rec && rec.type || '');
    const ext = String(name || rec && rec.name || '').split('.').pop().toLowerCase();
    if (/^image\//.test(t) || FILE_KINDS.image.includes(ext)) return 'image';
    if (/^audio\//.test(t) || FILE_KINDS.audio.includes(ext)) return 'audio';
    if (/^video\//.test(t) || FILE_KINDS.video.includes(ext)) return 'video';
    if (ext === 'pdf' || t === 'application/pdf') return 'pdf';
    if (ext === 'html' || ext === 'htm' || t === 'text/html') return 'html';
    return 'other';
  }
  function fileKindIcon(rec, name) {
    const kind = fileKindOf(rec, name);
    return { image: '🖼', audio: '🎵', video: '🎬', pdf: '📄', html: '🌐' }[kind] || '📦';
  }

  function fileThumbHtml(id, rec) {
    // images get a small live thumbnail from the stored data URL itself
    if (fileKindOf(rec, rec && rec.name) === 'image' && rec.dataUrl && rec.dataUrl.length < 3 * 1024 * 1024) {
      return `<img class="fm-thumb" src="${rec.dataUrl}" alt="" loading="lazy">`;
    }
    return `<span class="fm-thumb fm-thumb-icon" aria-hidden="true">${fileKindIcon(rec, rec.name)}</span>`;
  }

  async function openFilesManager() {
    openModal('filesModal');
    $('#fmSearch').value = '';
    filesQuery = '';
    await renderFilesManager();
    setTimeout(() => { if ($('#filesModal').classList.contains('open')) $('#fmSearch').focus({ preventScroll: true }); }, 70);
  }

  async function renderFilesManager() {
    const listEl = $('#fmList');
    const overviewEl = $('#fmOverview');
    if (!listEl || !overviewEl) return;
    listEl.innerHTML = '<div class="fm-loading">Reading the file store…</div>';
    filesRows = await buildFileRows();
    const ov = await buildStorageOverview(filesRows);

    // storage line: raw and zipped file totals + localStorage parts + quota
    let ovHtml = `<span><b>${fmtBytes(ov.rawTotal)}</b> of media in ${ov.count} file${ov.count === 1 ? '' : 's'} (raw)</span>`
      + `<span><b>${fmtBytes(ov.zipTotal)}</b> gzipped</span>`
      + `<span>Pages &amp; settings: <b>${fmtBytes(ov.docsSize + ov.settingsSize)}</b> in localStorage</span>`
      + `<span>Snapshots: <b>${fmtBytes(ov.versionsSize)}</b></span>`;
    if (ov.quota) {
      const pct = ov.quota.quota ? (ov.quota.usage / ov.quota.quota * 100).toFixed(1) : null;
      ovHtml += `<span>Browser storage: <b>${fmtBytes(ov.quota.usage)}</b>${pct ? ' of ' + fmtBytes(ov.quota.quota) + ' (' + pct + '%)' : ''}</span>`;
    }
    overviewEl.innerHTML = ovHtml;

    // filter
    const q = filesQuery.toLowerCase().trim();
    let rows = filesRows.filter(r => !q || r.name.toLowerCase().includes(q) || (r.pages.some(pg => (pg.title || '').toLowerCase().includes(q))));

    // sort
    if (filesSort === 'size') rows.sort((a, b) => b.raw - a.raw);
    else if (filesSort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    else rows.sort((a, b) => (a.pages.length - b.pages.length) || (b.raw - a.raw)); // unused first

    const unused = filesRows.filter(r => !r.pages.length).length;
    $('#fmCount').textContent = `${filesRows.length} file${filesRows.length === 1 ? '' : 's'} · ${fmtBytes(filesRows.reduce((s, r) => s + r.raw, 0))}${unused ? ` · ${unused} unused` : ''}`;
    const cleanBtn = $('#fmCleanBtn');
    if (cleanBtn) cleanBtn.disabled = !unused;
    $('#fmSortSel').value = filesSort;

    if (!filesRows.length) {
      listEl.innerHTML = '<div class="fm-empty">No uploaded files yet. Drop images, audio, video, PDFs or .html files into the page editor (E) — they land here.</div>';
      return;
    }
    if (!rows.length) {
      listEl.innerHTML = `<div class="fm-empty">No file matches “${escapeHtml(filesQuery)}”.</div>`;
      return;
    }

    listEl.innerHTML = rows.map(r => {
      const pct = ov.rawTotal ? Math.round(r.raw / ov.rawTotal * 100) : 0;
      const used = r.pages.length
        ? `used by ${r.pages.length === 1 ? '1 page' : r.pages.length + ' pages'}: ${r.pages.slice(0, 3).map(pg => escapeHtml(pg.title || pg.id)).join(', ')}${r.pages.length > 3 ? '…' : ''}`
        : '<b>not used by any page</b>';
      const zipTxt = r.zip == null ? '' : ` · ${fmtBytes(r.zip)} zipped`;
      return `<div class="fm-row${r.pages.length ? '' : ' unused'}" data-id="${escapeHtml(r.id)}">
        ${fileThumbHtml(r.id, fileStore[r.id])}
        <div class="fm-main">
          <div class="fm-name" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div>
          <div class="fm-meta">${fmtBytes(r.raw)}${zipTxt} · ${pct}% of media · ${used}</div>
          <div class="fm-bar" aria-hidden="true"><span style="width:${Math.min(100, pct)}%"></span></div>
        </div>
        <div class="fm-actions">
          ${r.pages.length ? r.pages.map(pg => `<a class="fm-page-link" href="#${pg.id}" title="Open ${escapeHtml(pg.title || pg.id)}">${escapeHtml(pg.icon || '📄')}</a>`).join('') : ''}
          <button type="button" class="btn btn-danger fm-del" data-id="${escapeHtml(r.id)}" title="Delete this file">Delete</button>
        </div>
      </div>`;
    }).join('');

    listEl.querySelectorAll('.fm-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const rec = fileStore[id] || {};
        const pages = pagesUsingFile(id);
        if (pages.length) {
          // a used file: deleting it breaks the pages that show it — say so
          const ok = await uiConfirm({
            title: 'Delete this file?',
            message: `“${rec.name || id}” is used by ${pages.length} page${pages.length === 1 ? '' : 's'} (${pages.slice(0, 3).map(pg => pg.title || pg.id).join(', ')}${pages.length > 3 ? '…' : ''}). Those pages will show a broken image or embed after it is deleted.`,
            okLabel: 'Delete anyway', danger: true,
          });
          if (!ok) return;
        }
        delete fileStore[id];
        await FileDB.del(id);
        save();
        if (state.currentPageId) { renderPage(state.currentPageId); renderStatusbar(); }
        updateStorageStats();
        renderFilesManager();
        toast(`Deleted ${rec.name || id}`, '🗑');
      });
    });
    listEl.querySelectorAll('.fm-page-link').forEach(a => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        closeModal('filesModal');
        go(a.getAttribute('href').slice(1));
      });
    });
  }

  async function cleanUnusedFiles() {
    const unused = filesRows.filter(r => !r.pages.length);
    if (!unused.length) { toast('No unused files', '✓'); return; }
    const bytes = unused.reduce((s, r) => s + r.raw, 0);
    const ok = await uiConfirm({
      title: 'Delete unused files?',
      message: `${unused.length} file${unused.length === 1 ? '' : 's'} (${fmtBytes(bytes)}) are not used by any page. Deleting them cannot be undone (export a JSON backup first to keep them).`,
      okLabel: 'Delete ' + unused.length, danger: true,
    });
    if (!ok) return;
    for (const r of unused) {
      delete fileStore[r.id];
      await FileDB.del(r.id);
    }
    save();
    if (state.currentPageId) { renderPage(state.currentPageId); renderStatusbar(); }
    updateStorageStats();
    renderFilesManager();
    toast(`Deleted ${unused.length} unused file${unused.length === 1 ? '' : 's'} (${fmtBytes(bytes)} freed)`, '🗑');
  }

  // -------- Online / offline indicator --------
  function updateNetStatus() {
    const el = $('#statusNet');
    if (!el) return;
    const online = navigator.onLine;
    // The libraries and fonts travel inside this file, so "offline" only
    // means no network — nothing is missing or cached from an earlier visit.
    el.textContent = online ? 'Online' : 'Offline';
    el.classList.toggle('net-offline', !online);
    el.classList.toggle('net-online', online);
  }

  // -------- Publish & sync (GitHub) --------
  // Lives in src/05a-publish.js, concatenated right after this file.

  // -------- AI assist (optional, bring-your-own-endpoint) --------
  // Works with any OpenAI-compatible chat completions API (OpenAI, OpenRouter,
  // Ollama, LM Studio…). The endpoint + key stay in this browser's localStorage.
  const AI_ACTIONS = [
    { id: 'improve', icon: '✨', label: 'Improve writing', prompt: 'Improve the clarity, flow, and professionalism of the following markdown. Keep the same meaning and all markdown syntax intact. Return ONLY the improved markdown, no commentary.' },
    { id: 'grammar', icon: '✎', label: 'Fix grammar & typos', prompt: 'Fix grammar, spelling, and punctuation in the following markdown. Do not change its meaning or structure. Return ONLY the corrected markdown.' },
    { id: 'summarize', icon: '≡', label: 'Summarize', prompt: 'Condense the following markdown to its essential points. Keep headings structure and markdown syntax. Return ONLY the summary.' },
    { id: 'expand', icon: '＋', label: 'Expand with detail', prompt: 'Expand the following markdown with more detail, context, and examples. Keep the original language (English or Persian) and markdown syntax. Return ONLY the expanded markdown.' },
    { id: 'to-fa', icon: '🇮🇷', label: 'Translate → Persian', prompt: 'Translate the following markdown to Persian (Farsi). Keep markdown syntax, code blocks, URLs, and technical terms intact. Write natural, fluent Persian. Return ONLY the translation.' },
    { id: 'to-en', icon: '🇬🇧', label: 'Translate → English', prompt: 'Translate the following markdown to English. Keep markdown syntax, code blocks, URLs, and technical terms intact. Return ONLY the translation.' },
  ];

  function toggleAiMenu() {
    const menu = $('#aiMenu');
    if (!menu) return;
    if (menu.classList.contains('open')) { menu.classList.remove('open'); return; }
    const cfg = state.settings.ai || {};
    menu.innerHTML = AI_ACTIONS.map(a =>
      `<div class="page-link-item ai-action" data-ai="${a.id}"><span class="pl-icon">${a.icon}</span><span>${a.label}</span></div>`
    ).join('') +
    (cfg.endpoint ? '' : '<div class="page-link-item" style="color: var(--text-muted);">⚙ Configure an endpoint in Settings…</div>');
    menu.querySelectorAll('.ai-action').forEach(item => {
      item.addEventListener('click', () => { menu.classList.remove('open'); runAiAction(item.dataset.ai); });
    });
    if ($('#tbAI')) placeEditorMenu(menu, $('#tbAI'));
    menu.classList.add('open');
  }

  async function runAiAction(actionId) {
    const cfg = state.settings.ai || {};
    const action = AI_ACTIONS.find(a => a.id === actionId);
    if (!action) return;
    if (!cfg.endpoint) {
      toast('Set an AI endpoint in Settings → AI first', '⚙');
      openModal('settingsModal');
      return;
    }
    const ta = $('#editorText');
    const start = ta.selectionStart, end = ta.selectionEnd;
    const sel = ta.value.substring(start, end);
    if (!sel.trim()) { toast('Select some text in the editor first', '✎'); return; }

    const modal = $('#aiModal');
    const resultEl = $('#aiResult');
    $('#aiActionLabel').textContent = action.label;
    resultEl.value = '';
    $('#aiApply').disabled = true; // nothing to apply until a response arrives
    openModal('aiModal');

    try {
      const r = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {}),
        },
        body: JSON.stringify({
          model: cfg.model || 'gpt-4o-mini',
          messages: [
            { role: 'system', content: 'You are a documentation writing assistant inside a markdown editor. Always return only the transformed markdown text with no explanations, no code fences around the whole answer, and no commentary.' },
            { role: 'user', content: action.prompt + '\n\n---\n\n' + sel },
          ],
          temperature: 0.4,
        }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const out = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '').trim();
      if (!out) throw new Error('Empty response');
      resultEl.value = out.replace(/^```markdown\n?|```$/g, '');
      $('#aiApply').disabled = false;
    } catch (e) {
      resultEl.value = '⚠ ' + e.message + '\n\nCheck the endpoint URL, model name, and key in Settings → AI. Any OpenAI-compatible endpoint works (OpenAI, OpenRouter, Ollama, LM Studio…).';
      $('#aiApply').disabled = true;
    }
  }

  function applyAiResult() {
    const ta = $('#editorText');
    const resultEl = $('#aiResult');
    if (!resultEl.value || resultEl.value.startsWith('⚠')) return;
    const start = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.substring(0, start) + resultEl.value + ta.value.substring(end);
    ta.focus();
    updateEditorPreview();
    closeModal('aiModal');
    toast('AI edit applied — Ctrl+S to save the page', '✨');
  }

  // -------- History navigation (back / forward) --------
  function goBack() {
    if (state.history.length > 1) {
      state.history.pop();                 // drop current
      const prev = state.history.pop();    // take previous
      go(prev);
    } else toast('No history yet');
  }

  // -------- Command palette --------
  const COMMANDS = [
    { id: 'save-file', icon: '💾', label: 'Save this file — download a working copy', hint: 'Ctrl+S', run: exportSingleHTML },
    { id: 'toggle-theme', icon: '🎨', label: 'Cycle theme', hint: 'T', run: cycleTheme },
    { id: 'toggle-sidebar', icon: '☰', label: 'Toggle sidebar', hint: 'S', run: () => toggleSidebar() },
    { id: 'toggle-toc', icon: '📋', label: 'Toggle on-page outline', hint: 'O', run: () => document.body.classList.toggle('toc-collapsed') },
    { id: 'reading-mode', icon: '📖', label: 'Toggle reading mode', hint: 'R', run: () => toggleReadingMode() },
    { id: 'design', icon: '🖌', label: 'Design mode — show, hide, add and move parts', hint: 'D', run: openDesign },
    { id: 'viewer-mode', icon: '🔒', label: 'Toggle viewer mode (hide editing)', hint: 'V', run: toggleViewMode },
    { id: 'history', icon: '⏱', label: 'Version history (snapshots)', hint: 'H', run: openVersions },
    { id: 'files', icon: '🗂', label: 'Uploaded files (sizes, clean-up)', hint: '', editOnly: true, run: openFilesManager },
    { id: 'new-page', icon: '✏️', label: 'New page (editor)', hint: 'N', editOnly: true, run: () => openEditor() },
    { id: 'edit-page', icon: '📝', label: 'Edit current page', hint: 'E', editOnly: true, run: () => openEditor(state.currentPageId) },
    { id: 'delete-page', icon: '🗑️', label: 'Delete current page', hint: '', editOnly: true, run: () => deletePage(state.currentPageId) },
    { id: 'grid', icon: '⊞', label: 'Grid view (all pages)', hint: 'G', run: openGrid },
    { id: 'export-html', icon: '📦', label: 'Export as single HTML', hint: '', run: exportSingleHTML },
    { id: 'export-md', icon: '📄', label: 'Export as markdown zip', hint: '', run: exportMarkdown },
    { id: 'export-json', icon: '💾', label: 'Export JSON backup', hint: '', run: exportJSON },
    { id: 'new-doc', icon: '✨', label: 'New document from scratch', hint: '', editOnly: true, run: openNewDocModal },
    { id: 'push', icon: '⇪', label: 'Save and push to GitHub', hint: 'Ctrl+S', editOnly: true, run: () => saveAndPush() },
    { id: 'insert', icon: '＋', label: 'Insert a block (cards, table, video…)', hint: '', editOnly: true, run: () => { if (!$('#editorOverlay').classList.contains('open')) openEditor(state.currentPageId); setTimeout(openInsertGallery, 60); } },
    { id: 'sync', icon: '⬇', label: 'Check for updates (GitHub sync)', hint: '', run: () => checkForUpdates(true) },
    { id: 'back', icon: '←', label: 'Back (history)', hint: 'Alt+←', run: goBack },
    { id: 'shortcuts', icon: '⌨', label: 'Keyboard shortcuts', hint: '?', run: openShortcuts },
    { id: 'bookmark', icon: '★', label: 'Bookmark / unbookmark current page', hint: 'B', run: () => toggleBookmark(state.currentPageId) },
    { id: 'settings', icon: '⚙️', label: 'Open settings', hint: '', run: () => { updateStorageStats(); openModal('settingsModal'); } },
    { id: 'prev', icon: '←', label: 'Previous page', hint: 'J', run: goPrev },
    { id: 'next', icon: '→', label: 'Next page', hint: 'K', run: goNext },
  ];

  let cmdActiveIndex = 0;
  function openCmd() {
    const el = $('#cmdOverlay');
    if (!el.classList.contains('open')) el._trigger = document.activeElement;
    el.classList.add('open');
    $('#cmdInput').value = '';
    cmdActiveIndex = 0;
    renderCmd('');
    setTimeout(() => $('#cmdInput').focus(), 50);
  }
  function closeCmd() {
    const el = $('#cmdOverlay');
    el.classList.remove('open');
    restoreFocus(el);
  }
  function renderCmd(query) {
    const q = query.toLowerCase().trim();
    const results = $('#cmdResults');
    let items = [];
    // Pages
    const pages = state.pages.filter(p => !q || p.title.toLowerCase().includes(q) || (p.content || '').toLowerCase().includes(q)).slice(0, 6);
    if (pages.length) {
      items.push({ type: 'section', label: 'Pages' });
      pages.forEach(p => items.push({ type: 'page', icon: p.icon || '📄', label: p.title, meta: p.section, action: () => go(p.id) }));
    }
    // Commands (edit-only commands are hidden in viewer mode)
    const cmds = COMMANDS.filter(c => (!q || c.label.toLowerCase().includes(q)) && !(state.settings.viewMode && c.editOnly));
    if (cmds.length) {
      items.push({ type: 'section', label: 'Commands' });
      cmds.forEach(c => items.push({ type: 'cmd', icon: c.icon, label: c.label, meta: c.hint, action: c.run }));
    }
    cmdActiveIndex = Math.min(cmdActiveIndex, items.filter(i => i.type !== 'section').length - 1);
    let html = '';
    let count = 0;
    items.forEach(item => {
      if (item.type === 'section') {
        html += `<div class="cmd-section-label">${item.label}</div>`;
      } else {
        const active = count === cmdActiveIndex ? ' active' : '';
        html += `<div class="cmd-item${active}" data-idx="${count}"><span class="cmd-icon">${item.icon}</span><span>${item.label}</span><span class="cmd-meta">${item.meta || ''}</span></div>`;
        count++;
      }
    });
    if (!count) html = '<div class="cmd-empty">No results</div>';
    results.innerHTML = html;
    $$('.cmd-item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.idx);
        const item = items.filter(i => i.type !== 'section')[idx];
        if (item) { closeCmd(); item.action(); }
      });
      el.addEventListener('mouseenter', () => { cmdActiveIndex = parseInt(el.dataset.idx); $$('.cmd-item').forEach(e => e.classList.remove('active')); el.classList.add('active'); });
    });
  }

  // -------- Search UI --------
  let searchActiveIndex = 0;
  function searchHeader(count) {
    return '<div class="search-header">' +
      '<span>' + (count === 0 ? 'No matching pages' : count + (count === 1 ? ' result' : ' results')) + '</span>' +
      '<span class="search-hint"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>↵</kbd> open</span>' +
      '<button type="button" class="dropdown-close" id="closeSearchBtn" aria-label="Close search" title="Close (Esc)">✕</button>' +
      '</div>';
  }
  // The dropdown is positioned in pixels so it sits under the field, stays
  // inside the window, and (on phones) opens below the whole top bar.
  function positionSearchDropdown() {
    const box = $('#searchResults');
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const phone = isPhone();
    const anchor = phone ? document.querySelector('.topbar') : $('#searchInput');
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const width = phone ? Math.min(580, vw - 24) : Math.max(320, Math.min(580, r.width));
    let left = phone ? (vw - width) / 2 : r.left + r.width / 2 - width / 2;
    left = Math.max(12, Math.min(left, vw - width - 12));
    const top = r.bottom + 6;
    box.style.insetInlineStart = 'auto';
    box.style.left = left + 'px';
    box.style.top = top + 'px';
    box.style.width = width + 'px';
    box.style.maxHeight = Math.max(160, vh - top - 16) + 'px';
  }
  function bindSearchClose() {
    const btn = $('#closeSearchBtn');
    if (btn) btn.addEventListener('click', () => { closeSearch(); $('#searchInput').blur(); });
  }
  function renderSearch(query) {
    const results = search(query);
    const container = $('#searchResults');
    if (!query.trim()) { closeSearch(); return; }
    searchActiveIndex = 0;
    if (!results.length) {
      container.innerHTML = searchHeader(0) + '<div class="cmd-empty">No pages found</div>';
    } else {
      container.innerHTML = searchHeader(results.length) + results.map((r, i) => {
        const active = i === 0 ? ' active' : '';
        const snippet = r.snippet ? r.snippet.slice(0, 120) + (r.snippet.length > 120 ? '…' : '') : '';
        const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
        const titleHi = escapeHtml(r.title).replace(re, '<mark>$1</mark>');
        const snipHi = escapeHtml(snippet).replace(re, '<mark>$1</mark>');
        return `<div class="search-result${active}" data-idx="${i}" data-page="${r.pageId}">
          <div class="search-result-title">${r.pageIcon} ${titleHi}</div>
          <div class="search-result-snippet">${snipHi}</div>
          <div class="search-result-path">${escapeHtml(r.pageTitle || '')} · ${r.type}</div>
        </div>`;
      }).join('');
    }
    bindSearchClose();
    positionSearchDropdown();
    container.classList.add('open');
    $('#searchInput').setAttribute('aria-expanded', 'true');
    $$('.search-result').forEach(el => {
      el.addEventListener('click', () => { go(el.dataset.page); $('#searchInput').value = ''; closeSearch(); });
      el.addEventListener('mouseenter', () => {
        searchActiveIndex = parseInt(el.dataset.idx);
        $$('.search-result').forEach(e => e.classList.remove('active'));
        el.classList.add('active');
      });
    });
  }

  // -------- Bookmarks --------
  function toggleBookmark(pageId) {
    const idx = state.bookmarks.indexOf(pageId);
    if (idx >= 0) { state.bookmarks.splice(idx, 1); toast('Removed bookmark'); }
    else { state.bookmarks.push(pageId); toast('Added bookmark'); }
    save();
    renderSidebar();
  }

  // -------- Toast --------
  function toast(msg, icon = '✓') {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `<span class="toast-icon" aria-hidden="true">${icon}</span><span>${msg}</span>`;
    // Longer messages stay longer (3–7 s), then fade out
    const hold = Math.min(7000, Math.max(3000, 2200 + 34 * String(msg).length));
    t.style.animation = `toastIn 0.3s var(--ease), toastOut 0.3s var(--ease) ${hold - 300}ms forwards`;
    $('#toastContainer').appendChild(t);
    setTimeout(() => t.remove(), hold);
  }

  // -------- Image zoom --------
  function zoomImage(src) {
    const z = $('#zoomOverlay');
    if (!z.classList.contains('open')) z._trigger = document.activeElement;
    $('#zoomImg').src = src;
    z.classList.add('open');
    setTimeout(() => $('#zoomClose').focus({ preventScroll: true }), 50);
  }
  function closeZoom() {
    const z = $('#zoomOverlay');
    if (!z.classList.contains('open')) return;
    z.classList.remove('open');
    restoreFocus(z);
  }

  // -------- Dialog helpers (focus moves in with the dialog, back out on close) --------
  function visibleFocusable(el) {
    return Array.from(el.querySelectorAll('button, [href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'))
      .find(n => !n.disabled && n.getClientRects().length > 0);
  }
  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!el.classList.contains('open')) el._trigger = document.activeElement;
    el.classList.add('open');
    const target = el.querySelector('[data-autofocus]') || visibleFocusable(el);
    setTimeout(() => {
      if (el.classList.contains('open') && target && el.contains(target)) target.focus({ preventScroll: true });
    }, 60);
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el || !el.classList.contains('open')) return;
    el.classList.remove('open');
    restoreFocus(el);
    // v1.3.9 — closing Settings saves the fields and, when the GitHub
    // publish settings are configured, pushes the documentation again
    if (id === 'settingsModal') saveAndPush();
  }
  function restoreFocus(el) {
    const t = el._trigger;
    el._trigger = null;
    // Skip elements that are hidden now (e.g. a toolbar button hidden at this width)
    if (t && t !== document.body && document.contains(t) && typeof t.focus === 'function' && t.getClientRects().length) {
      t.focus({ preventScroll: true });
    }
  }

  // -------- In-app confirmation dialog --------
  // Replaces window.confirm(), which is blocked in sandboxed previews and
  // iframes (the action then silently did nothing).
  let confirmResolve = null;
  function uiConfirm({ title, message, okLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
    const modal = $('#confirmModal');
    // Only one question at a time — an older one counts as cancelled
    if (confirmResolve) settleConfirm(false);
    return new Promise((resolve) => {
      confirmResolve = resolve;
      $('#confirmTitle').textContent = title;
      $('#confirmMessage').textContent = message;
      const ok = $('#confirmOk');
      ok.textContent = okLabel;
      ok.classList.toggle('btn-danger', !!danger);
      ok.classList.toggle('btn-primary', !danger);
      $('#confirmCancel').textContent = cancelLabel;
      if (!modal.classList.contains('open')) modal._trigger = document.activeElement;
      modal.classList.add('open');
      // Focus the safe answer, so pressing Enter alone never confirms a destructive action
      setTimeout(() => $('#confirmCancel').focus({ preventScroll: true }), 50);
    });
  }
  function settleConfirm(answer) {
    const modal = $('#confirmModal');
    if (!modal.classList.contains('open')) return;
    modal.classList.remove('open');
    restoreFocus(modal);
    const resolve = confirmResolve;
    confirmResolve = null;
    if (resolve) resolve(!!answer);
  }

  // -------- Top bar overflow menu --------
  // Lists the top-bar actions whose buttons are hidden at the current width
  const MORE_ITEMS = [
    { target: 'openGrid', icon: '⊞', label: 'Outline of all pages', meta: 'G' },
    { target: 'toggleViewMode', icon: '🔒', label: 'Viewer mode', meta: 'V' },
    { target: 'toggleTheme', icon: '🎨', label: 'Switch theme', meta: 'T' },
    { target: 'filesOpenBtn', icon: '🗂', label: 'Uploaded files', editOnly: true },
    { target: 'exportBtn', icon: '⬇', label: 'Export…' },
    { target: 'importBtn', icon: '⬆', label: 'Import markdown files', editOnly: true },
    { target: 'openSettings', icon: '⚙', label: 'Settings' },
  ];
  function moreMenuItems() {
    const list = MORE_ITEMS.filter(it => !(it.editOnly && state.settings.viewMode));
    const hidden = (it) => !document.getElementById(it.target).getClientRects().length;
    const nav = list.slice(0, 3).filter(hidden);
    const rest = list.slice(3).filter(hidden);
    return nav.length && rest.length ? [...nav, { sep: true }, ...rest] : [...nav, ...rest];
  }
  function toggleMoreMenu(force) {
    const menu = $('#moreMenu');
    const btn = $('#moreBtn');
    const open = force === undefined ? !menu.classList.contains('open') : force;
    if (open) {
      const items = moreMenuItems();
      menu.innerHTML = items.map(it => {
        if (it.sep) return '<div class="more-menu-sep" role="separator"></div>';
        const meta = it.target === 'toggleViewMode' && state.settings.viewMode ? 'On' : it.meta;
        return `<button type="button" class="more-menu-item" role="menuitem" data-target="${it.target}">
          <span class="mm-icon" aria-hidden="true">${it.icon}</span><span>${it.label}</span>
          ${meta ? `<span class="mm-meta">${meta}</span>` : ''}
        </button>`;
      }).join('');
      if (!items.length) return;
      menu.querySelectorAll('.more-menu-item').forEach(b => b.addEventListener('click', () => {
        toggleMoreMenu(false);
        document.getElementById(b.dataset.target).click();
      }));
      menu.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
    } else {
      menu.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
  }

  // -------- Sidebar drawer (phones) --------
  const isPhone = () => window.innerWidth <= 700;
  const drawerOpen = () => isPhone() && !document.body.classList.contains('sidebar-collapsed');
  function toggleSidebar(forceOpen) {
    const collapsed = document.body.classList.toggle('sidebar-collapsed', forceOpen === undefined ? undefined : !forceOpen);
    syncSidebarBtn();
    return !collapsed;
  }
  function syncSidebarBtn() {
    const btn = $('#toggleSidebar');
    if (btn) btn.setAttribute('aria-expanded', String(!document.body.classList.contains('sidebar-collapsed')));
  }
  let wasPhone = window.innerWidth <= 700;
  function onWindowResize() {
    const phone = isPhone();
    // Entering the phone layout closes the drawer instead of leaving it over the page
    if (phone && !wasPhone) toggleSidebar(false);
    wasPhone = phone;
    if ($('#searchResults').classList.contains('open')) positionSearchDropdown();
    toggleMoreMenu(false);
  }

  // -------- Reading mode / search --------
  function toggleReadingMode(forceOn) {
    const on = document.body.classList.toggle('reading-mode', forceOn);
    toast(on ? 'Reading mode — press R or Esc to exit' : 'Reading mode off', '📖');
    return on;
  }
  function openSearch() {
    const input = $('#searchInput');
    if (input.getClientRects().length) { input.focus(); input.select(); }
    else openCmd(); // phones have no search field — the palette searches pages too
  }
  function closeSearch() {
    $('#searchResults').classList.remove('open');
    $('#searchInput').setAttribute('aria-expanded', 'false');
  }

  // -------- Shortcut help (the "?" key) --------
  const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
  // v1.3.12 — keyboard-layout independence. `e.key` is the CHARACTER the
  // current layout produces: on a Persian layout the physical E key types a
  // Persian letter, so every letter shortcut silently dies. `e.code` is the
  // PHYSICAL key (KeyE) and never changes with the layout. Shortcuts match
  // the physical key first, the typed character second (so Latin layouts,
  // Caps-Lock and Shift variants all keep working exactly as before).
  function physKey(e) {
    const c = e.code || '';
    if (/^Key([A-Z])$/.test(c)) return c.slice(3).toLowerCase();
    if (/^Digit([0-9])$/.test(c)) return c.slice(5);
    if (c.startsWith('Numpad')) return null;          // numeric pad: let it type
    if (/^Arrow(Up|Down|Left|Right)$/.test(c)) return c.toLowerCase();
    if (c === 'Space') return ' ';
    if (c === 'Comma') return ',';
    if (c === 'Period') return '.';
    if (c === 'Slash') return '/';
    if (c === 'Backquote') return '`';
    if (c === 'Semicolon') return ';';
    if (c === 'Quote') return "'";
    if (c === 'Backslash') return '\\';
    if (c === 'BracketLeft') return '[';
    if (c === 'BracketRight') return ']';
    if (c === 'Equal') return '=';
    if (c === 'Minus') return '-';
    return null;                                        // unmapped: fall back to e.key
  }
  // resolve a shortcut match: physical key OR typed character (both lowercase)
  function hotkey(e, ch) {
    const phys = physKey(e);
    if (phys !== null) return phys === ch || e.key.toLowerCase() === ch;
    return e.key.toLowerCase() === ch;
  }
  const MOD = isMac ? '⌘' : 'Ctrl';
  const SHORTCUT_GROUPS = [
    { title: 'Navigate', rows: [
      { keys: ['J'], label: 'Previous page' },
      { keys: ['K'], label: 'Next page' },
      { keys: ['Alt', '←'], label: 'Back in history' },
      { keys: ['G'], label: 'Outline of all pages' },
      { keys: ['S'], label: 'Toggle sidebar' },
      { keys: ['O'], label: 'Toggle on-page outline' },
    ] },
    { title: 'Find & run', rows: [
      { keys: [MOD, 'K'], label: 'Command palette' },
      { keys: ['/'], label: 'Focus the search field' },
      { keys: ['B'], label: 'Bookmark the current page' },
    ] },
    { title: 'View', rows: [
      { keys: ['T'], label: 'Switch theme' },
      { keys: ['R'], label: 'Reading mode' },
      { keys: ['V'], label: 'Viewer mode (hide editing)' },
      { keys: ['P'], label: 'Print / save as PDF' },
      { keys: ['D'], label: 'Design mode' },
    ] },
    { title: 'Design mode', rows: [
      { keys: ['D'], label: 'Open or leave Design mode' },
      { keys: [MOD, 'Z'], label: 'Undo a design change' },
      { keys: [MOD, 'Shift', 'Z'], label: 'Redo it' },
      { keys: ['Alt', '↑'], label: 'Move the chosen part up (on its row)' },
      { keys: ['Alt', '↓'], label: 'Move it down' },
    ] },
    { title: 'Edit', rows: [
      { keys: ['E'], label: 'Edit the current page' },
      { keys: ['N'], label: 'New page in the editor' },
      { keys: [MOD, 'S'], label: 'Save the page (inside the editor)' },
      { keys: [MOD, 'B'], label: 'Bold' },
      { keys: [MOD, 'I'], label: 'Italic' },
      { keys: [MOD, 'K'], label: 'Link to a page (inside the editor)' },
      { keys: ['H'], label: 'Version history' },
    ] },
    { title: 'Video player (focus the video first)', rows: [
      { keys: ['Space', 'K'], label: 'Play / pause' },
      { keys: ['J', 'L'], label: 'Back / forward 10 s' },
      { keys: ['←', '→'], label: 'Back / forward 5 s' },
      { keys: [',', '.'], label: 'Previous / next frame (paused)' },
      { keys: ['↑', '↓'], label: 'Volume up / down' },
      { keys: ['M'], label: 'Mute' },
      { keys: ['F'], label: 'Fullscreen (also double-click the middle)' },
      { keys: ['P'], label: 'Picture-in-picture' },
      { keys: ['R'], label: 'Loop on / off' },
      { keys: ['A'], label: 'A–B loop: press for the start, again for the end, once more to clear' },
      { keys: ['B'], label: 'Bookmark this moment (press again at it to remove it)' },
      { keys: ['Shift', '←', '→'], label: 'Previous / next bookmark' },
      { keys: ['C'], label: 'Copy the frame shown' },
      { keys: ['I'], label: 'Info panel on / off' },
      { keys: ['Esc'], label: 'Close the player menu, then leave the mini player' },
      { keys: ['+', '−'], label: 'Scale up / down (25–150%)' },
      { keys: ['0–9'], label: 'Jump to 0–90% of the video' },
    ] },
    { title: 'General', rows: [
      { keys: [MOD, 'S'], label: 'Save a copy of the whole file (outside the editor)' },
      { keys: ['Esc'], label: 'Close the top dialog, menu or panel' },
      { keys: ['↑', '↓'], label: 'Scroll the page' },
      { keys: ['?'], label: 'This list' },
    ] },
  ];
  function renderShortcuts() {
    $('#shortcutsBody').innerHTML = '<div class="shortcuts-grid">' + SHORTCUT_GROUPS.map(g => `
      <section class="shortcuts-group">
        <div class="shortcuts-group-title">${g.title}</div>
        ${g.rows.map(r => `<div class="shortcut-row"><span>${r.label}</span><span class="shortcut-keys">${r.keys.map(k => `<kbd>${escapeHtml(k)}</kbd>`).join('')}</span></div>`).join('')}
      </section>`).join('') + '</div>'
      + '<p class="setting-hint">Single-key shortcuts are paused while you type in a field or while a dialog is open. Press Esc to close it.</p>';
  }
  function openShortcuts() {
    renderShortcuts();
    openModal('shortcutsModal');
  }

  // -------- Keyboard shortcuts --------
  // True while a dialog, the outline, the editor or the image zoom is open.
  // Single-key shortcuts are suspended then, so keys like E, P or R cannot
  // fire behind an open dialog.
  function overlayOpen() {
    return !!document.querySelector('.modal-overlay.open, .cmd-overlay.open, .grid-view.open, .editor-overlay.open, .zoom-overlay.open, .more-menu.open');
  }
  // Close only the topmost layer; returns false when nothing was open
  function closeTopOverlay() {
    if ($('#pwModal') && $('#pwModal').classList.contains('open')) { settlePassword(false); return true; }
    if ($('#confirmModal').classList.contains('open')) { settleConfirm(false); return true; }
    if ($('#moreMenu').classList.contains('open')) { toggleMoreMenu(false); return true; }
    const editor = $('#editorOverlay');
    if ($('#insertGallery') && $('#insertGallery').classList.contains('open')) { closeInsertGallery(); return true; }
    if (editor.classList.contains('open') && ($('#aiMenu').classList.contains('open') || $('#pageLinkDropdown').classList.contains('open'))) {
      $('#aiMenu').classList.remove('open');
      $('#pageLinkDropdown').classList.remove('open');
      return true;
    }
    if ($('#zoomOverlay').classList.contains('open')) { closeZoom(); return true; }
    const modal = document.querySelector('.modal-overlay.open');
    if (modal) { closeModal(modal.id); return true; }
    if ($('#cmdOverlay').classList.contains('open')) { closeCmd(); return true; }
    if ($('#searchResults').classList.contains('open')) { closeSearch(); return true; }
    if ($('#gridView').classList.contains('open')) { closeGrid(); return true; }
    // v1.3.15 — Design mode is a layer too: Esc leaves it
    if (designIsOpen()) { closeDesign(); return true; }
    if (editor.classList.contains('open')) { requestCloseEditor(); return true; }
    if (drawerOpen()) { toggleSidebar(false); return true; }
    if (document.body.classList.contains('reading-mode')) { toggleReadingMode(false); return true; }
    return false;
  }
  function handleKeydown(e) {
    if (e.isComposing) return; // an IME composition is in progress
    // v1.3.12 — shortcuts match the PHYSICAL key (e.code) as well as the
    // typed character, so a Persian (or any non-Latin) keyboard layout keeps
    // every shortcut working: on such layouts e.key is a Persian letter and
    // the old e.key-only tests never matched.
    // Cmd/Ctrl+K — command palette (toggles)
    if ((e.metaKey || e.ctrlKey) && hotkey(e, 'k')) {
      e.preventDefault();
      if ($('#cmdOverlay').classList.contains('open')) closeCmd(); else openCmd();
      return;
    }
    // Cmd/Ctrl+S — SAVE. Inside the editor: save the page. Anywhere else:
    // download a fresh standalone copy of the whole file. This works even
    // where the browser's own “save page” fails (blob previews, iframes,
    // web-views) — and it is how readers of an exported file save a copy.
    // Ctrl+M / ⌘M — math formula box (editor or not — it inserts into the editor)
    if ((e.metaKey || e.ctrlKey) && hotkey(e, 'm')) {
      e.preventDefault();
      if ($('#editorOverlay').classList.contains('open')) openMathBox();
      else { toast('Open the editor (E) to insert formulas', '∑'); }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && hotkey(e, 's')) {
      e.preventDefault();
      const cfg = state.settings.sync || {};
      if ($('#editorOverlay').classList.contains('open')) {
        saveEditorPage();
        // v1.3.15 — the local save is done either way; the push that follows
        // uploads what changed and says plainly when it could not.
        saveAndPush();
      } else if (cfg.token && cfg.repo) {
        // v1.3.15 — on a connected documentation Ctrl+S means "save and
        // update the site" wherever the cursor is
        saveAndPush();
      } else exportSingleHTML();
      return;
    }
    // Escape always closes the topmost layer, wherever the focus is
    if (e.key === 'Escape') {
      if (closeTopOverlay()) e.preventDefault();
      return;
    }
    // v1.3.15 — undo / redo of design changes (outside text fields)
    const dsInField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;
    if (designIsOpen() && (e.metaKey || e.ctrlKey) && !dsInField && !e.shiftKey && hotkey(e, 'z')) { e.preventDefault(); dsUndo(); return; }
    if (designIsOpen() && (e.metaKey || e.ctrlKey) && !dsInField && (hotkey(e, 'y') || (e.shiftKey && hotkey(e, 'z')))) { e.preventDefault(); dsRedo(); return; }
    // Inside a text field nothing else fires
    const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;
    if (inInput) return;
    // Single-key shortcuts wait until every dialog, menu and the editor are closed
    if (overlayOpen()) return;
    // v1.3.15 — while designing only D (leave) and ? (this list) work as single keys
    if (designIsOpen() && !hotkey(e, 'd') && e.key !== '?') return;
    // Alt+← — back in local history
    if (e.altKey && (e.key === 'ArrowLeft' || physKey(e) === 'arrowleft')) { e.preventDefault(); goBack(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Use toLowerCase so Caps Lock and Shift don't break shortcuts
    const key = e.key.toLowerCase();
    // ? — keyboard shortcuts (shift+/ on most keyboards; the Slash physical
    // key with Shift produces ? on most layouts — accept either form)
    if (e.key === '?' || (e.shiftKey && physKey(e) === '/')) { e.preventDefault(); openShortcuts(); return; }
    // / — focus search
    if (key === '/' || physKey(e) === '/') { e.preventDefault(); openSearch(); return; }
    // j/k — prev/next
    if (hotkey(e, 'j')) { e.preventDefault(); goPrev(); return; }
    if (hotkey(e, 'k')) { e.preventDefault(); goNext(); return; }
    // t — theme
    if (hotkey(e, 't')) { e.preventDefault(); cycleTheme(); return; }
    // s — sidebar
    if (hotkey(e, 's')) { e.preventDefault(); toggleSidebar(); return; }
    // o — on-page outline
    if (hotkey(e, 'o')) { e.preventDefault(); document.body.classList.toggle('toc-collapsed'); return; }
    // r — reading mode
    if (hotkey(e, 'r')) { e.preventDefault(); toggleReadingMode(); return; }
    // v — viewer mode (hide editing for read-only audiences)
    if (hotkey(e, 'v')) { e.preventDefault(); toggleViewMode(); return; }
    // h — version history
    if (hotkey(e, 'h')) { e.preventDefault(); openVersions(); return; }
    // g — outline of all pages
    if (hotkey(e, 'g')) { e.preventDefault(); openGrid(); return; }
    // e — edit the CURRENT page (n makes a new page) — v1.3 bug fix
    if (hotkey(e, 'e')) { e.preventDefault(); openEditor(state.currentPageId); return; }
    // n — new page in the editor
    if (hotkey(e, 'n')) { e.preventDefault(); openEditor(); return; }
    // b — bookmark
    if (hotkey(e, 'b')) { e.preventDefault(); toggleBookmark(state.currentPageId); return; }
    // d — Design mode (v1.3.15)
    if (hotkey(e, 'd')) { e.preventDefault(); toggleDesign(); return; }
    // p — print
    if (hotkey(e, 'p')) { e.preventDefault(); window.print(); return; }
    // ArrowUp/Down — scroll content
    if (e.key === 'ArrowDown' || physKey(e) === 'arrowdown') { e.preventDefault(); $('#content').scrollBy({ top: 80, behavior: 'smooth' }); return; }
    if (e.key === 'ArrowUp' || physKey(e) === 'arrowup') { e.preventDefault(); $('#content').scrollBy({ top: -80, behavior: 'smooth' }); return; }
  }

  // -------- Init --------
  async function init() {
    load();
    // Bring IndexedDB-stored media into memory (needed for rendering file:// refs)
    try {
      // Wait for any in-flight persist (embedded/migrated files) so the
      // prune below can't race-delete files that are still being written.
      if (fileStoreHydration) await fileStoreHydration;
      const stored = await FileDB.all();
      Object.keys(fileStore).forEach(k => { if (!stored[k]) delete fileStore[k]; });
      Object.assign(fileStore, stored);
    } catch (e) { /* IndexedDB unavailable — pages still work, media refs degrade */ }
    // Belt & suspenders: files embedded in THIS file (exported HTML) must
    // always resolve — even if IndexedDB is blocked (blob: previews, private
    // mode) or the write failed. Re-add them after the prune.
    if (window.__LUMEN_FILE_STORE__) {
      Object.keys(window.__LUMEN_FILE_STORE__).forEach(k => {
        if (!fileStore[k]) fileStore[k] = window.__LUMEN_FILE_STORE__[k];
      });
    }
    // Guard: an empty/invalid pages array should not brick the app
    if (!state.pages.length) {
      state.pages = [{
        id: 'cover',
        title: state.doc.name || 'Lumen',
        section: 'Start',
        icon: state.doc.icon || '📄',
        dir: state.settings.dir,
        layout: 'cover',
        content: '# ' + (state.doc.name || 'Lumen') + '\n\nNo pages yet. Press N to create one.\n',
      }];
    }
    // v1.3.15 — a sign-in link (#lumen-signin=…) hands the GitHub token to
    // the browser that opens the published site; the address is cleaned at once
    consumeSigninLink();
    configureMarked();
    applySettings();
    applyDocSettings();
    // v1.3.15 — the saved design (page width, typeface, header look, brightness,
    // what is shown) is put back at once; the page itself is mounted on render
    if (typeof applyDesign === 'function') applyDesign(false);
    buildSearchIndex();

    // Mermaid config (follows the current theme)
    if (window.mermaid) {
      const light = ['daylight', 'sepia'].includes(state.settings.theme);
      mermaid.initialize({ startOnLoad: false, theme: light ? 'default' : 'dark', securityLevel: 'loose' });
    }

    // Bind events
    $('#toggleSidebar').addEventListener('click', () => toggleSidebar());
    syncSidebarBtn();
    $('#toggleTheme').addEventListener('click', cycleTheme);
    $('#openSettings').addEventListener('click', () => { updateStorageStats(); openModal('settingsModal'); });
    $('#closeSettings').addEventListener('click', () => closeModal('settingsModal'));
    $('#settingsModal').addEventListener('click', (e) => { if (e.target.id === 'settingsModal') closeModal('settingsModal'); });
    // v1.3.11 — files manager: opened from Settings, the more menu or the palette
    $('#filesOpenBtn').addEventListener('click', () => { closeModal('settingsModal'); openFilesManager(); });
    $('#closeFiles').addEventListener('click', () => closeModal('filesModal'));
    $('#filesModal').addEventListener('click', (e) => { if (e.target.id === 'filesModal') closeModal('filesModal'); });
    $('#fmSearch').addEventListener('input', (e) => { filesQuery = e.target.value; renderFilesManager(); });
    $('#fmSortSel').addEventListener('change', (e) => { filesSort = e.target.value; renderFilesManager(); });
    $('#fmCleanBtn').addEventListener('click', cleanUnusedFiles);
    $('#openGrid').addEventListener('click', openGrid);
    $('#closeGrid').addEventListener('click', closeGrid);
    $('#gridView').addEventListener('click', (e) => { if (e.target.id === 'gridView') closeGrid(); });
    $('#openEditor').addEventListener('click', () => openEditor());
    $('#closeEditor').addEventListener('click', requestCloseEditor);
    $('#editorSave').addEventListener('click', saveEditorPage);
    $('#editorDelete').addEventListener('click', deleteEditorPage);
    // Formatting toolbar buttons
    $$('[data-fmt]').forEach(btn => {
      btn.addEventListener('click', () => applyFormat(btn.dataset.fmt));
    });
    // Page link dropdown
    $('#tbPageLink').addEventListener('click', (e) => { e.stopPropagation(); togglePageLinkDropdown(); });
    initInsertGallery();
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#pageLinkDropdown') && !e.target.closest('#tbPageLink')) {
        $('#pageLinkDropdown').classList.remove('open');
      }
    });
    // Hide / show the formatting toolbar
    $('#tbHideToolbar').addEventListener('click', () => hideToolbar(true));
    $('#tbShowToolbar').addEventListener('click', () => hideToolbar(false));
    // Upload button
    $('#tbUpload').addEventListener('click', () => {
      // Create a temporary file input
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.onchange = (e) => handleFileDrop(e.target.files);
      input.click();
    });
    // Drag-and-drop on editor
    const editorOverlay = $('#editorOverlay');
    const editorText = $('#editorText');
    ['dragenter', 'dragover'].forEach(ev => {
      editorOverlay.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer.types.includes('Files')) {
          editorOverlay.classList.add('dragging');
        }
      });
    });
    ['dragleave', 'drop'].forEach(ev => {
      editorOverlay.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Only remove dragging class if leaving the overlay entirely
        if (ev === 'dragleave' && e.relatedTarget && editorOverlay.contains(e.relatedTarget)) return;
        editorOverlay.classList.remove('dragging');
      });
    });
    editorOverlay.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      editorOverlay.classList.remove('dragging');
      if (e.dataTransfer && e.dataTransfer.files.length) {
        handleFileDrop(e.dataTransfer.files);
      }
    });
    // Keyboard shortcuts in editor: Ctrl+B bold, Ctrl+I italic, Ctrl+K page link
    // v1.3.1 — paste images (and files) straight into the editor.
    // A copied screenshot arrives as an image/* clipboard item with no
    // filename, so we synthesise one (pasted-1.png) and run the same
    // upload pipeline as a dropped file. Text paste is untouched.
    editorText.addEventListener('paste', async (e) => {
      const items = [...(e.clipboardData ? e.clipboardData.items : [])];
      const fileItems = items.filter(it => it.kind === 'file' && /^image\//.test(it.type));
      if (!fileItems.length) return; // plain text paste — default behaviour
      e.preventDefault();
      let pasted = 0;
      for (const it of fileItems) {
        const file = it.getAsFile();
        if (!file) continue;
        pasted++;
        const ext = (it.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
        const named = new File([file], 'pasted-' + Date.now() + '-' + pasted + '.' + ext, { type: file.type || 'image/' + ext });
        try {
          const snippet = await fileToMarkdownSnippet(named);
          if (snippet) insertAtCursor(editorText, '\n' + snippet + '\n');
        } catch (err) { toast('Paste failed: ' + err.message, '⚠'); }
      }
      if (pasted) {
        toast('Pasted ' + pasted + ' image' + (pasted > 1 ? 's' : '') + ' — saved into the file store', '📋');
        updateEditorPreview();
        save();
        updateStorageStats();
      }
    });
    editorText.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
        // v1.3.12 — physical-key match keeps Ctrl+B/I/K alive on a Persian
        // (or any non-Latin) layout, where e.key is a Persian letter.
        // stopPropagation keeps Ctrl+K from also opening the command palette
        if (hotkey(e, 'b')) { e.preventDefault(); e.stopPropagation(); applyFormat('bold'); }
        else if (hotkey(e, 'i')) { e.preventDefault(); e.stopPropagation(); applyFormat('italic'); }
        else if (hotkey(e, 'k')) { e.preventDefault(); e.stopPropagation(); togglePageLinkDropdown(); }
      }
    });
    // AI menu (editor toolbar)
    const tbAI = $('#tbAI');
    if (tbAI) {
      tbAI.addEventListener('click', (e) => { e.stopPropagation(); toggleAiMenu(); });
      document.addEventListener('click', (e) => {
        const menu = $('#aiMenu');
        if (menu && !e.target.closest('#aiMenu') && !e.target.closest('#tbAI')) menu.classList.remove('open');
      });
    }
    const aiApply = $('#aiApply');
    if (aiApply) aiApply.addEventListener('click', applyAiResult);
    const aiClose = $('#closeAiModal');
    if (aiClose) aiClose.addEventListener('click', () => closeModal('aiModal'));
    const aiModalEl = $('#aiModal');
    if (aiModalEl) aiModalEl.addEventListener('click', (e) => { if (e.target.id === 'aiModal') closeModal('aiModal'); });

    // v1.3 — math formula box
    const mbClose = $('#closeMathBox');
    if (mbClose) mbClose.addEventListener('click', () => closeModal('mathBoxOverlay'));
    const mbOverlay = $('#mathBoxOverlay');
    if (mbOverlay) {
      mbOverlay.addEventListener('click', (e) => { if (e.target.id === 'mathBoxOverlay') closeModal('mathBoxOverlay'); });
      $('#mathBoxInput').addEventListener('input', debounce(renderMathPreview, 120));
      $('#mathBoxDisplay').addEventListener('change', renderMathPreview);
      $('#mathBoxInsert').addEventListener('click', insertMathBox);
      $('#mathBoxHelp').addEventListener('click', () => {
        $('#mathBoxInput').value = '\\frac{a+b}{c} \\cdot \\sum_{i=1}^{n} x_{i}^{2}';
        renderMathPreview();
      });
      $('#mathBoxOverlay').querySelectorAll('.ms-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const ta = $('#mathBoxInput');
          const s = ta.selectionStart, epos = ta.selectionEnd;
          ta.value = ta.value.slice(0, s) + btn.dataset.sym + ta.value.slice(epos);
          ta.focus(); ta.selectionStart = ta.selectionEnd = s + btn.dataset.sym.length;
          renderMathPreview();
        });
      });
    }
    const tbMathBox = $('#tbMathBox');
    if (tbMathBox) tbMathBox.addEventListener('click', () => openMathBox());

    // v1.3.1 — emoji pickers on the three icon fields
    ['#editorIcon', '#newDocIcon', '#docIcon'].forEach(sel => {
      const input = $(sel);
      if (input) attachEmojiPicker(input);
    });

    // v1.3 — password modal
    const pwClose = $('#closePw');
    if (pwClose) pwClose.addEventListener('click', () => settlePassword(false));
    const pwOkBtn = $('#pwOk');
    if (pwOkBtn) pwOkBtn.addEventListener('click', () => settlePassword(true));
    const pwCancelBtn = $('#pwCancel');
    if (pwCancelBtn) pwCancelBtn.addEventListener('click', () => settlePassword(false));
    const pwOverlay = $('#pwModal');
    if (pwOverlay) {
      pwOverlay.addEventListener('click', (e) => { if (e.target.id === 'pwModal') settlePassword(false); });
      $('#pwInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); settlePassword(true); } });
    }
    const encOpt = $('#exportOptionEncrypted');
    if (encOpt) {
      encOpt.addEventListener('click', () => { closeModal('exportModal'); exportSingleHTMLSecure(); });
      encOpt.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closeModal('exportModal'); exportSingleHTMLSecure(); } });
    }
    // Export menu + Save button (the Save button exports the standalone HTML)
    $('#exportBtn').addEventListener('click', () => openModal('exportModal'));
    const saveFileBtn = $('#saveFileBtn');
    if (saveFileBtn) saveFileBtn.addEventListener('click', exportSingleHTML);
    $('#closeExport').addEventListener('click', () => closeModal('exportModal'));
    $('#exportModal').addEventListener('click', (e) => { if (e.target.id === 'exportModal') closeModal('exportModal'); });
    $('#exportOptionHtml').addEventListener('click', () => { closeModal('exportModal'); exportSingleHTML(); });
    $('#exportOptionMd').addEventListener('click', () => { closeModal('exportModal'); exportMarkdown(); });
    $('#exportOptionJson').addEventListener('click', () => { closeModal('exportModal'); exportJSON(); });
    $('#exportOptionPrint').addEventListener('click', () => { closeModal('exportModal'); window.print(); });
    // Export options are divs — make them usable from the keyboard as well
    $$('.export-option').forEach(opt => {
      opt.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opt.click(); } });
    });
    // New document modal
    $('#newDocBtn').addEventListener('click', () => { closeModal('settingsModal'); openNewDocModal(); });
    $('#closeNewDoc').addEventListener('click', () => closeModal('newDocModal'));
    $('#cancelNewDoc').addEventListener('click', () => closeModal('newDocModal'));
    $('#newDocModal').addEventListener('click', (e) => { if (e.target.id === 'newDocModal') closeModal('newDocModal'); });
    $('#confirmNewDoc').addEventListener('click', confirmNewDoc);
    $('#exportMenuBtn').addEventListener('click', () => { closeModal('settingsModal'); openModal('exportModal'); });
    // Enter in any field of the new-document form confirms
    ['#newDocName', '#newDocDesc', '#newDocVersion', '#newDocIcon'].forEach(sel => {
      const el = $(sel);
      if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmNewDoc(); } });
    });
    // Doc metadata inputs (live update)
    $('#docName').addEventListener('input', (e) => setDocField('name', e.target.value));
    $('#docDesc').addEventListener('input', (e) => setDocField('description', e.target.value));
    $('#docVersion').addEventListener('input', (e) => setDocField('version', e.target.value));
    $('#docIcon').addEventListener('input', (e) => setDocField('icon', e.target.value));
    $('#docAuthor').addEventListener('input', (e) => setDocField('author', e.target.value));
    // Import
    $('#importBtn').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', (e) => handleFileImport(e.target.files));
    $('#exportJsonBtn').addEventListener('click', exportJSON);
    $('#importJsonBtn').addEventListener('click', importJSON);
    $('#jsonInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      try {
        const data = JSON.parse(text);
        if (data.pages) {
          snapshot('Before JSON import');
          state.pages = data.pages;
          state.bookmarks = data.bookmarks || [];
          state.annotations = data.annotations || {};
          if (data.doc) Object.assign(state.doc, data.doc);
          // v1.3.15 — the backup carries the design too
          if (data.design !== undefined) state.design = data.design || null;
          // Restore file store
          if (data.fileStore) {
            Object.keys(fileStore).forEach(k => delete fileStore[k]);
            Object.assign(fileStore, data.fileStore);
            persistFileStore();
          }
          applyDocSettings();
          applyDesign();
          buildSearchIndex();
          save();
          renderSidebar();
          // Always land on the first page of the imported set (the old current
          // page id usually doesn't exist in the new data)
          go(state.pages[0] ? state.pages[0].id : null);
          updateStorageStats();
          toast('Imported JSON backup');
        }
      } catch (err) { toast('Invalid JSON file', '⚠'); }
    });
    $('#resetBtn').addEventListener('click', async () => {
      const ok = await uiConfirm({
        title: 'Reset to the default documentation?',
        message: 'This erases your custom pages, bookmarks, and document metadata. A snapshot is taken first, so you can restore them from Version history.',
        okLabel: 'Reset',
        danger: true,
      });
      if (!ok) return;
      snapshot('Before reset');
      localStorage.removeItem(STORAGE_KEY);
      state.pages = getDefaultDocs().slice();
      state.doc = { name: 'Lumen', description: 'A single-file static documentation engine', version: '1.3.15', author: '', icon: '✦' };
      state.design = null; // the design embedded in this file (if any) applies again
      state.bookmarks = [];
      state.annotations = {};
      state.currentPageId = null;
      applyDocSettings();
      buildSearchIndex();
      save();
      renderSidebar();
      go(state.pages[0].id);
      updateStorageStats();
      toast('Reset to defaults');
    });
    $('#fontSlider').addEventListener('input', (e) => setFont(e.target.value));
    $$('[data-dir]').forEach(b => b.addEventListener('click', () => setDir(b.dataset.dir)));
    $$('[data-density]').forEach(b => b.addEventListener('click', () => setDensity(b.dataset.density)));
    // v1.3 — date order buttons (D/M vs M/D)
    $$('[data-date-order]').forEach(b => b.addEventListener('click', () => setDateOrder(b.dataset.dateOrder)));

    // Viewer mode toggle
    const tvm = $('#toggleViewMode');
    if (tvm) tvm.addEventListener('click', toggleViewMode);

    // Version history modal
    const closeVersions = $('#closeVersions');
    if (closeVersions) closeVersions.addEventListener('click', () => closeModal('versionsModal'));
    const versionsModalEl = $('#versionsModal');
    if (versionsModalEl) versionsModalEl.addEventListener('click', (e) => { if (e.target.id === 'versionsModal') closeModal('versionsModal'); });
    const versionsOpenBtn = $('#versionsOpenBtn');
    if (versionsOpenBtn) versionsOpenBtn.addEventListener('click', () => { closeModal('settingsModal'); openVersions(); });
    const versionsSnapBtn = $('#versionsSnapBtn');
    if (versionsSnapBtn) versionsSnapBtn.addEventListener('click', () => { snapshot('Manual snapshot'); openVersions(); toast('Snapshot created', '⏱'); });
    const versionsHistoryBtn = $('#versionsHistoryBtn');
    if (versionsHistoryBtn) versionsHistoryBtn.addEventListener('click', openVersions);

    // Customization: accent color + custom CSS
    const accentColor = $('#accentColor');
    if (accentColor) accentColor.addEventListener('input', (e) => setAccent(e.target.value));
    const accentReset = $('#accentReset');
    if (accentReset) accentReset.addEventListener('click', () => setAccent(''));
    const customCss = $('#customCss');
    if (customCss) {
      customCss.value = state.settings.customCss || '';
      customCss.addEventListener('input', debounce((e) => setCustomCss(e.target.value), 400));
    }

    // Compress images toggle
    const compressToggle = $('#compressToggle');
    if (compressToggle) {
      compressToggle.checked = state.settings.compressImages !== false;
      compressToggle.addEventListener('change', (e) => { state.settings.compressImages = e.target.checked; save(); });
    }

    // v1.3.2 — auto-pattern toggle (dates/times/curl while typing)
    const autoPat = $('#autoPatternToggle');
    if (autoPat) {
      autoPat.checked = state.settings.autoPattern !== false;
      autoPat.addEventListener('change', (e) => { state.settings.autoPattern = e.target.checked; save(); toast(e.target.checked ? 'Auto-pattern on' : 'Auto-pattern off', e.target.checked ? '✨' : '⏸'); });
    }

    // Sync / publish (update system)
    const syncRepo = $('#syncRepo');
    if (syncRepo) {
      syncRepo.value = state.settings.sync.repo || '';
      syncRepo.placeholder = defaultRepoName() + '  (owner/repository, or just a name under your own account)';
      syncRepo.addEventListener('input', debounce((e) => { state.settings.sync.repo = e.target.value.trim(); save(); }, 300));
    }
    const syncBranch = $('#syncBranch');
    if (syncBranch) {
      syncBranch.value = state.settings.sync.branch || 'main';
      syncBranch.addEventListener('input', debounce((e) => { state.settings.sync.branch = e.target.value.trim() || 'main'; save(); }, 300));
    }
    const syncPath = $('#syncPath');
    if (syncPath) {
      syncPath.value = state.settings.sync.path || 'lumen-data.json';
      syncPath.addEventListener('input', debounce((e) => { state.settings.sync.path = e.target.value.trim() || 'lumen-data.json'; save(); }, 300));
    }
    const syncToken = $('#syncToken');
    if (syncToken) {
      syncToken.value = state.settings.sync.token || '';
      // v1.3.15 — every change is stored at once, together with a second
      // copy under its own key. A token is no longer lost to a quick
      // close, a reload, or a failed write of the larger pages record.
      const keepToken = () => {
        state.settings.sync.token = syncToken.value.trim();
        persistSecrets();
        save();
        paintTokenState();
        const signin = $('#syncSigninBtn');
        if (signin) signin.hidden = !(state.settings.sync.token && state.settings.sync.siteUrl);
      };
      syncToken.addEventListener('input', keepToken);
      syncToken.addEventListener('change', keepToken);
      paintTokenState();
    }
    const syncSigninBtn = $('#syncSigninBtn');
    if (syncSigninBtn) syncSigninBtn.addEventListener('click', copySigninLink);
    const syncPill = $('#statusSync');
    if (syncPill) syncPill.addEventListener('click', openSyncPanel);
    // Show / hide the token (a paste is easy to get wrong blind)
    const syncEye = $('#syncTokenEye');
    if (syncEye && syncToken) {
      syncEye.addEventListener('click', () => {
        const show = syncToken.type === 'password';
        syncToken.type = show ? 'text' : 'password';
        syncEye.textContent = show ? 'Hide' : 'Show';
        syncEye.setAttribute('aria-pressed', String(show));
        syncEye.setAttribute('aria-label', show ? 'Hide the token' : 'Show the token');
        syncToken.focus();
      });
    }
    const syncVisBtns = $$('[data-sync-visibility]');
    const paintSyncVis = () => syncVisBtns.forEach(b => b.setAttribute('aria-pressed', String((b.dataset.syncVisibility === 'private') === !!state.settings.sync.private)));
    syncVisBtns.forEach(b => b.addEventListener('click', () => {
      state.settings.sync.private = b.dataset.syncVisibility === 'private';
      // GitHub Pages on a private repository needs a paid plan - do not promise it by default
      if (state.settings.sync.private && state.settings.sync.pages) {
        state.settings.sync.pages = false;
        if ($('#syncPages')) $('#syncPages').checked = false;
      }
      paintSyncVis();
      save();
    }));
    paintSyncVis();
    const syncPages = $('#syncPages');
    if (syncPages) {
      syncPages.checked = !!state.settings.sync.pages;
      syncPages.addEventListener('change', (e) => { state.settings.sync.pages = e.target.checked; save(); });
    }
    const syncPublishBtn = $('#syncPublishBtn');
    if (syncPublishBtn) syncPublishBtn.addEventListener('click', publishToGitHub);
    if (syncPublishBtn) syncPublishBtn.addEventListener('keydown', (e) => { if (e.key === 'Enter') syncPublishBtn.click(); });
    syncPublishedState();
    const syncCheckBtn = $('#syncCheckBtn');
    if (syncCheckBtn) syncCheckBtn.addEventListener('click', () => checkForUpdates(true));

    // AI settings
    const aiEndpoint = $('#aiEndpoint');
    if (aiEndpoint) {
      aiEndpoint.value = state.settings.ai.endpoint || '';
      aiEndpoint.addEventListener('input', debounce((e) => { state.settings.ai.endpoint = e.target.value.trim(); save(); }, 300));
    }
    const aiModel = $('#aiModel');
    if (aiModel) {
      aiModel.value = state.settings.ai.model || '';
      aiModel.addEventListener('input', debounce((e) => { state.settings.ai.model = e.target.value.trim(); save(); }, 300));
    }
    const aiKey = $('#aiKey');
    if (aiKey) {
      aiKey.value = state.settings.ai.key || '';
      aiKey.addEventListener('input', debounce((e) => { state.settings.ai.key = e.target.value.trim(); persistSecrets(); save(); }, 300));
      aiKey.addEventListener('change', () => { state.settings.ai.key = aiKey.value.trim(); persistSecrets(); save(); });
    }

    // Online / offline indicator. A save that could not be pushed while
    // offline is pushed the moment the connection is back.
    updateNetStatus();
    window.addEventListener('online', () => {
      updateNetStatus();
      if (syncState.whenOnline) { syncState.whenOnline = false; saveAndPush(); }
    });
    window.addEventListener('offline', updateNetStatus);

    // Storage stats
    updateStorageStats();

    // v1.3.15 — a published site reads its data file when it opens and shows
    // the newest version (nothing happens on a local file).
    setTimeout(bootSiteSync, 300);
    // Optional: also ask GitHub for a newer version when the page opens
    if (state.settings.sync && state.settings.sync.auto && navigator.onLine) {
      setTimeout(() => checkForUpdates(false), 1800);
    }

    // Search
    $('#searchInput').addEventListener('input', debounce((e) => renderSearch(e.target.value), 150));
    $('#searchInput').addEventListener('focus', (e) => { if (e.target.value) renderSearch(e.target.value); });
    $('#searchInput').addEventListener('keydown', (e) => {
      const results = $$('.search-result');
      if (e.key === 'ArrowDown') { e.preventDefault(); searchActiveIndex = Math.min(searchActiveIndex + 1, results.length - 1); updateSearchActive(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); searchActiveIndex = Math.max(searchActiveIndex - 1, 0); updateSearchActive(); }
      if (e.key === 'Enter') { e.preventDefault(); if (results[searchActiveIndex]) { go(results[searchActiveIndex].dataset.page); $('#searchInput').value = ''; closeSearch(); } }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-wrap') && !e.target.closest('.search-results')) closeSearch();
    });
    $('#openSearchBtn').addEventListener('click', openSearch);
    window.addEventListener('resize', debounce(onWindowResize, 150));

    // Command palette
    $('#cmdInput').addEventListener('input', (e) => { cmdActiveIndex = 0; renderCmd(e.target.value); });
    $('#cmdInput').addEventListener('keydown', (e) => {
      const items = $$('.cmd-item');
      if (e.key === 'ArrowDown') { e.preventDefault(); cmdActiveIndex = Math.min(cmdActiveIndex + 1, items.length - 1); updateCmdActive(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); cmdActiveIndex = Math.max(cmdActiveIndex - 1, 0); updateCmdActive(); }
      if (e.key === 'Enter') { e.preventDefault(); if (items[cmdActiveIndex]) items[cmdActiveIndex].click(); }
    });
    $('#cmdOverlay').addEventListener('click', (e) => { if (e.target.id === 'cmdOverlay') closeCmd(); });
    // Visible close buttons (Esc already worked — now there's a button too)
    const closeCmdBtn = $('#closeCmdBtn');
    if (closeCmdBtn) closeCmdBtn.addEventListener('click', closeCmd);

    // Image zoom close
    $('#zoomOverlay').addEventListener('click', closeZoom);
    const zoomCloseBtn = $('#zoomClose');
    if (zoomCloseBtn) zoomCloseBtn.addEventListener('click', (e) => { e.stopPropagation(); closeZoom(); });

    // Back to top
    $('#content').addEventListener('scroll', debounce(() => {
      const btn = $('#backToTop');
      if ($('#content').scrollTop > 400) btn.classList.add('visible');
      else btn.classList.remove('visible');
      updateActiveTOC();
    }, 100));
    $('#backToTop').addEventListener('click', () => $('#content').scrollTo({ top: 0, behavior: 'smooth' }));

    // Keyboard
    document.addEventListener('keydown', handleKeydown);

    // Hash routing
    window.addEventListener('hashchange', () => {
      const hash = window.location.hash.slice(1);
      const [pageId, anchor] = hash.split(',');
      if (pageId && state.pages.find(p => p.id === pageId)) {
        if (pageId !== state.currentPageId) go(pageId, anchor);
        else if (anchor) scrollToAnchor(decodeURIComponent(anchor)); // heading link on the current page
      }
    });

    // Drag & drop markdown files
    document.addEventListener('dragover', (e) => { e.preventDefault(); });
    document.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files.length) handleFileImport(e.dataTransfer.files);
    });

    // v1.2.1 — top bar overflow menu, drawer scrim, dialogs, editor state
    $('#moreBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleMoreMenu(); });
    document.addEventListener('click', (e) => {
      const menu = $('#moreMenu');
      if (menu.classList.contains('open') && !e.target.closest('#moreMenu') && !e.target.closest('#moreBtn')) toggleMoreMenu(false);
    });
    $('#sidebarScrim').addEventListener('click', () => toggleSidebar(false));
    $('#openShortcutsBtn').addEventListener('click', openShortcuts);
    $('#hintBtn').addEventListener('click', openShortcuts);
    $('#closeShortcuts').addEventListener('click', () => closeModal('shortcutsModal'));
    $('#shortcutsModal').addEventListener('click', (e) => { if (e.target.id === 'shortcutsModal') closeModal('shortcutsModal'); });
    $('#confirmOk').addEventListener('click', () => settleConfirm(true));
    $('#confirmCancel').addEventListener('click', () => settleConfirm(false));
    $('#confirmX').addEventListener('click', () => settleConfirm(false));
    $('#confirmModal').addEventListener('click', (e) => { if (e.target.id === 'confirmModal') settleConfirm(false); });
    $('#exitReadingMode').addEventListener('click', () => toggleReadingMode(false));
    $$('.mode-btn').forEach(b => b.addEventListener('click', () => setEditorPane(b.dataset.pane)));
    // Unsaved-change indicator for every editor field
    ['editorTitle', 'editorIcon', 'editorSection', 'editorCreated', 'editorUpdated'].forEach(id => document.getElementById(id).addEventListener('input', refreshEditorDirty));
    editorText.addEventListener('input', refreshEditorDirty);
    // v1.3.2 — auto-pattern: rewrite recognized patterns in the source text
    // v1.3.3 — pattern SUGGESTION: ghost hint + Tab to accept, Esc to dismiss.
    // Nothing rewrites the text on its own; a wrapper deleted by the user
    // never comes back unless they accept the hint again.
    // v1.3.10 — the list is recalculated on every keystroke, with no wait
    // (it used to appear 350 ms after the last key). The work is small now:
    // the caret's own line and a word list that is read once, not per key.
    // An IME composition is left alone until the composed text is final.
    const AP_TYPING_INPUTS = new Set(['insertText', 'insertLineBreak', 'insertParagraph', 'deleteContentBackward',
      'deleteContentForward', 'deleteWordBackward', 'deleteWordForward', 'deleteByCut']);
    editorText.addEventListener('input', (e) => {
      if (e.isComposing) return;
      if (!AP_TYPING_INPUTS.has(e.inputType)) rereadDocDictionary(); // paste, drop, undo, replace…
      refreshAutoPattern();
      scheduleDictRefresh();
    });
    editorText.addEventListener('compositionend', () => { rereadDocDictionary(); refreshAutoPattern(); });
    editorText.addEventListener('keyup', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) refreshAutoPattern();
    });
    editorText.addEventListener('click', () => refreshAutoPattern());
    editorText.addEventListener('blur', () => setTimeout(dismissAutoPattern, 120));
    // the list follows the caret line when the editor scrolls, resizes, or is
    // still sliding into place right after it opened
    editorText.addEventListener('scroll', placeAutoPatternList);
    window.addEventListener('resize', placeAutoPatternList);
    if (window.ResizeObserver) new ResizeObserver(placeAutoPatternList).observe(editorText);
    editorText.addEventListener('keydown', (e) => {
      if ((e.key === 'Tab' || e.key === 'Escape') && apItems.length) e.preventDefault();
      if (e.key === 'Tab' && apItems.length) acceptAutoPattern();
      else if (e.key === 'Escape' && apItems.length) { dismissAutoPattern(); e.stopPropagation(); }
      else if (e.key === 'ArrowDown' && apItems.length) { e.preventDefault(); apMove(1); }
      else if (e.key === 'ArrowUp' && apItems.length) { e.preventDefault(); apMove(-1); }
    });
    // Enter in the title moves on to the text instead of submitting nothing
    $('#editorTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editorText.focus(); } });
    // Leaving the page with unsaved edits asks first
    window.addEventListener('beforeunload', (e) => {
      if (editorIsDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
    // Keep Tab inside the topmost dialog while one is open
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const confirmEl = $('#confirmModal');
      const top = confirmEl.classList.contains('open') ? confirmEl
        : document.querySelector('.modal-overlay.open, .cmd-overlay.open, .zoom-overlay.open, .grid-view.open, .editor-overlay.open');
      if (!top || top.contains(document.activeElement)) return;
      const first = visibleFocusable(top);
      if (first) { e.preventDefault(); first.focus({ preventScroll: true }); }
    });
    $('#searchKbd').textContent = isMac ? '⌘K' : 'Ctrl K';

    // Start
    const initialHash = window.location.hash.slice(1);
    const initialPageId = initialHash && state.pages.find(p => p.id === initialHash.split(',')[0]) ? initialHash.split(',')[0] : state.pages[0].id;
    go(initialPageId);

    // Hide loading
    setTimeout(() => $('#loading').classList.add('hidden'), 400);
  }

  function updateSearchActive() {
    const els = $$('.search-result');
    els.forEach((el, i) => el.classList.toggle('active', i === searchActiveIndex));
    // Keep the keyboard-selected result in view (fixes "arrow down scrolls out of sight")
    if (els[searchActiveIndex]) els[searchActiveIndex].scrollIntoView({ block: 'nearest' });
  }
  function updateCmdActive() {
    const els = $$('.cmd-item');
    els.forEach((el, i) => el.classList.toggle('active', i === cmdActiveIndex));
    // Keep the keyboard-selected command in view (fixes "arrow down scrolls out of sight")
    if (els[cmdActiveIndex]) els[cmdActiveIndex].scrollIntoView({ block: 'nearest' });
  }

