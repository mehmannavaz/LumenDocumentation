# Lumen

**A complete documentation system in a single HTML file.** No build step for readers, no server, no framework — open `Lumen_documentation.html` in any modern browser and start writing. Fork it, theme it, ship it.

## Getting started

1. Download `Lumen_documentation.html` and open it (double-click — that's it).
2. Open **Settings → New document from scratch** to start your own docs.
3. Your work is saved automatically to the browser. Press **⌘/Ctrl+E** to edit pages, **⌘/Ctrl+K** for anything else.
4. Use **Export → Single HTML file** to share the finished documentation — the export is itself a fully working Lumen file with your pages embedded.

## What's inside

- **Markdown engine** — GFM, syntax highlighting, math (KaTeX), Mermaid diagrams
- **Custom blocks** — callouts, cards, badges, sliders, API explorer (`:::swagger`)
- **Flowcharts** — `:::flow` with 4 shapes (square / circle / diamond / hexagon), 4 directions (`> < ^ v`), edge labels, and auto-organizing layout
- **Clickable walkthroughs** — `:::tour` turns screenshots into an interactive demo: readers click hotspots to move between steps (show an app *in work* using only images)
- **Embeds** — `:::embed` for sandboxed external pages and videos; **drop a `.html` file into the editor to embed it as a live page** (with open / save actions) that survives export
- **RTL & Persian** — Auto direction by default: every block aligns by its own text (Persian and Arabic right-to-left, the rest left-to-right, code always left-to-right); LTR and RTL switch the whole interface
- **Suggestions as you type** — the list appears with the keystroke (about 10 ms on a 200 KB page); Tab accepts a date, a time, a curl block or a word completion
- **5 themes** + accent color picker + custom CSS (Settings → Customization)
- **Instant search & command palette** (⌘K)
- **Viewer mode** (V) — hide every editing control when you hand the file to readers
- **Version history** (H) — automatic snapshots before every destructive action; restore anything
- **Publish to GitHub in one click** — paste a fine-grained token, press one button: Lumen creates the repository, uploads the site and switches on GitHub Pages (Settings → Publish & Sync)
- **Saving pushes** — after the first publish, Ctrl+S in the editor and closing Settings re-publish to GitHub and refresh the site; unchanged saves upload nothing, and a failed push never costs the local save
- **Check for updates** — compares the GitHub copy with the current pages and applies a newer version
- **Offline mode** — CDN libraries are cached on first visit; after that the file works with no network
- **Smart uploads** — media lives in IndexedDB (big!), large images auto-compress, old data migrates automatically
- **Complete emoji picker** — all 3,773 Unicode 15.1 emoji (the iPhone keyboard set) with category tabs and CLDR keyword search
- **Layout-independent shortcuts** — every hotkey matches the physical key, so Persian/Arabic/Russian keyboards keep them working
- **Reorderable table of contents** — drag pages in the sidebar (or the grid) into any section; Alt+↑/↓ for keyboard
- **Custom video player** — seek+buffer bar, volume, speed, loop, frame-step, PiP, fullscreen, keyboard shortcuts and a 50–150% scale control, all persisted per video
- **Uploaded files manager** — Settings → Data lists every uploaded file with its exact raw and zipped size, the pages using it, delete and one-click clean-up of unused files, plus a storage overview (localStorage, snapshots, browser quota)
- **Real saving** — **Ctrl+S** (or the 💾 top-bar button) downloads a fresh standalone copy from anywhere, even inside an exported file — works where the browser's own “save page” fails, so moving docs is moving one file
- **Optional AI assist** — bring your own OpenAI-compatible endpoint (OpenAI, OpenRouter, Ollama…) to improve, fix, summarize, or translate selected text

## Keyboard map

| Key | Action | Key | Action |
|-----|--------|-----|--------|
| ⌘K | Command palette | G | Outline grid |
| ⌘S / Ctrl+S | Save — download a working copy | E | Edit the current page |
| ? | Keyboard shortcuts | / | Search |
| / | Search | ? | Shortcut help |
| J / K | Previous / next page | B | Bookmark |
| T | Cycle theme | V | Viewer mode |
| S / O | Sidebar / TOC | H | Version history |
| R | Reading mode | P | Print / PDF |
| Alt+← | Back | Esc | Close the top dialog or panel |

## Build from source

The single file is assembled from readable parts:

```
src/
  01-head.html     doctype, <head>, meta, font links
  02-styles.css    all CSS
  03-body.html     app markup, modals, editor
  04-libs.js       offline-capable CDN library loader
  05-engine.js     the Lumen engine (vanilla JS)
  06-content.js    default documentation pages
  07-tail.html     boot script
build.sh           glues the parts into Lumen_documentation.html
```

```bash
./build.sh    # → Lumen_documentation.html
```

Edit the parts, run the script, done. The engine has no dependencies of its own — just a browser.

## Data & privacy

Everything lives in your browser: pages, bookmarks, and settings in `localStorage`; uploaded media and cached libraries in `IndexedDB`; version snapshots in `localStorage` (last 15). A GitHub token is sent only to `api.github.com`. Publishing needs write access (Contents and Pages, and the account permission *Repository creation* to create the repository); a read-only token is enough for the update check. Exported files — and with them published sites — never contain the GitHub token or the AI key.

## Contribution

Feel free to add anything or complete the ideas in the roadmap — but keep the two rules in mind:

1. **Don't bloat it with useless features.**
2. **It should NOT be yet another useless project nobody uses — USE IT.**

The sweet spot is 10–100 pages of rich documentation: API references, design systems, onboarding guides, internal wikis, research notes.

## Roadmap / open ideas

- [x] ~~Save in browser storage~~ (localStorage + IndexedDB, with migration)
- [x] ~~Automatically update system~~ (GitHub sync, manual + auto-check)
- [x] ~~Update via GitHub with token, saved locally~~
- [x] ~~Publish to GitHub in one click~~ (creates the repository, uploads, switches on Pages — v1.3.8)
- [x] ~~Saving pushes to GitHub~~ (Ctrl+S and closing Settings re-publish and refresh the site — v1.3.9)
- [x] ~~Offline mode after first visit~~
- [x] ~~Version manager — treat documents like code~~ (snapshots + restore)
- [x] ~~Screenshot engine reacting on clicks~~ (`:::tour` walkthroughs)
- [x] ~~Flowchart with 4 directions / 4 shapes, auto-organized~~ (`:::flow`)
- [x] ~~HTML extension inside pages~~ (raw HTML + `:::embed`, dropped `.html` files embed as live pages)
- [x] ~~Better customization~~ (accent color, custom CSS, themes)
- [x] ~~Separate the HTML into parts with a build script~~ (`src/` + `build.sh`)
- [x] ~~Quick AI feature~~ (optional, bring-your-own-endpoint)
- [ ] **Color palette selection** — curated palette presets (bg / text / accent / borders as one set) beyond the single accent color
- [ ] **Better flow system** — redesigned flow experience on top of `:::flow` (spec in progress)
- [ ] **AI-ready empty document** — a structured, placeholder-marked starter doc an AI assistant can fill in one pass
- [ ] Multi-language UI + automatic translation of pages (partial: AI translate action exists; full i18n still open)
- [ ] Password for encryption and decryption documentations 

## Screens

The `screens/` folder holds one capture of every screen in the app, taken from this build at 1280×800 (desktop), 1920×1080 (wide), 820×1180 (tablet) and 375×812 (phone). See [`screens/README.md`](screens/README.md) for the full list.

## v1.3.14 — Video size on the tag, the player rebuilt as an overlay

- **`width`/`height` on the `<video>` tag work** — px or %, and the scale control multiplies on top; oversized players scroll inside their shell instead of clipping.
- **The player is an overlay now** — auto-hiding control bar over the video, big center play, seek with hover time tooltip, volume that expands, «10/10» skip zones (buttons and double-click thirds).
- **Settings menu that works** — speed, scale, loop, frame step and a native-controls switch in one menu; native mode keeps a “Lumen controls” pill so you can always switch back. Video shortcuts joined the ? dialog.

## v1.3.14 — Video size on the tag, the player rebuilt as an overlay

- **`width`/`height` on the `<video>` tag work** — px or %, and the scale control multiplies on top; oversized players scroll inside their shell instead of clipping.
- **The player is an overlay now** — auto-hiding control bar over the video, big center play, seek with hover time tooltip, volume that expands, «10/10» skip zones (buttons and double-click thirds).
- **Settings menu that works** — speed, scale, loop, frame step and a native-controls switch in one menu; native mode keeps a “Lumen controls” pill so you can always switch back. Video shortcuts joined the ? dialog.

## v1.3.13 — Reorder the table of contents, a real video player

- **Drag-and-drop page reordering** in the sidebar and the grid view: drop a page anywhere in its own or another section; Alt+↑/↓ moves a focused page. Numbering, next/previous and search follow the new order; it persists.
- **Custom video player** on every page video: seek bar with buffered preview, «10/10» skips, volume/mute, speed 0.5–2×, loop, frame-step (,/.), PiP (P), fullscreen (F/dblclick), Space/K/J/L/←→↑↓/M/0–9 shortcuts, and a native-controls toggle for casting setups.
- **Video scale 50–150%** per video (presets or a 5%-step slider, +/− keys while focused); scale, speed, volume and mute persist per video across visits.

## v1.3.12 — Shortcuts on any keyboard, full emoji picker, real dictionary

- **Shortcuts work on every keyboard layout** (Persian, Arabic, Russian…): they match the physical key (e.code), not the typed letter — same physical keys, same actions, on any layout.
- **Emoji picker: the full Unicode 15.1 keyboard set — 3,773 emoji** (what an iPhone shows) in nine CLDR-ordered categories with tabs, each emoji searchable by its official CLDR keywords. Glyphs render from the platform font (Apple designs on Apple devices).
- **Autocomplete dictionary: 9,865 words** (the most frequent English words) merged with the document's own words — the old 250-word list missed most ordinary words.

## v1.3.11 — Uploaded files manager, tidier settings

- **A manager for every uploaded file**: Settings → Data → *Manage uploaded files* (also the ⋯ More menu and ⌘K) lists every image, audio, video, PDF and embedded HTML file with a thumbnail for images, the pages that use it, and a Delete button per row.
- **Two sizes per file — normal and zipped**: *raw* is the exact uploaded bytes (the old storage line counted base64 characters and overstated files by a third); *zipped* is the same bytes through the browser's gzip compressor — what the file costs in a compressed export or on a gzip-serving host. A 300 KB screenshot shows as 300 KB raw · 90 KB zipped.
- **A storage overview line**: media totals raw and gzipped, pages and settings in localStorage, snapshot bytes, and the browser's storage quota usage where the browser reports one.
- **Clean-up**: unused files sort first with dashed borders and *Clean unused* removes them in one confirmed click; deleting a used file asks first and names the pages. Search by file or page, sort unused-first / largest-first / name.
- **Settings cleaned up**: the Data section is now four rows with one job each — Storage overview, Uploaded files, Backups & snapshots, Reset — and the compress-on-upload / auto-pattern toggles moved to Appearance under an Editor row. Every control kept its behavior; only the arrangement changed.
- **Verified** with 77 checks: exact raw and zipped sizes against Python's own gzip and base64 decode, used/unused state, page links, delete and clean-up flows, the storage line, search and sort, settings structure and behavior, plus all earlier suites re-run.

## v1.3.10 — Instant suggestions, Auto direction by default

- **Suggestions appear with the keystroke**: the list used to wait 350 ms after the last key and then read the whole page again. It is now refreshed on every key and the words of the page are counted once and reused — key to list takes 2 ms on a 5 KB page, 5 ms on 50 KB and 11 ms on 200 KB (v1.3.9: 354, 369 and 432 ms, same machine). Word suggestions complete Latin words.
- **Persian text on the right while editing an existing page**: a page saved under the old default kept the direction LTR, and the editor preview obeyed it, so `## تست` or `> فارسی` typed into an existing page stayed on the left. The preview now follows the text being edited, block by block.
- **Auto (per block) is the default direction**. A profile written by an earlier version is switched to Auto once; a profile set to RTL keeps it (RTL was never a default), while LTR — the old default — cannot be told apart from a choice and has to be picked again if wanted.
- **Old pages read per block too**: the direction stored with a page is no longer read in Auto mode, so pages saved by earlier versions align by their text without being opened and saved again. In the LTR and RTL modes it still wins.
- **Callouts and data tables follow the author's text**: their app-written English ("Tip", the search bar) used to decide the direction and left a Persian callout on the left.
- **The open page follows a change of direction at once**; the status bar updates after saving an existing page; no word is listed twice in the suggestions; quote corners follow the side of the quote's bar.
- **Verified** with 81 checks (editing and viewing a page saved by v1.3.9, every kind of block on an all-Persian page, the one-time switch of old profiles, the content and placement of the suggestion list, its timing on 5 KB / 50 KB / 200 KB pages) and by rerunning the suites of v1.3.3 to v1.3.9 (169 checks).

## v1.3.9 — Saving pushes to GitHub

- **Ctrl+S pushes**: after the first publish, saving a page in the editor (Ctrl+S) re-publishes the content to the repository and refreshes the github.io site; closing Settings pushes the same way. The local save happens first, so a failed push (offline, quota, GitHub error) never costs the work — a toast names the problem.
- **No empty commits**: before uploading, the push compares the content signatures of local and remote; matching signatures skip the upload entirely.
- **First push from Ctrl+S**: the push path also creates the repository when it does not exist yet, so the very first publish can happen from a save after pasting the token.
- **Verified** against the simulated GitHub API (22 checks): save-push uploads the two files, identical saves upload nothing, outage keeps the local save, no token → no API traffic, closing Settings pushes, exports carry no token.

## v1.3.8 — Publish to GitHub in one click

- **One-click publish**: Settings → *Publish & Sync (GitHub)*. Paste a fine-grained token, pick Public / Private, press **Publish to GitHub** — Lumen creates the repository (yours or an organisation's), uploads `index.html`, `lumen-data.json` and `.nojekyll`, and switches on GitHub Pages; the panel links to the repository and to the site and reports the first build.
- **Friendly GitHub errors**: a missing repository leads to the publish offer; a token without a needed permission gets a message naming it (Repository creation, Contents, Pages).
- **Update check by content**: the GitHub copy is compared by a content hash (the old length-based signature made every re-publish look like an update).
- **Security fix**: exported HTML (and therefore the published page) no longer embeds the GitHub token or the AI key.
- **Stylesheet fix**: a duplicated `.tour-jump {` line (since v1.3.1) had nested 58 rules inside it — the PDF viewer bar, the editor suggestion list, the `curl` action bar and the tour step input never got their styles. They apply again, and the suggestion list is now anchored to the caret, follows scrolling and flips above the last line.
- **Published like this**: the flow is verified against a simulated GitHub API (60 checks) plus a live cross-origin preflight to `api.github.com`; the request bodies follow GitHub's REST documentation.

## v1.3.7 — PDF embeds fixed for real browsers

- **Binary-safe PDF bytes**: the frame now receives the exact file bytes (the old string decode UTF-8 re-encoded bytes ≥ 0x80 and corrupted the file — blank frame).
- **No-plugin fallback**: webviews without a PDF plugin get a card with Open / Save instead of a white frame.
- **Tolerant `:::pdf` parsing**: one-line form and closer with trailing text both work.
- **Page-level PDF drop** explains to drop media into the editor instead of "No .md files found".

## v1.3.6 — Clean autocomplete, PDF embeds that render

- **Autocomplete**: frequency-ranked, shortest-word-first list (typing 'th' → the, than, that); no hint labels, one plain row color, ⇥ Tab title above the box.
- **PDF embeds**: dropping a PDF writes a `:::pdf` block that renders a viewer (file name, Open/Save bar, blob-URL frame). Old broken `<embed>` markup heals into the same viewer; missing files show a friendly note.

## v1.3.5 — Suggestion box tuning, curl bar + proxy fallback

- **Suggestion box**: one ⇥ Tab title above the box, plain rows (no per-row chips, no selection color change); **Tab cycles** — 1st Tab inserts row 1, next Tab swaps it for row 2, Esc keeps the choice and closes.
- **Curl runner**: ▶ Run / ⎘ Copy in a compact action bar above the command; CORS-blocked requests retry through a public proxy and show the response with a *via proxy* note.

## v1.3.4 — RTL preview, suggestion list

- **RTL while editing**: the editor preview follows the page/text direction — Persian pages preview right-to-left with math still LTR-isolated.
- **Suggestion list**: every row leads with a ⇥ Tab chip; pattern row (Date/Time/curl) plus word rows — completion and spelling fix from a built-in dictionary plus the document's own words. ↑/↓ to move, Tab to accept, Esc to dismiss, clicking a row accepts.

## v1.3.3 — Suggestions, minimal curl, RTL math fix

- **Auto-pattern became an autocomplete suggestion**: a ghost hint at the caret; **Tab** accepts once, **Esc** dismisses, nothing is ever rewritten automatically. Deleting a wrapper keeps it deleted. Hints also cover `Time(...)` and `curl` lines; the Settings toggle disables them.
- **Curl blocks are minimal**: the command, one ▶ button, a status line and the body after running — no converted-code dump or header table.
- **RTL math fixed**: KaTeX renders as an LTR `unicode-bidi: isolate` island inside RTL paragraphs, so `E = mc²` keeps its visual order on the Persian page (both render paths).

## v1.3.2 — Auto-pattern in the source text, executable curl, direction Auto

- **Auto-pattern writes into the text**: typing `12/1/01` rewrites the source to `Date(12/1/01)` and `13:00` to `Time(13:00)`; chips exist only where the wrapper exists (delete it to render plain). Toggle in Settings → *Auto-pattern while typing*; a `curl` line becomes a fenced ```curl block.
- **Executable curl**: ```curl blocks convert curl → fetch, with a Run button, response panel (status, headers, body, timing) and CORS errors explained. Mapped flags: -X, -H, -d, --data-*, -F, -A, -e, -b; unmapped ones are kept as comments.
- **Direction Auto**: third direction option — interface LTR, each block aligns itself (Persian/Arabic → RTL). Re-saving a page in Auto mode clears its old pin.
- **Fixed encrypted export**: the gate double-stringified its payload so the correct password was rejected. Round-trip verified.

## v1.3.1 — Time badges, HTML-only encryption, image paste, emoji picker, tour typing

- **Dates and times render as badges** — `Date(12/10/26)` and `Time(13:00)` chips with icons and distinct colours; times support `13:00`, `01:00AM`, `9 a.m.`, `12 noon`, `14:30:05`. Click a time chip for 24h/12h/minutes forms; click a date for ISO, relative time and the D/M ↔ M/D flip.
- **Encrypted export is HTML-only**: one file, encrypted with AES-GCM + PBKDF2; only the small password gate stays readable, and it decrypts and renders the rest. No separate encrypted JSON backup.
- **Ctrl+V pastes images** in the editor: copied screenshots are compressed, stored, and inserted as markdown at the cursor.
- **Built-in emoji picker** on the page/document icon fields, searchable by keyword (“lock”, “book”, “chart”).
- **Tours are typeable**: the step counter is an input — type a number and press Enter to jump; `:::tour` also accepts a JSON `steps` body.

## v1.3.0 — Smart dates, data tables, formula box, encryption

- **E now edits the current page; N creates a new one** (E used to always open a blank page — fixed).
- **Smart dates**: dates in page text (12/10/2026, 2026-12-09, 10 Dec 2026, December 25, 2026 …) are interactive — click for the full value, relative time, and a D/M ↔ M/D flip for ambiguous forms. Default is settable in Settings.
- **Data tables**: ` ```datatable ` CSV blocks render as interactive tables — sort, filter, hide columns, per-column stats, data bars, CSV copy/download, and Excel-style formulas (`=C2*25`, `=SUM(C)`, `=AVG(D)`, `MIN/MAX/COUNT/STDEV`).
- **Math formula box**: Ctrl+M in the editor opens a dialog with live KaTeX preview and a symbol palette.
- **Password protection**: Export → Encrypted HTML (AES-GCM + PBKDF2, 310k iterations, gate page with password prompt — no tools needed); the JSON backup can be encrypted too and re-imported with the password.

## Fixes in v1.2.1

A polish pass over every screen (reading pages, search, command palette, settings, version history, export, editor, outline, image zoom, all five themes, right-to-left layout, print and phone widths):

- Single-key shortcuts are paused while a dialog, a menu or the editor is open, or while you type in a field, so they can no longer fire behind a dialog. `Esc` closes only the top layer
- `?` opens a keyboard-shortcuts dialog (the command palette stays on `⌘K`)
- The editor shows unsaved changes and asks before they are lost (close, switch page, leave the file)
- Delete page, restore snapshot, apply update and reset use an in-app confirmation dialog instead of the browser's blocked `confirm()`, which made *Delete page* do nothing in embedded previews
- Top bar regrouped; the duplicate `</>` export button was removed and actions that do not fit move into a **⋯ More** menu
- Phones: sidebar drawer with backdrop, search button in the top bar, Write / Preview switch in the editor, hideable formatting toolbar
- Search dropdown is aligned under the field (under the top bar on phones) with a result count and close button
- Reading progress and last-visit time are correct on every page; previous / next arrows follow the reading direction
- Sidebar entries, outline links, heading anchors and outline cards are real, keyboard-accessible links; wide tables scroll inside their own box
- Contrast of muted text, accent text, status colours and small labels raised to at least 4.5:1 on all five themes; custom accents get a readable text variant automatically
- Visible keyboard focus, reduced-motion support, and a print stylesheet that hides all controls

## Fixes in v1.2

- Dropping a `.html` file into the editor embeds it as a **live sandboxed page** instead of a code block (↗ Open / ⬇ Save actions included; survives export)
- **Ctrl+S outside the editor downloads a standalone copy** of the whole file — it used to be swallowed and do nothing
- New 💾 **Save this file** button in the top bar (works in viewer mode and inside exported files — the reliable way to save where the browser's “save page” fails)
- Export & Import page no longer claims standalone HTML is “not yet implemented”

## Fixes in v1.1

- Uploads no longer break storage (IndexedDB + image compression — was the "too large" bug)
- ⌘K arrow keys keep the selection in view (was the "scroll doesn't move" bug)
- Every overlay has a visible ✕ close button
- Viewers get a clean read-only mode instead of annoying edit controls
- Mermaid diagrams follow light/dark themes
- Block syntax inside code examples renders as code, not as blocks
- Duplicate heading anchors, a TOC listener leak, density reset, quote-in-title escaping, `</script>`-safe exports, and a few more small ones

## License

See [LICENSE](LICENSE).
