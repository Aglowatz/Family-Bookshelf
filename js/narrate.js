/* Recording narration for a book, one page at a time. */
(function () {
  'use strict';
  const MAX_SECONDS = 120;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  let s = null;        // everything about the open recording session

  function pickFormat() {
    if (!window.MediaRecorder) return null;
    // AAC in an .m4a plays on every phone, tablet and computer; WebM is the fallback (Firefox).
    const options = [['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/mp4', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/webm', 'webm']];
    for (const [mime, ext] of options) if (MediaRecorder.isTypeSupported(mime)) return { mime: mime, ext: ext };
    return null;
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
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch (e) { msg.textContent = 'The microphone is needed to record. Allow it when your browser asks (or in its site settings), then try again.'; msg.hidden = false; go.disabled = false; return; }
      try { [pages, audio] = await Promise.all([book.pageUrls(), book.audioUrls()]); }
      catch (e) { stream.getTracks().forEach((t) => t.stop()); msg.textContent = e.message; msg.hidden = false; go.disabled = false; return; }
      s = { book: book, stream: stream, fmt: fmt, pages: pages, audio: audio, page: 0, rec: null, chunks: [], timer: null, started: 0, busy: false, onClose: onClose, player: new Audio() };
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
    const controls = el('div', 'rec-controls');
    s.prev = el('button', 'pill ghost', 'Back');
    s.recBtn = el('button', 'rec-btn'); s.recBtn.setAttribute('aria-label', 'Record');
    s.play = el('button', 'pill ghost', 'Listen');
    s.next = el('button', 'pill', 'Next page');
    controls.append(s.prev, s.play, s.recBtn, s.next);
    s.dots = el('div', 'rec-dots');
    root.append(top, stage, s.label, s.status, controls, s.dots);

    s.prev.addEventListener('click', () => go(-1));
    s.next.addEventListener('click', () => go(1));
    s.recBtn.addEventListener('click', () => (s.rec ? stop() : start()));
    s.play.addEventListener('click', () => {
      if (!s.audio[s.page]) return;
      if (!s.player.paused) { s.player.pause(); s.play.textContent = 'Listen'; return; }
      s.player.src = s.audio[s.page]; s.player.onended = () => { s.play.textContent = 'Listen'; };
      s.player.play().then(() => { s.play.textContent = 'Stop'; }).catch(() => {});
    });
    show();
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
    s.rec = rec; s.started = Date.now();
    rec.start();
    s.timer = setInterval(() => {
      const secs = Math.floor((Date.now() - s.started) / 1000);
      s.status.textContent = 'Recording… ' + Math.floor(secs / 60) + ':' + (secs % 60 < 10 ? '0' : '') + (secs % 60) + '   Tap the button again when you finish the page.';
      if (secs >= MAX_SECONDS) stop();
    }, 250);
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
    const blob = new Blob(s.chunks, { type: s.fmt.mime.split(';')[0] });
    s.busy = true; show(); s.status.textContent = 'Saving…';
    try {
      await Data.saveClip(s.book, page, blob, s.fmt.ext);
      s.audio[page] = URL.createObjectURL(blob);
      s.busy = false; show(); s.status.textContent = 'Saved. Listen back, record again, or go to the next page.';
      if (window.Sound) Sound.tap();
    } catch (e) {
      s.busy = false; show(); s.status.textContent = e.message;
    }
  }

  function close(onClose) {
    if (s) {
      clearInterval(s.timer);
      if (s.rec) { s.rec.onstop = null; try { s.rec.stop(); } catch (e) { /* already stopped */ } }
      s.player.pause();
      s.stream.getTracks().forEach((t) => t.stop());      // lets go of the microphone
      s = null;
    }
    const root = $('recorder'); root.hidden = true; root.innerHTML = '';
    if (onClose) onClose();
  }

  window.Narrate = { open: open };
})();
