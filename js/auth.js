"use strict";
(async () => {
  const cfg = window.CONNECTHUB || {};
  const $ = (id) => document.getElementById(id);
  const msg = $("authMsg");
  const say = (t, ok) => { msg.textContent = t; msg.className = "auth-msg" + (ok ? " ok" : ""); };
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return say("Add your Supabase keys to js/config.js first.");
  const db = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  // Coming back from Google with an error (cancelled, provider off, ...)? Show it.
  const back = new URLSearchParams(location.search + "&" + location.hash.replace(/^#/, ""));
  if (back.get("error") || back.get("error_description")) {
    const code = back.get("error") || "", why = back.get("error_description") || "";
    say(code === "access_denied" ? "Google sign-in was cancelled." : why.replace(/\+/g, " ") || "Google sign-in failed. Please try again.");
    history.replaceState(null, "", location.pathname);
  }
  if ((await db.auth.getSession()).data.session) return location.replace("index.html");

  let signup = false;
  const setMode = (s) => {
    signup = s;
    $("signupFields").classList.toggle("hidden", !s);
    $("tabLogin").classList.toggle("selected", !s);
    $("tabSignup").classList.toggle("selected", s);
    $("authSubmit").textContent = s ? "> create_account" : "> authenticate";
    $("password").autocomplete = s ? "new-password" : "current-password";
    $("agreeRow").classList.toggle("hidden", !s);
    $("forgotRow").classList.toggle("hidden", s);
    say("");
  };
  // Forgot password: emails a reset link that opens reset.html
  $("forgotLink").addEventListener("click", async () => {
    const email = $("email").value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return say("Type your email above first, then press Forgot password.");
    const btn = $("forgotLink"); btn.disabled = true; say("");
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: new URL("reset.html", location.href).href });
    btn.disabled = false;
    if (error) return say(/rate limit/i.test(error.message) ? "Too many emails sent. Wait a while and try again." : error.message);
    // Same message whether or not the account exists, so nobody can probe for registered emails.
    say("If that email has an account, a reset link is on its way. Check your inbox and spam folder.", true);
  });

  // Sign in / sign up with Google (same button: a new Google account gets a ConnectHub profile automatically)
  $("googleBtn").addEventListener("click", async () => {
    const btn = $("googleBtn"); btn.disabled = true; say("");
    const { error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: new URL("login.html", location.href).href } });
    if (error) {
      btn.disabled = false;
      say(/provider|not enabled|unsupported/i.test(error.message) ? "Google sign-in is not turned on yet. The admin must enable it in Supabase." : error.message);
    }
  });
  addEventListener("pageshow", (e) => { if (e.persisted) $("googleBtn").disabled = false; });   // user pressed Back from Google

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
      if (!$("agree").checked) { btn.disabled = false; return say("Please agree to the Terms and Privacy Policy to create an account."); }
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
