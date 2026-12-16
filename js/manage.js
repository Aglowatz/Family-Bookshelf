/* Adding books, managing your own books, and (for the admin) the invite list. */
(function () {
  'use strict';
  const LIMITS = { maxBytes: 60 * 1048576, maxPages: 60 };
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const toast = (m) => window.App.toast(m);
  const titleFromFile = (name) => name.replace(/\.pdf$/i, '').replace(/^[0-9a-f]{8}-/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

  function openSheet(title) {
    const sheet = $('manage');
    $('manage-title').textContent = title;
    const body = $('manage-body'); body.innerHTML = '';
    sheet.hidden = false;
    return body;
  }
  function closeSheet() { $('manage').hidden = true; $('manage-body').innerHTML = ''; }

  /* "Who may record" the narration, shared by Add and Edit: only me, anyone, or one member by name */
  const ANY = '*';                      // every member who can open the book
  function narratorPicker(members, book) {
    const who = el('label', 'narr-who');
    who.appendChild(el('span', null, 'Who may record: '));
    const sel = el('select', 'text-input');
    const me = el('option', null, 'Only me'); me.value = ''; sel.appendChild(me);
    if (Data.openNarration !== false) { const o = el('option', null, 'Anyone who can open the book'); o.value = ANY; sel.appendChild(o); }
    members.forEach((m) => { const o = el('option', null, m.name); o.value = m.id; sel.appendChild(o); });
    const saved = () => (book && book.narrateOpen ? ANY : (book && book.narratorId) || '');
    sel.value = saved();
    who.appendChild(sel);
    who.select = sel;
    who.reset = () => { sel.value = saved(); };
    who.read = () => { const any = sel.value === ANY; return { narrateOpen: any, narratorId: any ? null : sel.value || null }; };
    return who;
  }

  /* the "who can see it" part, shared by Add and Edit */
  function sharingFields(members, book) {
    const wrap = el('div', 'form-block');
    wrap.appendChild(el('div', 'form-label', 'Who can see it'));
    const mk = (value, label, hint) => {
      const l = el('label', 'choice');
      const r = el('input'); r.type = 'radio'; r.name = 'vis'; r.value = value;
      r.checked = (value === 'library') === !!(book && book.inLibrary);
      const t = el('span'); t.appendChild(el('b', null, label)); t.appendChild(el('small', null, hint));
      l.append(r, t); return l;
    };
    wrap.appendChild(mk('private', 'Just me', 'Only you, and anyone you send it to below.'));
    wrap.appendChild(mk('library', 'Shared library', 'Every member can find it and add it to their shelf.'));

    const sendable = !book || book.mine;
    if (members.length && sendable) {
      wrap.appendChild(el('div', 'form-label', 'Send it to'));
      const list = el('div', 'checks');
      members.forEach((m) => {
        const l = el('label', 'choice');
        const c = el('input'); c.type = 'checkbox'; c.value = m.id;
        c.checked = !!(book && book.recipients.includes(m.id));
        l.append(c, el('span', null, m.name)); list.appendChild(l);
      });
      wrap.appendChild(list);
      wrap.appendChild(el('small', 'hint', 'It appears on their shelf marked NEW.'));
    }
    wrap.read = () => ({
      inLibrary: wrap.querySelector('input[name=vis]:checked').value === 'library',
      recipients: Array.from(wrap.querySelectorAll('.checks input:checked')).map((c) => c.value)
    });
    return wrap;
  }

  /* ───────── Add a book ───────── */
  async function addBook() {
    const body = openSheet('Add a book');
    const drop = el('label', 'drop');
    drop.appendChild(el('div', 'drop-big', 'Choose a PDF'));
    drop.appendChild(el('div', null, 'or drag one here. Up to 60 pages and 60 MB.'));
    const input = el('input'); input.type = 'file'; input.accept = 'application/pdf,.pdf'; input.hidden = true;
    drop.appendChild(input);
    body.appendChild(drop);
    body.appendChild(el('small', 'hint', 'The PDF is turned into pictures on this device. Only the finished pages are stored.'));
    const pick = (file) => { if (file) convertStep(body, file); };
    input.addEventListener('change', () => pick(input.files[0]));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); });
  }

  async function convertStep(body, file) {
    body.innerHTML = '';
    const status = el('div', 'progress-text', 'Opening the PDF…');
    const bar = el('div', 'bar'); const fill = el('div', 'bar-fill'); bar.appendChild(fill);
    body.append(status, bar);
    let result, members;
    try {
      [result, members] = await Promise.all([
        window.PdfConvert.convert(file, LIMITS, (n, total) => { status.textContent = 'Reading page ' + n + ' of ' + total + '…'; fill.style.width = (n / total * 100) + '%'; }),
        Data.members().catch(() => [])
      ]);
    } catch (e) {
      body.innerHTML = '';
      body.appendChild(el('p', 'form-error', e.message));
      const again = el('button', 'pill', 'Choose another file'); again.addEventListener('click', addBook);
      body.appendChild(again);
      return;
    }
    detailsStep(body, file, result, members);
  }

  function detailsStep(body, file, result, members) {
    body.innerHTML = '';
    const top = el('div', 'book-form');
    const img = el('img', 'form-cover'); img.src = URL.createObjectURL(result.cover); img.alt = '';
    const right = el('div', 'form-fields');
    right.appendChild(el('div', 'form-label', 'Title'));
    const title = el('input', 'text-input'); title.type = 'text'; title.maxLength = 120; title.value = titleFromFile(file.name);
    right.appendChild(title);
    right.appendChild(el('small', 'hint', result.pages.length + ' pages · ' + (result.bytes / 1048576).toFixed(1) + ' MB after conversion'));
    const sharing = sharingFields(members, null);
    right.appendChild(sharing);
    const narr = el('div', 'form-block');
    narr.appendChild(el('div', 'form-label', 'Narration'));
    const who = narratorPicker(members, null);
    narr.appendChild(who);
    narr.appendChild(el('small', 'hint', 'Who may record themselves reading this book aloud. You can change this later in My books.'));
    if (members.length) right.appendChild(narr);
    top.append(img, right);
    body.appendChild(top);

    const actions = el('div', 'form-actions');
    const cancel = el('button', 'pill ghost', 'Cancel'); cancel.addEventListener('click', closeSheet);
    const go = el('button', 'pill', 'Add book');
    actions.append(cancel, go); body.appendChild(actions);

    go.addEventListener('click', async () => {
      const name = title.value.trim();
      if (!name) { title.focus(); return; }
      const opts = Object.assign(sharing.read(), who.read());
      body.innerHTML = '';
      const status = el('div', 'progress-text', 'Saving…');
      const bar = el('div', 'bar'); const fill = el('div', 'bar-fill'); bar.appendChild(fill);
      body.append(status, bar, el('small', 'hint', 'Keep this page open until it finishes.'));
      let made = null;
      try {
        made = await Data.createBook({ title: name, pageCount: result.pages.length, ratio: result.ratio, ext: result.ext });
        const jobs = [['cover.' + result.ext, result.cover]].concat(
          result.pages.map((b, i) => ['p' + (i < 9 ? '0' : '') + (i + 1) + '.' + result.ext, b]));
        let done = 0;
        const worker = async () => {                       // three uploads at a time
          while (jobs.length) {
            const [n, blob] = jobs.shift();
            await Data.uploadFile(made.folder, n, blob);
            done++; status.textContent = 'Uploading ' + done + ' of ' + (result.pages.length + 1) + '…';
            fill.style.width = (done / (result.pages.length + 1) * 100) + '%';
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        await Data.finishBook(made.id, opts);
        Sound.openBook();
        closeSheet();
        await window.App.reloadShelf();
        toast('“' + name + '” is on your shelf.');
      } catch (e) {
        if (made) {                                        // do not leave a half-uploaded book behind
          try { await Data.deleteBook({ id: made.id, folder: made.folder, pageCount: result.pages.length, ext: result.ext }); } catch (e2) { console.error(e2); }
        }
        body.innerHTML = '';
        body.appendChild(el('p', 'form-error', e.message));
        const back = el('button', 'pill', 'Try again'); back.addEventListener('click', () => detailsStep(body, file, result, members));
        body.appendChild(back);
      }
    });
  }

  /* ───────── My books ───────── */
  async function myBooks() {
    const body = openSheet('My books');
    body.appendChild(el('div', 'spinner dark'));
    let books, members;
    try { [books, members] = await Promise.all([Data.myBooks(), Data.members().catch(() => [])]); }
    catch (e) { body.innerHTML = ''; body.appendChild(el('p', 'form-error', e.message)); return; }
    body.innerHTML = '';
    const add = el('button', 'pill', 'Add a book'); add.addEventListener('click', addBook);
    body.appendChild(add);
    if (!books.length) { body.appendChild(el('p', 'hint', 'You have not added any books yet.')); return; }
    const list = el('div', 'book-list');
    books.forEach((book) => {
      const row = el('div', 'book-row');
      const img = el('img'); img.src = book.coverUrl; img.alt = '';
      const mid = el('div', 'book-row-mid');
      mid.appendChild(el('b', null, book.title));
      const where = [book.inLibrary ? 'Shared library' : 'Just me'];
      if (book.recipients.length) where.push('sent to ' + book.recipients.length);
      const asked = !book.mine && book.canNarrate && Data.mode === 'live';
      if (asked) { where.length = 0; where.push('You have been asked to record the narration'); }
      else if (!book.mine) where.push('uploaded by someone else');
      mid.appendChild(el('small', null, where.join(' · ')));
      row.append(img, mid);
      if (asked) {
        const rec = el('button', 'pill small', 'Record');
        rec.addEventListener('click', () => { $('manage').hidden = true; window.Narrate.open(book, () => { $('manage').hidden = false; }); });
        row.appendChild(rec);
      }
      if (book.mine || !asked) {
        const edit = el('button', 'pill small', 'Edit'); edit.addEventListener('click', () => editBook(book, members));
        row.appendChild(edit);
      }
      list.appendChild(row);
    });
    body.appendChild(list);
  }

  function editBook(book, members) {
    const body = openSheet('Edit book');
    const top = el('div', 'book-form');
    const img = el('img', 'form-cover'); img.src = book.coverUrl; img.alt = '';
    const right = el('div', 'form-fields');
    right.appendChild(el('div', 'form-label', 'Title'));
    const title = el('input', 'text-input'); title.type = 'text'; title.maxLength = 120; title.value = book.title;
    right.appendChild(title);
    const sharing = sharingFields(members, book);
    right.appendChild(sharing);
    top.append(img, right); body.appendChild(top);

    if (book.mine) body.appendChild(narrationSection(book, members));
    if (book.mine) body.appendChild(shareSection(book));

    const actions = el('div', 'form-actions');
    const del = el('button', 'pill danger', 'Delete book');
    const back = el('button', 'pill ghost', 'Back'); back.addEventListener('click', myBooks);
    const save = el('button', 'pill', 'Save');
    actions.append(del, back, save); body.appendChild(actions);
    const err = el('p', 'form-error'); err.hidden = true; body.appendChild(err);
    const problem = (e) => { err.textContent = e.message; err.hidden = false; save.disabled = del.disabled = false; };

    save.addEventListener('click', async () => {
      const name = title.value.trim(); if (!name) { title.focus(); return; }
      save.disabled = true;
      try {
        const opts = sharing.read();
        await Data.updateBook(book.id, { title: name, inLibrary: opts.inLibrary, recipients: opts.recipients }, book);
        await window.App.reloadShelf(); toast('Saved.'); myBooks();
      } catch (e) { problem(e); }
    });
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) { armed = true; del.textContent = 'Tap again to delete forever'; setTimeout(() => { armed = false; del.textContent = 'Delete book'; }, 4000); return; }
      del.disabled = save.disabled = true; del.textContent = 'Deleting…';
      try { await Data.deleteBook(book); await window.App.reloadShelf(); toast('Deleted.'); myBooks(); }
      catch (e) { del.textContent = 'Delete book'; problem(e); }
    });
  }

  /* narration for one book: who may record, record, delete */
  function narrationSection(book, members) {
    const wrap = el('div', 'form-block share-block');
    wrap.appendChild(el('div', 'form-label', 'Narration'));
    const status = el('small', 'hint', 'Checking…'); wrap.appendChild(status);
    const row = el('div', 'narr-row');
    const rec = el('button', 'pill small', 'Record narration');
    const del = el('button', 'pill small ghost', 'Delete narration'); del.hidden = true;
    row.append(rec, del); wrap.appendChild(row);

    const who = narratorPicker(members, book);
    if (members.length) wrap.appendChild(who);
    who.select.addEventListener('change', async () => {
      const pick = who.read();
      try {
        await Data.setNarrator(book.id, pick.narratorId, pick.narrateOpen); book.narratorId = pick.narratorId; book.narrateOpen = pick.narrateOpen;
        toast(pick.narrateOpen ? 'Any member can now record it with the microphone button while reading.' : pick.narratorId ? 'They will find the book in their “My books” list.' : 'Saved.');
      } catch (e) { toast(e.message); who.reset(); }
    });

    async function refresh() {
      let clips = {};
      try { clips = await book.audioUrls(); } catch (e) { /* treated as none */ }
      const n = Object.keys(clips).length;
      status.textContent = n ? 'Recorded for ' + n + ' of ' + book.pageCount + ' pages. Readers get a “Read to me” button.' : 'No narration yet.';
      rec.textContent = n ? 'Record more or redo' : 'Record narration';
      del.hidden = !n;
    }
    rec.addEventListener('click', () => { $('manage').hidden = true; window.Narrate.open(book, () => { $('manage').hidden = false; refresh(); }); });
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) { armed = true; del.textContent = 'Tap again to delete'; setTimeout(() => { armed = false; del.textContent = 'Delete narration'; }, 4000); return; }
      del.disabled = true;
      try { await Data.deleteNarration(book); toast('Narration deleted.'); } catch (e) { toast(e.message); }
      del.disabled = false; armed = false; del.textContent = 'Delete narration'; refresh();
    });
    refresh();
    return wrap;
  }

  /* share links for one book */
  function shareSection(book) {
    const wrap = el('div', 'form-block share-block');
    wrap.appendChild(el('div', 'form-label', 'Share link'));
    wrap.appendChild(el('small', 'hint', 'Anyone who has the link can read this book without signing in. Switch a link off at any time.'));
    const list = el('div', 'book-list'); wrap.appendChild(list);
    const make = el('button', 'pill small', 'Create a link'); wrap.appendChild(make);
    const linkFor = (t) => location.origin + location.pathname + '#s=' + t;
    async function refresh() {
      let links = [];
      try { links = await Data.shareLinks(book.id); } catch (e) { toast(e.message); }
      list.innerHTML = '';
      links.forEach((l) => {
        const row = el('div', 'book-row');
        const box = el('input', 'text-input link-box'); box.readOnly = true; box.value = linkFor(l.token);
        box.addEventListener('focus', () => box.select());
        const copy = el('button', 'pill small', 'Copy');
        copy.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(box.value); } catch (e) { box.focus(); box.select(); try { document.execCommand('copy'); } catch (e2) { /* the text is selected for manual copy */ } }
          copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
        });
        const off = el('button', 'pill small ghost', 'Switch off');
        off.addEventListener('click', async () => { off.disabled = true; try { await Data.revokeLink(l.id); } catch (e) { toast(e.message); } refresh(); });
        row.append(box, copy, off); list.appendChild(row);
      });
    }
    make.addEventListener('click', async () => { make.disabled = true; try { await Data.createLink(book.id); } catch (e) { toast(e.message); } make.disabled = false; refresh(); });
    refresh();
    return wrap;
  }

  /* ───────── Invite people (admin) ───────── */
  /* Says plainly whether an email really went out. */
  function inviteResult(email, r) {
    if (r && r.emailed) { toast('Invitation emailed to ' + email + '.'); return; }
    const body = $('manage-body'); if (!body) return;
    const old = body.querySelector('.invite-note'); if (old) old.remove();
    const note = el('p', 'form-error invite-note');
    if (r && r.why === 'joined') note.textContent = email + ' has already joined, so no email was sent.';
    else if (r && r.why === 'send-failed') note.textContent = email + ' is on the list, but the email did not go out' + (r.detail ? ' (' + r.detail + ')' : '') + '. Send them the link yourself, or try "Send again".';
    else note.textContent = email + ' is on the list and can sign in, but email is not set up yet, so nothing was sent. Send them the link yourself: ' + location.origin;
    const form = body.querySelector('.invite-form');
    if (form) form.insertAdjacentElement('afterend', note); else body.prepend(note);
  }

  async function invitePeople() {
    const body = openSheet('Invite people');
    body.appendChild(el('div', 'spinner dark'));
    let list;
    try { list = await Data.invites(); } catch (e) { body.innerHTML = ''; body.appendChild(el('p', 'form-error', e.message)); return; }
    body.innerHTML = '';
    const form = el('form', 'invite-form');
    const input = el('input', 'text-input'); input.type = 'email'; input.placeholder = 'name@gmail.com'; input.required = true;
    const add = el('button', 'pill', 'Invite'); add.type = 'submit';
    form.append(input, add); body.appendChild(form);
    body.appendChild(el('small', 'hint', 'Use the address of their Google account. They get an email with the link and can then sign in with Google.'));
    const err = el('p', 'form-error'); err.hidden = true; body.appendChild(err);
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const email = input.value.trim().toLowerCase(); if (!email) return;
      add.disabled = true;
      try { const r = await Data.addInvite(email); await invitePeople(); inviteResult(email, r); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; add.disabled = false; }
    });
    const rows = el('div', 'book-list');
    list.forEach((p) => {
      const row = el('div', 'book-row');
      const mid = el('div', 'book-row-mid');
      mid.appendChild(el('b', null, p.joined ? p.name : p.email));
      mid.appendChild(el('small', null, (p.joined ? p.email + ' · joined' : 'not signed in yet') + (p.isAdmin ? ' · admin' : '')));
      row.appendChild(mid);
      if (!p.isAdmin && !p.joined) {
        const again = el('button', 'pill small ghost', 'Send again');
        again.addEventListener('click', async () => {
          again.disabled = true; again.textContent = 'Sending…';
          try { inviteResult(p.email, await Data.addInvite(p.email)); } catch (ex) { toast(ex.message); }
          again.disabled = false; again.textContent = 'Send again';
        });
        row.appendChild(again);
        const rm = el('button', 'pill small ghost', 'Remove');
        rm.addEventListener('click', async () => { rm.disabled = true; try { await Data.removeInvite(p.email); invitePeople(); } catch (ex) { toast(ex.message); rm.disabled = false; } });
        row.appendChild(rm);
      } else if (!p.isAdmin && p.joined && p.userId) {
        // removing a member deletes their account, shelf, uploaded books and pictures
        const rm = el('button', 'pill small danger', 'Remove member'); rm.style.marginRight = '0';
        let armed = false;
        rm.addEventListener('click', async () => {
          if (!armed) { armed = true; rm.textContent = 'Tap again: deletes their books too'; setTimeout(() => { armed = false; rm.textContent = 'Remove member'; }, 5000); return; }
          rm.disabled = true; rm.textContent = 'Removing…';
          try { await Data.removeMember(p.userId); await window.App.reloadShelf(); toast(p.name + ' was removed.'); invitePeople(); }
          catch (ex) { toast(ex.message); rm.disabled = false; rm.textContent = 'Remove member'; }
        });
        row.appendChild(rm);
      }
      rows.appendChild(row);
    });
    body.appendChild(rows);
  }

  $('manage-close').addEventListener('click', closeSheet);
  window.Manage = { addBook: addBook, myBooks: myBooks, invitePeople: invitePeople };
})();
