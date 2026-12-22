// Monthly voice notes from Hallie, for Off the Record members.
// Audio lives in a private Supabase Storage bucket ("voice-notes"); members get short-lived links to play it.
// Hallie uploads straight from the app: the server hands her a one-time upload link, then saves the note.
import { config, sb, sessionEmail, getUser, readBody, ADMIN_EMAIL } from "./_lib.js";

const BUCKET = "voice-notes";
const enc = encodeURIComponent;

async function storage(path, { method = "POST", body } = {}) {
  const c = config();
  const r = await fetch(`${c.url}/storage/v1/${path}`, {
    method,
    headers: { apikey: c.key, ...(c.key.startsWith("eyJ") ? { Authorization: `Bearer ${c.key}` } : {}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data };
}

export default async function handler(req, res) {
  if (!config()) return res.status(500).json({ error: "not_configured" });
  const me = sessionEmail(req);
  if (!me) return res.status(401).json({ error: "signed_out" });
  const user = await getUser(me);
  if (!user) return res.status(401).json({ error: "signed_out" });
  const isAdmin = me === ADMIN_EMAIL;
  const isOTR = isAdmin || user.plan === "offtherecord" || user.plan === "premium";
  const body = req.method === "POST" ? (await readBody(req)) || {} : {};
  const action = req.method === "GET" ? "list" : body.action;

  if (action === "list") {
    if (!isOTR) return res.status(200).json({ locked: true, notes: [] });
    const r = await sb("otr_voice_notes?select=id,title,note,path,created_at&order=created_at.desc&limit=12");
    const rows = Array.isArray(r.data) ? r.data : [];
    const notes = await Promise.all(rows.map(async (n) => {
      const s = await storage(`object/sign/${BUCKET}/${n.path.split("/").map(enc).join("/")}`, { body: { expiresIn: 60 * 60 * 6 } });
      const signed = s.data?.signedURL || s.data?.signedUrl;
      return { id: n.id, title: n.title, note: n.note, created_at: n.created_at, url: signed ? `${config().url}/storage/v1${signed}` : null };
    }));
    return res.status(200).json({ notes, isAdmin });
  }

  if (!isAdmin) return res.status(403).json({ error: "forbidden" });

  if (action === "upload_url") {
    const ext = (String(body.filename || "").match(/\.(m4a|mp3|wav|aac|webm|ogg|mp4)$/i)?.[1] || "m4a").toLowerCase();
    const path = `${new Date().toISOString().slice(0, 7)}/${Date.now()}.${ext}`;
    const s = await storage(`object/upload/sign/${BUCKET}/${path}`, { body: {} });
    const url = s.data?.url;
    if (!s.ok || !url) return res.status(500).json({ error: "upload_link_failed", detail: s.data });
    return res.status(200).json({ path, uploadUrl: `${config().url}/storage/v1${url}` });
  }

  if (action === "publish") {
    const title = String(body.title || "").trim().slice(0, 120);
    const note = String(body.note || "").trim().slice(0, 1000);
    const path = String(body.path || "");
    if (!title || !/^\d{4}-\d{2}\/\d+\.\w+$/.test(path)) return res.status(400).json({ error: "missing" });
    const r = await sb("otr_voice_notes", { method: "POST", body: { title, note, path } });
    return res.status(r.ok ? 200 : 500).json(r.ok ? { ok: true } : { error: "save_failed" });
  }

  if (action === "delete") {
    const r = await sb(`otr_voice_notes?id=eq.${enc(String(body.id || ""))}&select=path`);
    const row = Array.isArray(r.data) ? r.data[0] : null;
    if (!row) return res.status(404).json({ error: "not_found" });
    await storage(`object/${BUCKET}`, { method: "DELETE", body: { prefixes: [row.path] } });
    await sb(`otr_voice_notes?id=eq.${enc(String(body.id))}`, { method: "DELETE" });
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ error: "unknown_action" });
}
