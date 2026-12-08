"use strict";
(async () => {
  const cfg = window.CONNECTHUB || {};
  const $ = (id) => document.getElementById(id);
  const msg = $("authMsg");
  const say = (t, ok) => { msg.textContent = t; msg.className = "auth-msg" + (ok ? " ok" : ""); };
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return say("Add your Supabase keys to js/config.js first.");
  const db = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  if ((await db.auth.getSession()).data.session) return location.replace("index.html");

  let signup = false;
  const setMode = (s) => {
    signup = s;
    $("signupFields").classList.toggle("hidden", !s);
    $("tabLogin").classList.toggle("selected", !s);
    $("tabSignup").classList.toggle("selected", s);
    $("authSubmit").textContent = s ? "> create_account" : "> authenticate";
    $("password").autocomplete = s ? "new-password" : "current-password";
    say("");
  };
  $("tabLogin").onclick = () => setMode(false);
  $("tabSignup").onclick = () => setMode(true);

  $("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("email").value.trim(), password = $("password").value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return say("Enter a valid email.");
    if (password.length < 8) return say("Password must be at least 8 characters.");
    const btn = $("authSubmit"); btn.disabled = true; say("");
    let res;
    if (signup) {
      const username = $("username").value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) { btn.disabled = false; return say("Username: 3-20 letters, numbers or _."); }
      res = await db.auth.signUp({ email, password, options: {
        emailRedirectTo: new URL("./", location.href).href,
        data: { username, full_name: $("fullName").value.trim() } } });
      if (!res.error && !res.data.session) { btn.disabled = false; return say("Check your email to confirm, then sign in.", true); }
    } else {
      res = await db.auth.signInWithPassword({ email, password });
    }
    btn.disabled = false;
    if (res.error) {
      const m = res.error.message.toLowerCase();
      return say(m.includes("invalid login") ? "Wrong email or password."
        : m.includes("already") ? "That email already has an account."
        : m.includes("rate limit") ? "Too many emails sent. Wait about an hour, or ask the admin to turn off email confirmation."
        : res.error.message);
    }
    say("> ACCESS GRANTED", true);
    setTimeout(() => (location.href = "index.html"), 700);
  });
})();
