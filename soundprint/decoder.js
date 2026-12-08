// SoundPrint PNG -> data bits -> Reed-Solomon repair -> chunk -> original audio file.
'use strict';
(function () {
  const SP = globalThis.SoundPrint;
  const NOT_OURS = 'No readable SoundPrint data. The image may not be a SoundPrint, or it was resized, edited, screenshotted or badly damaged.';

  // Reads one PNG. Resolves to a verified part, or throws with a reason.
  SP.readPart = async pngBytes => {
    const { width, height, rgb } = await SP.readPng(pngBytes);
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
