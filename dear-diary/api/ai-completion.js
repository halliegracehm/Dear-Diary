// Hallie's Insight and the daily AI writing prompt.
// The app only says what it wants ("insight" on one of the member's entries, or today's "prompt");
// the instructions to the AI are written here, so nobody can use this as a free AI service.
// Insight: Off the Record unlimited, Community 5 a month, Free none.
import { sb, sessionEmail, getUser, readBody, ADMIN_EMAIL } from "./_lib.js";
import { openRow } from "./_private.js";

const COMMUNITY_MONTHLY = 5;
const enc = encodeURIComponent;

async function ask(system, content, maxTokens) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: maxTokens, system, messages: [{ role: "user", content }] }),
  });
  if (!r.ok) { console.error("Anthropic API error", r.status, await r.text()); return null; }
  const d = await r.json();
  return d.content?.map((b) => b.text || "").join("").trim() || null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const me = sessionEmail(req);
  if (!me) return res.status(401).json({ error: "signed_out" });
  const user = await getUser(me);
  if (!user) return res.status(401).json({ error: "signed_out" });
  const body = (await readBody(req)) || {};

  if (body.kind === "prompt") {
    const day = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Chicago" });
    const text = await ask("You generate warm, introspective daily journaling prompts. 1-2 sentences max.", `Today is ${day}. Give me a single thoughtful journaling prompt. Just the prompt itself, no preamble.`, 120);
    return text ? res.status(200).json({ text }) : res.status(500).json({ error: "ai_failed" });
  }

  if (body.kind !== "insight") return res.status(400).json({ error: "unknown_kind" });

  const unlimited = me === ADMIN_EMAIL || user.plan === "offtherecord" || user.plan === "premium";
  const limited = user.plan === "community";
  if (!unlimited && !limited) return res.status(403).json({ error: "needs_plan" });

  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  let used = 0;
  if (limited) {
    const u = await sb(`ai_insight_uses?user_email=eq.${enc(me)}&created_at=gte.${enc(monthStart.toISOString())}&select=id`);
    used = Array.isArray(u.data) ? u.data.length : 0;
    if (used >= COMMUNITY_MONTHLY) return res.status(429).json({ error: "monthly_limit", limit: COMMUNITY_MONTHLY, remaining: 0 });
  }

  const e = await sb(`entries?id=eq.${enc(String(body.entryId || ""))}&user_email=eq.${enc(me)}&select=title,content,mood`);
  const entry = Array.isArray(e.data) && e.data[0] ? openRow("entries", e.data[0], me) : null;
  if (!entry) return res.status(404).json({ error: "entry_not_found" });
  let mood = entry.mood;
  try { if (typeof mood === "string" && mood.startsWith("{")) mood = JSON.parse(mood); } catch {}
  const moodLabel = (mood && typeof mood === "object" ? mood.label : mood) || "not set";

  const text = await ask(
    "You are a warm, thoughtful journaling companion. In 3-4 sentences, offer a gentle, insightful reflection on this journal entry. Be encouraging and kind. Do not ask questions. Write in second person.",
    `Journal entry titled "${String(entry.title || "").slice(0, 200)}":\n\n${String(entry.content || "").slice(0, 8000)}\n\nMood: ${moodLabel}`,
    300,
  );
  if (!text) return res.status(500).json({ error: "ai_failed" });
  if (limited) await sb("ai_insight_uses", { method: "POST", body: { user_email: me } });
  return res.status(200).json({ text, remaining: limited ? COMMUNITY_MONTHLY - used - 1 : null });
}
