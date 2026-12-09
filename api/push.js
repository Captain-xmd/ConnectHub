"use strict";
// Vercel serverless function: receives a call from the database (pg_net) and sends a Web Push to every
// device the user subscribed. Required environment variables (Vercel -> Settings -> Environment Variables):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_SECRET
const webpush = require("web-push");
const crypto = require("crypto");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const same = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && crypto.timingSafeEqual(x, y); };

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_SECRET } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !PUSH_SECRET) return res.status(500).json({ error: "server not configured" });
  if (!same(req.headers["x-push-secret"], PUSH_SECRET)) return res.status(401).json({ error: "unauthorized" });

  const b = req.body || {};
  if (!UUID.test(String(b.user_id || ""))) return res.status(400).json({ error: "bad user_id" });
  const payload = JSON.stringify({
    title: String(b.title || "ConnectHub").slice(0, 80),
    body: String(b.body || "").slice(0, 120),
    url: /^[\w\-./#@]{1,120}$/.test(String(b.url || "")) ? b.url : "index.html",
    tag: String(b.tag || "").slice(0, 60) || undefined,
  });

  webpush.setVapidDetails(VAPID_SUBJECT || "mailto:admin@example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const H = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + SUPABASE_SERVICE_ROLE_KEY };
  const r = await fetch(SUPABASE_URL + "/rest/v1/push_subscriptions?select=endpoint,p256dh,auth&user_id=eq." + b.user_id, { headers: H });
  if (!r.ok) return res.status(502).json({ error: "could not read subscriptions" });
  const subs = await r.json();

  let sent = 0, removed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
      sent++;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {   // device unsubscribed or app uninstalled: clean up
        await fetch(SUPABASE_URL + "/rest/v1/push_subscriptions?endpoint=eq." + encodeURIComponent(s.endpoint), { method: "DELETE", headers: H }).catch(() => null);
        removed++;
      }
    }
  }));
  res.status(200).json({ sent, removed });
};
