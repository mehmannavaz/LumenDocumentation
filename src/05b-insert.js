
  // ================================================================
  // v1.3.15 — INSERT GALLERY ("Extra" in the editor toolbar)
  //
  // Every block Lumen can render, each with a ready example: cards,
  // callouts, tables, images and video, diagrams, data tables, formulas,
  // badges and keys. A field at the top finds a block by name; the
  // arrow keys move through the list and Enter inserts. The example
  // lands at the caret, its first placeholder selected, so typing
  // replaces it. Blocks that need a file (image, video, audio, PDF, an
  // HTML page) open the file picker for exactly that kind of file.
  // ================================================================
  const INSERT_CATS = [
    { id: 'all', name: 'All' },
    { id: 'layout', name: 'Layout' },
    { id: 'callout', name: 'Callouts' },
    { id: 'media', name: 'Media' },
    { id: 'diagram', name: 'Diagrams' },
    { id: 'data', name: 'Data & code' },
    { id: 'text', name: 'Text' },
  ];
  const FENCE = '```';
  const PIC = (n) => 'https://picsum.photos/800/450?random=' + n;
  // make(selected) returns { text, ph }: the example and the text to
  // select afterwards (typing then replaces it). `block` examples are
  // placed on lines of their own with a blank line around them.
  const INSERT_ITEMS = [
    // ---- Layout ----
    { id: 'card-grid', cat: 'layout', icon: '▦', name: 'Card grid', block: true, code: ':::card-grid', keys: 'cards card grid box panel',
      desc: 'Cards side by side that wrap on narrow screens.',
      make: (sel) => ({ ph: sel ? '' : 'First card', text:
        '\n:::card-grid\n'
        + ':::card ' + (sel || 'First card') + '\nA short text for this card. **Bold**, [links](https://example.com) and lists work inside.\n:::\n'
        + ':::card Second card\n- A point\n- Another point\n[badge:info:Badge inside]\n:::\n'
        + ':::\n' }) },
    { id: 'card-grid-media', cat: 'layout', icon: '▤', name: 'Cards with images', block: true, code: ':::card-grid + ![…](…)', keys: 'cards pictures photo gallery',
      desc: 'Cards with an image on top, a title and a line of text.',
      make: () => ({ ph: '', text:
        '\n:::card-grid\n'
        + ':::card First card\n![First picture](' + PIC(1) + ')\n**A title** and a line of text under the picture.\n:::\n'
        + ':::card Second card\n![Second picture](' + PIC(2) + ')\n[badge:success:New] Another card with an image.\n:::\n'
        + ':::\n' }) },
    { id: 'table', cat: 'layout', icon: '⊞', name: 'Table', block: true, code: '| a | b |', keys: 'table columns rows grid',
      desc: 'A table with a header row.',
      make: () => ({ ph: 'Header 1', text:
        '\n| Header 1 | Header 2 | Header 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n| Cell 4   | Cell 5   | Cell 6   |\n' }) },
    { id: 'steps', cat: 'layout', icon: '№', name: 'Numbered steps', block: true, code: '1. 2. 3.', keys: 'steps ordered list how to tutorial',
      desc: 'A numbered list for step-by-step instructions.',
      make: () => ({ ph: 'First step', text:
        '\n1. **First step** — what to do first.\n2. **Second step** — what follows.\n3. **Third step** — the last thing to do.\n' }) },
    { id: 'details', cat: 'layout', icon: '▸', name: 'Collapsible section', block: true, code: '<details>', keys: 'details summary fold hidden expandable',
      desc: 'Text that stays folded until the reader opens it.',
      make: () => ({ ph: 'More details', text:
        '\n<details>\n<summary>More details</summary>\n\nText that is hidden until the reader opens it.\n\n</details>\n' }) },

    // ---- Callouts ----
    { id: 'callout-tip', cat: 'callout', icon: '✓', name: 'Tip', block: true, code: ':::tip', keys: 'tip hint advice help',
      desc: 'A green note with a helpful hint.',
      make: (sel) => ({ ph: sel ? '' : 'A helpful tip for the reader.', text: '\n:::tip\n' + (sel || 'A helpful tip for the reader.') + '\n:::\n' }) },
    { id: 'callout-info', cat: 'callout', icon: 'i', name: 'Note', block: true, code: ':::info', keys: 'info note notice blue',
      desc: 'A blue note with background information.',
      make: (sel) => ({ ph: sel ? '' : 'Background information.', text: '\n:::info\n' + (sel || 'Background information.') + '\n:::\n' }) },
    { id: 'callout-warning', cat: 'callout', icon: '!', name: 'Warning', block: true, code: ':::warning', keys: 'warning caution attention yellow',
      desc: 'A yellow warning: something to be careful about.',
      make: (sel) => ({ ph: sel ? '' : 'Be careful: this changes the result.', text: '\n:::warning\n' + (sel || 'Be careful: this changes the result.') + '\n:::\n' }) },
    { id: 'callout-danger', cat: 'callout', icon: '✕', name: 'Important', block: true, code: ':::danger', keys: 'danger important error red stop',
      desc: 'A red note for something that must not be missed.',
      make: (sel) => ({ ph: sel ? '' : 'This removes the saved data.', text: '\n:::danger\n' + (sel || 'This removes the saved data.') + '\n:::\n' }) },
    { id: 'callout-quote', cat: 'callout', icon: '❝', name: 'Quote', block: true, code: ':::quote', keys: 'quote saying citation',
      desc: 'A highlighted quotation.',
      make: (sel) => ({ ph: sel ? '' : 'A sentence worth repeating.', text: '\n:::quote\n' + (sel || 'A sentence worth repeating.') + '\n:::\n' }) },

    // ---- Media ----
    { id: 'image-file', cat: 'media', icon: '🖼', name: 'Image from a file', pick: 'image/*', code: '![name](file://…)', keys: 'image picture photo upload screenshot png jpg',
      desc: 'Pick an image; it is stored inside the documentation.' },
    { id: 'image-url', cat: 'media', icon: '⛶', name: 'Image by address', code: '![alt](https://…)', keys: 'image picture url link',
      desc: 'An image from a web address.',
      make: () => ({ ph: 'Describe the image', text: '![Describe the image](' + PIC(3) + ')' }) },
    { id: 'slider', cat: 'media', icon: '▣', name: 'Image slider', block: true, code: ':::slider', keys: 'slider carousel slideshow images gallery',
      desc: 'Pictures the reader can page through.',
      make: () => ({ ph: '', text:
        '\n:::slider\n![First picture](' + PIC(4) + ')\n![Second picture](' + PIC(5) + ')\n![Third picture](' + PIC(6) + ')\n:::\n' }) },
    { id: 'tour', cat: 'media', icon: '📷', name: 'Screenshot walkthrough', block: true, code: ':::tour', keys: 'tour walkthrough screenshot steps hotspots click',
      desc: 'Screenshots with clickable spots that jump to a step.',
      make: () => ({ ph: '', text:
        '\n:::tour\n![Step 1 — click the marked spot to go on](' + PIC(7) + ') 40%,60 -> 2\n![Step 2 — the next screen](' + PIC(8) + ')\n:::\n' }) },
    { id: 'embed', cat: 'media', icon: '🌐', name: 'Embed a web page', block: true, code: ':::embed', keys: 'embed iframe page website youtube video external',
      desc: 'Another web page shown inside this page.',
      make: () => ({ ph: 'https://www.youtube.com/embed/aqz-KE-bpKQ', text: '\n:::embed\nhttps://www.youtube.com/embed/aqz-KE-bpKQ\n:::\n' }) },
    { id: 'html-file', cat: 'media', icon: '⌘', name: 'Embed an HTML file', pick: '.html,.htm,text/html', code: ':::embed file://…', keys: 'html embed file live page upload',
      desc: 'An HTML file shown as a live page inside this one.' },
    { id: 'pdf', cat: 'media', icon: '📑', name: 'PDF viewer', pick: 'application/pdf,.pdf', code: ':::pdf file://…', keys: 'pdf document viewer upload file',
      desc: 'A PDF with Open and Download buttons.' },
    { id: 'video', cat: 'media', icon: '▶', name: 'Video', pick: 'video/*', code: '<video controls src="file://…">', keys: 'video player movie film mp4 webm upload',
      desc: 'A video with the built-in player.' },
    { id: 'audio', cat: 'media', icon: '♪', name: 'Audio', pick: 'audio/*', code: '<audio controls src="file://…">', keys: 'audio sound music mp3 upload',
      desc: 'An audio recording with a play button.' },

    // ---- Diagrams ----
    { id: 'flow', cat: 'diagram', icon: '⬡', name: 'Flowchart', block: true, code: ':::flow', keys: 'flow flowchart diagram chart process',
      desc: 'Boxes and arrows: four shapes, four directions.',
      make: () => ({ ph: '', text:
        '\n:::flow\nSTART[Start]\nCHECK{Ready?}\nLOAD<Load config>\nSAVE(Save result)\nSTART > CHECK\nCHECK v LOAD | yes\nCHECK > SAVE | no\nLOAD > SAVE\n:::\n' }) },
    { id: 'mermaid', cat: 'diagram', icon: '◊', name: 'Mermaid diagram', block: true, code: FENCE + 'mermaid', keys: 'mermaid graph diagram chart',
      desc: 'A diagram written in the Mermaid language.',
      make: () => ({ ph: '', text:
        '\n' + FENCE + 'mermaid\ngraph TD\n  A[Start] --> B{Decision}\n  B -->|Yes| C[Action 1]\n  B -->|No| D[Action 2]\n  C --> E[End]\n  D --> E\n' + FENCE + '\n' }) },
    { id: 'mermaid-sequence', cat: 'diagram', icon: '⇅', name: 'Sequence diagram', block: true, code: FENCE + 'mermaid sequenceDiagram', keys: 'sequence messages mermaid diagram',
      desc: 'Messages exchanged between participants, over time.',
      make: () => ({ ph: '', text:
        '\n' + FENCE + 'mermaid\nsequenceDiagram\n  participant App\n  participant API\n  App->>API: GET /pages\n  API-->>App: 200 OK (pages)\n  Note over App: Show the list\n' + FENCE + '\n' }) },
    { id: 'mermaid-pie', cat: 'diagram', icon: '◔', name: 'Pie chart', block: true, code: FENCE + 'mermaid pie', keys: 'pie chart percent share mermaid',
      desc: 'Shares of a whole as a pie chart.',
      make: () => ({ ph: '', text:
        '\n' + FENCE + 'mermaid\npie title Time spent\n  "Writing" : 40\n  "Reviewing" : 25\n  "Publishing" : 20\n  "Other" : 15\n' + FENCE + '\n' }) },

    // ---- Data & code ----
    { id: 'code', cat: 'data', icon: '⌨', name: 'Code block', block: true, code: FENCE + 'js', keys: 'code snippet source program highlight',
      desc: 'Source code with colours and a Copy button.',
      make: (sel) => ({ ph: sel ? '' : '// code here', text: '\n' + FENCE + 'js\n' + (sel || '// code here') + '\n' + FENCE + '\n' }) },
    { id: 'curl', cat: 'data', icon: '⇄', name: 'Executable request', block: true, code: FENCE + 'curl', keys: 'curl fetch request api run http rest',
      desc: 'An HTTP request the reader can run with one click.',
      make: () => ({ ph: '', text:
        '\n' + FENCE + 'curl\nGET https://api.github.com/repos/markedjs/marked\n' + FENCE + '\n' }) },
    { id: 'datatable', cat: 'data', icon: '≣', name: 'Data table', block: true, code: FENCE + 'datatable', keys: 'data table csv sort filter search',
      desc: 'A table the reader can sort, filter and search.',
      make: () => ({ ph: '', text:
        '\n' + FENCE + 'datatable\nName,Role,City\nAda Lovelace,Engineer,London\nAlan Turing,Mathematician,Manchester\nGrace Hopper,Admiral,New York\n' + FENCE + '\n' }) },
    { id: 'swagger', cat: 'data', icon: '☰', name: 'OpenAPI / Swagger', block: true, code: ':::swagger', keys: 'swagger openapi api rest spec endpoints',
      desc: 'A REST API description rendered as endpoint cards.',
      make: () => ({ ph: 'Pet API', text:
        '\n:::swagger\n{\n  "openapi": "3.0.0",\n  "info": { "title": "Pet API", "version": "1.0.0" },\n  "paths": {\n    "/pets": {\n      "get": { "summary": "List pets", "responses": { "200": { "description": "OK" } } }\n    }\n  }\n}\n:::\n' }) },
    { id: 'math-block', cat: 'data', icon: '∑', name: 'Formula (block)', block: true, code: '$$ … $$', keys: 'math formula latex equation katex',
      desc: 'A formula on a line of its own.',
      make: (sel) => ({ ph: sel ? '' : 'E = mc^2', text: '\n$$\n' + (sel || 'E = mc^2') + '\n$$\n' }), after: 'math' },
    { id: 'math-inline', cat: 'data', icon: '𝑥', name: 'Formula (inline)', code: '$…$', keys: 'math formula latex inline katex',
      desc: 'A formula inside a sentence.',
      make: (sel) => ({ ph: sel ? '' : 'a^2 + b^2 = c^2', text: '$' + (sel || 'a^2 + b^2 = c^2') + '$' }), after: 'math' },

    // ---- Text ----
    { id: 'badge', cat: 'text', icon: '🏷', name: 'Badge', code: '[badge:type:Label]', keys: 'badge label pill tag status',
      desc: 'A small coloured label.',
      make: (sel) => ({ ph: sel ? '' : 'Label', text: '[badge:success:' + (sel || 'Label') + ']' }) },
    { id: 'kbd', cat: 'text', icon: '⌘', name: 'Keyboard keys', code: '[kbd:Ctrl+S]', keys: 'keyboard key shortcut kbd',
      desc: 'Keys shown as they look on a keyboard.',
      make: () => ({ ph: 'Ctrl+S', text: '[kbd:Ctrl+S]' }) },
    { id: 'date', cat: 'text', icon: '📅', name: 'Date', code: 'Date(…)', keys: 'date day calendar chip',
      desc: 'A date shown as a chip, in the reader\'s calendar.',
      make: () => ({ ph: '2026-12-13', text: 'Date(2026-12-13)' }) },
    { id: 'time', cat: 'text', icon: '⏱', name: 'Time', code: 'Time(…)', keys: 'time clock hour chip',
      desc: 'A time of day shown as a chip.',
      make: () => ({ ph: '13:30', text: 'Time(13:30)' }) },
    { id: 'page-link', cat: 'text', icon: '📄', name: 'Link to a page', code: '[title](page://id)', keys: 'link page internal navigate',
      desc: 'A link to another page of this documentation.',
      // After this click has finished: a click anywhere else closes that list
      action: () => { closeInsertGallery(false); setTimeout(togglePageLinkDropdown, 0); } },
    { id: 'task-list', cat: 'text', icon: '☑', name: 'Task list', block: true, code: '- [ ]', keys: 'task todo checkbox list check',
      desc: 'A list with check boxes.',
      make: () => ({ ph: 'First task', text: '\n- [ ] First task\n- [ ] Second task\n- [x] A finished task\n' }) },
    { id: 'blockquote', cat: 'text', icon: '❝', name: 'Blockquote', block: true, code: '> text', keys: 'quote blockquote citation',
      desc: 'A quotation in the usual markdown form.',
      make: (sel) => ({ ph: sel ? '' : 'A sentence someone said.', text: '\n> ' + (sel || 'A sentence someone said.') + '\n' }) },
    { id: 'hr', cat: 'text', icon: '―', name: 'Divider', block: true, code: '---', keys: 'hr divider line separator rule',
      desc: 'A horizontal line between sections.',
      make: () => ({ ph: '', text: '\n---\n' }) },
  ];

  const insertState = { cat: 'all', query: '', active: 0 };

  function buildInsertGallery() {
    const root = $('#insertGallery');
    if (!root || root.dataset.built) return;
    root.dataset.built = '1';
    root.innerHTML =
      '<div class="insert-head">'
      + '<span class="insert-title" aria-hidden="true">＋</span>'
      + '<input type="search" class="insert-search" id="insertSearch" placeholder="Find a block: cards, table, video, formula…" aria-label="Find a block" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="insertGrid" aria-autocomplete="list">'
      + '<button class="insert-close" type="button" id="insertClose" aria-label="Close">✕</button>'
      + '</div>'
      + '<div class="insert-cats" id="insertCats" role="tablist" aria-label="Block groups">'
      + INSERT_CATS.map(c => '<button class="insert-cat" type="button" role="tab" data-cat="' + c.id + '" aria-selected="' + (c.id === 'all') + '">' + c.name + '</button>').join('')
      + '</div>'
      + '<div class="insert-grid" id="insertGrid" role="listbox" aria-label="Blocks">'
      + INSERT_ITEMS.map((item, i) =>
        '<button class="insert-item" type="button" role="option" id="insert-item-' + i + '" data-id="' + item.id + '" data-cat="' + item.cat + '" aria-selected="false">'
        + '<span class="insert-icon" aria-hidden="true">' + item.icon + '</span>'
        + '<span class="insert-text"><span class="insert-name">' + escapeHtml(item.name) + '</span>'
        + '<span class="insert-desc">' + escapeHtml(item.desc) + '</span>'
        + '<code class="insert-code">' + escapeHtml(item.code) + '</code></span>'
        + '</button>').join('')
      + '</div>'
      + '<div class="insert-empty" id="insertEmpty" hidden>Nothing matches. Try another word.</div>'
      + '<div class="insert-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> insert</span><span><kbd>Esc</kbd> close</span></div>';

    $('#insertSearch').addEventListener('input', (e) => {
      insertState.query = e.target.value;
      filterInsertItems();
    });
    $('#insertCats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      // Back to the search, so the arrow keys go on working after a group is chosen
      if (b) { insertState.cat = b.dataset.cat; filterInsertItems(); $('#insertSearch').focus({ preventScroll: true }); }
    });
    $('#insertClose').addEventListener('click', () => closeInsertGallery());
    $('#insertGrid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) insertExample(b.dataset.id);
    });
    $('#insertGrid').addEventListener('pointermove', (e) => {
      const b = e.target.closest('.insert-item:not([hidden])');
      if (b) setActiveInsertItem(INSERT_ITEMS.findIndex(i => i.id === b.dataset.id), false);
    });
    root.addEventListener('keydown', insertGalleryKeys);
  }

  // Which blocks are shown: the chosen group, then the words typed
  function filterInsertItems() {
    const q = insertState.query.trim().toLowerCase();
    let first = -1, n = 0;
    INSERT_ITEMS.forEach((item, i) => {
      const el = $('#insertGallery [data-id="' + item.id + '"]');
      if (!el) return;
      const hay = (item.name + ' ' + item.desc + ' ' + item.code + ' ' + (item.keys || '')).toLowerCase();
      const show = (insertState.cat === 'all' || item.cat === insertState.cat) && (!q || q.split(/\s+/).every(w => hay.includes(w)));
      el.hidden = !show;
      if (show) { if (first < 0) first = i; n++; }
    });
    $$('#insertCats [data-cat]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.cat === insertState.cat)));
    $('#insertEmpty').hidden = n > 0;
    setActiveInsertItem(first < 0 ? -1 : first, false);
  }
  function setActiveInsertItem(index, scroll) {
    insertState.active = index;
    let shown = -1;
    INSERT_ITEMS.forEach((item, i) => {
      const el = $('#insertGallery [data-id="' + item.id + '"]');
      if (!el) return;
      const on = i === index;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', String(on));
      if (on) {
        shown = [...el.parentElement.children].filter(c => !c.hidden).indexOf(el);
        if (scroll !== false) el.scrollIntoView({ block: 'nearest' });
      }
    });
    // The search field names the highlighted block (what a screen reader reads)
    const search = $('#insertSearch');
    if (search && index >= 0 && shown >= 0) search.setAttribute('aria-activedescendant', 'insert-item-' + index);
    return shown;
  }
  function moveInsertItem(step) {
    let i = insertState.active;
    for (let n = 0; n < INSERT_ITEMS.length; n++) {
      i = (i + step + INSERT_ITEMS.length) % INSERT_ITEMS.length;
      const el = $('#insertGallery [data-id="' + INSERT_ITEMS[i].id + '"]');
      if (el && !el.hidden) { setActiveInsertItem(i, true); return; }
    }
  }
  function insertGalleryKeys(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); moveInsertItem(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); moveInsertItem(-1); }
    else if (e.key === 'Enter' && e.target.id === 'insertSearch') {
      // Enter in the search inserts the highlighted block; on a group chip or
      // the close button it does what that button says
      e.preventDefault(); e.stopPropagation();
      const item = INSERT_ITEMS[insertState.active];
      if (item) insertExample(item.id);
    }
  }

  function placeInsertGallery() {
    const root = $('#insertGallery');
    const overlay = $('#editorOverlay');
    const o = overlay.getBoundingClientRect();
    const btn = $('#tbInsert').getBoundingClientRect();
    const width = Math.max(280, Math.min(680, o.width - 20));
    root.style.width = width + 'px';
    // Under the toolbar when it is visible; otherwise at the top of the editor
    const top = $('#editorToolbar').classList.contains('hidden') ? 10 : Math.max(10, Math.min(btn.bottom, o.bottom - 200) - o.top + 8);
    root.style.top = top + 'px';
    root.style.left = ((o.width - width) / 2) + 'px';
    root.style.maxHeight = Math.max(220, o.height - top - 12) + 'px';
  }
  function openInsertGallery() {
    buildInsertGallery();
    const root = $('#insertGallery');
    insertState.query = '';
    insertState.cat = 'all';
    const search = $('#insertSearch');
    if (search) search.value = '';
    filterInsertItems();
    placeInsertGallery();
    root.classList.add('open');
    $('#tbInsert').setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      // The search takes the focus, unless the pointer already moved it into the panel
      if (root.classList.contains('open') && search && !root.contains(document.activeElement)) search.focus({ preventScroll: true });
    }, 40);
  }
  function closeInsertGallery(refocus) {
    const root = $('#insertGallery');
    if (!root || !root.classList.contains('open')) return;
    root.classList.remove('open');
    const btn = $('#tbInsert');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (refocus !== false) { const ta = $('#editorText'); if (ta) ta.focus(); }
  }
  function toggleInsertGallery() {
    if ($('#insertGallery').classList.contains('open')) closeInsertGallery();
    else openInsertGallery();
  }
  function initInsertGallery() {
    const btn = $('#tbInsert');
    if (!btn) return;
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggleInsertGallery(); });
    // A click anywhere else closes it
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#insertGallery') && !e.target.closest('#tbInsert')) closeInsertGallery(false);
    });
    window.addEventListener('resize', () => { if ($('#insertGallery').classList.contains('open')) placeInsertGallery(); });
  }

  // The file picker for one kind of file; the chosen file goes through the
  // usual upload, which writes the right markup at the caret
  function pickFile(accept) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = (e) => { if (e.target.files && e.target.files.length) handleFileDrop(e.target.files); };
    input.click();
  }

  // Put a ready example into the editor
  function insertEditorText(text, ph, block) {
    const ta = $('#editorText');
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    let before = ta.value.slice(0, start);
    const after = ta.value.slice(end);
    if (block) {
      // On lines of its own, with a blank line before and after
      text = text.replace(/^\n+|\n+$/g, '');
      if (before.length && !/\n\s*\n$/.test(before)) before += /\n$/.test(before) ? '\n' : '\n\n';
      if (after.length && !/^\s*\n/.test(after)) text += '\n\n';
      else if (after.length) text += '\n';
    }
    ta.value = before + text + after;
    const base = before.length;
    if (ph) {
      const at = text.indexOf(ph);
      if (at >= 0) { ta.selectionStart = base + at; ta.selectionEnd = base + at + ph.length; }
      else ta.selectionStart = ta.selectionEnd = base + text.length;
    } else {
      ta.selectionStart = ta.selectionEnd = base + text.length;
    }
    ta.focus();
    updateEditorPreview();
  }
  function insertExample(id) {
    const item = INSERT_ITEMS.find(i => i.id === id);
    if (!item) return false;
    if (!$('#editorOverlay').classList.contains('open')) openEditor(state.currentPageId);
    if (item.pick) { closeInsertGallery(false); pickFile(item.pick); return true; }
    if (item.action) { item.action(); return true; }
    const ta = $('#editorText');
    if (!ta) return false;
    const selected = ta.value.substring(ta.selectionStart, ta.selectionEnd).trim();
    const made = item.make(selected);
    closeInsertGallery(false);
    insertEditorText(made.text, made.ph, !!item.block);
    if (item.after === 'math' && !katexLoaded) ensureKatexLoaded().then(updateEditorPreview);
    return true;
  }
