
// SoundPrint interface: encode, decode, local library and camera scan.
'use strict';

(function () {
  const SP = globalThis.SoundPrint;
  const $ = id => document.getElementById(id);
  const kb = n => n < 1048576
    ? `${(n / 1024).toFixed(1)} KB`
    : `${(n / 1048576).toFixed(2)} MB`;

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  // NETZAR shell integration.
  const netzar = window.parent !== window
    ? new URLSearchParams(location.search).get('netzar')
    : null;

  const tellNetzar = (message, transfer = []) =>
    window.parent.postMessage(
      message,
      location.protocol === 'file:' ? '*' : location.origin,
      transfer
    );

  // ---------- Navigation ----------

  const views = {
    tabEncode: 'encodeView',
    tabDecode: 'decodeView',
    tabScan: 'scanView'
  };

  function show(view) {
    for (const [tab, panel] of Object.entries(views)) {
      const active = panel === view;
      $(panel).hidden = !active;
      $(tab).classList.toggle('active', active);
      $(tab).setAttribute('aria-pressed', String(active));
    }

    if (view === 'decodeView') renderLibrary();

    if (view !== 'scanView') stopCamera();
  }

  $('tabEncode').onclick = () => show('encodeView');
  $('tabDecode').onclick = () => show('decodeView');
  $('tabScan').onclick = () => {
    show('scanView');
    if (!cameraStream) startCamera();
  };

  // ---------- Object URL management ----------

  const urls = {
    encode: [],
    decode: [],
    library: []
  };

  const link = (group, blob) => {
    const url = URL.createObjectURL(blob);
    urls[group].push(url);
    return url;
  };

  const release = group => {
    urls[group].forEach(URL.revokeObjectURL);
    urls[group] = [];
  };

  // ---------- Local PNG library ----------

  const DB_NAME = 'SoundPrintLibrary';
  const DB_VERSION = 1;
  const STORE_NAME = 'images';
  let dbPromise;

  function openLibrary() {
    if (!('indexedDB' in window)) {
      return Promise.reject(
        new Error('This browser does not support local image storage.')
      );
    }

    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = () => {
          const database = request.result;

          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, {
              keyPath: 'id',
              autoIncrement: true
            });
          }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(
          request.error || new Error('Could not open the image library.')
        );
      });
    }

    return dbPromise;
  }

  async function libraryRequest(mode, action) {
    const database = await openLibrary();

    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const store = transaction.objectStore(STORE_NAME);
      let request;

      try {
        request = action(store);
      } catch (error) {
        reject(error);
        return;
      }

      if (request) {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(
          request.error || new Error('Library operation failed.')
        );
      } else {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(
          transaction.error || new Error('Library operation failed.')
        );
      }
    });
  }

  const saveImage = record =>
    libraryRequest('readwrite', store => store.add(record));

  const getImages = () =>
    libraryRequest('readonly', store => store.getAll());

  const deleteImage = id =>
    libraryRequest('readwrite', store => store.delete(id));

  async function renderLibrary() {
    const target = $('library');
    release('library');
    target.replaceChildren();

    try {
      const records = await getImages();

      if (!records.length) {
        target.append(el('p', {
          className: 'empty-library',
          textContent: 'Your saved SoundPrint PNGs will appear here.'
        }));
        return;
      }

      records.sort((a, b) => b.savedAt - a.savedAt);

      for (const record of records) {
        const imageUrl = link('library', record.blob);

        const card = el('article', { className: 'library-card' },
          el('img', {
            src: imageUrl,
            alt: record.name
          }),
          el('div', { className: 'library-details' },
            el('strong', { textContent: record.name }),
            el('span', {
              className: 'file-size',
              textContent: kb(record.blob.size)
            }),
            el('div', { className: 'library-actions' },
              el('button', {
                type: 'button',
                className: 'primary',
                textContent: 'DECODE & PLAY',
                onclick: () => processFiles([
                  new File([record.blob], record.name, {
                    type: 'image/png'
                  })
                ])
              }),
              el('button', {
                type: 'button',
                className: 'delete-button',
                textContent: 'DELETE',
                onclick: async () => {
                  if (!confirm(
                    `Delete "${record.name}" from your SoundPrint library?`
                  )) return;

                  try {
                    await deleteImage(record.id);
                    await renderLibrary();
                  } catch (error) {
                    $('decodeStatus').textContent =
                      error.message || 'Could not delete this image.';
                  }
                }
              })
            )
          )
        );

        target.append(card);
      }
    } catch (error) {
      target.append(el('p', {
        className: 'empty-library',
        textContent: error.message || 'Could not load your image library.'
      }));
    }
  }

  $('refreshLibrary').onclick = renderLibrary;

  // ---------- Encode ----------

  let audioFile = null;

  $('audioInput').onchange = event => {
    audioFile = event.target.files[0] || null;

    release('encode');
    $('results').replaceChildren();
    $('encodeStatus').textContent = '';

    $('audioInfo').textContent = audioFile
      ? `${audioFile.name} · ${kb(audioFile.size)}`
      : '';

    $('generate').disabled = !audioFile;
  };

  async function samplesOf(buffer) {
    try {
      const context = new OfflineAudioContext(1, 1, 22050);
      return (await context.decodeAudioData(buffer)).getChannelData(0);
    } catch (_) {
      return null;
    }
  }

  $('generate').onclick = async () => {
    const file = audioFile;

    $('generate').disabled = true;
    $('audioInput').disabled = true;

    release('encode');
    $('results').replaceChildren();

    const status = message => {
      $('encodeStatus').textContent = message;
    };

    try {
      if (file.size > SP.MAX_FILE) {
        throw new Error('This prototype accepts files up to 25 MB.');
      }

      status('Reading audio…');

      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer.slice(0));

      if (!SP.detectFormat(bytes)) {
        throw new Error('Not recognised as an MP3, WAV or OGG file.');
      }

      const samples = await samplesOf(buffer);
      const result = await SP.encode(bytes, file.name, samples, status);

      for (const image of result.images) {
        const url = link('encode', image.blob);

        $('results').append(el('div', { className: 'card' },
          el('img', {
            src: url,
            alt: image.name
          }),
          el('div', {
            textContent:
              `${image.name} · ${image.width}×${image.height} · ${kb(image.blob.size)}`
          }),
          el('a', {
            className: 'download',
            href: url,
            download: image.name,
            textContent: 'DOWNLOAD PNG'
          })
        ));
      }

      const saved = result.compressed
        ? ` Compression: ${kb(result.originalSize)} → ${kb(result.storedSize)}.`
        : '';

      status(
        (result.images.length > 1
          ? `Done. Download all ${result.images.length} images.`
          : 'Done.') +
        saved +
        (samples
          ? ''
          : ' (The audio data is included, but a true sonogram could not be drawn.)')
      );
    } catch (error) {
      status(error.message || 'Encoding failed.');
    }

    $('generate').disabled = !audioFile;
    $('audioInput').disabled = false;
  };

  // ---------- Decode and playback ----------

  const sets = new Map();
  let queue = Promise.resolve();

  function stopCurrentPlayback() {
    const current = $('recovered').querySelector('audio');

    if (current) {
      current.pause();
      current.removeAttribute('src');
      current.load();
    }

    release('decode');
    $('recovered').replaceChildren();
  }

  async function finish(set) {
    const parts = [...set.parts.values()];
    const file = await SP.assemble(parts);

    stopCurrentPlayback();

    const url = link(
      'decode',
      new Blob([file.bytes], { type: file.mime })
    );

    const repaired = parts.reduce(
      (sum, part) => sum + part.repaired,
      0
    );

    const note = el('div', {
      textContent:
        `Checksum verified: identical to the original.${repaired
          ? ` Repaired ${repaired} damaged bytes.`
          : ''}`
    });

    const player = netzar
      ? null
      : el('audio', {
          controls: true,
          src: url,
          preload: 'auto'
        });

    if (player) {
      player.onerror = () => {
        note.textContent +=
          ' This browser cannot play this format, but you can download it.';
      };
    }

    $('recovered').append(el('div', {
      className: 'card current-audio'
    },
      el('strong', {
        textContent: `${file.name} · ${kb(file.bytes.length)}`
      }),
      note,
      ...(player ? [player] : []),
      el('a', {
        className: 'download',
        href: url,
        download: file.name,
        textContent: 'DOWNLOAD ORIGINAL AUDIO'
      })
    ));

    set.done = true;

    if (netzar) {
      const buffer = file.bytes.slice().buffer;

      tellNetzar({
        type: 'netzar:track',
        name: file.name,
        mime: file.mime,
        buffer
      }, [buffer]);

      return;
    }

    $('decodeStatus').textContent =
      `Recovered ${file.name}. Playing the newest SoundPrint.`;

    const playAttempt = player.play();

    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch(() => {
        $('decodeStatus').textContent =
          `Recovered ${file.name}. Press PLAY to start the audio.`;
      });
    }
  }

  function summary() {
    const waiting = [];

    for (const set of sets.values()) {
      if (set.done) continue;

      const first = set.parts.values().next().value;
      if (!first) continue;

      const missing = [];

      for (let i = 0; i < first.count; i++) {
        if (!set.parts.has(i)) missing.push(i + 1);
      }

      if (missing.length) {
        waiting.push(
          `"${first.name}": have ${set.parts.size} of ${first.count}. ` +
          `Still needed: part ${missing.join(', ')}.`
        );
      }
    }

    return waiting.join(' ');
  }

  function showImported(files) {
    const target = $('incoming');
    target.replaceChildren();

    for (const file of files) {
      const row = el('div', { className: 'import-row' },
        el('div', { className: 'import-name' },
          el('strong', { textContent: file.name }),
          el('span', { textContent: kb(file.size) })
        ),
        el('button', {
          type: 'button',
          className: 'save-button',
          textContent: 'SAVE PNG TO LIBRARY',
          onclick: async event => {
            const button = event.currentTarget;
            button.disabled = true;

            try {
              await saveImage({
                name: file.name,
                blob: file,
                savedAt: Date.now()
              });

              button.textContent = 'SAVED';
              button.classList.add('saved');
              await renderLibrary();
            } catch (error) {
              button.disabled = false;
              $('decodeStatus').textContent =
                error.message || 'Could not save this PNG.';
            }
          }
        })
      );

      target.append(row);
    }
  }

  async function decodeFiles(files) {
    for (const file of files) {
      $('decodeStatus').textContent = `Decoding ${file.name}…`;
      await SP.pause();

      try {
        if (file.size > 20 * 1048576) {
          throw new Error('This file is too large to be a SoundPrint image.');
        }

        const part = await SP.readPart(
          new Uint8Array(await file.arrayBuffer())
        );

        if (!sets.has(part.hash)) {
          sets.set(part.hash, {
            parts: new Map(),
            done: false
          });
        }

        const set = sets.get(part.hash);

        if (set.done) continue;

        set.parts.set(part.index, part);

        if (set.parts.size === part.count) {
          try {
            await finish(set);
          } catch (error) {
            sets.delete(part.hash);
            throw error;
          }
        }
      } catch (error) {
        $('problems').append(el('li', {
          textContent:
            `${file.name}: ${error.message || 'Could not decode.'}`
        }));
      }
    }

    $('decodeStatus').textContent =
      summary() ||
      ($('recovered').childElementCount
        ? 'Audio recovered.'
        : 'Nothing recovered yet.');

    $('reset').hidden = false;
  }

  function processFiles(files) {
    if (!files.length) return;

    stopCurrentPlayback();

    for (const [hash, set] of sets) {
      if (set.done) sets.delete(hash);
    }

    $('problems').replaceChildren();
    $('decodeStatus').textContent = 'Starting import…';

    queue = queue.then(() => decodeFiles(files)).catch(error => {
      $('decodeStatus').textContent =
        error.message || 'Import failed.';
    });
  }

  $('imageInput').onchange = event => {
    const files = [...event.target.files];
    event.target.value = '';

    if (!files.length) return;

    showImported(files);
    processFiles(files);
  };

  $('reset').onclick = () => {
    sets.clear();
    stopCurrentPlayback();
    $('incoming').replaceChildren();
    $('problems').replaceChildren();
    $('decodeStatus').textContent = '';
    $('reset').hidden = true;
  };

  // ---------- Camera scanner ----------

  let cameraStream = null;

  function cameraMessage(message) {
    $('cameraStatus').textContent = message;
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      cameraStream = null;
    }

    $('cameraVideo').srcObject = null;
    $('startCamera').disabled = false;
    $('captureCamera').disabled = true;
    $('stopCamera').disabled = true;
  }

  async function startCamera() {
    cameraMessage('Requesting camera permission…');
    $('cameraProblems').textContent = '';

    if (!navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia) {
      cameraMessage(
        'Camera access is unavailable. Open SoundPrint using HTTPS or localhost in a supported browser.'
      );
      return;
    }

    try {
      stopCamera();

      cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        }
      });

      $('cameraVideo').srcObject = cameraStream;
      await $('cameraVideo').play();

      $('startCamera').disabled = true;
      $('captureCamera').disabled = false;
      $('stopCamera').disabled = false;

      cameraMessage(
        'Camera ready. Position the SoundPrint image and capture it.'
      );
    } catch (error) {
      stopCamera();

      cameraMessage(
        error.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
          : error.message || 'Could not start the camera.'
      );
    }
  }

  async function captureCamera() {
    const video = $('cameraVideo');
    const canvas = $('cameraCanvas');
    const context = canvas.getContext('2d', {
      willReadFrequently: true
    });

    if (!cameraStream || !video.videoWidth || !video.videoHeight) {
      cameraMessage('Start the camera before capturing.');
      return;
    }

    $('captureCamera').disabled = true;
    cameraMessage('Capturing image…');
    $('cameraProblems').textContent = '';

    try {
      // Keep the captured image within the decoder's maximum dimensions.
      const scale = Math.min(
        1,
        2048 / video.videoWidth,
        2048 / video.videoHeight
      );

      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);

      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(result => {
          if (result) resolve(result);
          else reject(new Error('Could not capture the camera image.'));
        }, 'image/png');
      });

      const file = new File(
        [blob],
        `camera-scan-${Date.now()}.png`,
        { type: 'image/png' }
      );

      cameraMessage('Attempting to read captured SoundPrint…');

      // Reuse the existing decoder and multi-part recovery system.
      processFiles([file]);

      cameraMessage(
        'Capture submitted. Check the decoding result below. ' +
        'If this was a photograph, the original pixel data may have changed.'
      );
    } catch (error) {
      cameraMessage(error.message || 'Camera capture failed.');
    } finally {
      $('captureCamera').disabled = !cameraStream;
    }
  }

  $('startCamera').onclick = startCamera;
  $('captureCamera').onclick = captureCamera;
  $('stopCamera').onclick = () => {
    stopCamera();
    cameraMessage('Camera stopped.');
  };

  // ---------- Browser support and startup ----------

  if (!('CompressionStream' in window) ||
      !('DecompressionStream' in window)) {
    $('encodeStatus').textContent =
      $('decodeStatus').textContent =
      'This browser is too old for SoundPrint. Update it and reload.';

    $('audioInput').disabled = true;
    $('imageInput').disabled = true;
    $('generate').disabled = true;
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('service-worker.js').catch(() => {});
  }

  renderLibrary();

  if (netzar) {
    if (netzar === 'import') {
      show('decodeView');
    } else {
      window.addEventListener('load', () => {
        tellNetzar({ type: 'netzar:soundprint' });
      });
    }
  }
})();
