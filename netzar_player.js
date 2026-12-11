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
    if (ctx && ctx.state === 'suspended') ctx.resume();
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


  // ---- Sound effects: volume, repeat, bass boost, sustain and venue ----
  // Each venue is a room sound: decay = echo length in seconds, wet = how much room you hear,
  // lp = treble cut (Hz), bass = extra low end in dB, echo = slap-back delay in seconds.
  const VENUES = {
    off:     { decay: 0.4, wet: 0 },
    home:    { decay: 0.7, wet: 0.16, lp: 16000 },
    car:     { decay: 0.25, wet: 0.1, lp: 9000, bass: 5 },
    concert: { decay: 2.2, wet: 0.3, lp: 12000 },
    stadium: { decay: 4, wet: 0.42, lp: 8000, echo: 0.3 }
  };
  const KEY = 'netzar:player-fx';
  let fx = { volume: 100, bass: 0, sustain: 0, venue: 'off', loop: false };
  try { Object.assign(fx, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  if (!VENUES[fx.venue]) fx.venue = 'off';
  let ctx = null, n = null, irDecay = 0, irTimer = 0;

  function impulse(seconds) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds)), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  // The Web Audio chain is built on the first tap, because browsers only allow sound after one.
  function graph() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      n = {
        src: ctx.createMediaElementSource(audio), bass: ctx.createBiquadFilter(), tone: ctx.createBiquadFilter(),
        dry: ctx.createGain(), verb: ctx.createConvolver(), wet: ctx.createGain(),
        echo: ctx.createDelay(1), echoGain: ctx.createGain(), limit: ctx.createDynamicsCompressor()
      };
    } catch (_) { ctx = null; return; }
    n.bass.type = 'lowshelf'; n.bass.frequency.value = 110;
    n.tone.type = 'lowpass'; n.tone.frequency.value = 20000;
    n.limit.threshold.value = -3; n.limit.ratio.value = 12;
    n.src.connect(n.bass).connect(n.tone);
    n.tone.connect(n.dry).connect(n.limit);
    n.tone.connect(n.verb).connect(n.wet).connect(n.limit);
    n.tone.connect(n.echo).connect(n.echoGain).connect(n.limit);
    n.limit.connect(ctx.destination);
    applyFx();
  }

  function applyFx() {
    const v = VENUES[fx.venue], sus = fx.sustain / 100;
    audio.volume = fx.volume / 100;
    audio.loop = fx.loop;
    $('volume').value = fx.volume; $('volumeOut').textContent = fx.volume;
    $('bass').value = fx.bass; $('bassOut').textContent = fx.bass + ' dB';
    $('sustain').value = fx.sustain; $('sustainOut').textContent = fx.sustain;
    $('repeat').setAttribute('aria-pressed', String(fx.loop));
    document.querySelectorAll('#venues button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.venue === fx.venue)));
    try { localStorage.setItem(KEY, JSON.stringify(fx)); } catch (_) {}
    if (!ctx) return;
    const t = ctx.currentTime, wet = Math.min(0.75, v.wet + sus * 0.35);
    n.bass.gain.setTargetAtTime(fx.bass + (v.bass || 0), t, 0.05);
    n.tone.frequency.setTargetAtTime(v.lp || 20000, t, 0.05);
    n.wet.gain.setTargetAtTime(wet, t, 0.05);
    n.dry.gain.setTargetAtTime(1 - wet * 0.45, t, 0.05);
    n.echo.delayTime.value = v.echo || 0.3;
    n.echoGain.gain.setTargetAtTime(v.echo ? 0.22 + sus * 0.15 : 0, t, 0.05);
    // Sustain stretches the room's tail; rebuilding it is heavy, so wait until the slider settles.
    const decay = v.decay * (1 + sus * 2.5);
    if (Math.abs(decay - irDecay) > 0.05) {
      clearTimeout(irTimer);
      irTimer = setTimeout(() => { irDecay = decay; n.verb.buffer = impulse(decay); }, irDecay ? 150 : 0);
    }
  }

  const setFx = (key, value) => { fx[key] = value; applyFx(); };
  $('volume').oninput = () => setFx('volume', +$('volume').value);
  $('bass').oninput = () => setFx('bass', +$('bass').value);
  $('sustain').oninput = () => setFx('sustain', +$('sustain').value);
  $('repeat').onclick = () => setFx('loop', !fx.loop);
  $('venues').onclick = e => { const b = e.target.closest('button'); if (b) setFx('venue', b.dataset.venue); };
  document.addEventListener('pointerdown', graph);
  document.addEventListener('keydown', graph);
  audio.addEventListener('play', () => { if (ctx && ctx.state === 'suspended') ctx.resume(); });
  applyFx();

  ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'loadedmetadata'].forEach(type => audio.addEventListener(type, update));

  page.src = START_URL;
  update();
})();
