// Stripe tells us here when someone subscribes on the web, changes plan, or cancels.
// Every message is checked against STRIPE_WEBHOOK_SECRET, so nobody else can change a member's plan.
import crypto from "crypto";
import { sb } from "./_lib.js";

export const config = { api: { bodyParser: false } };

const PLAN_FROM_KEY = { mim_community_monthly: "community", mim_offtherecord_monthly: "offtherecord" };

function rawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export function verify(payload, header, secret, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(",").map((p) => p.split("=")).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const sigs = String(header).split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

const ACTIVE = new Set(["active", "trialing", "past_due"]);

async function setPlan(filter, patch) {
  return sb(`users?${filter}`, { method: "PATCH", body: patch });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const buf = await rawBody(req);
  if (!verify(buf.toString("utf8"), req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET)) {
    return res.status(400).json({ error: "bad_signature" });
  }
  const event = JSON.parse(buf.toString("utf8"));
  const o = event.data?.object || {};

  if (event.type === "checkout.session.completed" && o.mode === "subscription") {
    const email = String(o.metadata?.email || o.client_reference_id || "").toLowerCase();
    const plan = o.metadata?.plan;
    if (email && (plan === "community" || plan === "offtherecord")) {
      await setPlan(`email=eq.${encodeURIComponent(email)}`, { plan, stripe_customer_id: o.customer, stripe_subscription_id: o.subscription });
    }
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const key = o.items?.data?.[0]?.price?.lookup_key;
    const plan = event.type === "customer.subscription.deleted" || !ACTIVE.has(o.status) ? "free" : PLAN_FROM_KEY[key] || o.metadata?.plan;
    if (plan && o.customer) {
      // Only change the member whose web subscription this is
      await setPlan(`stripe_customer_id=eq.${encodeURIComponent(o.customer)}&stripe_subscription_id=eq.${encodeURIComponent(o.id)}`, { plan });
    }
  }

  return res.status(200).json({ received: true });
}
