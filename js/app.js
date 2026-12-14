/* Family Bookshelf — phase 1: the shelf and the page-flip reader. */
(function () {
  'use strict';

  const BOOKS = window.BOOKS || [];
  const $ = (id) => document.getElementById(id);

  const ICONS = {
    close: '<svg viewBox="0 0 24 24"><path d="M4 5h4v14H4zM10 5h4v14h-4zM16.2 6.2l3.6-.9 3 12.6-3.6.9z" transform="scale(.92) translate(.6 1)"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
    unfull: '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'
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
    $('shelf-empty').hidden = BOOKS.length > 0;
    BOOKS.forEach((book, i) => {
      const b = document.createElement('button');
      b.className = 'book';
      b.setAttribute('role', 'listitem');
      b.setAttribute('aria-label', 'Open ' + book.title);
      b.style.animationDelay = (i * 70) + 'ms';
      const img = document.createElement('img');
      img.src = 'books/' + book.id + '/' + book.cover;
      img.alt = '';
      img.draggable = false;
      b.appendChild(img);
      b.addEventListener('click', () => {
        if (opening) return;
        Sound.openBook();
        openBook(book, true, img);
      });
      rows.appendChild(b);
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

  function openBook(book, pushHistory, fromImg) {
    if (closeTimer) finishClose();
    current = book;
    endPageUrl = makeEndPage(book.ratio);
    endpaperUrl = makeEndpaper(book.ratio);
    $('reader-title').textContent = book.title;
    readerView.hidden = false;
    if (pushHistory) history.pushState({ book: book.id }, '', '#' + book.id);
    let start = parseInt(store.get('fb.page.' + book.id) || '0', 10) || 0;
    if (start >= book.pages.length) start = 0;        // finished last time: start over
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
    Sound.closeBook();
    current = null;
    shelfView.hidden = false;
    readerView.classList.add('leaving');
    closeTimer = setTimeout(finishClose, 230);
    if (document.fullscreenElement || document.webkitFullscreenElement) exitFull();
    if (!fromHistory) {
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
    const urls = book.pages.map((p) => 'books/' + book.id + '/' + p);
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
    });
    flip.on('changeState', (e) => {
      if (e.data === 'flipping') Sound.pageTurn();
      // Leaving a cover: slide the book back to the middle while the page turns.
      if (e.data === 'flipping' || e.data === 'user_fold') holder.style.transform = 'translateX(0)';
      else if (e.data === 'read') setOffset(flip.getCurrentPageIndex());
    });
    flip.loadFromHTML(nodes);
    return m;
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
    const total = current.pages.length;          // story pages, cover included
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
    $('btn-sound').innerHTML = html; $('shelf-sound').innerHTML = html;
  }
  function toggleSound() { Sound.setMuted(!Sound.isMuted()); syncSound(); }

  $('btn-close').innerHTML = ICONS.close;
  $('btn-prev').innerHTML = ICONS.prev;
  $('btn-next').innerHTML = ICONS.next;
  $('btn-full').innerHTML = ICONS.full;
  if (!reqFull) $('btn-full').hidden = true;           // iPhones: use "Add to Home Screen" instead
  syncSound();

  $('btn-close').addEventListener('click', () => closeBook(false));
  $('btn-prev').addEventListener('click', prev);
  $('btn-next').addEventListener('click', next);
  $('btn-full').addEventListener('click', () => { Sound.tap(); toggleFull(); });
  $('btn-sound').addEventListener('click', toggleSound);
  $('shelf-sound').addEventListener('click', toggleSound);

  document.addEventListener('keydown', (e) => {
    if (!current) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    else if (e.key === 'Escape' && !isFull()) closeBook(false);
    else if (e.key === 'f' || e.key === 'F') toggleFull();
  });

  /* The browser's Back button closes the book. */
  window.addEventListener('popstate', () => { if (current) closeBook(true); });

  /* Stop pinch-zoom and double-tap zoom from fighting with page turns. */
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  renderShelf();
  const wanted = decodeURIComponent(location.hash.slice(1));
  const direct = BOOKS.find((b) => b.id === wanted);
  if (direct) openBook(direct, false);
})();
