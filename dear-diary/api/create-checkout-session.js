// Web payments with Stripe (the iPhone app uses Apple's in-app purchases instead).
//   action "checkout": start a Stripe Checkout for Community or Off the Record
//   action "portal":   open Stripe's page where a member can change or cancel their plan
// Prices are found by lookup key, so the same code works in test mode and live mode.
import { sb, sessionEmail, getUser, readBody } from "./_lib.js";

const PRICE_KEYS = { community: "mim_community_monthly", offtherecord: "mim_offtherecord_monthly" };
const DEFAULT_ORIGIN = "https://myinnermind.halliewho.com";

async function stripe(path, params, method = "POST") {
  const body = params ? new URLSearchParams(params).toString() : undefined;
  const r = await fetch(`https://api.stripe.com/v1/${path}${method === "GET" && body ? `?${body}` : ""}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "GET" ? undefined : body,
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

// Send people back to the site they came from, but only to sites we own
function originOf(req) {
  const o = String(req.headers?.origin || "");
  return /^https:\/\/(myinnermind\.halliewho\.com|myinnermind\.vercel\.app|dear-diary[a-z0-9-]*\.vercel\.app)$/.test(o) ? o : DEFAULT_ORIGIN;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: "payments_not_set_up" });
  const email = sessionEmail(req);
  if (!email) return res.status(401).json({ error: "signed_out" });
  const user = await getUser(email);
  if (!user) return res.status(401).json({ error: "signed_out" });
  const body = (await readBody(req)) || {};
  const origin = originOf(req);

  if (body.action === "portal") {
    if (!user.stripe_customer_id) return res.status(404).json({ error: "no_web_subscription" });
    const p = await stripe("billing_portal/sessions", { customer: user.stripe_customer_id, return_url: `${origin}/` });
    return p.ok ? res.status(200).json({ url: p.data.url }) : res.status(500).json({ error: "portal_failed", detail: p.data?.error?.message });
  }

  const plan = body.plan;
  if (!PRICE_KEYS[plan]) return res.status(400).json({ error: "unknown_plan" });
  const prices = await stripe("prices", { "lookup_keys[]": PRICE_KEYS[plan], active: "true" }, "GET");
  const price = prices.data?.data?.[0];
  if (!price) return res.status(500).json({ error: "price_missing", detail: prices.data?.error?.message || "No price with that lookup key in this Stripe account" });

  const params = {
    mode: "subscription",
    "line_items[0][price]": price.id,
    "line_items[0][quantity]": "1",
    client_reference_id: email,
    "metadata[email]": email,
    "metadata[plan]": plan,
    "subscription_data[metadata][email]": email,
    "subscription_data[metadata][plan]": plan,
    allow_promotion_codes: "true",
    success_url: `${origin}/?upgraded=true`,
    cancel_url: `${origin}/`,
  };
  if (user.stripe_customer_id) params.customer = user.stripe_customer_id;
  else params.customer_email = email;
  const s = await stripe("checkout/sessions", params);
  return s.ok && s.data.url ? res.status(200).json({ url: s.data.url }) : res.status(500).json({ error: "checkout_failed", detail: s.data?.error?.message });
}
