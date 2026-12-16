/* Family Bookshelf — the shelf, the page-flip reader, sign-in, and arranging your own shelf. */
(function () {
  'use strict';

  let BOOKS = [];            // the books on this person's shelf, in order (hidden ones included)
  let arranging = false;
  let ready = false;         // signed in and shelf loaded
  const $ = (id) => document.getElementById(id);

  const ICONS = {
    close: '<svg viewBox="0 0 24 24"><path d="M4 5h4v14H4zM10 5h4v14h-4zM16.2 6.2l3.6-.9 3 12.6-3.6.9z" transform="scale(.92) translate(.6 1)"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
    unfull: '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    menu: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20c.8-3.8 3.7-5.6 7.2-5.6s6.400 1.800 7.200 5.600"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500S2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24"><path d="M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500S2.500 12 2.500 12z"/><path d="M4 4l16 16"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    music: '<svg viewBox="0 0 24 24"><path d="M9 17.500V5.500l10-2v12"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/></svg>',
    musicOff: '<svg viewBox="0 0 24 24"><path d="M9 17.500V5.500l10-2v12"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/><path d="M3 3l18 18"/></svg>',
    read: '<svg viewBox="0 0 24 24"><circle cx="8" cy="7.500" r="3.300"/><path d="M2 20.500c.600-4 2.900-6 6-6s5.400 2 6 6"/><path d="M15.500 5.500a4 4 0 0 1 0 5.500M18.300 3a8 8 0 0 1 0 10.500"/></svg>',
    readOn: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3M8.500 21h7"/></svg>'
  };

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  /* ───────── Shelf ───────── */
  const shelf = $('shelf');
  function renderShelf() {
    shelf.innerHTML = '';
    const rows = document.createElement('div');
    rows.className = 'shelf-rows';
    shelf.appendChild(rows);
    const shown = BOOKS.filter((b) => arranging || !b.hidden);
    $('shelf-empty').hidden = !ready || shown.length > 0;
    shown.forEach((book, i) => {
      const b = document.createElement('div');
      b.className = 'book' + (book.hidden ? ' is-hidden' : '') + (book.isNew ? ' is-new' : '');
      b.dataset.id = book.id;
      b.tabIndex = 0;
      b.setAttribute('role', 'button');
      b.setAttribute('aria-label', (arranging ? 'Move ' : 'Open ') + book.title);
      if (!arranging) b.style.animationDelay = (i * 70) + 'ms'; else b.style.animation = 'none';
      const img = document.createElement('img');
      img.src = book.coverUrl;
      img.alt = '';
      img.draggable = false;
      b.appendChild(img);
      if (arranging) {
        const eye = document.createElement('button');
        eye.className = 'eye-btn';
        eye.innerHTML = book.hidden ? ICONS.eyeOff : ICONS.eye;
        eye.setAttribute('aria-label', (book.hidden ? 'Show ' : 'Hide ') + book.title);
        eye.addEventListener('click', (e) => { e.stopPropagation(); toggleHidden(book, b, eye); });
        b.appendChild(eye);
        b.addEventListener('pointerdown', (e) => startDrag(e, b));
      } else {
        const open = () => {
          if (opening) return;
          if (book.isNew) { book.isNew = false; b.classList.remove('is-new'); Data.markSeen(book.id); }
          Sound.openBook(); openBook(book, true, img);
        };
        b.addEventListener('click', open);
        b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      }
      rows.appendChild(b);
    });
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }

  /* ───────── Arranging your shelf: drag to reorder, eye to hide or show ───────── */
  function setArranging(on) {
    arranging = on;
    document.body.classList.toggle('arranging', on);
    $('arrange-bar').hidden = !on;
    renderShelf();
  }

  function toggleHidden(book, el, eye) {
    book.hidden = !book.hidden;
    el.classList.toggle('is-hidden', book.hidden);
    eye.innerHTML = book.hidden ? ICONS.eyeOff : ICONS.eye;
    eye.setAttribute('aria-label', (book.hidden ? 'Show ' : 'Hide ') + book.title);
    Sound.tap();
    Data.setHidden(book.id, book.hidden).catch((e) => toast(e.message));
  }

  let drag = null;
  function startDrag(e, el) {
    if (e.target.closest('.eye-btn') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const r = el.getBoundingClientRect();
    drag = { el, id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, ghost: null, sx: e.clientX, sy: e.clientY };
    window.addEventListener('pointermove', onDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }
  function onDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      const r = drag.el.getBoundingClientRect();
      const g = drag.el.querySelector('img').cloneNode();
      g.className = 'drag-ghost';
      g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
      document.body.appendChild(g);
      drag.ghost = g;
      drag.el.classList.add('placeholder');
      Sound.tap();
    }
    drag.ghost.style.transform = 'translate(' + (e.clientX - drag.dx) + 'px,' + (e.clientY - drag.dy) + 'px) rotate(-3deg) scale(1.06)';
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const over = under && under.closest('.book');
    if (over && over !== drag.el && over.parentNode === drag.el.parentNode) {
      const before = drag.el.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
      over.parentNode.insertBefore(drag.el, before ? over.nextSibling : over);
    }
    const edge = 70;                               // scroll when dragging near the top or bottom
    if (e.clientY < edge) window.scrollBy(0, -14); else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 14);
  }
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    window.removeEventListener('pointermove', onDrag);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    const moved = !!drag.ghost;
    if (moved) { drag.ghost.remove(); drag.el.classList.remove('placeholder'); }
    drag = null;
    if (!moved) return;
    const ids = Array.from(shelf.querySelectorAll('.book')).map((n) => n.dataset.id);
    BOOKS.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
    Sound.closeBook();
    Data.saveOrder(ids).catch((err) => toast(err.message));
  }

  /* ───────── Library: everything shared, with a button to put it on your shelf ───────── */
  async function openLibrary() {
    const grid = $('library-grid');
    grid.innerHTML = '<div class="spinner"></div>';
    $('library').hidden = false;
    let books;
    try { books = await Data.loadLibrary(); } catch (e) { grid.textContent = e.message; return; }
    grid.innerHTML = '';
    if (!books.length) grid.textContent = 'The library is empty.';
    books.forEach((book) => {
      const card = document.createElement('div'); card.className = 'lib-card';
      const img = document.createElement('img'); img.src = book.coverUrl; img.alt = '';
      const title = document.createElement('div'); title.className = 'lib-title'; title.textContent = book.title;
      const btn = document.createElement('button'); btn.className = 'pill';
      const setState = (on) => { btn.textContent = on ? 'On your shelf' : 'Add to my shelf'; btn.disabled = on; };
      setState(book.onShelf);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await Data.addToShelf(book.id);
          setState(true); Sound.openBook();
          BOOKS = await Data.loadShelf(); renderShelf();
        } catch (e) { toast(e.message); setState(false); }
      });
      card.append(img, title, btn);
      grid.appendChild(card);
    });
  }

  /* ───────── Reader ───────── */
  const readerView = $('reader-view');
  const shelfView = $('shelf-view');
  const holder = $('book-holder');
  const stage = $('stage');
  let current = null;      // the open book
  let flip = null;         // the PageFlip instance
  let layoutKey = '';
  let spreadMode = false;
  let endPageUrl = null;
  let endpaperUrl = null;
  let pageUrls = [];
  let pageW = 0;
  let lastIndex = 0;

  /* Pages the app adds after the story: a back cover that says "The End",
     and (only when needed to keep the pages paired up) a patterned endpaper. */
  function paper(ratio) {
    const w = 900, h = Math.round(w / ratio);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(w / 2, h * .45, 40, w / 2, h * .45, h * .8);
    bg.addColorStop(0, '#fff8e6'); bg.addColorStop(1, '#f0dcae');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    return { c, g, w, h };
  }
  function makeEndPage(ratio) {
    const { c, g, w, h } = paper(ratio);
    g.strokeStyle = '#c9a25a'; g.lineWidth = 6;
    g.strokeRect(46, 46, w - 92, h - 92);
    g.lineWidth = 2; g.strokeRect(62, 62, w - 124, h - 124);
    g.fillStyle = '#5a3a1c'; g.textAlign = 'center';
    g.font = 'italic 700 120px Georgia, "Times New Roman", serif';
    g.fillText('The End', w / 2, h * .46);
    g.fillStyle = '#c9a25a';
    star(g, w / 2, h * .58, 34); star(g, w / 2 - 110, h * .575, 18); star(g, w / 2 + 110, h * .575, 18);
    return c.toDataURL('image/jpeg', .88);
  }
  function makeEndpaper(ratio) {
    const { c, g, w, h } = paper(ratio);
    g.fillStyle = 'rgba(201, 162, 90, .35)';
    for (let y = 90, row = 0; y < h; y += 130, row++) {
      for (let x = (row % 2 ? 140 : 75); x < w; x += 130) star(g, x, y, row % 2 ? 13 : 20);
    }
    return c.toDataURL('image/jpeg', .88);
  }
  function star(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath(); g.fill();
  }

  let opening = false;

  async function openBook(book, pushHistory, fromImg) {
    if (opening) return;
    opening = true;
    try { pageUrls = await book.pageUrls(); }
    catch (e) { opening = false; toast(e.message); return; }
    try { audioMap = book.audioUrls ? await book.audioUrls() : {}; } catch (e) { audioMap = {}; }
    $('btn-read').hidden = !Object.keys(audioMap).length;
    $('btn-rec').hidden = !(book.canNarrate && window.Narrate);     // you may record this book's narration
    setReading(false);
    opening = false;
    if (closeTimer) finishClose();
    current = book;
    endPageUrl = makeEndPage(book.ratio);
    endpaperUrl = makeEndpaper(book.ratio);
    $('reader-title').textContent = book.title;
    readerView.hidden = false;
    if (pushHistory) history.pushState({ book: book.id }, '', '#' + book.id);
    let start = parseInt(store.get('fb.page.' + book.id) || '0', 10) || 0;
    if (start >= book.pageCount) start = 0;           // finished last time: start over
    const m = buildFlip(start);

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fromImg || still) { shelfView.hidden = true; return; }

    /* The cover lifts off the shelf, flies to the middle and grows; then the real book fades in under it. */
    opening = true;
    readerView.classList.add('entering');
    const from = fromImg.getBoundingClientRect();
    const st = stage.getBoundingClientRect();
    const cs = getComputedStyle(stage);
    const cx = st.left + st.width / 2;
    const cy = st.top + parseFloat(cs.paddingTop) + (st.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / 2;
    const fly = fromImg.cloneNode();
    fly.className = 'fly-cover';
    fly.style.cssText = 'left:' + from.left + 'px;top:' + from.top + 'px;width:' + from.width + 'px;height:' + from.height + 'px;';
    document.body.appendChild(fly);
    fromImg.parentNode.classList.add('lifted');
    const dx = cx - (from.left + from.width / 2), dy = cy - (from.top + from.height / 2);
    const scale = m.pageH / from.height;
    const anim = fly.animate([
      { transform: 'translate(0,0) scale(1) rotate(0deg)', offset: 0 },
      { transform: 'translate(' + dx * .25 + 'px,' + (dy * .25 - 40) + 'px) scale(' + (1 + (scale - 1) * .2) + ') rotate(-7deg)', offset: .3 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale * 1.04 + ') rotate(2deg)', offset: .82 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ') rotate(0deg)', offset: 1 }
    ], { duration: 720, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'forwards' });
    setTimeout(() => readerView.classList.remove('entering'), 330);
    anim.onfinish = () => {
      shelfView.hidden = true;
      fromImg.parentNode.classList.remove('lifted');
      fly.classList.add('fade');
      setTimeout(() => { fly.remove(); opening = false; }, 260);
    };
  }

  let closeTimer = null;
  function finishClose() {
    clearTimeout(closeTimer); closeTimer = null;
    destroyFlip();
    readerView.hidden = true;
    readerView.classList.remove('leaving');
  }

  function closeBook(fromHistory) {
    if (!current) return;
    setReading(false);
    Sound.closeBook();
    current = null;
    shelfView.hidden = false;
    if (sharedMode) $('shared-card').hidden = false;
    readerView.classList.add('leaving');
    closeTimer = setTimeout(finishClose, 230);
    if (document.fullscreenElement || document.webkitFullscreenElement) exitFull();
    if (!fromHistory && !sharedMode) {
      if (history.state && history.state.book) history.back();
      else history.replaceState(null, '', location.pathname + location.search);
    }
  }

  function destroyFlip() {
    if (flip) { try { flip.destroy(); } catch (e) {} flip = null; }
    holder.innerHTML = '';
  }

  /* Work out how big the book can be, and whether to show one page or two. */
  function measure() {
    const cs = getComputedStyle(stage);
    const availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const availH = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const ratio = current.ratio;
    const navRoom = getComputedStyle($('btn-next')).display === 'none' ? 0 : 140;
    const usableW = Math.max(200, availW - navRoom);
    const spread = usableW / availH > 1.15;           // wide screen: two pages side by side
    let pageH = Math.min(availH, (spread ? usableW / 2 : usableW) / ratio);
    pageH = Math.floor(pageH);
    const pageW = Math.floor(pageH * ratio);
    return { spread, pageW, pageH, boxW: spread ? pageW * 2 : pageW };
  }

  function buildFlip(startPage) {
    destroyFlip();
    const m = measure();
    layoutKey = m.spread + ':' + m.pageW + ':' + m.pageH;
    spreadMode = m.spread;
    pageW = m.pageW;
    holder.style.width = m.boxW + 'px';
    holder.style.height = m.pageH + 'px';
    const el = document.createElement('div');
    holder.appendChild(el);
    $('loading').hidden = false;

    const book = current;
    const urls = pageUrls.slice();
    if (urls.length % 2 === 0) urls.push(endpaperUrl);   // keeps the back cover on its own
    urls.push(endPageUrl);
    lastIndex = urls.length - 1;

    const nodes = urls.map((u, i) => {
      const d = document.createElement('div');
      d.className = 'page';
      if (i === 0 || i === lastIndex) d.setAttribute('data-density', 'hard');   // stiff covers
      const im = document.createElement('img');
      im.src = u; im.alt = ''; im.draggable = false;
      d.appendChild(im);
      el.appendChild(d);
      return d;
    });

    holder.classList.add('no-slide');
    setOffset(startPage);

    flip = new St.PageFlip(el, {
      width: 600, height: Math.round(600 / book.ratio),
      size: 'stretch',
      usePortrait: !m.spread,
      minWidth: m.spread ? 100 : Math.ceil(m.boxW * 0.6),   // keeps a single page on tall screens
      maxWidth: 4000, minHeight: 100, maxHeight: 6000,
      showCover: true,
      startPage: startPage,
      flippingTime: 750,
      maxShadowOpacity: 0.45,
      mobileScrollSupport: false,
      swipeDistance: 24
    });
    flip.on('init', () => {
      $('loading').hidden = true; updateCount();
      requestAnimationFrame(() => holder.classList.remove('no-slide'));
    });
    flip.on('flip', (e) => {
      store.set('fb.page.' + book.id, String(e.data));
      setOffset(e.data);
      updateCount();
      kickReading();
    });
    flip.on('changeState', (e) => {
      if (e.data === 'flipping') Sound.pageTurn();
      if (e.data === 'flipping' || e.data === 'user_fold') { readToken++; player.pause(); }   // a turning page interrupts the voice
      else if (e.data === 'read') kickReading();
      // Leaving a cover: slide the book back to the middle while the page turns.
      if (e.data === 'flipping' || e.data === 'user_fold') holder.style.transform = 'translateX(0)';
      else if (e.data === 'read') setOffset(flip.getCurrentPageIndex());
    });
    flip.loadFromHTML(nodes);
    return m;
  }

  /* ───────── Read to me: play each page's recording, then turn the page ───────── */
  let audioMap = {};           // page number -> link to its recording
  let reading = false;
  let readToken = 0;           // changes whenever playback should start over or stop
  let kickTimer = null;
  let clipWarned = false;
  const player = new Audio();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function setReading(on) {
    reading = on;
    readToken++;
    player.pause();
    clearTimeout(kickTimer);
    const b = $('btn-read');
    b.innerHTML = on ? ICONS.readOn : ICONS.read;
    b.classList.toggle('active', on);
    b.setAttribute('aria-label', on ? 'Stop reading' : 'Read to me');
    b.dataset.tip = on ? 'Stop reading' : 'Read to me';
    if (on) kickReading();
  }
  function kickReading() {
    if (!reading) return;
    clearTimeout(kickTimer);
    kickTimer = setTimeout(readCurrent, 150);
  }
  function playClip(url, token) {
    return new Promise((resolve) => {
      const done = () => { player.onended = player.onerror = null; resolve(); };
      const failed = () => { if (!clipWarned) { clipWarned = true; toast('A recording could not be played on this device.'); } done(); };
      player.onended = done; player.onerror = failed;
      player.src = url;
      const p = player.play();
      if (p && p.catch) p.catch((e) => { if (e && e.name === 'AbortError') done(); else failed(); });
      const watch = setInterval(() => { if (token !== readToken) { clearInterval(watch); done(); } else if (player.ended) clearInterval(watch); }, 200);
    });
  }
  async function readCurrent() {
    if (!reading || !flip || !current) return;
    const token = ++readToken;
    const i = flip.getCurrentPageIndex();
    const right = spreadMode && i > 0 ? Math.min(i + 1, lastIndex) : i;
    const pages = (right > i ? [i, right] : [i]).filter((p) => p < current.pageCount);
    if (!pages.length) { setReading(false); return; }            // reached "The End"
    let heard = false;
    for (const p of pages) {
      if (!audioMap[p]) continue;
      await playClip(audioMap[p], token);
      if (token !== readToken || !reading) return;
      heard = true;
      await wait(450);
      if (token !== readToken || !reading) return;
    }
    if (!heard) { await wait(2500); if (token !== readToken || !reading) return; }   // a page with no recording: pause, then move on
    if (right >= lastIndex) { setReading(false); return; }
    flip.flipNext();
  }

  /* In two-page view a closed book (front or back cover) sits in the middle of the screen. */
  function setOffset(i) {
    let x = 0;
    if (spreadMode && i <= 0) x = -pageW / 2;
    else if (spreadMode && i >= lastIndex) x = pageW / 2;
    holder.style.transform = 'translateX(' + x + 'px)';
  }

  function updateCount() {
    if (!flip || !current) return;
    const total = current.pageCount;             // story pages, cover included
    const i = flip.getCurrentPageIndex();
    const right = spreadMode && i > 0 ? Math.min(i + 1, lastIndex) : i;
    let label;
    if (i === 0) label = 'Cover';
    else if (i >= total) label = 'The End';
    else if (right > i && right < total) label = 'Pages ' + i + '–' + right + ' of ' + (total - 1);
    else label = 'Page ' + i + ' of ' + (total - 1);
    $('reader-count').textContent = label;
    $('btn-prev').disabled = i <= 0;
    $('btn-next').disabled = right >= lastIndex;
  }

  function next() { if (flip) flip.flipNext(); }
  function prev() { if (flip) flip.flipPrev(); }

  /* Rebuild the book when the screen is turned or resized, keeping the place. */
  let resizeTimer = null;
  function onResize() {
    if (!current) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!current || !flip) return;
      const m = measure();
      if (m.spread + ':' + m.pageW + ':' + m.pageH === layoutKey) return;
      buildFlip(flip.getCurrentPageIndex());
    }, 180);
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  /* ───────── Full screen ───────── */
  const root = document.documentElement;
  const reqFull = root.requestFullscreen || root.webkitRequestFullscreen;
  function isFull() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function exitFull() { (document.exitFullscreen || document.webkitExitFullscreen).call(document); }
  function toggleFull() {
    if (!reqFull) return;
    if (isFull()) exitFull();
    else { const p = reqFull.call(root); if (p && p.catch) p.catch(() => {}); }
  }
  function syncFull() { $('btn-full').innerHTML = isFull() ? ICONS.unfull : ICONS.full; onResize(); }
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('webkitfullscreenchange', syncFull);

  /* ───────── Buttons and keys ───────── */
  function syncSound() {
    const html = Sound.isMuted() ? ICONS.soundOff : ICONS.soundOn;
    const tip = Sound.isMuted() ? 'Turn sound effects on' : 'Turn sound effects off';
    $('btn-sound').innerHTML = html; $('shelf-sound').innerHTML = html;
    $('btn-sound').dataset.tip = tip; $('shelf-sound').dataset.tip = tip;
  }
  function toggleSound() { Sound.setMuted(!Sound.isMuted()); syncSound(); }
  function syncMusicButton() {
    const on = Sound.music.isOn();
    $('shelf-music').innerHTML = on ? ICONS.music : ICONS.musicOff;
    $('shelf-music').classList.toggle('off', !on);
    $('shelf-music').dataset.tip = on ? 'Turn music off' : 'Turn music on';
  }
  /* Music belongs to the shelf: it stops for reading, recording and share links. */
  function musicCheck() {
    Sound.music.want(!current && !opening && readerView.hidden && $('recorder').hidden && !sharedMode);
  }
  $('shelf-music').addEventListener('click', () => { Sound.music.setOn(!Sound.music.isOn()); syncMusicButton(); musicCheck(); });
  setInterval(musicCheck, 400);

  $('btn-close').innerHTML = ICONS.close;
  $('btn-close').dataset.tip = 'Back to the shelf';
  $('btn-full').dataset.tip = 'Full screen';
  $('btn-menu').dataset.tip = 'Menu';
  $('btn-prev').innerHTML = ICONS.prev;
  $('btn-next').innerHTML = ICONS.next;
  $('btn-full').innerHTML = ICONS.full;
  if (!reqFull) $('btn-full').hidden = true;           // iPhones: use "Add to Home Screen" instead
  syncSound();
  syncMusicButton();

  $('btn-close').addEventListener('click', () => closeBook(false));
  $('btn-prev').addEventListener('click', prev);
  $('btn-next').addEventListener('click', next);
  $('btn-full').addEventListener('click', () => { Sound.tap(); toggleFull(); });
  $('btn-sound').addEventListener('click', toggleSound);
  $('btn-read').innerHTML = ICONS.read;
  $('btn-read').addEventListener('click', () => { Sound.tap(); setReading(!reading); });
  $('btn-rec').innerHTML = ICONS.mic;
  $('btn-rec').addEventListener('click', () => {
    const book = current; if (!book || !book.canNarrate) return;
    Sound.tap(); setReading(false);
    window.Narrate.open(book, async () => {            // back from the recorder: pick up the new clips
      if (current !== book) return;
      try { audioMap = await book.audioUrls(); } catch (e) { /* keep what we had */ }
      $('btn-read').hidden = !Object.keys(audioMap).length;
    });
  });
  $('shelf-sound').addEventListener('click', toggleSound);

  document.addEventListener('keydown', (e) => {
    if (!current || !$('recorder').hidden) return;          // the recorder has its own keys
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Escape' && !isFull()) closeBook(false);
    else if (e.key === 'f' || e.key === 'F') toggleFull();
  });

  /* The browser's Back button closes the book. */
  window.addEventListener('popstate', () => { if (current) closeBook(true); });

  /* Stop pinch-zoom and double-tap zoom from fighting with page turns. */
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  /* ───────── Menu, sign-in and start-up ───────── */
  $('btn-menu').innerHTML = ICONS.menu;
  $('library-close').innerHTML = ICONS.x;
  const menu = $('menu');
  $('btn-menu').addEventListener('click', (e) => { e.stopPropagation(); Sound.tap(); menu.hidden = !menu.hidden; });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
  $('menu-arrange').addEventListener('click', () => { menu.hidden = true; setArranging(true); });
  $('menu-library').addEventListener('click', () => { menu.hidden = true; openLibrary(); });
  $('manage-close').innerHTML = ICONS.x;
  $('menu-add').addEventListener('click', () => { menu.hidden = true; window.Manage.addBook(); });
  $('menu-mine').addEventListener('click', () => { menu.hidden = true; window.Manage.myBooks(); });
  $('menu-invite').addEventListener('click', () => { menu.hidden = true; window.Manage.invitePeople(); });
  $('menu-signout').addEventListener('click', async () => { menu.hidden = true; await Data.signOut(); location.reload(); });
  $('arrange-done').addEventListener('click', () => { Sound.tap(); setArranging(false); });
  $('library-close').addEventListener('click', () => { $('library').hidden = true; });
  $('btn-google').addEventListener('click', () => { $('btn-google').disabled = true; Data.signIn(); });

  /* Someone opened a share link: show that one book, with no sign-in and no shelf. */
  let sharedMode = false;
  async function startShared(token) {
    sharedMode = true;
    document.body.classList.add('shared');
    let book;
    try {
      if (Data.mode === 'demo') await Data.init();
      book = await Data.openShared(token);
    }
    catch (e) {
      $('boot').hidden = true;
      $('shared-msg').textContent = e.message;
      $('shared-again').hidden = true;
      $('shared-card').hidden = false;
      return;
    }
    $('boot').hidden = true;
    $('shared-msg').textContent = '“' + book.title + '” was shared with you from the Family Bookshelf.';
    $('shared-again').hidden = false;
    $('shared-again').onclick = () => { $('shared-card').hidden = true; Sound.openBook(); openBook(book, false); };
    $('shared-card').hidden = false;      // a tap is needed before sound can play, so start from a button
  }

  async function start() {
    const shared = /^#s=([0-9a-f]{64}|demo|gone)$/.exec(location.hash);
    if (shared) { startShared(shared[1]); return; }
    let who;
    try { who = await Data.init(); }
    catch (e) { console.error(e); who = { state: 'error' }; }
    $('boot').hidden = true;
    if (who.state !== 'ready') {
      const msg = $('signin-msg');
      if (who.state === 'notInvited') msg.textContent = 'That Google account has not been invited yet. Ask Alex to add your email address, then try again.';
      else if (who.state === 'error') msg.textContent = 'Something went wrong while starting up. Please try again in a moment.';
      msg.hidden = !msg.textContent;
      $('signin').hidden = false;
      return;
    }
    $('menu-name').textContent = who.name;
    if (Data.mode === 'demo') $('menu-signout').hidden = true;
    $('btn-menu').hidden = false;
    $('menu-invite').hidden = !who.isAdmin;
    try { BOOKS = await Data.loadShelf(); } catch (e) { toast(e.message); }
    ready = true;
    renderShelf();
    const fresh = BOOKS.filter((b) => b.isNew && !b.hidden).length;
    if (fresh) toast(fresh === 1 ? 'You have a new book!' : 'You have ' + fresh + ' new books!');
    const wanted = decodeURIComponent(location.hash.slice(1));
    const direct = BOOKS.find((b) => b.id === wanted);
    if (direct) openBook(direct, false);
  }
  window.App = {
    toast: toast,
    reloadShelf: async function () { BOOKS = await Data.loadShelf(); renderShelf(); }
  };
  renderShelf();             // an empty bookcase behind the sign-in card
  start();
})();
