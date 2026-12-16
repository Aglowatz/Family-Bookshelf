// Family Bookshelf — the one piece that runs on Supabase's servers instead of in the browser.
// It holds the project's secret key (which the website never sees) and does two jobs:
//
//   open           Someone opens a share link. Check the token; if it is active, hand back
//                  short-lived private links to that one book's pictures. No sign-in needed.
//   remove-member  The admin removes a member completely: their uploaded pictures, their
//                  books, their shelf, their account and their invitation.
//   invite         The admin invites someone: put their address on the invite list and
//                  email them the link. Sending needs two secrets set in Supabase
//                  (Edge Functions > Secrets):
//                    RESEND_API_KEY   the key from resend.com
//                    INVITE_FROM      for example  Family Bookshelf <invites@yourdomain.com>
//                  and optionally SITE_URL (the address people should open).
//                  Without them the address is still added and the site says no email went out.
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

// Who is calling? Returns the signed-in admin, or the reply to send back instead.
type Caller = { id: string; name: string; email: string };
async function requireAdmin(req: Request, refusal: string): Promise<Caller | { stop: Response }> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return { stop: reply(401, { error: "Please sign in." }) };
  const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
  if (whoErr || !who?.user) return { stop: reply(401, { error: "Please sign in." }) };
  const { data: caller } = await admin.from("profiles")
    .select("is_admin, display_name, email").eq("id", who.user.id).maybeSingle();
  if (!caller?.is_admin) return { stop: reply(403, { error: refusal }) };
  return { id: who.user.id, name: String(caller.display_name ?? ""), email: String(caller.email ?? "") };
}

const DEFAULT_SITE = "https://family-bookshelf.alex-glowatz.workers.dev";
const EMAIL = /^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[a-z]{2,}$/;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The invitation says who invited them and how to get in. It never mentions the children.
function invitation(fromName: string, to: string, site: string) {
  const who = fromName.replace(/[\r\n<>"]/g, " ").trim().slice(0, 60) || "A family member";
  const subject = `${who} invited you to the Family Bookshelf`;
  const text = [
    `${who} invited you to the Family Bookshelf, a private bookshelf of homemade storybooks for family and friends.`,
    "",
    `Open it here: ${site}`,
    "",
    `Choose "Sign in with Google" and use this address: ${to}`,
    "Only invited people can get in. There is nothing to install.",
    "",
    "If you were not expecting this, you can ignore this email.",
  ].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#2b2118;max-width:520px">
<p><b>${esc(who)}</b> invited you to the <b>Family Bookshelf</b>, a private bookshelf of homemade storybooks for family and friends.</p>
<p><a href="${esc(site)}" style="display:inline-block;background:#e0662f;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:24px;font-weight:bold">Open the bookshelf</a></p>
<p>Choose &ldquo;Sign in with Google&rdquo; and use this address: <b>${esc(to)}</b></p>
<p style="color:#6b5d4f;font-size:14px">Only invited people can get in. There is nothing to install.<br>
If the button does not work, copy this into your browser: ${esc(site)}</p>
<p style="color:#6b5d4f;font-size:14px">If you were not expecting this, you can ignore this email.</p>
</div>`;
  return { subject, text, html };
}

async function invite(req: Request, rawEmail: unknown) {
  const caller = await requireAdmin(req, "Only an admin can invite people.");
  if ("stop" in caller) return caller.stop;
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL.test(email)) return reply(400, { error: "That does not look like an email address." });

  // 1. the invite list (already being on it is fine: this is also "send again")
  const { error: addErr } = await admin.from("allowed_emails").insert({ email });
  if (addErr && addErr.code !== "23505") { console.error(addErr); return reply(500, { error: "Could not add that address." }); }
  const { data: joined } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  if (joined) return reply(200, { ok: true, emailed: false, why: "joined" });

  // 2. the email
  const key = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("INVITE_FROM") ?? "";
  if (!key || !from) return reply(200, { ok: true, emailed: false, why: "not-set-up" });
  const site = (Deno.env.get("SITE_URL") ?? "").trim() || DEFAULT_SITE;
  const mail = invitation(caller.name, email, site);
  // deno-lint-ignore no-explicit-any
  const payload: any = { from, to: [email], subject: mail.subject, text: mail.text, html: mail.html };
  if (EMAIL.test(caller.email)) payload.reply_to = caller.email;     // replies go to the person who invited
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    console.error(e);
    return reply(200, { ok: true, emailed: false, why: "send-failed", detail: "The email service could not be reached." });
  }
  if (!res.ok) {
    let detail = `The email service answered ${res.status}.`;
    try { const j = await res.json(); if (j && typeof j.message === "string") detail = j.message.slice(0, 300); } catch (_) { /* keep the short one */ }
    console.error("invite email failed", res.status, detail);
    return reply(200, { ok: true, emailed: false, why: "send-failed", detail });
  }
  return reply(200, { ok: true, emailed: true });
}

async function removeMember(req: Request, userId: unknown) {
  const who = await requireAdmin(req, "Only an admin can remove a member.");
  if ("stop" in who) return who.stop;
  if (typeof userId !== "string" || !UUID.test(userId)) return reply(400, { error: "Unknown member." });
  if (userId === who.id) return reply(400, { error: "You cannot remove yourself." });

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
  // 1b. their voice on other people's books. A narration can hold pages from several people
  //     ("Anyone may record"), so remove only this member's pages and keep the rest.
  let voiced = await admin.from("narrations").select("book_id, recorded_by, pages, voices, book:books(folder, owner)");
  if (voiced.error) {                                   // database update 009 not run yet: no "voices" column
    // deno-lint-ignore no-explicit-any
    voiced = await admin.from("narrations").select("book_id, recorded_by, pages, book:books(folder, owner)") as any;
  }
  if (voiced.error) { console.error(voiced.error); return reply(500, { error: "Could not read their recordings." }); }
  // deno-lint-ignore no-explicit-any
  for (const v of (voiced.data ?? []) as any[]) {
    const folder = v.book?.folder, owner = v.book?.owner;
    if (!folder || owner === userId) continue;          // their own books went in step 1
    const pages = { ...((v.pages ?? {}) as Record<string, string>) };
    const by = { ...((v.voices ?? {}) as Record<string, string>) };
    // a page with no name against it belongs to whoever is recorded as the narrator
    const theirs = Object.keys(pages).filter((n) => (by[n] ? by[n] === userId : v.recorded_by === userId));
    if (!theirs.length && v.recorded_by !== userId) continue;
    if (theirs.length) {
      const { error: rmErr } = await files.remove(theirs.map((n) => `${folder}/${pages[n]}`));
      if (rmErr) { console.error(rmErr); return reply(500, { error: "Could not delete their recordings." }); }
    }
    for (const n of theirs) { delete pages[n]; delete by[n]; }
    const left = Object.keys(pages).length;
    // deno-lint-ignore no-explicit-any
    const change: any = { pages, recorded_by: v.recorded_by === userId ? owner : v.recorded_by };
    if (v.voices !== undefined) change.voices = by;
    const { error: upErr } = left
      ? await admin.from("narrations").update(change).eq("book_id", v.book_id)
      : await admin.from("narrations").delete().eq("book_id", v.book_id);
    if (upErr) { console.error(upErr); return reply(500, { error: "Could not update the narration." }); }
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
    if (body?.action === "invite") return await invite(req, body.email);
    return reply(400, { error: "Unknown action." });
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Something went wrong." });
  }
});
