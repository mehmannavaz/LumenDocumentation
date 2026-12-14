#!/usr/bin/env bash
# ============================================================
# LUMEN — build script
# Concatenates the src/ parts into one self-contained
# HTML file: Lumen_documentation.html
#
# Nothing is fetched when the file is opened: the fonts, the
# libraries and the data below are all part of the output.
#
#   src/01-head.html       doctype, <head>, meta
#   src/02-styles.css      all CSS (wrapped in <style>)
#   src/02b-*.css          CSS of the newer feature modules
#   src/vendor/*.css       bundled fonts, highlight.js and KaTeX CSS
#   src/03-body.html       </head>, <body>, app markup, modals
#   src/vendor/*.js        the libraries, gzipped + base64 (see lib_block)
#   src/04-libs.js         unpacks those libraries at start (no network)
#   src/data/*.js          generated data (emoji catalog, autocomplete words)
#   src/05-engine.js       the Lumen engine (vanilla JS), first part
#   src/05a-*.js …         engine modules, concatenated inside the engine
#   src/05z-engine-end.js  the engine's public API and its closing lines
#   src/06-content.js      default documentation pages
#   src/07-tail.html       boot script, </body></html>
#
# src/vendor is produced by scripts/lumen_v1315_vendor.py (outside this
# repository); MANIFEST.json there lists every version, checksum and licence.
# ============================================================
set -euo pipefail
cd "$(dirname "$0")"

OUT="Lumen_documentation.html"
V="src/vendor"

# A library is written between <script> and </script>. A literal closing tag
# inside it would cut the file in two, and a "<!--" can put the HTML parser
# into a state where it keeps waiting past the closing tag. Both were
# reviewed by hand for the current files; the build stops if a library
# changes in either respect, so the change gets reviewed too.
lib_block() { # name, file, reviewed number of "<!--" in the file
  local name="$1" file="$2" reviewed="$3" found
  if grep -qi '</script' "$file"; then
    echo "BUILD STOPPED: $file contains </script" >&2
    exit 1
  fi
  # grep exits with 1 when it finds nothing, which pipefail would turn into a build error
  found=$({ grep -o -i '<!--' "$file" || true; } | wc -l | tr -d ' ')
  if [ "$found" != "$reviewed" ]; then
    echo "BUILD STOPPED: $file has $found '<!--' sequences; reviewed: $reviewed" >&2
    exit 1
  fi
  printf '<script type="text/x-lumen-lib" data-lib="%s">' "$name"
  # gzip -n: no time stamp or file name, so two builds of one source are identical
  { grep -v '^//# sourceMappingURL=' "$file" || true; } | gzip -9n | base64 | tr -d '\n'
  printf '</script>\n'
}

css_guard() { # file
  if grep -qi '</style' "$1"; then
    echo "BUILD STOPPED: $1 contains </style" >&2
    exit 1
  fi
}

for f in "$V/fonts.css" "$V/atom-one-dark.min.css" "$V/katex.min.css"; do css_guard "$f"; done

feature_css() { # every 02b-*.css and 02c-*.css file, in name order, each wrapped in <style>
  local f
  for f in src/02[bc]-*.css; do
    [ -e "$f" ] || return 0
    echo '<style>'
    cat "$f"
    echo '</style>'
  done
}

engine_modules() { # the 05*.js files after the engine's first part, in name order
  local f
  for f in src/05*.js; do
    case "$f" in src/05-engine.js) continue ;; esac
    echo ''
    echo "// ---- $f ----"
    cat "$f"
  done
}

{
  cat src/01-head.html
  echo '<style>'
  cat src/02-styles.css
  echo '</style>'
  feature_css
  echo '<!-- BUNDLED FONTS AND LIBRARY STYLES (Inter, Vazirmatn, JetBrains Mono, Lora; highlight.js; KaTeX) -->'
  echo '<style id="lumen-vendor-css">'
  cat "$V/fonts.css"
  echo ''
  cat "$V/atom-one-dark.min.css"
  echo ''
  cat "$V/katex.min.css"
  echo '</style>'
  cat src/03-body.html
  echo '<!-- BUNDLED LIBRARIES: gzipped and base64-encoded, unpacked by the loader below -->'
  lib_block marked    "$V/marked.min.js"    1
  lib_block dompurify "$V/purify.min.js"    0
  lib_block hljs      "$V/highlight.min.js" 1
  lib_block jszip     "$V/jszip.min.js"     0
  lib_block mermaid   "$V/mermaid.min.js"   2
  lib_block jsyaml    "$V/js-yaml.min.js"   0
  lib_block katex     "$V/katex.min.js"     0
  echo '<script>'
  cat src/04-libs.js
  echo '</script>'
  echo ''
  echo '<!-- GENERATED DATA (emoji catalog, autocomplete words) -->'
  echo '<script>'
  cat src/data/emoji-catalog.js
  echo '</script>'
  echo ''
  echo '<script>'
  cat src/data/words.js
  echo '</script>'
  echo ''
  echo '<!-- ENGINE + DOCUMENTATION CONTENT -->'
  echo '<script id="lumen-engine">'
  cat src/05-engine.js
  engine_modules
  echo ''
  echo '</script>'
  echo ''
  echo '<!-- DEFAULT DOCUMENTATION CONTENT -->'
  echo '<script>'
  cat src/06-content.js
  echo '</script>'
  echo ''
  cat src/07-tail.html
} > "$OUT"

echo "Built $OUT ($(wc -c < "$OUT") bytes, $(wc -l < "$OUT") lines)"
