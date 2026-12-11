// SoundPrint PNG -> data bits -> Reed-Solomon repair -> chunk -> original audio file.
'use strict';
(function () {
  const SP = globalThis.SoundPrint;
  const NOT_OURS = 'No readable SoundPrint data. The image may not be a SoundPrint, or it was resized, edited, screenshotted or badly damaged.';

  // Reads one PNG. Resolves to a verified part, or throws with a reason.
  SP.readPart = async pngBytes => fromPixels(await SP.readPng(pngBytes));

  // Decodes exact pixel values, whether they came from a PNG or from an image inside a PDF.
  async function fromPixels({ width, height, rgb }) {
    const blocks = SP.blocksFor(width, height);
    if (!blocks) throw new Error(NOT_OURS);

    const payload = new Uint8Array(blocks * SP.RS_K);
    const block = new Uint8Array(SP.RS_N);
    let repaired = 0, failed = 0;
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < SP.RS_N; i++) {
        const n = (i * blocks + b) * 2;
        block[i] = ((rgb[n] & 15) << 4) | (rgb[n + 1] & 15);
      }
      const result = SP.rsDecode(block);
      if (result < 0) failed++;
      else repaired += result;
      payload.set(block.subarray(0, SP.RS_K), b * SP.RS_K);
      // Give up early on images that clearly are not ours.
      if (failed > 20 && failed > b / 2) throw new Error(NOT_OURS);
      if (b % 500 === 499) await SP.pause();
    }

    if (SP.MAGIC.some((v, i) => payload[i] !== v)) throw new Error(NOT_OURS);
    if (payload[4] !== SP.VERSION) throw new Error(`This SoundPrint uses version ${payload[4]}, which this app cannot read.`);
    const view = new DataView(payload.buffer);
    const end = SP.HEADER_FIXED + payload[7];
    if (view.getUint32(end) !== SP.crc32(payload.subarray(0, end))) throw new Error('The image header is damaged. Get a fresh copy of this image.');

    const part = {
      format: payload[5],
      compressed: payload[6] === 1,
      originalSize: view.getUint32(8),
      storedSize: view.getUint32(12),
      count: view.getUint16(16),
      index: view.getUint16(18),
      hash: SP.hex(payload.subarray(28, 60)),
      name: new TextDecoder().decode(payload.subarray(SP.HEADER_FIXED, end)),
      repaired,
    };
    const length = view.getUint32(20);
    if (!SP.FORMATS[part.format] || !part.count || part.index >= part.count || part.originalSize > SP.MAX_FILE ||
        part.storedSize > SP.MAX_FILE || end + 4 + length > payload.length) {
      throw new Error('The image header is not valid.');
    }
    part.data = payload.slice(end + 4, end + 4 + length);
    if (failed || SP.crc32(part.data) !== view.getUint32(24)) {
      throw new Error(`Part ${part.index + 1} of ${part.count} of "${part.name}" is too damaged to repair. Get a fresh copy of that image.`);
    }
    return part;
  }

  // ---------- SoundPrints stored inside a PDF ----------
  // A PDF keeps an image losslessly when it uses FlateDecode, so its exact pixels can be read back.
  // A PNG of a whole rendered page cannot work: the page is resized, which changes every pixel.
  const isPdf = bytes => String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-';

  function unfilter(raw, width, height, channels) {
    const stride = width * channels, px = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      const filter = raw[y * (stride + 1)];
      for (let x = 0; x < stride; x++) {
        const i = y * stride + x, a = x >= channels ? px[i - channels] : 0, up = y ? px[i - stride] : 0;
        const c = y && x >= channels ? px[i - stride - channels] : 0;
        let predict = 0;
        if (filter === 1) predict = a;
        else if (filter === 2) predict = up;
        else if (filter === 3) predict = (a + up) >> 1;
        else if (filter === 4) { const q = a + up - c, pa = Math.abs(q - a), pb = Math.abs(q - up), pc = Math.abs(q - c); predict = pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
        px[i] = raw[y * (stride + 1) + 1 + x] + predict;
      }
    }
    return px;
  }

  // Text encodings some PDF makers wrap around image data. Both are lossless.
  function ascii85(data) {
    const out = [];
    let group = [];
    for (let i = 0; i < data.length; i++) {
      const c = data[i];
      if (c === 126) break; // "~>" ends the data
      if (c === 122 && !group.length) { out.push(0, 0, 0, 0); continue; } // "z"
      if (c < 33 || c > 117) continue;
      group.push(c - 33);
      if (group.length === 5) {
        const v = group.reduce((acc, d) => acc * 85 + d, 0);
        out.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
        group = [];
      }
    }
    if (group.length > 1) {
      const n = group.length;
      while (group.length < 5) group.push(84);
      const v = group.reduce((acc, d) => acc * 85 + d, 0);
      out.push(...[v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255].slice(0, n - 1));
    }
    return new Uint8Array(out);
  }
  function asciiHex(data) {
    const digits = String.fromCharCode(...data).replace(/>.*$/s, '').replace(/[^0-9a-f]/gi, '');
    const out = new Uint8Array(Math.ceil(digits.length / 2));
    for (let i = 0; i < out.length; i++) out[i] = parseInt((digits.substr(i * 2, 2) + '0').slice(0, 2), 16);
    return out;
  }

  SP.pdfImages = async bytes => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 65536) text += String.fromCharCode(...bytes.subarray(i, i + 65536));
    const images = [];
    let jpeg = false;
    for (let at = text.indexOf('stream'); at >= 0; at = text.indexOf('stream', at + 6)) {
      if (text.startsWith('endstream', at - 3)) continue;
      // Walk back to the dictionary in front of the stream.
      let end = at - 1;
      while (end > 0 && /\s/.test(text[end])) end--;
      if (text.slice(end - 1, end + 1) !== '>>') continue;
      let depth = 0, start = end - 1;
      for (; start > 0; start--) {
        if (text.startsWith('>>', start)) depth++;
        else if (text.startsWith('<<', start)) { if (--depth === 0) break; }
      }
      const dict = text.slice(start, end + 1);
      if (!/\/Subtype\s*\/Image/.test(dict)) continue;
      if (/\/DCTDecode|\/JPXDecode/.test(dict)) { jpeg = true; continue; }
      const num = key => +((dict.match(new RegExp('/' + key + '\\s+(\\d+)(?!\\s+\\d+\\s+R)')) || [])[1] || 0);
      const width = num('Width'), height = num('Height');
      if (num('BitsPerComponent') !== 8 || !width || !height || width > SP.MAX_SIDE || height > SP.MAX_SIDE) continue;
      if (/\/DeviceGray|\/DeviceCMYK|\/Indexed|\/ImageMask\s+true/.test(dict)) continue;
      const filters = ((dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/) || [])[1] || '').match(/\/\w+/g) || [];
      if (filters.some(f => !['/FlateDecode', '/ASCII85Decode', '/A85', '/ASCIIHexDecode', '/AHx', '/Fl'].includes(f))) continue;
      let from = at + 6;
      if (text[from] === '\r') from++;
      if (text[from] === '\n') from++;
      const length = num('Length');
      const stop = length && text.startsWith('endstream', text.slice(from + length).search(/\S/) + from + length) ? from + length : text.indexOf('endstream', from);
      if (stop < 0) continue;
      const data = bytes.subarray(from, stop);
      const predicted = num('Predictor') >= 10;
      const size = width * height * 3 + (predicted ? height : 0);
      try {
        let raw = data;
        for (const f of filters) {
          if (f === '/ASCII85Decode' || f === '/A85') raw = ascii85(raw);
          else if (f === '/ASCIIHexDecode' || f === '/AHx') raw = asciiHex(raw);
          else raw = await SP.inflate(raw, size);
        }
        if (raw.length < size) continue;
        images.push({ width, height, rgb: predicted ? unfilter(raw, width, height, 3) : raw.slice(0, size) });
      } catch (_) { /* Not a readable image; try the next one. */ }
      if (images.length % 4 === 3) await SP.pause();
    }
    return { images, jpeg };
  };

  // Returns every SoundPrint part in a PNG or a PDF.
  SP.readParts = async bytes => {
    if (!isPdf(bytes)) return [await SP.readPart(bytes)];
    const { images, jpeg } = await SP.pdfImages(bytes);
    const parts = [];
    let reason = '';
    for (const image of images) {
      try { parts.push(await fromPixels(image)); } catch (error) { if (error.message !== NOT_OURS) reason = reason || error.message; }
    }
    if (parts.length) return parts;
    throw new Error(reason || (jpeg
      ? 'This PDF stored its images as JPEG, which destroys SoundPrint data. Make the PDF again from the original PNG without image compression.'
      : 'No SoundPrint image was found in this PDF.'));
  };

  // Parts must all be present. Returns the original file only if its SHA-256 matches.
  SP.assemble = async parts => {
    const first = parts[0];
    const stored = new Uint8Array(first.storedSize);
    let at = 0;
    for (let i = 0; i < first.count; i++) {
      const part = parts.find(p => p.index === i);
      if (!part) throw new Error(`Part ${i + 1} is missing.`);
      if (at + part.data.length > stored.length) throw new Error('The parts do not fit together.');
      stored.set(part.data, at);
      at += part.data.length;
    }
    if (at !== stored.length) throw new Error('The parts do not add up to the full file.');
    const bytes = first.compressed ? await SP.inflate(stored, first.originalSize) : stored;
    if (bytes.length !== first.originalSize || SP.hex(await SP.sha256(bytes)) !== first.hash) {
      throw new Error('Checksum mismatch: the original audio could not be recovered.');
    }
    const format = SP.FORMATS[first.format];
    const base = first.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\.(mp3|wav|ogg|oga)$/i, '') || 'audio';
    const ext = /\.oga$/i.test(first.name) && format.ext === 'ogg' ? 'oga' : format.ext;
    return { bytes, name: `${base}.${ext}`, mime: format.mime };
  };
})();
