// The one place people join Hallie's email list: app members, quiz takers, and the walking and habit programs.
// Each person gets labels (Mailchimp tags) for what they signed up for, and new people get a welcome email.
// Nobody is added unless they asked to be.
import crypto from "crypto";
import { sessionEmail, getUser, readBody } from "./_lib.js";

const SITES = new Set(["https://halliewho.com", "https://www.halliewho.com"]);
const QUIZZES = {
  "connection-style": ["Connection Style", ["The Overgiver", "The Fixer", "The People Pleaser", "The Independent Protector"]],
  "conflict-style": ["Conflict Style", ["The Freezer", "The Analyzer", "The Accommodator", "The Direct One"]],
  "love-growing-up": ["Love Growing Up", ["Love Felt Mostly Safe", "Love Was Conditional on Being Easy", "Love Felt Unpredictable", "Love Meant Making Yourself Smaller"]],
  "emotional-availability": ["Emotional Availability", ["Genuinely Present", "Available in Pieces", "Present but Guarded", "Open, Sometimes Too Open"]],
  "friendship-pattern": ["Friendship Pattern", ["The Loyal Giver", "The Steady Spaceholder", "The Deep Keeper", "The Soulmate Seeker"]],
  "emotional-intelligence-type": ["Emotional Intelligence", ["The Deep Feeler", "The Relationship Navigator", "The Self-Aware One", "The Emotional Understander", "The Grower"]],
};

// Labels come from these lists only, so nobody can put their own text in Hallie's Mailchimp
function labelsFor(source, body) {
  if (source === "app") return ["App member"];
  if (source === "walk") return ["Walk With Me"];
  if (source === "habit") return ["Set It Up"];
  if (source === "quiz" && Object.hasOwn(QUIZZES, String(body.quiz))) {
    const [name, results] = QUIZZES[body.quiz];
    return ["Quiz taker", `Quiz: ${name}`, ...(results.includes(body.result) ? [`Result: ${body.result}`] : [])];
  }
  return null;
}

const OPENERS = {
  app: "Thank you for being part of My Inner Mind and for saying yes to my monthly note.",
  quiz: "Thank you for taking a quiz and for signing up. It takes courage to look at your own patterns.",
  walk: "You're in for Walk With Me. Day 1 starts whenever you're ready: https://halliewho.com/walk-with-me/",
  habit: "You're in for Set It Up. Your workbook and weekly letters live here: https://halliewho.com/set-it-up/",
};

function link(url, text) { return `<a href="${url}" style="color:#5b3a86;">${text}</a>`; }

export function welcomeEmail(source, unsubscribe) {
  const opener = OPENERS[source];
  const openerHtml = opener.replace(/https:\S+/, (u) => link(u, u.replace("https://", "").replace(/\/$/, "")));
  const p = (t) => `<p style="margin:0 0 18px;">${t}</p>`;
  const html = `<div style="background:#fbf9ff;padding:24px 12px;"><div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px 28px;font-family:Georgia,serif;font-size:17px;line-height:1.65;color:#2b1b3a;">${p("Hi, it's Hallie.")}${p(openerHtml)}${p("Once a month I'll send you a note about what's going on with the app, the podcast, and my books, and how you can use it in your own life. No pressure to have it all figured out. I don't either.")}${p("Here are a few places to start:")}<ul style="margin:0 0 18px;padding-left:20px;"><li style="margin-bottom:8px;">${link("https://halliewho.com/find-your-pattern/", "Take a quiz")} and find your pattern</li><li style="margin-bottom:8px;">${link("https://www.youtube.com/@Myinnermindpod", "Listen to the My Inner Mind podcast")}</li><li>${link("https://myinnermind.halliewho.com", "Journal in the My Inner Mind app")}</li></ul>${p("One question before you go: what's something you've been carrying that you're ready to set down? Hit reply and tell me.")}${p("Hallie 💜")}<p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #e8e0f2;font-family:Arial,sans-serif;font-size:13px;color:#6b5b7b;">You're getting this because you signed up with Hallie Who. ${link(unsubscribe, "Unsubscribe")}</p></div></div>`;
  const text = `Hi, it's Hallie.\n\n${opener}\n\nOnce a month I'll send you a note about what's going on with the app, the podcast, and my books, and how you can use it in your own life. No pressure to have it all figured out. I don't either.\n\nA few places to start:\n\nTake a quiz: https://halliewho.com/find-your-pattern/\nListen to the podcast: https://www.youtube.com/@Myinnermindpod\nJournal in the app: https://myinnermind.halliewho.com\n\nOne question before you go: what's something you've been carrying that you're ready to set down? Hit reply and tell me.\n\nHallie\n\nUnsubscribe: ${unsubscribe}`;
  return { subject: "I'm so glad you're here 💜", html, text };
}

const UNSUBSCRIBE = "https://halliewho.us17.list-manage.com/unsubscribe?u=bbff5252f50b2b7e50b580971&id=0c7f1c8258";

async function mc(path, method = "GET", body) {
  const r = await fetch(`https://${process.env.MAILCHIMP_SERVER}.api.mailchimp.com/3.0/lists/${process.env.MAILCHIMP_AUDIENCE_ID}/members${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.MAILCHIMP_API_KEY}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* tag updates have no body */ }
  return { ok: r.ok, status: r.status, data };
}

// Slows down anyone trying to sign up lots of strangers at once
const recent = new Map();
function tooMany(ip) {
  const now = Date.now(), since = now - 10 * 60 * 1000;
  const list = (recent.get(ip) || []).filter((t) => t > since);
  list.push(now);
  recent.set(ip, list);
  if (recent.size > 5000) recent.clear();
  return list.length > 8;
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (SITES.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") {
    // Health check: says whether the keys work, never what they are or who is on the list
    const r = await mc("?count=1&fields=total_items").catch(() => ({ ok: false, status: 0 }));
    return res.status(200).json({ service: "signup", version: 2, mailchimp: r.ok ? "ok" : `error ${r.status}`, welcomeEmail: !!process.env.RESEND_API_KEY });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const body = readBody(req);
  // Older copies of the app sent every new account here without asking first. Those are ignored now.
  if (!body.source) return res.status(200).json({ skipped: true });
  const labels = labelsFor(body.source, body);
  if (!labels) return res.status(400).json({ error: "bad_source" });

  let email = String(body.email || "").toLowerCase().trim(), name = "";
  if (body.source === "app") {
    email = sessionEmail(req); // app members can only sign up themselves
    if (!email) return res.status(401).json({ error: "signed_out" });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return res.status(400).json({ error: "bad_email" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (tooMany(ip)) return res.status(429).json({ error: "slow_down" });

  try {
    if (body.source === "app") name = (await getUser(email))?.username || "";
    const id = crypto.createHash("md5").update(email).digest("hex");
    const found = await mc(`/${id}`);
    if (!found.ok && found.status !== 404) throw new Error(`mailchimp ${found.status} ${found.data?.title || ""}`);
    const was = found.ok ? found.data.status : null;

    if (was === "subscribed" || was === "pending") {
      const t = await mc(`/${id}/tags`, "POST", { tags: labels.map((n) => ({ name: n, status: "active" })) });
      if (!t.ok) throw new Error(`tags ${t.status}`);
      return res.status(200).json({ ok: true, already: true });
    }

    // Someone who unsubscribed before has to confirm by email, so a stranger can't sign them back up
    const status = was === "unsubscribed" || was === "cleaned" ? "pending" : "subscribed";
    const put = await mc(`/${id}`, "PUT", { email_address: email, status, status_if_new: status, ...(name ? { merge_fields: { FNAME: name.slice(0, 60) } } : {}) });
    if (!put.ok) throw new Error(`join ${put.status} ${put.data?.title || ""}`);
    const t = await mc(`/${id}/tags`, "POST", { tags: labels.map((n) => ({ name: n, status: "active" })) });
    if (!t.ok) console.error("signup tags", t.status);

    if (status === "subscribed") {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: "Hallie Who <hello@halliewho.com>", to: email, reply_to: "halliegracehm@gmail.com", headers: { "List-Unsubscribe": `<${UNSUBSCRIBE}>` }, ...welcomeEmail(body.source, UNSUBSCRIBE) }),
      }).catch(() => null);
      if (!r?.ok) console.error("welcome email", r?.status);
    }
    return res.status(200).json({ ok: true, confirm: status === "pending" });
  } catch (err) {
    console.error("signup error", String(err.message || err));
    return res.status(502).json({ error: "signup_failed" });
  }
}
