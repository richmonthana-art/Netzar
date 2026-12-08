/* NETZAR persistent player. Runs only in netzar_player.html, which owns the one audio element.
 *
 * To play recovered audio, a page inside the shell sends:
 *   parent.postMessage({type:'netzar:track', name, mime, buffer}, location.origin, [buffer]);
 * In the desktop app (file://) use '*' in place of location.origin.
 * Send it only after recovery has succeeded. Pass a copy (bytes.slice().buffer) if the
 * page still needs the original bytes, because a transferred buffer is emptied.
 */
(() => {
  'use strict';

  // front(3).html shows profile setup to new users and sends returning users to the homepage.
  const START_URL = 'front(3).html';
  const HOME_URL = 'netzar_homepage.html';
  // SoundPrint has its own folder so its index.html and style.css do not overwrite NETZAR's.
  const SOUNDPRINT_URL = 'soundprint/index.html';

  const $ = id => document.getElementById(id);
  const audio = $('audio'), page = $('page'), importFrame = $('importFrame');
  let trackUrl = '', latestRequest = 0;

  const say = text => { $('message').textContent = text; };
  const clock = s => Number.isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';

  function showPanel(open) {
    $('panel').hidden = !open;
    $('playTab').setAttribute('aria-expanded', String(open));
  }

  function update() {
    const length = audio.duration, ready = Boolean(trackUrl);
    $('currentTime').textContent = clock(audio.currentTime);
    $('duration').textContent = clock(length);
    $('seek').value = length > 0 && Number.isFinite(length) ? Math.round(audio.currentTime / length * 1000) : 0;
    $('seek').disabled = !ready || !Number.isFinite(length);
    $('play').disabled = !ready || !audio.paused;
    $('pause').disabled = !ready || audio.paused;
    $('playTab').textContent = ready && !audio.paused ? '♫ PLAY' : '▶ PLAY';
  }

  function play() {
    audio.play().catch(error => {
      if (error.name !== 'AbortError') say('Tap PLAY to start the audio.');
    });
  }

  // Check that the new audio can be opened before touching the one that is playing.
  function canOpen(url) {
    return new Promise(resolve => {
      const probe = new Audio();
      const done = ok => { clearTimeout(timer); probe.onloadedmetadata = probe.onerror = null; probe.removeAttribute('src'); resolve(ok); };
      const timer = setTimeout(() => done(false), 15000);
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => done(true);
      probe.onerror = () => done(false);
      probe.src = url;
    });
  }

  async function load(blob, name) {
    const request = ++latestRequest;
    const url = URL.createObjectURL(blob);
    const ok = await canOpen(url);
    if (request !== latestRequest) { URL.revokeObjectURL(url); return false; }
    if (!ok) {
      URL.revokeObjectURL(url);
      say('That audio could not be opened. The current track has not changed.');
      showPanel(true);
      return false;
    }
    const old = trackUrl;
    trackUrl = url;
    audio.src = url;
    if (old) URL.revokeObjectURL(old);
    $('trackName').textContent = $('dockTrack').textContent = name || 'Recovered audio';
    say('');
    play();
    update();
    return true;
  }

  window.addEventListener('message', async event => {
    const data = event.data;
    const local = location.protocol === 'file:' && (event.origin === 'file://' || event.origin === 'null');
    if (event.origin !== location.origin && !local) return;
    if (event.source !== page.contentWindow && event.source !== importFrame.contentWindow) return;
    if (data && data.type === 'netzar:soundprint' && event.source === page.contentWindow) { onSoundPrint(true); return; }
    if (!data || data.type !== 'netzar:track' || !(data.buffer instanceof ArrayBuffer) || !data.buffer.byteLength) return;
    const fromImport = event.source === importFrame.contentWindow;
    const ok = await load(new Blob([data.buffer], { type: String(data.mime || '') }), String(data.name || ''));
    if (ok && fromImport) { importFrame.hidden = true; importFrame.removeAttribute('src'); }
  });

  $('playTab').onclick = () => showPanel($('panel').hidden);
  $('closePanel').onclick = () => showPanel(false);
  $('play').onclick = play;
  $('pause').onclick = () => audio.pause();
  $('seek').oninput = () => { if (Number.isFinite(audio.duration)) audio.currentTime = $('seek').value / 1000 * audio.duration; };
  $('openFile').onclick = () => $('file').click();
  $('file').onchange = () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (file) load(file, file.name);
  };
  $('importPrint').onclick = () => {
    // A second, separate copy of SoundPrint, so the page underneath stays where it is.
    if (!importFrame.getAttribute('src')) importFrame.src = SOUNDPRINT_URL + '?netzar=import';
    say('');
    importFrame.hidden = false;
  };
  $('soundPrintTab').onclick = () => {
    showPanel(false);
    page.src = SOUNDPRINT_URL + '?netzar=page';
  };
  $('homeTab').onclick = () => { page.src = HOME_URL; };

  // SoundPrint announces itself after each load, which swaps in BACK TO HOME.
  function onSoundPrint(yes) {
    $('homeTab').hidden = !yes;
    $('soundPrintTab').hidden = yes;
  }

  page.addEventListener('load', () => {
    onSoundPrint(false);
    try {
      document.title = page.contentDocument.title || 'NETZAR';
      page.contentDocument.addEventListener('keydown', e => { if (e.key === 'Escape') showPanel(false); });
    } catch (_) { /* The page in the frame cannot be read; the player still works. */ }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') showPanel(false); });

  ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'loadedmetadata'].forEach(type => audio.addEventListener(type, update));

  page.src = START_URL;
  update();
})();
