/* Everything the site knows about people, books and shelves comes through here.
   Two versions share the same shape:
     live  — the real thing: Google sign-in, Supabase database and private picture storage
     demo  — no sign-in; reads the local books/ folder and keeps changes in this browser only
             (used when index.html is opened from disk, or with ?demo on the end of the address) */
(function () {
  'use strict';

  const pad = (n) => (n < 10 ? '0' : '') + n;
  const pageNames = (count, ext) => Array.from({ length: count }, (_, i) => 'p' + pad(i + 1) + '.' + ext);
  const newId = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));

  /* ───────── demo ───────── */
  function demoData() {
    const KEY = 'fb.demo.shelf';
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
    const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} };
    let books = [];                     // from books/books.js
    const added = [];                   // books added in this visit (kept in memory only)
    const fakeMembers = [{ id: 'm1', name: 'Grandma' }, { id: 'm2', name: 'Uncle Sam' }, { id: 'm3', name: 'Auntie Jo' }];
    let invites = [{ email: 'you@example.com', isAdmin: true, joined: true, name: 'Demo', userId: 'me' },
      { email: 'sam@example.com', isAdmin: false, joined: true, name: 'Uncle Sam', userId: 'm2' },
      { email: 'grandma@example.com', isAdmin: false, joined: false, name: '', userId: null }];
    const demoLinks = [];
    const demoVoice = {};               // book id -> { page number: sound link }

    const all = () => books.concat(added);
    const toBook = (b, extra) => Object.assign({
      id: b.id, title: b.title, ratio: b.ratio, pageCount: b.pages.length,
      coverUrl: b.coverUrl || 'books/' + b.id + '/' + b.cover, hidden: false, onShelf: true,
      mine: !!b.mine, inLibrary: b.inLibrary !== false, isNew: false, recipients: b.recipients || [],
      canNarrate: true, canDeleteNarration: true, narratorId: b.narratorId || null, narrateOpen: !!b.narrateOpen,
      audioUrls: () => Promise.resolve(Object.assign({}, demoVoice[b.id] || {})),
      pageUrls: () => Promise.resolve(b.pageUrls || b.pages.map((p) => 'books/' + b.id + '/' + p))
    }, extra);
    function state() {
      const saved = read().filter((s) => all().some((b) => b.id === s.id));
      all().forEach((b) => { if (!saved.some((s) => s.id === b.id)) saved.push({ id: b.id, hidden: false }); });
      return saved;
    }
    return {
      mode: 'demo', uid: 'me',
      init() {
        return new Promise((resolve) => {
          const s = document.createElement('script');
          s.src = 'books/books.js';
          s.onload = s.onerror = () => { books = window.BOOKS || []; resolve({ state: 'ready', name: 'Demo', isAdmin: true }); };
          document.head.appendChild(s);
        });
      },
      signIn() {}, signOut() { return Promise.resolve(); },
      async loadShelf() {
        return state().filter((s) => !s.off).map((s) => toBook(all().find((b) => b.id === s.id), { hidden: !!s.hidden }));
      },
      async loadLibrary() {
        const st = state();
        return all().filter((b) => b.inLibrary !== false).map((b) => toBook(b, { onShelf: !st.find((s) => s.id === b.id).off }));
      },
      async saveOrder(ids) {
        const st = state();
        write(ids.map((id) => st.find((s) => s.id === id)).concat(st.filter((s) => !ids.includes(s.id))));
      },
      async setHidden(id, hidden) { const st = state(); st.find((s) => s.id === id).hidden = hidden; write(st); },
      async addToShelf(id) {
        const st = state(); const i = st.findIndex((s) => s.id === id);
        const [row] = st.splice(i, 1); row.off = false; row.hidden = false; st.push(row); write(st);
      },
      async markSeen() {},
      async members() { return fakeMembers; },
      async myBooks() { return added.map((b) => toBook(b)); },
      async createBook(meta) {
        const b = { id: newId(), title: meta.title, ratio: meta.ratio, pages: new Array(meta.pageCount).fill(''), pageUrls: [], mine: true, inLibrary: false, recipients: [], pending: true };
        b.folder = b.id; added.push(b); return { id: b.id, folder: b.id };
      },
      async uploadFile(folder, name, blob) {
        const b = added.find((x) => x.folder === folder); const url = URL.createObjectURL(blob);
        if (name.startsWith('cover')) b.coverUrl = url; else b.pageUrls[parseInt(name.slice(1), 10) - 1] = url;
      },
      async finishBook(id, opts) { const b = added.find((x) => x.id === id); b.pending = false; b.inLibrary = opts.inLibrary; b.recipients = opts.recipients; b.narratorId = opts.narratorId || null; b.narrateOpen = !!opts.narrateOpen; },
      async updateBook(id, opts) { const b = added.find((x) => x.id === id); b.title = opts.title; b.inLibrary = opts.inLibrary; b.recipients = opts.recipients; },
      async deleteBook(book) { const i = added.findIndex((x) => x.id === book.id); if (i >= 0) added.splice(i, 1); },
      async shareLinks(bookId) { return demoLinks.filter((l) => l.bookId === bookId); },
      async createLink(bookId) { demoLinks.push({ id: newId(), bookId, token: (newId() + newId()).replace(/-/g, ''), created: new Date().toISOString() }); },
      async revokeLink(id) { const i = demoLinks.findIndex((l) => l.id === id); if (i >= 0) demoLinks.splice(i, 1); },
      async openShared(token) {
        const b = all()[0];
        if (!b || token === 'gone') throw new Error('This link is not active.');
        return toBook(b);
      },
      async removeMember(userId) { invites = invites.filter((i) => i.userId !== userId); },
      async saveClip(book, page, blob) { (demoVoice[book.id] = demoVoice[book.id] || {})[page] = URL.createObjectURL(blob); },
      async deleteNarration(book) { delete demoVoice[book.id]; },
      async setNarrator(id, userId, open) { const b = all().find((x) => x.id === id); if (b) { b.narratorId = userId; b.narrateOpen = !!open; } },
      async invites() { return invites; },
      async addInvite(email) {
        if (!invites.some((i) => i.email === email)) invites.push({ email, isAdmin: false, joined: false, name: '' });
        return { emailed: true };
      },
      async removeInvite(email) { invites = invites.filter((i) => i.email !== email); }
    };
  }

  /* ───────── live ───────── */
  function liveData(cfg) {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
    const files = sb.storage.from('books');
    let BOOK_COLS = 'id, title, folder, page_count, ratio, in_library, owner, ext, narrator';
    const api = { mode: 'live', uid: null, openNarration: false };

    const fail = (error, what) => {
      if (!error) return;
      console.error(what, error);
      // messages written for people in the database rules are passed straight through
      const friendly = /limit of 100 books|at most 60 pages/.test(error.message || '') ? error.message : what;
      throw new Error(friendly);
    };

    async function sign(paths) {                 // short-lived private links to pictures
      if (!paths.length) return [];
      const { data, error } = await files.createSignedUrls(paths, 60 * 60 * 4);
      fail(error, 'Could not load the pictures.');
      return data.map((d) => d.signedUrl || '');
    }
    async function toBooks(rows, extras) {
      const covers = await sign(rows.map((r) => r.folder + '/cover.' + r.ext));
      return rows.map((r, i) => Object.assign({
        id: r.id, title: r.title, ratio: Number(r.ratio) || 0.75, pageCount: r.page_count, folder: r.folder, ext: r.ext,
        coverUrl: covers[i], hidden: false, onShelf: true, mine: r.owner === api.uid, inLibrary: r.in_library,
        isNew: false, recipients: [],
        narratorId: r.narrator || null, narrateOpen: !!r.narrate_open,
        canNarrate: r.owner === api.uid || r.narrator === api.uid || !!r.narrate_open,
        canDeleteNarration: r.owner === api.uid || r.narrator === api.uid,
        pageUrls: () => sign(pageNames(r.page_count, r.ext).map((p) => r.folder + '/' + p)),
        audioUrls: async () => {
          const { data } = await sb.from('narrations').select('pages').eq('book_id', r.id).maybeSingle();
          const entries = Object.entries((data && data.pages) || {});
          const links = await sign(entries.map(([, f]) => r.folder + '/' + f));
          const out = {};
          entries.forEach(([n], i) => { if (links[i]) out[n] = links[i]; });
          return out;
        }
      }, extras ? extras[i] : null));
    }

    Object.assign(api, {
      async init() {
        // If Google sent the person back with an error, the sign-up was refused (not on the invite list).
        const q = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
        const refused = q.get('error_description') || q.get('error');
        if (refused) history.replaceState(null, '', location.pathname);

        const { data: { session } } = await sb.auth.getSession();
        if (!session) return { state: refused ? 'notInvited' : 'signedOut', detail: refused || '' };
        api.uid = session.user.id;
        const { data: me, error } = await sb.from('profiles').select('display_name').eq('id', api.uid).maybeSingle();
        if (error || !me) {                      // signed in with Google, but not a member
          await sb.auth.signOut();
          api.uid = null;
          return { state: 'notInvited', detail: error ? error.message : '' };
        }
        const [{ data: admin }, probe] = await Promise.all([sb.rpc('is_admin'), sb.from('books').select('narrate_open').limit(1)]);
        api.isAdmin = !!admin;
        // "Anyone may record" needs database update 009; until it has been run the site works as before
        if (!probe.error && !api.openNarration) { api.openNarration = true; BOOK_COLS += ', narrate_open'; }
        return { state: 'ready', name: me.display_name, isAdmin: api.isAdmin };
      },
      signIn() {
        return sb.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
        });
      },
      async signOut() { await sb.auth.signOut(); api.uid = null; },

      /* shelf and library */
      async loadShelf() {
        const [shelf, sent] = await Promise.all([
          sb.from('shelf_items').select('position, hidden, added_at, book:books(' + BOOK_COLS + ')')
            .eq('user_id', api.uid).order('position').order('added_at'),
          sb.from('book_recipients').select('book_id').eq('user_id', api.uid).eq('seen', false)
        ]);
        fail(shelf.error, 'Could not load your shelf.');
        const fresh = new Set((sent.data || []).map((s) => s.book_id));
        const rows = shelf.data.filter((d) => d.book);
        return toBooks(rows.map((d) => d.book), rows.map((d) => ({ hidden: d.hidden, isNew: fresh.has(d.book.id) })));
      },
      async loadLibrary() {
        const [lib, mine] = await Promise.all([
          sb.from('books').select(BOOK_COLS).eq('in_library', true).order('created_at'),
          sb.from('shelf_items').select('book_id').eq('user_id', api.uid)
        ]);
        fail(lib.error, 'Could not load the library.'); fail(mine.error, 'Could not load your shelf.');
        const have = new Set(mine.data.map((m) => m.book_id));
        return toBooks(lib.data, lib.data.map((b) => ({ onShelf: have.has(b.id) })));
      },
      async saveOrder(ids) {
        const results = await Promise.all(ids.map((id, i) =>
          sb.from('shelf_items').update({ position: i + 1 }).eq('user_id', api.uid).eq('book_id', id)));
        fail(results.map((r) => r.error).find(Boolean), 'Could not save the new order.');
      },
      async setHidden(id, hidden) {
        const { error } = await sb.from('shelf_items').update({ hidden: hidden }).eq('user_id', api.uid).eq('book_id', id);
        fail(error, 'Could not save that change.');
      },
      async addToShelf(id) {
        const { data } = await sb.from('shelf_items').select('position').eq('user_id', api.uid).order('position', { ascending: false }).limit(1);
        const next = data && data.length ? data[0].position + 1 : 1;
        const { error } = await sb.from('shelf_items').upsert({ user_id: api.uid, book_id: id, position: next }, { onConflict: 'user_id,book_id', ignoreDuplicates: true });
        fail(error, 'Could not add that book.');
      },
      async markSeen(id) {
        await sb.from('book_recipients').update({ seen: true }).eq('user_id', api.uid).eq('book_id', id);
      },

      /* people */
      async members() {
        const { data, error } = await sb.from('profiles').select('id, display_name').order('display_name');
        fail(error, 'Could not load the list of members.');
        return data.filter((p) => p.id !== api.uid).map((p) => ({ id: p.id, name: p.display_name }));
      },

      /* adding and managing books */
      async myBooks() {
        let q = sb.from('books').select(BOOK_COLS).order('created_at', { ascending: false });
        q = q.or('owner.eq.' + api.uid + ',narrator.eq.' + api.uid + (api.isAdmin ? ',in_library.eq.true' : ''));
        const [mine, sent] = await Promise.all([q, sb.from('book_recipients').select('book_id, user_id')]);
        fail(mine.error, 'Could not load your books.');
        const to = {};
        (sent.data || []).forEach((r) => { (to[r.book_id] = to[r.book_id] || []).push(r.user_id); });
        return toBooks(mine.data, mine.data.map((b) => ({ recipients: b.owner === api.uid ? (to[b.id] || []) : [] })));
      },
      async createBook(meta) {
        const folder = newId();
        const { data, error } = await sb.from('books')
          .insert({ owner: api.uid, title: meta.title, folder: folder, page_count: meta.pageCount, ratio: meta.ratio, ext: meta.ext, in_library: false })
          .select('id').single();
        fail(error, 'Could not create the book.');
        return { id: data.id, folder: folder };
      },
      async uploadFile(folder, name, blob) {
        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {          // a dropped connection gets two more tries
          const { error } = await files.upload(folder + '/' + name, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
          if (!error || /already exists/i.test(error.message || '')) return;
          lastError = error;
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
        fail(lastError, 'A page could not be uploaded. Check your connection and try again.');
      },
      async finishBook(id, opts) {
        if (opts.inLibrary) {
          const { error } = await sb.from('books').update({ in_library: true }).eq('id', id);
          fail(error, 'The book was saved, but could not be added to the library.');
        }
        await api.addToShelf(id);
        await api.setRecipients(id, opts.recipients || [], []);
        if (opts.narratorId || opts.narrateOpen) await api.setNarrator(id, opts.narratorId, opts.narrateOpen);   // who may record the narration
      },
      async setRecipients(id, wanted, current) {
        const add = wanted.filter((u) => !current.includes(u));
        const drop = current.filter((u) => !wanted.includes(u));
        if (add.length) {
          const { error } = await sb.from('book_recipients').insert(add.map((u) => ({ book_id: id, user_id: u, sent_by: api.uid })));
          fail(error, 'The book was saved, but could not be sent.');
        }
        if (drop.length) {
          const { error } = await sb.from('book_recipients').delete().eq('book_id', id).in('user_id', drop);
          fail(error, 'Could not un-send the book.');
        }
      },
      async updateBook(id, opts, before) {
        const { error } = await sb.from('books').update({ title: opts.title, in_library: opts.inLibrary }).eq('id', id);
        fail(error, 'Could not save the changes.');
        if (before && before.mine) await api.setRecipients(id, opts.recipients || [], before.recipients || []);
      },
      async deleteBook(book) {
        // everything in the book's folder: pages, cover and any recorded narration
        const listed = await files.list(book.folder, { limit: 1000 });
        const names = new Set((listed.data || []).map((f) => f.name));
        pageNames(book.pageCount, book.ext).concat(['cover.' + book.ext]).forEach((n) => names.add(n));
        const removed = await files.remove(Array.from(names).map((n) => book.folder + '/' + n));
        fail(removed.error, 'Could not delete the pictures.');
        const { error } = await sb.from('books').delete().eq('id', book.id);
        fail(error, 'Could not delete the book.');
      },

      /* share links: anyone with the link can read that one book without signing in */
      async shareLinks(bookId) {
        const { data, error } = await sb.from('share_links').select('id, token, created_at').eq('book_id', bookId).order('created_at');
        fail(error, 'Could not load the share links.');
        return data.map((d) => ({ id: d.id, token: d.token, created: d.created_at }));
      },
      async createLink(bookId) {
        const { error } = await sb.from('share_links').insert({ book_id: bookId, created_by: api.uid });
        fail(error, 'Could not create a share link.');
      },
      async revokeLink(id) {
        const { error } = await sb.from('share_links').delete().eq('id', id);
        fail(error, 'Could not switch that link off.');
      },
      async openShared(token) {
        let res, body;
        try {
          res = await fetch(cfg.supabaseUrl + '/functions/v1/bookshelf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey },
            body: JSON.stringify({ action: 'open', token: token })
          });
          body = await res.json();
        } catch (e) { console.error(e); throw new Error('Could not reach the bookshelf. Check your connection and try again.'); }
        if (!res.ok) throw new Error(res.status === 404 ? 'This link is not active.' : 'Something went wrong. Please try again in a moment.');
        return { id: 'shared-' + token.slice(0, 12), title: body.title, ratio: Number(body.ratio) || 0.75, pageCount: body.pageCount,
                 coverUrl: body.cover, pageUrls: () => Promise.resolve(body.pages),
                 audioUrls: () => Promise.resolve(body.audio || {}) };
      },

      /* recorded narration: one per book, a sound clip per page */
      async saveClip(book, page, blob, ext) {
        const rand = Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
        const name = 'a' + pad(page + 1) + '-' + rand + '.' + ext;
        const up = await files.upload(book.folder + '/' + name, blob, { contentType: ext === 'mp3' ? 'audio/mpeg' : ext === 'm4a' ? 'audio/mp4' : 'audio/webm', cacheControl: '31536000', upsert: false });
        if (up.error) { console.error(up.error); throw new Error('The recording could not be saved (' + (up.error.message || 'upload refused') + ').'); }
        const { data: row, error: readErr } = await sb.from('narrations').select(api.openNarration ? 'pages, voices' : 'pages').eq('book_id', book.id).maybeSingle();
        fail(readErr, 'The recording could not be saved.');
        const pages = Object.assign({}, row ? row.pages : {});
        const old = pages[page];
        pages[page] = name;
        const rec = { pages: pages, recorded_by: api.uid };
        if (api.openNarration) { rec.voices = Object.assign({}, row ? row.voices : {}); rec.voices[page] = api.uid; }   // whose voice is on each page
        const write = row
          ? await sb.from('narrations').update(Object.assign({ updated_at: new Date().toISOString() }, rec)).eq('book_id', book.id)
          : await sb.from('narrations').insert(Object.assign({ book_id: book.id }, rec));
        if (write.error) { await files.remove([book.folder + '/' + name]); console.error(write.error); throw new Error('The recording could not be saved (' + (write.error.message || 'database refused') + ').'); }
        if (old) await files.remove([book.folder + '/' + old]);      // the take this one replaces
      },
      async deleteNarration(book) {
        const { data: row, error } = await sb.from('narrations').select('pages').eq('book_id', book.id).maybeSingle();
        fail(error, 'Could not delete the narration.');
        if (!row) return;
        const names = Object.values(row.pages || {});
        if (names.length) { const rm = await files.remove(names.map((n) => book.folder + '/' + n)); fail(rm.error, 'Could not delete the recordings.'); }
        const del = await sb.from('narrations').delete().eq('book_id', book.id);
        fail(del.error, 'Could not delete the narration.');
      },
      async setNarrator(id, userId, open) {
        const change = { narrator: userId || null };
        if (api.openNarration) change.narrate_open = !!open;
        const { error } = await sb.from('books').update(change).eq('id', id);
        fail(error, 'Could not save who may record.');
      },

      /* invitations and members (admin) */
      async removeMember(userId) {
        const { data, error } = await sb.functions.invoke('bookshelf', { body: { action: 'remove-member', userId: userId } });
        if (error) {
          console.error(error);
          let msg = 'Could not remove that member.';
          try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep the general message */ }
          throw new Error(msg);
        }
        return data;
      },
      async invites() {
        const { data, error } = await sb.rpc('invite_list');
        fail(error, 'Could not load the invite list.');
        return data.map((d) => ({ email: d.email, isAdmin: d.is_admin, joined: d.joined, name: d.display_name || '', userId: d.user_id || null }));
      },
      /* Adds the address to the invite list and emails the invitation.
         Answers { emailed: true } or { emailed: false, why, detail }. Also used for "Send again". */
      async addInvite(email) {
        const { data, error } = await sb.functions.invoke('bookshelf', { body: { action: 'invite', email: email } });
        if (!error) return data || { emailed: false, why: 'send-failed' };
        let msg = '', status = 0;
        try { status = error.context.status; const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* no details */ }
        if (status === 400 && msg !== 'Unknown action.') throw new Error(msg || 'Could not add that address.');
        if (status === 401 || status === 403) throw new Error(msg || 'Could not add that address.');
        // The server piece is older than the site, or could not be reached: add the address the plain way.
        console.error(error);
        const direct = await sb.from('allowed_emails').insert({ email: email });
        if (direct.error && direct.error.code !== '23505') fail(direct.error, 'Could not add that address.');
        return { emailed: false, why: 'not-set-up' };
      },
      async removeInvite(email) {
        const { error } = await sb.from('allowed_emails').delete().eq('email', email);
        fail(error, 'Could not remove that address.');
      }
    });
    return api;
  }

  const demo = location.protocol === 'file:' || new URLSearchParams(location.search).has('demo');
  window.Data = demo || !window.FB_CONFIG || !window.supabase ? demoData() : liveData(window.FB_CONFIG);
})();
