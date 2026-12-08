// SoundPrint format v1: constants, checksums, compression, Reed-Solomon and PNG.
// Shared by encoder.js and decoder.js. See README.md for the layout.
'use strict';
(function () {
  const SP = (globalThis.SoundPrint = globalThis.SoundPrint || {});

  SP.MAGIC = [0x53, 0x4e, 0x44, 0x50]; // "SNDP"
  SP.VERSION = 1;
  SP.FORMATS = { 1: { ext: 'mp3', mime: 'audio/mpeg' }, 2: { ext: 'wav', mime: 'audio/wav' }, 3: { ext: 'ogg', mime: 'audio/ogg' } };
  SP.HEADER_FIXED = 60; // bytes before the file name
  SP.RS_N = 255;
  SP.RS_K = 223; // 32 parity bytes: repairs up to 16 wrong bytes per block
  SP.MAX_SIDE = 2048;
  SP.MAX_FILE = 25 * 1024 * 1024;

  // How many Reed-Solomon blocks an image of this size carries (4 bits per colour channel).
  SP.blocksFor = (width, height) => Math.floor((width * height * 3) / 2 / SP.RS_N);

  // Let the page repaint during long loops.
  SP.pause = () => new Promise(resolve => setTimeout(resolve, 0));

  const CRC = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  SP.crc32 = bytes => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  SP.sha256 = async bytes => {
    if (!globalThis.crypto || !crypto.subtle) throw new Error('This page needs HTTPS or localhost to verify checksums.');
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  };
  SP.hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

  async function pipe(bytes, stream, limit) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const parts = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new Error('The data expands beyond its declared size.');
      }
      parts.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  SP.deflate = bytes => pipe(bytes, new CompressionStream('deflate'), Infinity);
  SP.inflate = (bytes, limit) => pipe(bytes, new DecompressionStream('deflate'), limit);

  // ---------- Reed-Solomon over GF(256), polynomial 0x11d ----------
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = EXP[i + 255] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const PARITY = SP.RS_N - SP.RS_K;

  let GEN = [1]; // highest degree first
  for (let i = 0; i < PARITY; i++) {
    const next = new Array(GEN.length + 1).fill(0);
    GEN.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    GEN = next;
  }

  // block: 255 bytes whose first 223 are data. Writes the 32 parity bytes.
  SP.rsEncode = block => {
    const rem = new Uint8Array(PARITY);
    for (let i = 0; i < SP.RS_K; i++) {
      const f = block[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[PARITY - 1] = 0;
      if (f) for (let j = 0; j < PARITY; j++) rem[j] ^= mul(GEN[j + 1], f);
    }
    block.set(rem, SP.RS_K);
  };

  function syndromes(block) {
    const s = new Uint8Array(PARITY);
    let bad = false;
    for (let i = 0; i < PARITY; i++) {
      let v = 0;
      for (let j = 0; j < SP.RS_N; j++) v = (v ? EXP[LOG[v] + i] : 0) ^ block[j];
      s[i] = v;
      if (v) bad = true;
    }
    return bad ? s : null;
  }
  const evaluate = (poly, x) => poly.reduceRight((acc, c) => mul(acc, x) ^ c, 0); // low degree first

  // Repairs block in place. Returns bytes corrected, or -1 if beyond repair.
  SP.rsDecode = block => {
    const s = syndromes(block);
    if (!s) return 0;
    // Berlekamp-Massey: find the error locator polynomial.
    let loc = [1], prev = [1], L = 0, m = 1, b = 1;
    for (let n = 0; n < PARITY; n++) {
      let d = s[n];
      for (let i = 1; i <= L; i++) d ^= mul(loc[i] || 0, s[n - i]);
      if (!d) { m++; continue; }
      const scale = mul(d, EXP[255 - LOG[b]]);
      const next = loc.slice();
      prev.forEach((c, i) => { next[i + m] = (next[i + m] || 0) ^ mul(scale, c); });
      for (let i = 0; i < next.length; i++) next[i] = next[i] || 0;
      if (2 * L <= n) { prev = loc; b = d; L = n + 1 - L; m = 1; } else m++;
      loc = next;
    }
    if (L > PARITY / 2) return -1;
    const omega = new Array(PARITY).fill(0);
    for (let i = 0; i < PARITY; i++) for (let j = 0; j <= i && j < loc.length; j++) omega[i] ^= mul(loc[j], s[i - j]);
    const derivative = loc.slice(1).map((c, i) => (i % 2 === 0 ? c : 0));
    let found = 0;
    for (let pos = 0; pos < SP.RS_N; pos++) {
      const degree = SP.RS_N - 1 - pos;
      const xInv = EXP[(255 - degree) % 255];
      if (evaluate(loc, xInv)) continue;
      const den = evaluate(derivative, xInv);
      if (!den) return -1;
      block[pos] ^= mul(EXP[degree], mul(evaluate(omega, xInv), EXP[255 - LOG[den]]));
      found++;
    }
    return found === L && !syndromes(block) ? found : -1;
  };

  // ---------- PNG (8-bit, lossless). Own reader/writer so the browser never alters pixel values. ----------
  const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, SP.crc32(out.subarray(4, 8 + data.length)));
    return out;
  }

  SP.writePng = async (rgb, width, height) => {
    const stride = width * 3;
    const raw = new Uint8Array((stride + 1) * height);
    for (let y = 0; y < height; y++) {
      const row = y * (stride + 1);
      raw[row] = 1; // "Sub" filter
      for (let x = 0; x < stride; x++) raw[row + 1 + x] = rgb[y * stride + x] - (x >= 3 ? rgb[y * stride + x - 3] : 0);
    }
    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    ihdr.set([8, 2, 0, 0, 0], 8);
    return new Blob([new Uint8Array(SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', await SP.deflate(raw)), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
  };

  SP.readPng = async bytes => {
    if (SIGNATURE.some((v, i) => bytes[i] !== v)) {
      throw new Error('Not a PNG file. If it was sent as a photo, it was converted and the audio data is lost. Ask for it to be sent as a file or document.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 8, width = 0, height = 0, channels = 0;
    const idat = [];
    while (at + 12 <= bytes.length) {
      const length = view.getUint32(at);
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      if (at + 12 + length > bytes.length) throw new Error('The PNG file is cut off. Transfer it again.');
      const data = bytes.subarray(at + 8, at + 8 + length);
      if (type === 'IHDR') {
        width = view.getUint32(at + 8);
        height = view.getUint32(at + 12);
        channels = data[9] === 2 ? 3 : data[9] === 6 ? 4 : 0;
        if (data[8] !== 8 || !channels || data[12] !== 0) throw new Error('This PNG was re-saved in a different format, so it cannot be decoded.');
        if (!width || !height || width > SP.MAX_SIDE || height > SP.MAX_SIDE) throw new Error('This image is not a SoundPrint size.');
      } else if (type === 'IDAT') idat.push(data);
      else if (type === 'IEND') break;
      at += 12 + length;
    }
    if (!channels || !idat.length) throw new Error('The PNG file is incomplete.');
    const stride = width * channels;
    let raw;
    try {
      raw = await SP.inflate(new Uint8Array(await new Blob(idat).arrayBuffer()), (stride + 1) * height);
    } catch (_) {
      throw new Error('The PNG file is damaged. Transfer it again.');
    }
    if (raw.length !== (stride + 1) * height) throw new Error('The PNG file is incomplete.');
    const px = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      for (let x = 0; x < stride; x++) {
        const i = y * stride + x;
        const a = x >= channels ? px[i - channels] : 0;
        const up = y ? px[i - stride] : 0;
        const c = y && x >= channels ? px[i - stride - channels] : 0;
        let predict = 0;
        if (filter === 1) predict = a;
        else if (filter === 2) predict = up;
        else if (filter === 3) predict = (a + up) >> 1;
        else if (filter === 4) {
          const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
          predict = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
        } else if (filter) throw new Error('The PNG file is damaged.');
        px[i] = raw[y * (stride + 1) + 1 + x] + predict;
      }
    }
    if (channels === 3) return { width, height, rgb: px };
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) rgb.set(px.subarray(i * 4, i * 4 + 3), i * 3);
    return { width, height, rgb };
  };
})();
