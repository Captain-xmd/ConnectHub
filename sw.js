"use strict";
// ConnectHub service worker.
// - App shell (HTML/CSS/JS/icons) is cached so the app opens instantly and works offline.
// - Supabase calls and other cross-origin requests are NEVER cached (live data, auth, private files).
// Bump VERSION whenever you want every user to pick up new files immediately.
const VERSION = "v10";
const CACHE = "connecthub-" + VERSION;
const SHELL = [
  "./", "index.html", "login.html", "reset.html", "terms.html", "privacy.html", "offline.html",
  "css/style.css", "css/upgrade.css", "css/hacker.css", "css/features.css",
  "js/config.js", "js/app.js", "js/auth.js", "js/fx.js", "js/reset.js", "js/highlight.js", "js/pwa.js",
  "favicon.svg", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // Cache each file separately so one missing file cannot break installation.
      .then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("connecthub-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // Supabase, CDN, TikTok: straight to network

  // Pages: network first (fresh), fall back to cache, then the offline page.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
        .catch(() => caches.match(req).then((r) => r || caches.match(url.pathname.replace(/\/$/, "") + ".html")).then((r) => r || caches.match("offline.html")))
    );
    return;
  }

  // config.js holds your Supabase keys: always try the network first so edits show up.
  if (url.pathname.endsWith("/js/config.js")) {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; }).catch(() => caches.match(req)));
    return;
  }

  // Everything else (CSS, JS, icons): serve from cache instantly, refresh in the background.
  e.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; }).catch(() => cached);
      return cached || fresh;
    })
  );
});

// ---------- push notifications ----------
// The server (api/push.js) sends {title, body, url, tag}. We always show it: iPhones require every push
// to produce a visible notification, and the tag replaces older ones from the same sender.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "ConnectHub", {
    body: d.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || "index.html" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || "index.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    if (open) return (open.navigate ? open.navigate(target).then((c) => (c || open).focus()).catch(() => open.focus()) : open.focus());
    return self.clients.openWindow(target);
  }));
});
