/* Recording narration for a book, one page at a time. */
(function () {
  'use strict';
  const MAX_SECONDS = 120;
  const SILENT = 0.0015;      // below this (about -56 dB) the microphone is treated as hearing nothing
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  let s = null;        // everything about the open recording session

  const MIC_KEY = 'fb.mic';
  const savedMic = () => { try { return localStorage.getItem(MIC_KEY) || ''; } catch (e) { return ''; } };
  const saveMic = (id) => { try { localStorage.setItem(MIC_KEY, id); } catch (e) { /* not remembered */ } };
  const micRequest = (id, exact) => ({
    audio: Object.assign({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }, id ? { deviceId: exact ? { exact: id } : { ideal: id } } : {})
  });

  /* How the microphone is captured. Whatever the browser records is then converted to MP3,
     because MP3 is the one sound format that plays on every phone, tablet and computer. */
  function pickFormat() {
    if (!window.MediaRecorder) return null;
    const options = [['audio/webm;codecs=opus', 'webm'], ['audio/webm', 'webm'], ['audio/mp4', 'm4a']];
    for (const [mime, ext] of options) if (MediaRecorder.isTypeSupported(mime)) return { mime: mime, ext: ext };
    return null;
  }

  let encoderReady = null;
  function loadEncoder() {
    if (!encoderReady) {
      encoderReady = new Promise((resolve, reject) => {
        const t = document.createElement('script');
        t.src = 'vendor/lamejs/lamejs.iife.js';
        t.onload = () => (window.lamejs ? resolve(window.lamejs) : reject(new Error('encoder missing')));
        t.onerror = () => reject(new Error('encoder could not load'));
        document.head.appendChild(t);
      }).catch((e) => { encoderReady = null; throw e; });
    }
    return encoderReady;
  }

  /* Decode what was recorded, check that it actually contains sound, and encode it as MP3. */
  async function toMp3(blob, ctx) {
    const lame = await loadEncoder();
    const buf = await new Promise((resolve, reject) => {
      blob.arrayBuffer().then((ab) => { const p = ctx.decodeAudioData(ab, resolve, reject); if (p && p.catch) p.catch(reject); }, reject);
    });
    const n = buf.length, mono = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
    let peak = 0;
    for (let i = 0; i < n; i++) { const v = mono[i] < 0 ? -mono[i] : mono[i]; if (v > peak) peak = v; }
    if (peak < SILENT) return { silent: true };
    // Many laptop microphones are very quiet. Bring the loudest moment up to a comfortable level,
    // by as much as 40 times, so a faint recording still plays back clearly.
    const gain = Math.min(40, 0.89 / peak);
    const enc = new lame.Mp3Encoder(1, buf.sampleRate, 64);
    const parts = []; const BLOCK = 1152 * 40;
    for (let at = 0; at < n; at += BLOCK) {
      const end = Math.min(n, at + BLOCK), pcm = new Int16Array(end - at);
      for (let i = at; i < end; i++) { const v = Math.max(-1, Math.min(1, mono[i] * gain)); pcm[i - at] = v < 0 ? v * 32768 : v * 32767; }
      const out = enc.encodeBuffer(pcm); if (out.length) parts.push(new Uint8Array(out));
      if ((at / BLOCK) % 8 === 7) await new Promise((r) => setTimeout(r, 0));      // keep the page responsive
    }
    const tail = enc.flush(); if (tail.length) parts.push(new Uint8Array(tail));
    return { blob: new Blob(parts, { type: 'audio/mpeg' }), seconds: buf.duration };
  }

  async function open(book, onClose) {
    const root = $('recorder');
    root.innerHTML = ''; root.hidden = false;
    const card = el('div', 'sheet-card signin-card');
    card.appendChild(el('h2', null, 'Record narration'));
    card.appendChild(el('p', null, 'You will read “' + book.title + '” aloud, one page at a time. You can listen back and redo any page.'));
    card.appendChild(el('p', 'consent', 'Your recording is saved with this book. Everyone who can open the book, including anyone with a share link to it, will be able to hear it. You or the person who uploaded the book can delete it at any time.'));
    const row = el('div', 'form-actions');
    const cancel = el('button', 'pill ghost', 'Cancel');
    const go = el('button', 'pill', 'I agree, start');
    row.append(cancel, go); card.appendChild(row);
    const msg = el('p', 'form-error'); msg.hidden = true; card.appendChild(msg);
    const wrap = el('div', 'sheet rec-consent'); wrap.appendChild(card); root.appendChild(wrap);
    cancel.addEventListener('click', () => close(onClose));

    go.addEventListener('click', async () => {
      go.disabled = true; msg.hidden = true;
      const fmt = pickFormat();
      if (!fmt || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        msg.textContent = 'This browser cannot record sound. Try a current version of Safari, Chrome or Edge.'; msg.hidden = false; return;
      }
      let stream, pages, audio;
      try { stream = await navigator.mediaDevices.getUserMedia(micRequest(savedMic(), false)); }
      catch (e) { msg.textContent = 'The microphone is needed to record. Allow it when your browser asks (or in its site settings), then try again.'; msg.hidden = false; go.disabled = false; return; }
      try { [pages, audio] = await Promise.all([book.pageUrls(), book.audioUrls()]); }
      catch (e) { stream.getTracks().forEach((t) => t.stop()); msg.textContent = e.message; msg.hidden = false; go.disabled = false; return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
      const source = ctx.createMediaStreamSource(stream); source.connect(analyser);
      loadEncoder().catch(() => {});                         // start fetching the MP3 encoder now
      s = { book: book, stream: stream, fmt: fmt, pages: pages, audio: audio, page: 0, rec: null, chunks: [], timer: null, started: 0, busy: false,
            onClose: onClose, player: new Audio(), ctx: ctx, analyser: analyser, source: source, heard: 0, levelTimer: null };
      build(root);
    });
  }

  function build(root) {
    root.innerHTML = '';
    const top = el('div', 'rec-top');
    top.appendChild(el('div', 'rec-title', s.book.title));
    const done = el('button', 'pill small', 'Done'); done.addEventListener('click', () => close(s.onClose));
    top.appendChild(done);
    const stage = el('div', 'rec-stage');
    s.img = el('img', 'rec-page'); s.img.alt = ''; stage.appendChild(s.img);
    s.label = el('div', 'rec-label');
    s.status = el('div', 'rec-status');
    s.micRow = el('label', 'rec-mic');
    s.micRow.appendChild(el('span', null, 'Microphone'));
    s.mic = el('select', 'text-input'); s.micRow.appendChild(s.mic);
    s.meter = el('div', 'rec-meter on'); s.level = el('div', 'rec-level'); s.meter.appendChild(s.level);
    s.micRow.appendChild(s.meter);
    s.mic.addEventListener('change', () => switchMic(s.mic.value));
    listMics();
    if (navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', listMics);
    // the bar shows what the chosen microphone hears, all the time, so the right one is easy to find
    const wave = new Uint8Array(s.analyser.fftSize);
    s.levelTimer = setInterval(() => {
      if (!s) return;
      s.analyser.getByteTimeDomainData(wave);
      let peak = 0; for (let i = 0; i < wave.length; i++) peak = Math.max(peak, Math.abs(wave[i] - 128) / 128);
      s.heard = Math.max(s.heard, peak);
      // shown on a loudness (decibel) scale, so a quiet microphone still moves the bar clearly
      s.level.style.width = Math.max(0, Math.min(100, Math.round((20 * Math.log10(peak + 1e-6) + 60) / 60 * 100))) + '%';
    }, 80);
    const controls = el('div', 'rec-controls');
    s.prev = el('button', 'pill ghost', 'Back');
    s.recBtn = el('button', 'rec-btn'); s.recBtn.setAttribute('aria-label', 'Record');
    s.play = el('button', 'pill ghost', 'Listen');
    s.next = el('button', 'pill', 'Next page');
    controls.append(s.prev, s.play, s.recBtn, s.next);
    s.dots = el('div', 'rec-dots');
    root.append(top, stage, s.label, s.micRow, s.status, controls, s.dots);

    s.prev.addEventListener('click', () => go(-1));
    s.next.addEventListener('click', () => go(1));
    s.recBtn.addEventListener('click', () => (s.rec ? stop() : start()));
    s.play.addEventListener('click', () => {
      if (!s.audio[s.page]) return;
      if (!s.player.paused) { s.player.pause(); s.play.textContent = 'Listen'; return; }
      s.player.src = s.audio[s.page];
      s.player.onended = () => { s.play.textContent = 'Listen'; };
      s.player.onerror = () => { s.play.textContent = 'Listen'; s.status.textContent = 'This recording could not be played on this device. Try recording the page again.'; };
      s.player.play().then(() => { s.play.textContent = 'Stop'; }).catch(() => { s.player.onerror(); });
    });
    show();
  }

  /* Fill the microphone list. Names are only available once the browser has permission. */
  async function listMics() {
    if (!s) return;
    let devices = [];
    try { devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch (e) { /* list stays empty */ }
    if (!s) return;
    const track = s.stream.getAudioTracks()[0];
    const current = (track && track.getSettings && track.getSettings().deviceId) || '';
    s.mic.innerHTML = '';
    devices.forEach((d, i) => { const o = el('option', null, d.label || 'Microphone ' + (i + 1)); o.value = d.deviceId; s.mic.appendChild(o); });
    if (current) s.mic.value = current;
    s.micRow.classList.toggle('single', devices.length < 2);
  }

  async function switchMic(id) {
    if (!s || s.rec || s.busy) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia(micRequest(id, true)); }
    catch (e) { s.status.textContent = 'That microphone could not be used. Choose another one.'; listMics(); return; }
    if (!s) { stream.getTracks().forEach((t) => t.stop()); return; }
    s.stream.getTracks().forEach((t) => t.stop());
    try { s.source.disconnect(); } catch (e) { /* already disconnected */ }
    s.stream = stream;
    s.source = s.ctx.createMediaStreamSource(stream); s.source.connect(s.analyser);
    if (s.ctx.state === 'suspended') s.ctx.resume();
    s.heard = 0;
    saveMic(id);
    s.status.textContent = 'Microphone changed. Say something: the bar should move.';
  }

  function show() {
    const n = s.book.pageCount;
    s.img.src = s.pages[s.page];
    s.label.textContent = (s.page === 0 ? 'Cover' : 'Page ' + s.page + ' of ' + (n - 1)) + (s.audio[s.page] ? ' · recorded' : '');
    s.status.textContent = s.rec ? '' : (s.audio[s.page] ? 'Tap the red button to record this page again.' : 'Tap the red button and read this page aloud.');
    s.prev.disabled = s.page === 0 || !!s.rec || s.busy;
    s.next.disabled = !!s.rec || s.busy;
    s.next.textContent = s.page === n - 1 ? 'Finish' : 'Next page';
    s.play.disabled = !s.audio[s.page] || !!s.rec || s.busy;
    s.recBtn.disabled = s.busy;
    s.mic.disabled = !!s.rec || s.busy;
    s.recBtn.classList.toggle('on', !!s.rec);
    s.dots.innerHTML = '';
    for (let i = 0; i < n; i++) s.dots.appendChild(el('span', 'rec-dot' + (s.audio[i] ? ' has' : '') + (i === s.page ? ' here' : '')));
  }

  function go(step) {
    if (s.rec || s.busy) return;
    s.player.pause(); s.play.textContent = 'Listen';
    const to = s.page + step;
    if (to >= s.book.pageCount) { close(s.onClose); return; }
    if (to < 0) return;
    s.page = to; show();
  }

  function start() {
    s.player.pause(); s.play.textContent = 'Listen';
    s.chunks = [];
    let rec;
    try { rec = new MediaRecorder(s.stream, { mimeType: s.fmt.mime, audioBitsPerSecond: 64000 }); }
    catch (e) { s.status.textContent = 'Recording could not start on this device.'; return; }
    rec.ondataavailable = (e) => { if (e.data && e.data.size) s.chunks.push(e.data); };
    rec.onstop = () => finish();
    s.rec = rec; s.started = Date.now(); s.heard = 0;
    if (s.ctx.state === 'suspended') s.ctx.resume();
    rec.start();
    s.timer = setInterval(() => {
      const secs = Math.floor((Date.now() - s.started) / 1000);
      s.status.textContent = 'Recording… ' + Math.floor(secs / 60) + ':' + (secs % 60 < 10 ? '0' : '') + (secs % 60) + '   Tap the button again when you finish the page.';
      if (secs >= 3 && s.heard < SILENT * 2) s.status.textContent = 'Recording… but no sound is reaching this microphone. Stop, then choose a different one in the Microphone list.';
      if (secs >= MAX_SECONDS) stop();
    }, 200);
    show();
    s.status.textContent = 'Recording…';
  }

  function stop() {
    if (!s.rec) return;
    clearInterval(s.timer);
    try { s.rec.stop(); } catch (e) { finish(); }
  }

  async function finish() {
    const length = Date.now() - s.started;
    const page = s.page;
    s.rec = null;
    if (length < 600 || !s.chunks.length) { show(); s.status.textContent = 'That was too short. Hold on a little longer.'; return; }
    const raw = new Blob(s.chunks, { type: s.fmt.mime.split(';')[0] });
    s.busy = true; show(); s.status.textContent = 'Saving…';
    try {
      let blob = raw, ext = s.fmt.ext;
      try {
        const mp3 = await toMp3(raw, s.ctx);
        if (mp3.silent) {
          s.busy = false; show();
          s.status.textContent = 'We could not hear anything in that recording. Choose a different microphone in the list (the bar moves when one can hear you), then try again.';
          return;
        }
        blob = mp3.blob; ext = 'mp3';
      } catch (e) { console.error('MP3 conversion failed; saving the original recording', e); }
      await Data.saveClip(s.book, page, blob, ext);
      s.audio[page] = URL.createObjectURL(blob);
      s.busy = false; show(); s.status.textContent = 'Saved. Listen back, record again, or go to the next page.';
      if (window.Sound) Sound.tap();
    } catch (e) {
      s.busy = false; show(); s.status.textContent = e.message;
    }
  }

  function close(onClose) {
    if (s) {
      clearInterval(s.timer); clearInterval(s.levelTimer);
      if (navigator.mediaDevices.removeEventListener) navigator.mediaDevices.removeEventListener('devicechange', listMics);
      if (s.rec) { s.rec.onstop = null; try { s.rec.stop(); } catch (e) { /* already stopped */ } }
      s.player.pause();
      s.stream.getTracks().forEach((t) => t.stop());      // lets go of the microphone
      try { s.ctx.close(); } catch (e) { /* already closed */ }
      s = null;
    }
    const root = $('recorder'); root.hidden = true; root.innerHTML = '';
    if (onClose) onClose();
  }

  window.Narrate = { open: open, _toMp3: toMp3 };
})();
