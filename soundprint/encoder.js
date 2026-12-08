// Audio bytes -> compressed (if it helps) -> chunks -> Reed-Solomon -> sonogram PNG(s).
'use strict';
(function () {
  const SP = globalThis.SoundPrint;

  SP.detectFormat = bytes => {
    const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 2;
    if (text(0, 4) === 'OggS') return 3;
    if (text(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0)) return 1;
    return 0;
  };

  function shortName(name) {
    const encoder = new TextEncoder();
    let chars = Array.from(String(name || 'audio'));
    while (encoder.encode(chars.join('')).length > 100) chars.pop();
    return encoder.encode(chars.join(''));
  }

  function header(info, piece, index) {
    const out = new Uint8Array(SP.HEADER_FIXED + info.name.length);
    const view = new DataView(out.buffer);
    out.set(SP.MAGIC, 0);
    out[4] = SP.VERSION;
    out[5] = info.format;
    out[6] = info.compressed ? 1 : 0;
    out[7] = info.name.length;
    view.setUint32(8, info.originalSize);
    view.setUint32(12, info.storedSize);
    view.setUint16(16, info.count);
    view.setUint16(18, index);
    view.setUint32(20, piece.length);
    view.setUint32(24, SP.crc32(piece));
    out.set(info.hash, 28);
    out.set(info.name, SP.HEADER_FIXED);
    // Bytes 60.. hold the name; the header's own CRC follows it.
    const full = new Uint8Array(out.length + 4);
    full.set(out);
    new DataView(full.buffer).setUint32(out.length, SP.crc32(out));
    return full;
  }

  // Smallest image (about 2:1, never below 640x320) that holds this many blocks.
  function sizeFor(blocks) {
    const pixels = Math.ceil((blocks * SP.RS_N * 2) / 3);
    const width = Math.min(SP.MAX_SIDE, Math.max(640, Math.ceil(Math.sqrt(pixels * 2))));
    const height = Math.max(320, Math.ceil(pixels / width));
    return { width, height };
  }

  // Split payload into 223-byte pieces, add parity, and interleave the blocks across
  // the whole image so a damaged patch is spread thinly over many blocks.
  async function protect(payload, blocks) {
    const out = new Uint8Array(blocks * SP.RS_N);
    const block = new Uint8Array(SP.RS_N);
    for (let b = 0; b < blocks; b++) {
      block.fill(0);
      block.set(payload.subarray(b * SP.RS_K, (b + 1) * SP.RS_K));
      SP.rsEncode(block);
      for (let i = 0; i < SP.RS_N; i++) out[i * blocks + b] = block[i];
      if (b % 500 === 499) await SP.pause();
    }
    return out;
  }

  // High 4 bits of each colour channel = picture. Low 4 bits = data.
  function embed(rgb, data) {
    for (let n = 0; n < rgb.length; n++) {
      const byte = data[n >> 1];
      const nibble = byte === undefined ? (n * 7) & 15 : n & 1 ? byte & 15 : byte >> 4;
      rgb[n] = (rgb[n] & 0xf0) | nibble;
    }
  }

  // In-place radix-2 FFT, for the sonogram picture only.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const angle = (-2 * Math.PI) / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const c = Math.cos(angle * k), s = Math.sin(angle * k);
          const a = i + k, b = a + len / 2;
          const r = re[b] * c - im[b] * s, m = re[b] * s + im[b] * c;
          re[b] = re[a] - r; im[b] = im[a] - m;
          re[a] += r; im[a] += m;
        }
      }
    }
  }

  const STOPS = [[0, 2, 3, 10], [0.35, 8, 20, 90], [0.6, 18, 56, 255], [0.8, 40, 190, 255], [1, 255, 229, 43]];
  function colour(v) {
    let i = 1;
    while (i < STOPS.length - 1 && v > STOPS[i][0]) i++;
    const a = STOPS[i - 1], b = STOPS[i], t = (v - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map(k => a[k] + (b[k] - a[k]) * t);
  }

  // Sonogram of the real samples when available; otherwise a pattern from the file bytes.
  async function paint(width, height, samples, bytes, from, to) {
    const rgb = new Uint8Array(width * height * 3);
    const size = 1024;
    const columns = Math.ceil(width / 2);
    const levels = [];
    let peak = 1e-9;
    for (let c = 0; c < columns; c++) {
      const position = from + ((to - from) * c) / columns;
      const mags = new Float32Array(size / 2);
      if (samples) {
        const start = Math.floor(position * Math.max(0, samples.length - size));
        const re = new Float32Array(size), im = new Float32Array(size);
        for (let i = 0; i < size; i++) re[i] = (samples[start + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
        fft(re, im);
        for (let i = 0; i < mags.length; i++) { mags[i] = Math.hypot(re[i], im[i]); if (mags[i] > peak) peak = mags[i]; }
      } else {
        const start = Math.floor(position * Math.max(0, bytes.length - mags.length));
        for (let i = 0; i < mags.length; i++) mags[i] = ((bytes[start + i] || 0) / 255) * (1 - i / mags.length);
        peak = 1;
      }
      levels.push(mags);
      if (c % 100 === 99) await SP.pause();
    }
    for (let y = 0; y < height; y++) {
      const bin = Math.floor(Math.pow(1 - y / height, 1.7) * (size / 2 - 1));
      for (let x = 0; x < width; x++) {
        const mag = levels[x >> 1][bin];
        const v = samples ? Math.max(0, Math.min(1, 1 + (20 * Math.log10(mag / peak + 1e-9)) / 75)) : mag;
        rgb.set(colour(v), (y * width + x) * 3);
      }
    }
    return rgb;
  }

  /**
   * @param {Uint8Array} bytes   the audio file exactly as uploaded
   * @param {string} name        original file name
   * @param {Float32Array|null} samples  decoded audio, used only for the picture
   * @param {(message: string) => void} progress
   */
  SP.encode = async (bytes, name, samples, progress = () => {}) => {
    const format = SP.detectFormat(bytes);
    if (!format) throw new Error('Not recognised as an MP3, WAV or OGG file.');
    if (bytes.length > SP.MAX_FILE) throw new Error('This prototype accepts files up to 25 MB.');

    progress('Compressing…');
    const packed = await SP.deflate(bytes);
    const compressed = packed.length < bytes.length * 0.99;
    const stored = compressed ? packed : bytes;

    const nameBytes = shortName(name);
    const headerLength = SP.HEADER_FIXED + nameBytes.length + 4;
    const perImage = SP.blocksFor(SP.MAX_SIDE, SP.MAX_SIDE) * SP.RS_K - headerLength;
    const count = Math.max(1, Math.ceil(stored.length / perImage));
    const info = { format, compressed, originalSize: bytes.length, storedSize: stored.length, count, name: nameBytes, hash: await SP.sha256(bytes) };

    const images = [];
    for (let index = 0; index < count; index++) {
      progress(`Building image ${index + 1} of ${count}…`);
      await SP.pause();
      const piece = stored.subarray(index * perImage, (index + 1) * perImage);
      const head = header(info, piece, index);
      const payload = new Uint8Array(head.length + piece.length);
      payload.set(head);
      payload.set(piece, head.length);
      const { width, height } = sizeFor(Math.ceil(payload.length / SP.RS_K));
      const data = await protect(payload, SP.blocksFor(width, height));
      const rgb = await paint(width, height, samples, bytes, index / count, (index + 1) / count);
      embed(rgb, data);
      const base = String(name || 'audio').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'audio';
      const part = count > 1 ? ` part ${index + 1} of ${count}` : '';
      images.push({ name: `${base} soundprint${part}.png`, blob: await SP.writePng(rgb, width, height), width, height });
    }
    return { images, format, compressed, originalSize: bytes.length, storedSize: stored.length };
  };
})();
