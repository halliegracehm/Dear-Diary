// Scrambles private writing before it reaches the database, and unscrambles it for its owner.
// The key is PRIVATE_WRITING_KEY in Vercel. If that key is ever lost or changed, scrambled writing
// can't be read again by anyone, so keep a second copy somewhere safe.
import crypto from "crypto";

export const PRIVATE_FIELDS = {
  entries: ["title", "content"],
  letters: ["title", "content"],
  grove_entries: ["note"],
  trackers: ["name"],
  tracker_logs: ["note"],
  therapy_items: ["text"],
};

const SEALED = /^enc1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/;

function key() {
  const raw = (process.env.PRIVATE_WRITING_KEY || "").trim();
  return raw.length >= 20 ? Buffer.from(crypto.hkdfSync("sha256", raw, "my-inner-mind", "private-writing-v1", 32)) : null;
}

export const privacyOn = () => !!key();
export const isSealed = (v) => typeof v === "string" && SEALED.test(v);

function seal(text, k, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv).setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return ["enc1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

function open(value, k, aad) {
  if (!k) throw new Error("PRIVATE_WRITING_KEY is missing, so private writing can't be opened");
  const [, iv, tag, ct] = value.split(".");
  const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url")).setAAD(Buffer.from(aad));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

// Tied to the person, table and field, so scrambled text can't be moved into someone else's account
const label = (table, field, owner) => `${owner}|${table}|${field}`;

export function sealRow(table, row, owner) {
  const k = key(), fields = PRIVATE_FIELDS[table];
  if (!k || !fields || !row) return row;
  // The member asked for Hallie to read this one (Story of the Month)
  if (table === "entries" && row.submit_to_feature === true) return row;
  const out = { ...row };
  for (const f of fields) if (typeof out[f] === "string" && out[f]) out[f] = seal(out[f], k, label(table, f, owner));
  return out;
}

export function openRow(table, row, owner) {
  const fields = PRIVATE_FIELDS[table];
  if (!fields || !row || typeof row !== "object") return row;
  const out = { ...row };
  for (const f of fields) if (isSealed(out[f])) out[f] = open(out[f], key(), label(table, f, owner));
  return out;
}

export const openRows = (table, data, owner) => (Array.isArray(data) ? data.map((r) => openRow(table, r, owner)) : data);
