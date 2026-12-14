/* Everything the site knows about people, books and shelves comes through here.
   Two versions share the same shape:
     live  — the real thing: Google sign-in, Supabase database and private picture storage
     demo  — no sign-in; reads the local books/ folder (used when index.html is opened from disk) */
(function () {
  'use strict';

  const pad = (n) => (n < 10 ? '0' : '') + n;
  const pageNames = (count) => Array.from({ length: count }, (_, i) => 'p' + pad(i + 1) + '.webp');

  /* ───────── demo ───────── */
  function demoData() {
    const KEY = 'fb.demo.shelf';
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
    const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} };
    let books = [];
    const toBook = (b, extra) => Object.assign({
      id: b.id, title: b.title, ratio: b.ratio, pageCount: b.pages.length,
      coverUrl: 'books/' + b.id + '/' + b.cover, hidden: false, onShelf: true,
      pageUrls: () => Promise.resolve(b.pages.map((p) => 'books/' + b.id + '/' + p))
    }, extra);
    function state() {              // saved order + anything new, in one list
      const saved = read().filter((s) => books.some((b) => b.id === s.id));
      books.forEach((b) => { if (!saved.some((s) => s.id === b.id)) saved.push({ id: b.id, hidden: false }); });
      return saved;
    }
    return {
      mode: 'demo',
      init() {
        return new Promise((resolve) => {
          const s = document.createElement('script');
          s.src = 'books/books.js';
          s.onload = s.onerror = () => { books = window.BOOKS || []; resolve({ state: 'ready', name: 'Demo', isAdmin: false }); };
          document.head.appendChild(s);
        });
      },
      signIn() {}, signOut() { return Promise.resolve(); },
      loadShelf() {
        return Promise.resolve(state().filter((s) => !s.off).map((s) => toBook(books.find((b) => b.id === s.id), { hidden: !!s.hidden })));
      },
      loadLibrary() {
        const st = state();
        return Promise.resolve(books.map((b) => toBook(b, { onShelf: !st.find((s) => s.id === b.id).off })));
      },
      saveOrder(ids) {
        const st = state();
        const on = ids.map((id) => st.find((s) => s.id === id));
        write(on.concat(st.filter((s) => !ids.includes(s.id))));
        return Promise.resolve();
      },
      setHidden(id, hidden) { const st = state(); st.find((s) => s.id === id).hidden = hidden; write(st); return Promise.resolve(); },
      addToShelf(id) {
        const st = state(); const i = st.findIndex((s) => s.id === id);
        const [row] = st.splice(i, 1); row.off = false; row.hidden = false; st.push(row); write(st);
        return Promise.resolve();
      }
    };
  }

  /* ───────── live ───────── */
  function liveData(cfg) {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
    const files = sb.storage.from('books');
    let uid = null;
    const BOOK_COLS = 'id, title, folder, page_count, ratio, in_library, owner';

    const fail = (error, what) => { if (error) { console.error(what, error); throw new Error(what); } };

    async function sign(paths) {                 // short-lived private links to pictures
      if (!paths.length) return [];
      const { data, error } = await files.createSignedUrls(paths, 60 * 60 * 4);
      fail(error, 'Could not load the pictures.');
      return data.map((d) => d.signedUrl || '');
    }
    async function toBooks(rows, extras) {
      const covers = await sign(rows.map((r) => r.folder + '/cover.webp'));
      return rows.map((r, i) => Object.assign({
        id: r.id, title: r.title, ratio: Number(r.ratio) || 0.75, pageCount: r.page_count,
        coverUrl: covers[i], hidden: false, onShelf: true, mine: r.owner === uid, inLibrary: r.in_library,
        pageUrls: () => sign(pageNames(r.page_count).map((p) => r.folder + '/' + p))
      }, extras ? extras[i] : null));
    }

    return {
      mode: 'live',
      async init() {
        // If Google sent the person back with an error, the sign-up was refused (not on the invite list).
        const q = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
        const refused = q.get('error_description') || q.get('error');
        if (refused) history.replaceState(null, '', location.pathname);

        const { data: { session } } = await sb.auth.getSession();
        if (!session) {
          return { state: refused ? 'notInvited' : 'signedOut', detail: refused || '' };
        }
        uid = session.user.id;
        const { data: me, error } = await sb.from('profiles').select('display_name').eq('id', uid).maybeSingle();
        if (error || !me) {                      // signed in with Google, but not a member
          await sb.auth.signOut();
          uid = null;
          return { state: 'notInvited', detail: error ? error.message : '' };
        }
        const { data: admin } = await sb.rpc('is_admin');
        return { state: 'ready', name: me.display_name, isAdmin: !!admin };
      },
      signIn() {
        return sb.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
        });
      },
      async signOut() { await sb.auth.signOut(); uid = null; },

      async loadShelf() {
        const { data, error } = await sb.from('shelf_items')
          .select('position, hidden, added_at, book:books(' + BOOK_COLS + ')')
          .eq('user_id', uid).order('position').order('added_at');
        fail(error, 'Could not load your shelf.');
        const rows = data.filter((d) => d.book);
        return toBooks(rows.map((d) => d.book), rows.map((d) => ({ hidden: d.hidden })));
      },
      async loadLibrary() {
        const [lib, mine] = await Promise.all([
          sb.from('books').select(BOOK_COLS).eq('in_library', true).order('created_at'),
          sb.from('shelf_items').select('book_id').eq('user_id', uid)
        ]);
        fail(lib.error, 'Could not load the library.'); fail(mine.error, 'Could not load your shelf.');
        const have = new Set(mine.data.map((m) => m.book_id));
        return toBooks(lib.data, lib.data.map((b) => ({ onShelf: have.has(b.id) })));
      },
      async saveOrder(ids) {
        const results = await Promise.all(ids.map((id, i) =>
          sb.from('shelf_items').update({ position: i + 1 }).eq('user_id', uid).eq('book_id', id)));
        fail(results.map((r) => r.error).find(Boolean), 'Could not save the new order.');
      },
      async setHidden(id, hidden) {
        const { error } = await sb.from('shelf_items').update({ hidden: hidden }).eq('user_id', uid).eq('book_id', id);
        fail(error, 'Could not save that change.');
      },
      async addToShelf(id) {
        const { data } = await sb.from('shelf_items').select('position').eq('user_id', uid).order('position', { ascending: false }).limit(1);
        const next = data && data.length ? data[0].position + 1 : 1;
        const { error } = await sb.from('shelf_items').insert({ user_id: uid, book_id: id, position: next });
        fail(error, 'Could not add that book.');
      }
    };
  }

  const demo = location.protocol === 'file:' || new URLSearchParams(location.search).has('demo');
  window.Data = demo || !window.FB_CONFIG || !window.supabase ? demoData() : liveData(window.FB_CONFIG);
})();
