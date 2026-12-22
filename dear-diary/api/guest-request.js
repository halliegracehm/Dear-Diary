// Off the Record members can ask to be a guest on the My Inner Mind podcast.
// Requests are saved and emailed to Hallie. She picks who to invite and sends them a booking link.
import { Resend } from "resend";
import { sb, sessionEmail, getUser, readBody, ADMIN_EMAIL } from "./_lib.js";

const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (s, max) => String(s || "").trim().slice(0, max);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const email = sessionEmail(req);
  if (!email) return res.status(401).json({ error: "signed_out" });
  const user = await getUser(email);
  if (!user) return res.status(401).json({ error: "signed_out" });
  const isOTR = user.plan === "offtherecord" || user.plan === "premium";
  if (!isOTR && email !== ADMIN_EMAIL) return res.status(403).json({ error: "needs_plan" });

  const body = (await readBody(req)) || {};
  const topic = clean(body.topic, 2000);
  const on_air_name = clean(body.on_air_name, 80);
  const availability = clean(body.availability, 300);
  if (!topic || !on_air_name) return res.status(400).json({ error: "missing" });
  if (body.consent !== true || body.adult !== true) return res.status(400).json({ error: "consent" });

  const row = { user_email: email, username: user.username, topic, on_air_name, availability, status: "new" };
  const saved = await sb("podcast_guest_requests", { method: "POST", body: row });
  if (saved.status >= 300) return res.status(500).json({ error: "save_failed" });

  try {
    await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: "My Inner Mind <noreply@halliewho.com>",
      to: ADMIN_EMAIL,
      replyTo: email,
      subject: `🎙️ Podcast guest request from ${on_air_name}`,
      html: `<div style="font-family:Georgia,serif;max-width:600px;margin:0 auto;background:#fdf6ec;padding:32px;border-radius:16px;color:#5a2e0e">
        <h1 style="font-size:22px;margin:0 0 16px">Someone wants to be on the podcast</h1>
        <p><b>Name on air:</b> ${esc(on_air_name)}<br><b>Account:</b> ${esc(user.username)} (${esc(email)})<br><b>When they're free:</b> ${esc(availability) || "Not given"}</p>
        <p><b>What they want to talk about:</b></p>
        <p style="background:#fff;padding:16px;border-radius:12px;line-height:1.7">${esc(topic).replace(/\n/g, "<br>")}</p>
        <p style="font-size:13px;color:#9a7050">They confirmed they're 18 or older and OK with being recorded and published. Reply to this email to invite them, and send your booking link: https://cal.com/halliewho</p>
      </div>`,
    });
  } catch (e) { console.error("guest request email", e); }
  return res.status(200).json({ ok: true });
}
