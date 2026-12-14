  // ================================================================
  // v1.3.15 — PUBLISH & SYNC (GitHub)
  //
  // What is where:
  //   index.html        the application itself, with a copy of the
  //                     documentation inside as the offline fallback.
  //                     Uploaded on the first publish and whenever this
  //                     Lumen build changes — not on every save, because
  //                     it is several megabytes and changes rarely.
  //   lumen-data.json   the documentation: pages, document details,
  //                     design, look settings, bookmarks. Small, and the
  //                     only file a save normally uploads.
  //   lumen-files.json  the uploaded files (images, video, PDFs), uploaded
  //                     only when a file was added or removed.
  //
  // A published site reads lumen-data.json when it opens (see
  // bootSiteSync), so a save shows up on the site with the next visit —
  // even where GitHub Pages still holds an older copy of index.html.
  //
  // Rules the whole module keeps to:
  //   - every request has a time limit, so nothing waits for ever;
  //   - a save made while a push is running is pushed next, never dropped;
  //   - the status always ends in a clear result, on the page and in
  //     Settings, and a save that could not be pushed says why;
  //   - the token is written to this browser the moment it is typed, with
  //     a second copy under its own key, and never into a published file.
  // ================================================================
  const PUBLISH_FILE = 'lumen-data.json';
  const FILES_FILE = 'lumen-files.json';
  const SHELL_FILE = 'index.html';
  const GH_TIMEOUT = 20000;          // ordinary API calls
  const GH_UPLOAD_TIMEOUT = 120000;  // uploading a file
  const SITE_FETCH_TIMEOUT = 7000;   // the published site reading its data file
  const KEYS_KEY = 'lumen-keys';
  const SIGNIN_HASH = 'lumen-signin';
  const PAGES_POLL_MS = 4000;
  const PAGES_POLL_TRIES = 12;
  // Settings that describe how a documentation looks. They travel with it
  // (unlike, say, the viewer mode, which is a choice of the reader).
  const LOOK_KEYS = ['theme', 'accent', 'customCss', 'font', 'dir', 'density', 'dateOrder'];

  // Content signature of a documentation: a hash over everything that
  // makes it what it is. Two documentations with the same signature look
  // and read the same, so there is nothing to upload between them.
  function hashString(s) {
    let h1 = 0x811c9dc5, h2 = 0x9dc5811c;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ c, 0x5bd1e995);
      h2 ^= h2 >>> 15;
    }
    return (h1 >>> 0).toString(36) + '-' + (h2 >>> 0).toString(36);
  }
  // The fields of a page that belong to the documentation (in a fixed
  // order, so the same page always hashes the same, here and on GitHub)
  function canonicalPage(p) {
    const out = {};
    ['id', 'title', 'subtitle', 'section', 'icon', 'tags', 'dir', 'layout', 'content', 'createdAt', 'updatedAt'].forEach(k => {
      if (p[k] !== undefined && p[k] !== null && p[k] !== '') out[k] = p[k];
    });
    return out;
  }
  function contentSignature(d) {
    if (!d) return '';
    return hashString(JSON.stringify({
      pages: (d.pages || []).map(canonicalPage),
      doc: d.doc || {},
      design: d.design || null,
      bookmarks: d.bookmarks || [],
      annotations: d.annotations || {},
      files: (d.files || []).slice().sort(),
      look: LOOK_KEYS.map(k => (d.settings || {})[k]),
    }));
  }
  const filesSignature = (store) => hashString(JSON.stringify(Object.keys(store || {}).sort()));
  const localContentSignature = () => contentSignature({ ...state, files: Object.keys(fileStore) });
  const lookSignature = (s) => hashString(JSON.stringify(LOOK_KEYS.map(k => (s || {})[k])));
  // The settings that may be published: everything except the two secrets
  function publicSettings() {
    const s = { ...state.settings, sync: { ...state.settings.sync }, ai: { ...state.settings.ai } };
    delete s.sync.token;
    delete s.ai.key;
    return s;
  }
  function publishedData() {
    return {
      v: 2,
      app: LUMEN_BUILD,
      exportedAt: new Date().toISOString(),
      pages: state.pages.map(canonicalPage),
      bookmarks: state.bookmarks,
      annotations: state.annotations,
      doc: state.doc,
      design: state.design || null,
      settings: publicSettings(),
      sig: { content: localContentSignature(), files: filesSignature(fileStore) },
    };
  }

  // -------- the token and the AI key --------
  // A second copy under its own storage key. It restores a key that a
  // failed or partial settings write would otherwise have lost.
  function persistSecrets() {
    try {
      localStorage.setItem(KEYS_KEY, JSON.stringify({ github: state.settings.sync.token || '', ai: state.settings.ai.key || '', savedAt: Date.now() }));
    } catch (e) { /* reported by the status line next to the field */ }
  }
  function restoreSecrets() {
    let backup = null;
    try { backup = JSON.parse(localStorage.getItem(KEYS_KEY) || 'null'); } catch (e) { backup = null; }
    if (!backup) return;
    if (!state.settings.sync.token && backup.github) state.settings.sync.token = backup.github;
    if (!state.settings.ai.key && backup.ai) state.settings.ai.key = backup.ai;
  }
  function paintTokenState() {
    const el = $('#syncTokenState');
    const input = $('#syncToken');
    if (!el) return;
    if (!input || !input.value.trim()) { el.textContent = 'Not saved yet — the token is kept in this browser as soon as you paste it.'; el.className = 'setting-hint sync-token-state'; return; }
    let kept = false;
    try { kept = !!state.settings.sync.token && JSON.parse(localStorage.getItem(KEYS_KEY) || '{}').github === state.settings.sync.token; } catch (e) { kept = !!state.settings.sync.token; }
    el.textContent = kept ? '✓ Saved in this browser — you will not be asked for it again.' : '⚠ Could not be stored — browser storage is full or blocked. Keep a copy of the token elsewhere.';
    el.className = 'setting-hint sync-token-state ' + (kept ? 'is-ok' : 'is-err');
  }
  // A link that signs this documentation's published site in to GitHub, so
  // the token does not have to be found and pasted again there. The token
  // travels only in the part of the address that browsers never send to a
  // server, and it is removed from the address bar the moment it is used.
  function signinLink() {
    const cfg = state.settings.sync || {};
    if (!cfg.token || !cfg.siteUrl) return '';
    return cfg.siteUrl + '#' + SIGNIN_HASH + '=' + encodeURIComponent(cfg.token);
  }
  function copySigninLink() {
    const link = signinLink();
    const btn = $('#syncSigninBtn');
    if (!link) { toast('Publish once first — the link opens the published site', '⚙'); return; }
    navigator.clipboard.writeText(link).then(() => {
      toast('Sign-in link copied — open it in the browser you edit the site from. It contains your token: do not share it.', '✓');
      if (btn) { btn.textContent = '✓ Link copied'; setTimeout(() => { btn.textContent = 'Copy sign-in link for the site'; }, 2500); }
    }).catch(() => toast('Could not copy — the browser blocked the clipboard', '⚠'));
  }
  function consumeSigninLink() {
    const m = location.hash.match(/^#lumen-signin=([^&]+)/);
    if (!m) return false;
    let token = '';
    try { token = decodeURIComponent(m[1]).trim(); } catch (e) { token = ''; }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* the address bar keeps it; the token still works */ }
    if (!/^[A-Za-z0-9_]{16,255}$/.test(token)) { toast('That sign-in link is incomplete — ask for a new one from the device that published', '⚠'); return false; }
    state.settings.sync.token = token;
    persistSecrets();
    save();
    const input = $('#syncToken');
    if (input) input.value = token;
    paintTokenState();
    toast('Signed in to GitHub — saving a page now updates this site', '✓');
    return true;
  }

  // -------- talking to GitHub --------
  // Plain-language text for a GitHub API error. The token is never part of it.
  function ghErrorText(status, j) {
    const detail = [j && j.message].concat(((j && j.errors) || []).map(e => e && e.message)).filter(Boolean).join(' - ');
    if (status === 401) return 'GitHub rejected the token - it is incomplete, expired or revoked. Paste it again.';
    if (status === 403 && /rate limit/i.test(detail)) return 'GitHub rate limit reached - try again in a few minutes.';
    if (status === 403 && /not accessible|permission/i.test(detail)) return 'The token is missing a permission for this step. On GitHub, edit the token: repository permissions "Contents" and "Pages" (read & write), account permission "Repository creation".';
    if (status === 403) return 'GitHub refused the request' + (detail ? ' (' + detail + ')' : '') + '.';
    if (status === 404) return 'Not found on GitHub.';
    if (status === 409) return 'The repository changed at the same moment - publish again.';
    if (status === 422) return 'GitHub could not accept that' + (detail ? ': ' + detail : '') + '.';
    return 'GitHub API responded ' + status + (detail ? ' (' + detail + ')' : '') + '.';
  }
  // fetch() that always ends: a request that gets no answer in time is
  // stopped and reported, instead of leaving a button waiting for ever.
  async function timedFetch(url, options, timeout) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } catch (e) {
      const tooSlow = e && e.name === 'AbortError';
      throw new Error(tooSlow
        ? 'GitHub did not answer in time. Check the connection and try again.'
        : 'Cannot reach ' + url.replace(/^https?:\/\//, '').split('/')[0] + ' - check the connection (offline, or a content blocker is stopping it).');
    } finally {
      clearTimeout(timer);
    }
  }
  const ghHeaders = (cfg) => ({ Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });

  // One call to the GitHub REST API. A dropped connection or a busy server
  // gets one more try. Throws an Error whose message is already readable and
  // carries the HTTP status as .status (so callers can branch on 404).
  async function ghApi(cfg, method, path, body, opts) {
    const headers = ghHeaders(cfg);
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const timeout = (opts && opts.timeout) || GH_TIMEOUT;
    const attempt = async () => {
      let r;
      try {
        r = await timedFetch('https://api.github.com' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, timeout);
      } catch (e) {
        const err = new Error(e.message);
        err.transient = true;
        throw err;
      }
      let j = {};
      try { j = await r.json(); } catch (e) { j = {}; }
      if (!r.ok) {
        const err = new Error(ghErrorText(r.status, j));
        err.status = r.status;
        err.transient = r.status >= 500;
        throw err;
      }
      return j;
    };
    try {
      return await attempt();
    } catch (e) {
      if (!e.transient) throw e;
      await new Promise(r => setTimeout(r, 900));
      return attempt();
    }
  }
  const encodeGitPath = (p) => String(p).split('/').map(encodeURIComponent).join('/');

  // File text through the API. The raw media type works up to 100 MB; the JSON
  // form of the same call returns an empty content for files over 1 MB.
  async function ghRawFile(cfg, repo, path, branch) {
    const url = 'https://api.github.com/repos/' + repo + '/contents/' + encodeGitPath(path) + '?ref=' + encodeURIComponent(branch);
    const r = await timedFetch(url, { headers: { ...ghHeaders(cfg), Accept: 'application/vnd.github.raw+json' } }, GH_TIMEOUT);
    if (!r.ok) {
      let j = {};
      try { j = await r.json(); } catch (e) { j = {}; }
      const err = new Error(ghErrorText(r.status, j));
      err.status = r.status;
      throw err;
    }
    return r.text();
  }
  // Text from the published site's own folder (works for a visitor with no
  // token). The query part makes every request bypass cached copies, so a
  // save shows up with the next visit.
  async function siteFile(name, timeout) {
    const url = name + (name.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
    const r = await timedFetch(url, { cache: 'no-store' }, timeout || SITE_FETCH_TIMEOUT);
    if (!r.ok) {
      const err = new Error('Not found on the site (' + r.status + ').');
      err.status = r.status;
      throw err;
    }
    return r.text();
  }
  const sitePath = (name) => ('./' + String(name || '').replace(/^\/+/, '')).replace(/\/(\.\/)+/g, '/');

  function defaultRepoName() {
    const base = slugify(state.doc.name || '');
    return (/docs$/.test(base) ? base : base + '-docs') || 'lumen-docs';
  }
  // "name" (or empty) means "under the account the token belongs to";
  // "owner/name" is kept as typed.
  function normalizeRepoName(cfg, login) {
    const typed = String(cfg.repo || '').trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
    const clean = (s) => s.replace(/^\/+|\/+$/g, '');
    if (!typed) return login ? { owner: login, name: defaultRepoName() } : null;
    const slash = typed.indexOf('/');
    if (slash < 0) return login ? { owner: login, name: typed } : null;
    return { owner: clean(typed.slice(0, slash)), name: clean(typed.slice(slash + 1)) };
  }
  // Where GitHub Pages serves a repository: owner.github.io/<repo>/, or just
  // owner.github.io/ for the special repository named owner.github.io.
  function pagesSiteUrl(owner, name) {
    const o = owner.toLowerCase();
    const userSite = name.toLowerCase() === o + '.github.io';
    return 'https://' + o + '.github.io/' + (userSite ? '' : name + '/');
  }
  // UTF-8 text -> base64 without building one huge argument list
  function base64Utf8(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    const STEP = 0x8000;
    for (let i = 0; i < bytes.length; i += STEP) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
    return btoa(bin);
  }
  // Create or replace one file in the repository. When the file changed on
  // GitHub in between (another save, another device), it is read again and
  // written once more instead of failing.
  async function putFile(cfg, api, path, text, branch, message) {
    const fileApi = api + '/contents/' + encodeGitPath(path);
    for (let attempt = 0; attempt < 3; attempt++) {
      let sha;
      try { sha = (await ghApi(cfg, 'GET', fileApi + '?ref=' + encodeURIComponent(branch))).sha; }
      catch (e) { if (e.status !== 404) throw e; }
      try {
        await ghApi(cfg, 'PUT', fileApi, { message, content: base64Utf8(text), branch, ...(sha ? { sha } : {}) }, { timeout: GH_UPLOAD_TIMEOUT });
        return;
      } catch (e) {
        if (e.status === 409 && attempt < 2) continue;
        throw e;
      }
    }
  }

  // -------- status: one place that keeps the page and Settings in step --------
  function notifyOutsideSettings(msg, icon) {
    const sm = $('#settingsModal');
    if (!sm || !sm.classList.contains('open')) toast(msg, icon);
  }
  function openSyncPanel() {
    openModal('settingsModal');
    const el = $('#syncStatus');
    if (el && el.scrollIntoView) setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  }
  function syncIndicator(kind, text) {
    const el = $('#statusSync');
    if (!el) return;
    const cfg = state.settings.sync || {};
    // The indicator belongs to whoever can push. A reader without a token
    // keeps a quiet status bar; the Settings line still has the details.
    el.hidden = !cfg.token && kind !== 'busy';
    if (el.hidden) { el.textContent = ''; return; }
    el.className = 'status-sync is-' + kind;
    el.textContent = text;
    el.title = kind === 'busy' ? 'Working with GitHub — click to see details'
      : kind === 'err' ? 'The last save could not be pushed — click for details'
      : kind === 'warn' ? 'Saved on this device only — click for details'
      : 'GitHub is up to date — click to open Publish & Sync';
  }
  function setSyncStatus(kind, text) {
    const el = $('#syncStatus');
    if (el) { el.textContent = text; el.className = 'setting-hint sync-status is-' + kind; }
    const short = kind === 'busy' ? '⟳ ' + text.replace(/\s*…$/, '')
      : kind === 'ok' ? text.replace(/^✓\s*/, '✓ ')
      : kind === 'err' ? text.replace(/^⚠\s*/, '')
      : text;
    syncIndicator(kind, short);
  }
  function syncClock() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  // -------- reading what is published --------
  function parsePublishedJson(text, label) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('The ' + label + ' on GitHub is not valid JSON.'); }
    return data;
  }
  // One reader for every way a remote documentation can be reached:
  //   { site: true }            the published site's own folder
  //   { cfg }                   the GitHub API with the token (or the public
  //                             raw address when there is no token)
  // Returns { data, files } — files may be null when they are missing.
  async function fetchRemoteDoc(source) {
    const cfg = source.cfg || state.settings.sync || {};
    const path = (cfg.path || PUBLISH_FILE).replace(/^\/+/, '');
    const branch = cfg.branch || 'main';
    let text;
    if (source.site) {
      text = await siteFile(path);
    } else if (cfg.token) {
      text = await ghRawFile(cfg, cfg.repo, path, branch);
    } else {
      const r = await timedFetch('https://raw.githubusercontent.com/' + cfg.repo + '/' + encodeURIComponent(branch) + '/' + encodeGitPath(path) + '?t=' + Date.now(), {}, GH_TIMEOUT);
      if (!r.ok) {
        const err = new Error('Not found on GitHub.');
        err.status = r.status;
        throw err;
      }
      text = await r.text();
    }
    // Parse by file type
    if (/\.json$/i.test(path)) {
      const data = parsePublishedJson(text, 'file');
      if (!data.pages || !Array.isArray(data.pages)) throw new Error('The file on GitHub has no pages array (use a Lumen JSON export).');
      let files = null;
      if (data.fileStore) {
        // A data file written before v1.3.15 carries the files inside itself
        files = data.fileStore;
      } else if (data.sig && data.sig.files && data.sig.files !== filesSignature(fileStore)) {
        const filesName = path.replace(/[^/]+$/, '') + FILES_FILE;
        try {
          const t = source.site ? await siteFile(filesName, 20000) : await ghRawFile(cfg, cfg.repo, filesName, branch);
          files = parsePublishedJson(t, 'file list').fileStore || {};
        } catch (e) {
          if (e.status !== 404) throw e;
        }
      }
      return { data, files };
    }
    if (/\.html?$/i.test(path)) {
      const m = text.match(/window\.__LUMEN_DEFAULT_PAGES__\s*=\s*(\[[\s\S]*?\n\]);/);
      if (!m) throw new Error('No embedded pages found in that HTML (export it from Lumen first)');
      return { data: { pages: JSON.parse(m[1]) }, files: null };
    }
    if (/\.md$/i.test(path)) {
      const title = path.split('/').pop().replace(/\.md$/i, '');
      return { data: { pages: [{ id: slugify(title), title, section: 'Synced', icon: '📄', tags: [], dir: state.settings.dir, content: text }] }, files: null };
    }
    throw new Error('Unsupported file type - use .json, .html, or .md');
  }
  // Where a documentation is published is part of what it publishes about
  // itself. Only empty fields are filled in: this browser's own knowledge
  // (for example a site address it confirmed itself) always wins.
  function adoptPublishPlace(data) {
    const rs = data && data.settings && data.settings.sync;
    const ls = state.settings.sync;
    if (!rs || !rs.repo) return;
    if (ls.repo && ls.repo !== rs.repo) return;
    ['repo', 'branch', 'path', 'publishedAt', 'siteUrl', 'shellBuild'].forEach(k => {
      if (rs[k] !== undefined && rs[k] !== '' && (ls[k] === undefined || ls[k] === '')) ls[k] = rs[k];
    });
    ['pages', 'private'].forEach(k => { if (typeof rs[k] === 'boolean' && typeof ls[k] !== 'boolean') ls[k] = rs[k]; });
  }
  // Replace the local documentation with what is published. The caller
  // decides whether that is safe (see sameAsBase below).
  function applyRemoteDoc(data, files) {
    snapshot('Before applying remote update');
    state.pages = (data.pages || []).map(p => ({ ...p }));
    if (data.doc) state.doc = { ...state.doc, ...data.doc };
    if (data.design !== undefined) state.design = data.design || null;
    if (Array.isArray(data.bookmarks)) state.bookmarks = data.bookmarks.slice();
    if (data.annotations && typeof data.annotations === 'object') state.annotations = data.annotations;
    if (files) {
      Object.keys(fileStore).forEach(k => delete fileStore[k]);
      Object.assign(fileStore, files);
      persistFileStore();
    }
    // The look of the documentation follows the published one when this
    // browser never changed it (the same rule the pages follow).
    if (data.settings && (state.lookBase === undefined || lookSignature(state.settings) === state.lookBase)) {
      LOOK_KEYS.forEach(k => { if (data.settings[k] !== undefined) state.settings[k] = data.settings[k]; });
    }
    // A published documentation says where it is published. A browser that
    // is missing one of these takes it over (an older app file, a new profile
    // on the site), so signing in on the site is enough to push there. The
    // token itself is never part of the published settings.
    adoptPublishPlace(data);
    rememberSyncBase();
    applyDocSettings();
    if (typeof applyDesign === 'function') applyDesign();
    applySettings();
    buildSearchIndex();
    save();
    renderSidebar();
    go(state.pages[0] ? state.pages[0].id : null);
    updateStorageStats();
  }
  // After a push or an applied update, GitHub and this browser hold the same
  // documentation. Remembering that lets the next visit tell "a newer
  // version is published" apart from "this browser has edits of its own".
  function rememberSyncBase() {
    state.syncBase = localContentSignature();
    state.lookBase = lookSignature(state.settings);
  }

  async function checkForUpdates(interactive = true) {
    const cfg = state.settings.sync || {};
    if (interactive) setSyncStatus('busy', 'Checking ' + (cfg.repo || 'the published site') + '…');
    const onSite = /^https?:$/.test(location.protocol);
    // On the published site the data file sits next to the page, so anyone
    // can look for a newer version — no repository or token needed.
    if (!cfg.repo && !cfg.token && !onSite) {
      if (interactive) {
        setSyncStatus('info', 'Nothing is published yet. Paste a GitHub token and click "Publish to GitHub" - it creates the repository, uploads this documentation and switches on GitHub Pages.');
        openSyncPanel();
      }
      return;
    }
    try {
      let remote;
      try {
        remote = await fetchRemoteDoc(onSite ? { site: true } : { cfg });
      } catch (e) {
        // A private repository has no public address: fall back to the API
        if (!onSite || !cfg.token || e.status === undefined) throw e;
        remote = await fetchRemoteDoc({ cfg });
      }
      const remoteSig = contentSignature({ ...remote.data, files: Object.keys(remote.files || fileStore) });
      const localSig = localContentSignature();
      if (remoteSig === localSig) {
        rememberSyncBase();
        save();
        setSyncStatus('ok', '✓ Up to date (' + new Date().toLocaleTimeString() + ')');
        return;
      }
      if (!interactive) {
        setSyncStatus('info', 'Update available - ' + (remote.data.pages || []).length + ' pages on ' + (cfg.repo || 'the site'));
        toast('Update available - Settings > Publish & Sync > Check for updates', '⬇');
        return;
      }
      const apply = await uiConfirm({
        title: 'Apply the published version?',
        message: (remote.data.pages || []).length + ' pages were published on ' + (remote.data.exportedAt ? new Date(remote.data.exportedAt).toLocaleString() : 'GitHub') + '. They replace the current pages. Your current state is snapshotted first.',
        okLabel: 'Apply update',
      });
      if (!apply) { setSyncStatus('info', 'Cancelled - nothing was changed.'); return; }
      applyRemoteDoc(remote.data, remote.files);
      setSyncStatus('ok', '✓ Updated ' + new Date().toLocaleTimeString());
      toast('Documentation updated from GitHub', '⬇');
    } catch (e) {
      if (e.status === 404) {
        // Nothing there (yet) - or the token cannot see it. Offer the publish flow.
        if (interactive && cfg.token) {
          const goAhead = await uiConfirm({
            title: 'Publish to GitHub?',
            message: (cfg.repo || 'That repository') + ' has no ' + (cfg.path || PUBLISH_FILE) + ' yet (or the token cannot see it). Publish this documentation there now? Lumen creates the repository, uploads the site and switches on GitHub Pages.',
            okLabel: 'Publish',
          });
          if (goAhead) return publishToGitHub();
          setSyncStatus('info', 'Cancelled - nothing was published.');
          return;
        }
        const msg = cfg.token
          ? 'Nothing found for ' + (cfg.repo ? cfg.repo + ' on GitHub' : 'that repository') + ' - check the name, or the token has no access to it (add the repository under "Repository access" in the token settings).'
          : 'Nothing is published at ' + (cfg.repo ? cfg.repo : 'GitHub') + ' yet. Paste a GitHub token and click "Publish to GitHub" to put it there.';
        setSyncStatus('warn', '⚠ ' + msg);
        return;
      }
      setSyncStatus('err', '⚠ ' + e.message);
      if (!interactive) notifyOutsideSettings('Update check failed: ' + escapeHtml(e.message), '⚠');
    }
  }

  // A published site reads its data file when it opens. A visitor who has
  // not changed anything locally is brought up to date without being asked;
  // one who has edits of their own keeps them and is told about the update.
  async function bootSiteSync() {
    if (!/^https?:$/.test(location.protocol)) return;
    let remote;
    try {
      remote = await fetchRemoteDoc({ site: true });
    } catch (e) {
      return;   // offline, or the files are not published (yet)
    }
    if (!remote.data.pages || !remote.data.pages.length) return;
    const localSig = localContentSignature();
    const remoteSig = contentSignature({ ...remote.data, files: Object.keys(remote.files || fileStore) });
    if (remoteSig === localSig) {
      // Already showing what is published. Adopt the published look when this
      // browser never made a choice of its own.
      if (remote.data.settings && (state.lookBase === undefined || lookSignature(state.settings) === state.lookBase)) {
        let changed = false;
        LOOK_KEYS.forEach(k => { if (remote.data.settings[k] !== undefined && JSON.stringify(remote.data.settings[k]) !== JSON.stringify(state.settings[k])) { state.settings[k] = remote.data.settings[k]; changed = true; } });
        if (changed) { rememberSyncBase(); applySettings(); if (typeof applyDesign === 'function') applyDesign(); save(); }
      }
      adoptPublishPlace(remote.data);
      if (state.syncBase !== localSig) { state.syncBase = localSig; save(); }
      return;
    }
    const untouched = state.freshBoot || (state.syncBase && state.syncBase === localSig);
    if (!untouched) {
      setSyncStatus('info', 'A newer version is published - "Check for updates" applies it.');
      toast('A newer version is published - Settings > Publish & Sync > Check for updates', '⬇');
      return;
    }
    const wasFresh = !!state.freshBoot;
    applyRemoteDoc(remote.data, remote.files);
    state.freshBoot = false;
    save();
    if (!wasFresh) toast('Updated to the published version', '⬇');
  }

  function showPublishResult(full, siteUrl, siteNote) {
    const el = $('#syncResult');
    if (!el) return;
    const repoUrl = 'https://github.com/' + full;
    el.innerHTML = '<div class="sync-links">'
      + '<a href="' + escapeHtml(repoUrl) + '" target="_blank" rel="noopener">' + escapeHtml(full) + ' ↗</a>'
      + (siteUrl
        ? '<a id="syncSiteLink" href="' + escapeHtml(siteUrl) + '" target="_blank" rel="noopener">Site: '
          + escapeHtml(siteUrl.replace(/^https?:\/\//, '')) + ' <span class="sync-build">(building…)</span></a>'
        : '')
      + '</div>'
      + (siteNote ? '<div class="setting-hint">' + escapeHtml(siteNote) + '</div>' : '');
  }

  // The first Pages build takes a minute or two: watch it so the site link can
  // say when the site is really up. Each request has its own time limit.
  async function watchPagesBuild(cfg, full) {
    const link = $('#syncSiteLink');
    if (!link) return;
    for (let i = 0; i < PAGES_POLL_TRIES; i++) {
      await new Promise(r => setTimeout(r, PAGES_POLL_MS));
      if (!$('#syncSiteLink')) return;                 // panel was re-rendered
      let site;
      try { site = await ghApi(cfg, 'GET', '/repos/' + full + '/pages'); } catch (e) { return; }
      const build = link.querySelector('.sync-build');
      if (site.status === 'built' && build) {
        build.textContent = 'live';
        link.classList.add('is-live');
        return;
      }
      if (site.status === 'errored' && build) {
        build.textContent = 'build failed - see the Pages settings of the repository';
        link.classList.add('is-errored');
        return;
      }
    }
    const build = link.querySelector('.sync-build');
    if (build) build.textContent = 'may take a few minutes';
  }

  // Switch on GitHub Pages when it is not on yet (the first publish).
  async function ensurePages(cfg, api, branch, repo) {
    let site = null;
    try { site = await ghApi(cfg, 'GET', api + '/pages'); }
    catch (e) { if (e.status !== 404) throw e; }
    if (!site) site = await ghApi(cfg, 'POST', api + '/pages', { build_type: 'legacy', source: { branch, path: '/' } });
    return site;
  }

  // -------- the full publish: the button in Settings --------
  async function publishToGitHub() {
    const cfg = state.settings.sync;
    const btn = $('#syncPublishBtn');
    const fail = (e) => {
      const msg = e && e.message ? e.message : String(e);
      setSyncStatus('err', '⚠ ' + msg);
      notifyOutsideSettings('Publishing failed: ' + escapeHtml(msg), '⚠');
    };

    // Read the fields directly: a paste followed by a quick click must not
    // depend on an input event having been processed.
    const tokenEl = $('#syncToken');
    if (tokenEl && tokenEl.value.trim() !== (cfg.token || '')) { cfg.token = tokenEl.value.trim(); persistSecrets(); }
    const repoEl = $('#syncRepo');
    if (repoEl) cfg.repo = repoEl.value.trim();
    if (!cfg.token) {
      setSyncStatus('info', 'Paste a GitHub token first - then one click creates the repository, uploads this documentation and switches on GitHub Pages.');
      notifyOutsideSettings('Paste a GitHub token first', '⚙');
      if (tokenEl) tokenEl.focus();
      return;
    }
    if (!navigator.onLine) {
      setSyncStatus('warn', 'You are offline - nothing was sent. Publish again when the connection is back.');
      return;
    }
    if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
    try {
      // 1) The token -> the account it belongs to
      setSyncStatus('busy', '1/5 Checking the token…');
      const me = await ghApi(cfg, 'GET', '/user');
      const parsed = normalizeRepoName(cfg, me.login);
      if (!parsed || !parsed.name) throw new Error('Type a repository name (letters, digits, "-", "_" or ".").');
      const owner = parsed.owner, name = parsed.name;
      if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(name)) {
        throw new Error('Repository names may only contain letters, digits, "-", "_" and "."');
      }
      const full = owner + '/' + name;
      const api = '/repos/' + full;

      // 2) Use the repository, or create it
      let repo = null, created = false;
      setSyncStatus('busy', '2/5 Opening ' + full + '…');
      try { repo = await ghApi(cfg, 'GET', api); }
      catch (e) { if (e.status !== 404) throw e; }
      if (!repo) {
        setSyncStatus('busy', '2/5 Creating ' + full + '…');
        const payload = {
          name,
          description: state.doc.description || (state.doc.name || 'Documentation') + ' - published with Lumen',
          private: !!cfg.private,
          auto_init: false,
        };
        try {
          repo = owner === me.login
            ? await ghApi(cfg, 'POST', '/user/repos', payload)
            : await ghApi(cfg, 'POST', '/orgs/' + owner + '/repos', payload);
          created = true;
        } catch (e) {
          if (e.status === 422 && /already exists/i.test(e.message)) {
            throw new Error(full + ' already exists, but this token cannot see it. On GitHub, edit the token and add the repository under "Repository access" - or type another name.');
          }
          if (e.status === 403 || e.status === 404) {
            throw new Error('The token cannot create ' + full + '. On GitHub, edit the token and enable the account permission "Repository creation" (All repositories for a private one) - or create the repository yourself and publish again.');
          }
          throw e;
        }
      }
      const branch = repo.default_branch || 'main';

      // A repository that already holds other content: never replace a page
      // that was not published by Lumen without asking.
      if (!created) {
        let names = [];
        try {
          const listing = await ghApi(cfg, 'GET', api + '/contents?ref=' + encodeURIComponent(branch));
          names = Array.isArray(listing) ? listing.map(f => f.name) : [];
        } catch (e) { if (e.status !== 404) throw e; }   // 404 = empty repository
        if (names.includes(SHELL_FILE) && !names.includes(PUBLISH_FILE)) {
          const ok = await uiConfirm({
            title: 'Replace the existing index.html?',
            message: full + ' already has an index.html that was not published by Lumen. Publishing replaces it and adds ' + PUBLISH_FILE + ', ' + FILES_FILE + ' and .nojekyll - every other file is left alone.',
            okLabel: 'Replace and publish',
            danger: true,
          });
          if (!ok) { setSyncStatus('info', 'Cancelled - nothing was changed.'); return; }
        }
      }

      // The published page records where it came from, so it can check for updates
      Object.assign(cfg, { repo: full, branch, path: PUBLISH_FILE });
      save();
      if (repoEl) repoEl.value = full;

      // 3) GitHub Pages, when wanted. Before the upload, because the site
      //    address is written into the published files.
      let site = null, siteNote = '';
      if (cfg.pages) {
        setSyncStatus('busy', '3/5 Switching on GitHub Pages…');
        try {
          site = await ensurePages(cfg, api, branch, repo);
        } catch (e) {
          siteNote = 'The files are online, but GitHub Pages was not switched on'
            + (e.status === 403 ? ' - the token needs the "Pages" permission (read & write).' : ' (' + e.message + ')')
            + (repo.private ? ' Note: GitHub Pages on a private repository needs a paid GitHub plan.' : '')
            + ' You can also enable it at github.com/' + full + '/settings/pages (source: ' + branch + ', folder /).';
        }
      }
      // Link the site only when GitHub Pages is really on for this repository
      const exportedAt = new Date().toISOString();
      const siteUrl = site ? (site.html_url || pagesSiteUrl(owner, name)) : '';
      // These three describe the published copy and travel inside it
      Object.assign(cfg, { publishedAt: exportedAt, siteUrl, shellBuild: LUMEN_BUILD });

      // 4) Upload: the application, the files, then the data (last, because
      //    it is the list that points at the others)
      const data = JSON.stringify(publishedData(), null, 2);
      const files = JSON.stringify({ fileStore });
      const message = (created ? 'Publish ' : 'Update ') + (state.doc.name || 'documentation') + ' with Lumen';
      setSyncStatus('busy', '4/5 Uploading ' + SHELL_FILE + '…');
      const html = exportSingleHTMLCore(true);
      if (!html) throw new Error('Could not build the standalone page.');
      await putFile(cfg, api, SHELL_FILE, html, branch, message);
      setSyncStatus('busy', '5/5 Uploading ' + PUBLISH_FILE + ' and ' + FILES_FILE + '…');
      await putFile(cfg, api, FILES_FILE, files, branch, message);
      await putFile(cfg, api, PUBLISH_FILE, data, branch, message);
      await putFile(cfg, api, '.nojekyll', '\n', branch, message);   // serve the page as-is: no Jekyll build

      // 5) Remember and report
      rememberSyncBase();
      save();
      persistSecrets();
      syncPublishedState();
      setSyncStatus('ok', '✓ ' + (created ? 'Published - created ' : 'Updated ') + full + ' (4 files)');
      showPublishResult(full, siteUrl, siteNote);
      const resultEl = $('#syncResult');
      if (resultEl && resultEl.scrollIntoView) resultEl.scrollIntoView({ block: 'end', behavior: 'smooth' });
      if (site) watchPagesBuild(cfg, full);
      notifyOutsideSettings(created ? 'Published to GitHub: ' + escapeHtml(full) : 'GitHub repository updated', '✓');
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      // The button never stays greyed out, whatever happened above
      if (btn) { btn.disabled = false; btn.classList.remove('is-busy'); }
    }
  }

  // Reflect the stored publish state in the panel (button label, last result)
  function syncPublishedState() {
    const cfg = state.settings.sync || {};
    const btn = $('#syncPublishBtn');
    if (btn) btn.textContent = cfg.publishedAt && cfg.repo ? 'Publish everything again' : 'Publish to GitHub';
    if (cfg.publishedAt && cfg.repo && $('#syncResult') && !$('#syncResult').childElementCount) {
      showPublishResult(cfg.repo, cfg.siteUrl || '', '');
      const build = $('#syncResult .sync-build');
      if (build) build.remove();
    }
    const signin = $('#syncSigninBtn');
    if (signin) signin.hidden = !(cfg.token && cfg.siteUrl);
    if (cfg.publishedAt) {
      setSyncStatus('ok', '✓ Last pushed ' + new Date(cfg.publishedAt).toLocaleString() + ' to ' + cfg.repo);
    }
  }

  // -------- the saving path: Ctrl+S and closing Settings --------
  // Uploads only what changed: the data file for an edit, the files file
  // when a file was added or removed, the application when this Lumen build
  // is not the published one. Never asks anything; a first publish from
  // this browser goes through the full flow once.
  // Returns true when GitHub ends up holding the local content.
  async function pushToGitHubQuiet() {
    const cfg = state.settings.sync || {};
    if (!cfg.token) {
      // Not a silence: say that this save reached this device only.
      if (cfg.repo || cfg.publishedAt) {
        setSyncStatus('warn', 'Saved on this device only - this browser has no GitHub token, so the published site was not updated. Paste the token above once; it is kept from then on.');
        notifyOutsideSettings('Saved here only - add your GitHub token in Settings > Publish & Sync to update the site', '⚠');
        syncState.hinted = true;
      }
      return false;
    }
    if (!navigator.onLine) {
      setSyncStatus('warn', 'Offline - saved on this device. It is pushed to GitHub as soon as the connection is back.');
      syncState.whenOnline = true;
      return false;
    }
    if (!cfg.repo || !cfg.publishedAt) return publishToGitHub();

    try {
      setSyncStatus('busy', 'Checking GitHub…');
      // "owner/name" is all a push needs. The account is looked up only when
      // the repository was typed as a bare name.
      let full = cfg.repo;
      if (!full.includes('/')) {
        const me = await ghApi(cfg, 'GET', '/user');
        const parsed = normalizeRepoName(cfg, me.login);
        if (!parsed || !parsed.name) throw new Error('Type a repository name (letters, digits, "-", "_" or ".").');
        full = parsed.owner + '/' + parsed.name;
      }
      const branch = cfg.branch || 'main';
      const api = '/repos/' + full;
      const dataPath = cfg.path || PUBLISH_FILE;
      const local = { content: localContentSignature(), files: filesSignature(fileStore) };

      // What does GitHub hold? The signature inside the data file tells
      // without downloading the pages themselves.
      let remoteContent = null, remoteFiles = null;
      try {
        const remote = JSON.parse(await ghRawFile(cfg, full, dataPath, branch));
        if (remote && remote.sig) { remoteContent = remote.sig.content || null; remoteFiles = remote.sig.files || null; }
        else if (remote && Array.isArray(remote.pages)) {
          remoteContent = contentSignature({ ...remote, files: Object.keys(remote.fileStore || {}) });
          remoteFiles = remote.fileStore ? filesSignature(remote.fileStore) : null;
        }
      } catch (e) {
        if (e.status !== 404) throw e;   // 404: never published from here - upload below
      }
      const needFiles = remoteFiles !== local.files;
      const needData = remoteContent !== local.content || needFiles;
      const needShell = cfg.shellBuild !== LUMEN_BUILD;
      if (!needData && !needShell) {
        Object.assign(cfg, { repo: full, publishedAt: new Date().toISOString() });
        rememberSyncBase();
        save();
        setSyncStatus('ok', '✓ GitHub is up to date (' + syncClock() + ')');
        return true;
      }

      const message = 'Update ' + (state.doc.name || 'documentation') + ' with Lumen';
      if (needFiles) {
        setSyncStatus('busy', 'Uploading ' + FILES_FILE + '…');
        await putFile(cfg, api, dataPath.replace(/[^/]+$/, '') + FILES_FILE, JSON.stringify({ fileStore }), branch, message);
      }
      const exportedAt = new Date().toISOString();
      setSyncStatus('busy', 'Uploading ' + dataPath.split('/').pop() + '…');
      await putFile(cfg, api, dataPath, JSON.stringify(publishedData(), null, 2), branch, message);
      // GitHub Pages is switched on by the first publish; make sure once per browser
      if (cfg.pages && !cfg.siteUrl) {
        try { const site = await ensurePages(cfg, api, branch, null); if (site) cfg.siteUrl = site.html_url || pagesSiteUrl(full.split('/')[0], full.split('/')[1]); }
        catch (e) { /* the panel has the details; the content is online */ }
      }
      Object.assign(cfg, { repo: full, publishedAt: exportedAt });
      let shellNote = '';
      if (needShell) {
        // Last and separately reported: the content is already up, this only
        // refreshes the copy inside the application file.
        setSyncStatus('busy', 'Refreshing ' + SHELL_FILE + '…');
        try {
          const html = exportSingleHTMLCore(true);
          if (!html) throw new Error('Could not build the standalone page.');
          await putFile(cfg, api, SHELL_FILE, html, branch, message);
          cfg.shellBuild = LUMEN_BUILD;
        } catch (e) {
          shellNote = ' The content is updated; the application file (' + SHELL_FILE + ') could not be refreshed (' + e.message + ')';
        }
      }
      rememberSyncBase();
      save();
      persistSecrets();
      syncPublishedState();
      if ($('#syncResult')) showPublishResult(full, cfg.siteUrl || '', '');
      if (shellNote) {
        setSyncStatus('warn', '⚠ ' + shellNote.trim());
        notifyOutsideSettings('Pushed the content, but ' + SHELL_FILE + ' was not refreshed', '⚠');
      } else {
        setSyncStatus('ok', '✓ Pushed to ' + full + ' (' + syncClock() + ')');
        notifyOutsideSettings('Pushed to ' + escapeHtml(full) + ' — the site shows it on its next visit', '✓');
      }
      return !shellNote;
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      setSyncStatus('err', '⚠ Not pushed: ' + msg + ' The save itself is safe on this device; it is pushed with the next save.');
      notifyOutsideSettings('Push failed: ' + escapeHtml(msg), '⚠');
      return false;
    }
  }

  // One push at a time. A save that arrives while a push is running sets
  // `queued`, and the push runs once more with the newest content.
  const syncState = { running: null, queued: false, full: false, whenOnline: false, hinted: false };
  function saveAndPush() {
    if (syncState.running) { syncState.queued = true; return syncState.running; }
    syncState.running = (async () => {
      let rounds = 0;
      do {
        syncState.queued = false;
        rounds++;
        try {
          if (syncState.full) { syncState.full = false; await publishToGitHub(); }
          else await pushToGitHubQuiet();
        } catch (e) {
          // pushToGitHubQuiet reports its own errors; this catches anything else
          setSyncStatus('err', '⚠ Not pushed: ' + (e && e.message ? e.message : e));
        }
      } while (syncState.queued && rounds < 6);
      syncState.running = null;
    })();
    return syncState.running;
  }
  function queueFullPublish() { if (syncState.running) syncState.full = true; }
