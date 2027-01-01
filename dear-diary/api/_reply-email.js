// Lets someone know by email that their community post got a reply.
// The email never says what was posted, what the reply said, or who wrote it.
import { sb, opaqueId, anonId, unsubToken } from "./_lib.js";

const APP = "https://myinnermind.halliewho.com";
const DAY = 24 * 60 * 60 * 1000;
const enc = encodeURIComponent;

export async function blockedBy(email) {
  const b = await sb(`blocked_users?blocker_id=eq.${enc(email)}&select=blocked_id`);
  const set = new Set((Array.isArray(b.data) ? b.data : []).map((x) => x.blocked_id));
  return (who) => set.has(who) || set.has(opaqueId(who)) || set.has(anonId(who));
}

export function replyEmail(userId) {
  const off = `${APP}/api/reply-alerts?u=${enc(userId)}&t=${unsubToken(userId)}`;
  const open = `${APP}/?replies=1`;
  const html = `<div style="background:#fdf6ec;padding:24px 12px;"><div style="max-width:480px;margin:0 auto;background:#fffdf8;border-radius:16px;padding:32px 28px;font-family:Georgia,serif;color:#5a2e0e;text-align:center;"><div style="font-size:36px;margin-bottom:12px;">🌿</div><h1 style="font-size:23px;line-height:1.3;margin:0 0 12px;">Someone replied to you</h1><p style="font-size:16px;line-height:1.6;color:#7a5030;margin:0 0 24px;">There's a new reply waiting for you in My Inner Mind. Read it whenever you're ready.</p><a href="${open}" style="display:inline-block;background:#a8622f;color:#ffffff;text-decoration:none;border-radius:24px;padding:14px 32px;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">Read it</a><p style="font-size:14px;line-height:1.6;color:#8a6040;margin:20px 0 0;">Have the iPhone app? Open it and tap Community.</p><p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #f0e0cc;font-family:Arial,sans-serif;font-size:13px;line-height:1.6;color:#8a6040;">To keep this private, we leave the details out of this email.<br><a href="${off}" style="color:#8a5428;">Turn off reply emails</a></p></div></div>`;
  const text = `Someone replied to you\n\nThere's a new reply waiting for you in My Inner Mind. Read it whenever you're ready.\n\nRead it: ${open}\n\nHave the iPhone app? Open it and tap Community.\n\nTo keep this private, we leave the details out of this email.\nTurn off reply emails: ${off}`;
  return {
    subject: "You have a new reply in My Inner Mind 🌿", html, text,
    headers: { "List-Unsubscribe": `<${off}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

// Never throws: a reply always goes through, even if the email can't be sent.
export async function emailPostOwner({ owner, from, canSee }) {
  try {
    if (!process.env.RESEND_API_KEY || !owner || owner === from || !String(owner).includes("@")) return false;
    const u = await sb(`users?email=eq.${enc(owner)}&select=id,reply_emails,reply_emailed_at`);
    const user = Array.isArray(u.data) ? u.data[0] : null;
    if (!user || user.reply_emails !== true) return false;
    // One email until they look at their replies. If they haven't looked, the next one waits a day.
    const last = user.reply_emailed_at;
    if (last && Date.now() - new Date(last).getTime() < DAY) return false;
    if ((await blockedBy(owner))(from) || !(await canSee())) return false;
    // Claim it first, so two replies at the same moment can't both send
    const claim = await sb(`users?id=eq.${enc(user.id)}&reply_emails=is.true&reply_emailed_at=${last ? `eq.${enc(last)}` : "is.null"}`, { method: "PATCH", body: { reply_emailed_at: new Date().toISOString() } });
    if (!claim.ok || !Array.isArray(claim.data) || !claim.data.length) return false;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "My Inner Mind <hello@halliewho.com>", to: owner, ...replyEmail(user.id) }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (r?.ok) return true;
    console.error("reply email", r?.status);
    await sb(`users?id=eq.${enc(user.id)}`, { method: "PATCH", body: { reply_emailed_at: last || null }, prefer: "return=minimal" });
  } catch (err) { console.error("reply email", String(err?.message || err)); }
  return false;
}
