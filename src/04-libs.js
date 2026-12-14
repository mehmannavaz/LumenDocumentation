/*
 * LUMEN — bundled libraries (v1.3.15)
 * Everything the engine needs is packed into this file. Nothing is
 * downloaded at run time: the file works from a disk, on a plane, behind a
 * firewall and on a phone with no signal.
 *
 * Each library sits in a <script type="text/x-lumen-lib" data-lib="…"> block
 * as base64 text of its gzip-compressed source (see build.sh and
 * src/vendor/MANIFEST.json for versions, checksums and licences). This
 * loader unpacks them one by one and evaluates each in global scope, which
 * has the same effect as loading the original file.
 *
 * Unpacking uses the browser's own DecompressionStream. Browsers without it
 * (Safari before 16.4, Firefox before 113) take the small pure-JS inflate
 * written below, so the file boots there too.
 */
(function () {
  const blocks = Array.prototype.slice.call(
    document.querySelectorAll('script[type="text/x-lumen-lib"][data-lib]')
  );
  const loaded = {};
  const failed = {};

  // Earlier versions cached the CDN copies in this database. It is unused
  // now — free the space (best-effort; storage can be blocked).
  try {
    if (window.indexedDB && indexedDB.deleteDatabase) indexedDB.deleteDatabase('lumen-cache');
  } catch (e) { /* ignore */ }

  function base64ToBytes(text) {
    const bin = atob(text.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function inflateNative(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
  }

  // ---- pure-JS fallback: gzip container + raw DEFLATE (RFC 1951) ----
  const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  // A canonical Huffman table: per code length, how many codes exist and
  // which symbols they stand for (the layout of Mark Adler's "puff").
  function buildTable(lengths, offset, count) {
    const counts = new Uint16Array(16);
    for (let i = 0; i < count; i++) counts[lengths[offset + i]]++;
    counts[0] = 0;
    const offs = new Uint16Array(16);
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
    const symbols = new Uint16Array(count);
    for (let i = 0; i < count; i++) if (lengths[offset + i]) symbols[offs[lengths[offset + i]]++] = i;
    return { counts, symbols };
  }

  function inflateRaw(src, pos) {
    let bitBuf = 0, bitCnt = 0;
    let out = new Uint8Array(Math.max(65536, src.length * 4));
    let outLen = 0;
    function bits(n) {
      while (bitCnt < n) { bitBuf |= src[pos++] << bitCnt; bitCnt += 8; }
      const v = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return v;
    }
    function room(n) {
      if (outLen + n <= out.length) return;
      let cap = out.length * 2;
      while (cap < outLen + n) cap *= 2;
      const next = new Uint8Array(cap);
      next.set(out.subarray(0, outLen));
      out = next;
    }
    function decode(t) {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= bits(1);
        const count = t.counts[len];
        if (code - first < count) return t.symbols[index + (code - first)];
        index += count;
        first = (first + count) << 1;
        code <<= 1;
      }
      throw new Error('invalid Huffman code');
    }
    function symbols(lit, dist) {
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) { room(1); out[outLen++] = sym; continue; }
        if (sym === 256) return;
        const li = sym - 257;
        if (li >= 29) throw new Error('invalid length code');
        const length = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        const dsym = decode(dist);
        if (dsym >= 30) throw new Error('invalid distance code');
        const distance = DIST_BASE[dsym] + bits(DIST_EXTRA[dsym]);
        if (distance > outLen) throw new Error('distance too far back');
        room(length);
        // A copy may overlap the bytes it is about to write (length > distance):
        // those repeat the bytes written a moment ago.
        const from = outLen - distance;
        if (distance >= length) {
          out.set(out.subarray(from, from + length), outLen);
          outLen += length;
        } else {
          for (let i = 0; i < length; i++) out[outLen++] = out[from + i];
        }
      }
    }
    // The fixed code tables (block type 1) are the same in every stream
    const fixedLengths = new Uint8Array(288);
    for (let i = 0; i < 144; i++) fixedLengths[i] = 8;
    for (let i = 144; i < 256; i++) fixedLengths[i] = 9;
    for (let i = 256; i < 280; i++) fixedLengths[i] = 7;
    for (let i = 280; i < 288; i++) fixedLengths[i] = 8;
    const fixedLit = buildTable(fixedLengths, 0, 288);
    const fixedDist = buildTable(new Uint8Array(30).fill(5), 0, 30);

    for (;;) {
      const last = bits(1);
      const type = bits(2);
      if (type === 0) {
        // Stored block: its bytes start at the next byte boundary
        bitBuf = 0; bitCnt = 0;
        const length = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        room(length);
        out.set(src.subarray(pos, pos + length), outLen);
        outLen += length;
        pos += length;
      } else if (type === 1) {
        symbols(fixedLit, fixedDist);
      } else if (type === 2) {
        const nLen = bits(5) + 257;
        const nDist = bits(5) + 1;
        const nCode = bits(4) + 4;
        const codeLengths = new Uint8Array(19);
        for (let i = 0; i < nCode; i++) codeLengths[CODE_ORDER[i]] = bits(3);
        const codeTable = buildTable(codeLengths, 0, 19);
        const lengths = new Uint8Array(nLen + nDist);
        for (let i = 0; i < nLen + nDist;) {
          const sym = decode(codeTable);
          if (sym < 16) { lengths[i++] = sym; continue; }
          let value = 0, repeat;
          if (sym === 16) {
            if (i === 0) throw new Error('invalid repeat');
            value = lengths[i - 1];
            repeat = 3 + bits(2);
          } else if (sym === 17) {
            repeat = 3 + bits(3);
          } else {
            repeat = 11 + bits(7);
          }
          while (repeat--) lengths[i++] = value;
        }
        symbols(buildTable(lengths, 0, nLen), buildTable(lengths, nLen, nDist));
      } else {
        throw new Error('invalid block type');
      }
      if (last) break;
    }
    return out.subarray(0, outLen);
  }

  function inflateFallback(bytes) {
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('not a gzip stream');
    if (bytes[2] !== 8) throw new Error('unsupported compression method');
    const flags = bytes[3];
    let pos = 10;
    if (flags & 4) pos += 2 + (bytes[pos] | (bytes[pos + 1] << 8));   // extra fields
    if (flags & 8) while (bytes[pos++]) {}                             // original file name
    if (flags & 16) while (bytes[pos++]) {}                            // comment
    if (flags & 2) pos += 2;                                           // header checksum
    return inflateRaw(bytes, pos);
  }

  function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.resolve(inflateFallback(bytes));
    return inflateNative(bytes).catch(function () { return inflateFallback(bytes); });
  }

  const ready = (async function () {
    for (const block of blocks) {
      const name = block.dataset.lib;
      try {
        const code = new TextDecoder().decode(await inflate(base64ToBytes(block.textContent)));
        (0, eval)(code);   // indirect eval: runs in global scope, like a <script src>
        loaded[name] = true;
      } catch (e) {
        failed[name] = String(e && e.message ? e.message : e);
        if (window.console) console.error('Lumen: could not unpack "' + name + '"', e);
      }
    }
  })();

  // The loader API the engine knows. Every library is already in this file,
  // so ensure() only waits for unpacking to finish.
  window.LumenLibs = {
    bundled: true,
    ready,
    ensure() { return ready; },
    status() {
      return {
        bundled: true,
        loaded: Object.keys(loaded),
        failed: Object.keys(failed),
        online: navigator.onLine,
      };
    },
    // Exposed for the test suite and for diagnostics
    _inflateFallback: inflateFallback,
  };
})();
