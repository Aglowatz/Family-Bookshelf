// Family Bookshelf — the one piece that runs on Supabase's servers instead of in the browser.
// It holds the project's secret key (which the website never sees) and does two jobs:
//
//   open           Someone opens a share link. Check the token; if it is active, hand back
//                  short-lived private links to that one book's pictures. No sign-in needed.
//   remove-member  The admin removes a member completely: their uploaded pictures, their
//                  books, their shelf, their account and their invitation.
//
// Deploy with "Verify JWT" switched OFF (share links are opened by people who are not signed in).
import { createClient } from "npm:@supabase/supabase-js@2";

function secretKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      const key = keys.default ?? Object.values(keys)[0];
      if (typeof key === "string" && key) return key;
    } catch (_) { /* fall through to the older variable */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const files = admin.storage.from("books");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const pad = (n: number) => (n < 10 ? "0" : "") + n;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function openLink(token: unknown) {
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) {
    return reply(404, { error: "This link is not active." });
  }
  const { data: link, error } = await admin.from("share_links")
    .select("book:books(id, title, folder, page_count, ratio, ext)")
    .eq("token", token).maybeSingle();
  if (error) { console.error(error); return reply(500, { error: "Something went wrong." }); }
  // deno-lint-ignore no-explicit-any
  const book = (link as any)?.book;
  if (!book) return reply(404, { error: "This link is not active." });

  const paths = [`${book.folder}/cover.${book.ext}`];
  for (let i = 1; i <= book.page_count; i++) paths.push(`${book.folder}/p${pad(i)}.${book.ext}`);
  // recorded narration, if the book has one: page number -> sound file
  const { data: nar, error: narErr } = await admin.from("narrations").select("pages").eq("book_id", book.id).maybeSingle();
  if (narErr) console.error(narErr);                       // the book still opens without sound
  const clips = Object.entries((nar?.pages ?? {}) as Record<string, string>)
    .filter(([n, f]) => /^[0-9]+$/.test(n) && /^a[0-9]{2}-[a-z0-9]{6}\.(mp3|m4a|webm)$/.test(String(f)));
  const firstClip = paths.length;
  for (const [, f] of clips) paths.push(`${book.folder}/${f}`);

  const signed = await files.createSignedUrls(paths, 60 * 60 * 3);
  if (signed.error || !signed.data) { console.error(signed.error); return reply(500, { error: "Something went wrong." }); }
  const urls = signed.data.map((d) => d.signedUrl ?? "");
  const audio: Record<string, string> = {};
  clips.forEach(([n], i) => { if (urls[firstClip + i]) audio[n] = urls[firstClip + i]; });
  return reply(200, {
    title: book.title, ratio: Number(book.ratio), pageCount: book.page_count,
    cover: urls[0], pages: urls.slice(1, firstClip), audio,
  });
}

async function removeMember(req: Request, userId: unknown) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return reply(401, { error: "Please sign in." });
  const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
  if (whoErr || !who?.user) return reply(401, { error: "Please sign in." });
  const { data: caller } = await admin.from("profiles").select("is_admin").eq("id", who.user.id).maybeSingle();
  if (!caller?.is_admin) return reply(403, { error: "Only an admin can remove a member." });
  if (typeof userId !== "string" || !UUID.test(userId)) return reply(400, { error: "Unknown member." });
  if (userId === who.user.id) return reply(400, { error: "You cannot remove yourself." });

  const { data: member } = await admin.from("profiles").select("email, is_admin").eq("id", userId).maybeSingle();
  if (!member) return reply(404, { error: "Unknown member." });
  if (member.is_admin) return reply(400, { error: "An admin cannot be removed here." });

  // 1. their uploaded pictures
  const { data: books, error: booksErr } = await admin.from("books").select("folder").eq("owner", userId);
  if (booksErr) { console.error(booksErr); return reply(500, { error: "Could not read their books." }); }
  for (const b of books ?? []) {
    const { data: list, error: listErr } = await files.list(b.folder, { limit: 1000 });
    if (listErr) { console.error(listErr); return reply(500, { error: "Could not list their pictures." }); }
    if (list && list.length) {
      const { error: rmErr } = await files.remove(list.map((f) => `${b.folder}/${f.name}`));
      if (rmErr) { console.error(rmErr); return reply(500, { error: "Could not delete their pictures." }); }
    }
  }
  // 1b. narration they recorded for other people's books (their voice)
  const { data: voices, error: voiceErr } = await admin.from("narrations")
    .select("pages, book:books(folder)").eq("recorded_by", userId);
  if (voiceErr) { console.error(voiceErr); return reply(500, { error: "Could not read their recordings." }); }
  for (const v of voices ?? []) {
    // deno-lint-ignore no-explicit-any
    const folder = (v as any).book?.folder;
    const names = Object.values((v.pages ?? {}) as Record<string, string>);
    if (folder && names.length) {
      const { error: rmErr } = await files.remove(names.map((n) => `${folder}/${n}`));
      if (rmErr) { console.error(rmErr); return reply(500, { error: "Could not delete their recordings." }); }
    }
  }
  // 2. the invitation, so they cannot simply sign in again
  const { error: invErr } = await admin.from("allowed_emails").delete().eq("email", member.email);
  if (invErr) { console.error(invErr); return reply(500, { error: "Could not remove the invitation." }); }
  // 3. the account; their profile, books, shelf, sends and share links go with it
  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) { console.error(delErr); return reply(500, { error: "Could not delete the account." }); }
  return reply(200, { ok: true, booksRemoved: (books ?? []).length });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch (_) { return reply(400, { error: "Bad request." }); }
  try {
    if (body?.action === "open") return await openLink(body.token);
    if (body?.action === "remove-member") return await removeMember(req, body.userId);
    return reply(400, { error: "Unknown action." });
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Something went wrong." });
  }
});
