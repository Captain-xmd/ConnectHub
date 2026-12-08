"use strict";
// PWA: registers the service worker and powers the "Install app" buttons.
(function () {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => { /* not fatal */ }));
  }

  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  let deferred = null;
  const buttons = () => document.querySelectorAll("[data-install]");
  const toast = (m) => { const t = document.getElementById("toast"); if (!t) return alert(m); t.textContent = m; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 5000); };
  const reveal = () => buttons().forEach((b) => b.classList.remove("hidden"));

  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; if (!standalone) reveal(); });
  addEventListener("appinstalled", () => { deferred = null; buttons().forEach((b) => b.classList.add("hidden")); toast("ConnectHub installed 🎉"); });

  document.addEventListener("DOMContentLoaded", () => {
    // iPhone/iPad have no install prompt, so show the button and explain the manual steps.
    if (ios && !standalone) reveal();
    buttons().forEach((b) => b.addEventListener("click", async (e) => {
      e.preventDefault();
      if (deferred) { deferred.prompt(); await deferred.userChoice.catch(() => null); deferred = null; buttons().forEach((x) => x.classList.add("hidden")); }
      else if (ios) toast("On iPhone: tap the Share button, then \"Add to Home Screen\".");
      else toast("Use your browser menu and choose \"Install app\" or \"Add to Home screen\".");
    }));
  });
})();
