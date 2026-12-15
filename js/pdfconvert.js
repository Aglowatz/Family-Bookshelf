/* Turns a PDF into web-ready page pictures, entirely inside this browser.
   Nothing is sent anywhere by this file; the caller decides what to upload. */
(function () {
  'use strict';
  const PAGE_W = 1086;        // stored page width in pixels (matches the first books)
  const COVER_W = 420;
  const QUALITY = 0.8;
  let pdfjsReady = null;

  function loadPdfjs() {
    if (!pdfjsReady) {
      const base = new URL('vendor/pdfjs/', document.baseURI).href;
      pdfjsReady = import(base + 'pdf.min.mjs').then((lib) => {
        lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
        return lib;
      });
    }
    return pdfjsReady;
  }

  const toBlob = (canvas, type) => new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));

  /* Safari cannot save WebP from a canvas, so it gets JPEG instead. */
  async function pickFormat() {
    const c = document.createElement('canvas'); c.width = c.height = 2;
    const b = await toBlob(c, 'image/webp');
    return b && b.type === 'image/webp' ? { type: 'image/webp', ext: 'webp' } : { type: 'image/jpeg', ext: 'jpg' };
  }

  async function convert(file, limits, onProgress) {
    if (file.size > limits.maxBytes) throw new Error('That PDF is larger than ' + Math.round(limits.maxBytes / 1048576) + ' MB.');
    const pdfjs = await loadPdfjs();
    const fmt = await pickFormat();
    let doc, task;
    const close = () => { try { if (task && task.destroy) task.destroy(); } catch (e) { /* nothing to free */ } };
    try {
      task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
      doc = await task.promise;
    } catch (e) {
      console.error(e);
      throw new Error(e && e.name === 'PasswordException' ? 'That PDF is password-protected.' : 'That file could not be read as a PDF.');
    }
    const count = doc.numPages;
    if (count > limits.maxPages) { close(); throw new Error('That PDF has ' + count + ' pages. The limit is ' + limits.maxPages + '.'); }

    const pages = []; let cover = null; let ratio = 0.75;
    try {
    for (let n = 1; n <= count; n++) {
      onProgress(n, count);
      const page = await doc.getPage(n);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PAGE_W / natural.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas: canvas, viewport: viewport }).promise;
      const blob = await toBlob(canvas, fmt.type);
      if (!blob) throw new Error('Page ' + n + ' could not be converted.');
      pages.push(blob);
      if (n === 1) {
        ratio = Math.round(canvas.width / canvas.height * 10000) / 10000;
        const small = document.createElement('canvas');
        small.width = COVER_W; small.height = Math.round(COVER_W / ratio);
        small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
        cover = await toBlob(small, fmt.type);
      }
      try { page.cleanup(); } catch (e) { /* optional */ }
      canvas.width = canvas.height = 0;          // free memory straight away (matters on phones)
    }
    } catch (e) { close(); console.error(e); throw (e.message && /could not be converted/.test(e.message)) ? e : new Error('That PDF could not be converted.'); }
    close();
    return { pages: pages, cover: cover, ratio: ratio, ext: fmt.ext, bytes: pages.reduce((a, b) => a + b.size, cover.size) };
  }

  window.PdfConvert = { convert: convert };
})();
