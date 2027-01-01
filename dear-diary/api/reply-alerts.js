// New replies on the signed-in member's own posts, their email setting, and the "turn off" link in those emails.
import { config, sb, sessionEmail, readBody, checkUnsubToken, ADMIN_EMAIL, HIDDEN_ROOMS } from "./_lib.js";
import { blockedBy } from "./_reply-email.js";

const enc = encodeURIComponent;
const list = (r) => (Array.isArray(r.data) ? r.data : []);
const TIER_LEVEL = { free: 0, community: 1, premium: 2, offtherecord: 2, archived: 99 };

function page(res, status, title, body) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  return res.status(status).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><body style="margin:0;background:#fdf6ec;font-family:Georgia,serif;color:#5a2e0e;text-align:center"><main style="max-width:420px;margin:12vh auto;padding:0 24px"><div style="font-size:44px">🌿</div><h1 style="font-size:25px">${title}</h1>${body}</main></body></html>`);
}
const P = 'style="font-size:17px;line-height:1.6;color:#7a5030"';

// The link in the email opens a page with a button. Nothing changes until the button is pressed,
// because some email apps open every link by themselves to check it.
async function turnOff(req, res) {
  const u = String(req.query?.u || ""), t = String(req.query?.t || "");
  if (!u || !checkUnsubToken(u, t)) return page(res, 400, "That link didn't work", `<p ${P}>You can turn reply emails off in the app: tap your name, then Account, then Reply Alerts.</p>`);
  if (req.method === "GET") return page(res, 200, "Turn off reply emails?", `<p ${P}>You'll still see new replies inside the app.</p><form method="post"><button style="background:#a8622f;color:#fff;border:0;border-radius:24px;padding:14px 30px;font-size:17px;font-weight:bold;cursor:pointer">Turn them off</button></form>`);
  const r = await sb(`users?id=eq.${enc(u)}`, { method: "PATCH", body: { reply_emails: false }, prefer: "return=minimal" });
  if (!r.ok) return page(res, 500, "That didn't work", `<p ${P}>Please try again in a minute.</p>`);
  return page(res, 200, "Reply emails are off", `<p ${P}>Changed your mind? In the app, tap your name, then Account, then Reply Alerts.</p>`);
}

export default async function handler(req, res) {
  if (!config()) return res.status(503).json({ error: "not_configured" });
  try {
    if (req.method === "GET" || (req.method === "POST" && req.query?.t)) return await turnOff(req, res);
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    const me = sessionEmail(req);
    if (!me) return res.status(401).json({ error: "signed_out" });
    const body = readBody(req);
    const u = await sb(`users?email=eq.${enc(me)}&select=id,plan,reply_emails,replies_seen_at`);
    if (!u.ok) return res.status(200).json({ ready: false, posts: [] }); // database step not run yet
    const user = list(u)[0];
    if (!user) return res.status(401).json({ error: "signed_out" });

    if (body.action === "list") {
      const now = new Date().toISOString();
      const base = { ready: true, emails: user.reply_emails === true, now };
      const [mine, rooms, seen, isBlocked] = await Promise.all([
        sb(`community_posts?user_id=eq.${enc(me)}&select=id,community_id,content&order=created_at.desc&limit=200`),
        sb("communities?select=id,slug,min_tier"),
        sb(`reply_seen?user_email=eq.${enc(me)}&select=post_id,seen_at`),
        blockedBy(me),
      ]);
      const level = me === ADMIN_EMAIL ? 99 : TIER_LEVEL[user.plan] ?? 0;
      const open = new Set(list(rooms).filter((c) => !HIDDEN_ROOMS.has(c.slug) && (TIER_LEVEL[c.min_tier] ?? 99) <= level).map((c) => String(c.id)));
      const posts = new Map(list(mine).filter((p) => open.has(String(p.community_id))).map((p) => [String(p.id), p]));
      if (!posts.size) return res.status(200).json({ ...base, posts: [] });
      const since = new Date(user.replies_seen_at || 0);
      const r = await sb(`community_replies?post_id=in.(${[...posts.keys()].map(enc).join(",")})&user_id=neq.${enc(me)}&created_at=gt.${enc(since.toISOString())}&select=post_id,user_id,created_at&order=created_at.desc&limit=500`);
      const seenAt = new Map(list(seen).map((s) => [String(s.post_id), new Date(s.seen_at).getTime()]));
      const out = new Map();
      for (const x of list(r)) {
        const id = String(x.post_id);
        if (isBlocked(x.user_id) || new Date(x.created_at).getTime() <= (seenAt.get(id) || 0)) continue;
        const item = out.get(id);
        if (item) item.count++;
        else { const p = posts.get(id); out.set(id, { post_id: p.id, community_id: p.community_id, snippet: String(p.content || "").replace(/\s+/g, " ").trim().slice(0, 90), count: 1 }); }
      }
      return res.status(200).json({ ...base, posts: [...out.values()] });
    }

    if (body.action === "seen") {
      // Only up to when the list was loaded, so a reply that lands in between still counts as new
      const t = new Date(body.at || Date.now()).getTime();
      const at = new Date(Math.min(Number.isFinite(t) ? t : Date.now(), Date.now())).toISOString();
      if (body.post_id !== undefined) {
        const own = await sb(`community_posts?id=eq.${enc(String(body.post_id))}&user_id=eq.${enc(me)}&select=id`);
        if (!list(own).length) return res.status(403).json({ error: "forbidden" });
        await sb("reply_seen", { method: "POST", body: { post_id: String(body.post_id), user_email: me, seen_at: at }, prefer: "resolution=merge-duplicates,return=minimal" });
      }
      const all = body.post_id === undefined ? { replies_seen_at: at } : {};
      await sb(`users?email=eq.${enc(me)}`, { method: "PATCH", body: { reply_emailed_at: null, ...all }, prefer: "return=minimal" });
      return res.status(200).json({ ok: true });
    }

    if (body.action === "emails") {
      const r = await sb(`users?email=eq.${enc(me)}`, { method: "PATCH", body: { reply_emails: body.on === true }, prefer: "return=minimal" });
      return r.ok ? res.status(200).json({ ok: true, emails: body.on === true }) : res.status(500).json({ error: "server_error" });
    }
    return res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    console.error("reply alerts", String(err?.message || err));
    return res.status(500).json({ error: "server_error" });
  }
}
