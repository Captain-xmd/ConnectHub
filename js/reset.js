"use strict";
// Password reset page: opened from the link in the reset email.
(async () => {
  const cfg = window.CONNECTHUB || {};
  const $ = (id) => document.getElementById(id);
  const intro = $("resetIntro"), form = $("resetForm"), fail = $("resetFail"), msg = $("resetMsg");
  const say = (t, ok) => { msg.textContent = t; msg.className = "auth-msg" + (ok ? " ok" : ""); };
  const showForm = () => { intro.textContent = "Choose a new password for your account."; form.classList.remove("hidden"); fail.classList.add("hidden"); $("newPass").focus(); };
  const showFail = (t) => { intro.textContent = ""; form.classList.add("hidden"); fail.textContent = t; fail.classList.remove("hidden"); };
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return showFail("Add your Supabase keys to js/config.js first.");

  // Supabase puts errors (like an expired link) in the URL hash.
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (hash.get("error")) return showFail("This reset link is invalid or has expired. Go back and request a new one.");

  const db = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  let ready = false;
  db.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY" && !ready) { ready = true; showForm(); } });
  // Give supabase-js a moment to read the link, then fall back to checking for a session.
  setTimeout(async () => {
    if (ready) return;
    const { data } = await db.auth.getSession();
    if (data.session && /type=recovery/.test(location.hash + location.search)) { ready = true; showForm(); }
    else if (!ready) showFail("This reset link is invalid or has expired. Go back and request a new one.");
  }, 1500);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("newPass").value, b = $("newPass2").value;
    if (a.length < 8) return say("Password must be at least 8 characters.");
    if (a !== b) return say("The two passwords do not match.");
    const btn = $("resetSubmit"); btn.disabled = true; say("");
    const { error } = await db.auth.updateUser({ password: a });
    btn.disabled = false;
    if (error) return say(/same|different/i.test(error.message) ? "Choose a password you have not used before." : error.message);
    say("> PASSWORD UPDATED", true);
    form.querySelectorAll("input,button").forEach((x) => (x.disabled = true));
    setTimeout(() => (location.href = "index.html"), 1200);
  });
})();
