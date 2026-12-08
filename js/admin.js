"use strict";
// Admin dashboard. Every action goes through a SECURITY DEFINER SQL function that re-checks is_admin(),
// so a non-admin who edits this file in their browser still cannot do anything.
(async () => {
  const cfg = window.CONNECTHUB || {};
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const msg = $("adminMsg"), toast = $("toast");
  const say = (m) => { toast.textContent = m; toast.classList.add("show"); clearTimeout(say.t); say.t = setTimeout(() => toast.classList.remove("show"), 3000); };
  const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : Math.floor(s / 86400) + " d ago"; };
  const LABEL = { spam: "Spam", harassment: "Harassment", hate: "Hate speech", sexual: "Sexual content", violence: "Violence", scam: "Scam", other: "Other" };

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) { msg.textContent = "Add your Supabase keys to js/config.js first."; return; }
  const db = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const { data: { session } } = await db.auth.getSession();
  if (!session) return location.replace("login.html");
  const { data: ok } = await db.rpc("is_admin");
  if (ok !== true) { msg.textContent = "Access denied. This page is for ConnectHub admins only."; return; }
  msg.classList.add("hidden"); $("adminApp").classList.remove("hidden");

  const call = async (fn, args) => { const { data, error } = await db.rpc(fn, args); if (error) { say(error.message); return { failed: true }; } return { data }; };
  let tab = "open";

  async function loadStats() {
    const r = await call("admin_stats"); if (r.failed) return;
    const d = r.data || {};
    $("adminStats").replaceChildren(...[["users", "Users"], ["posts", "Posts"], ["comments", "Comments"], ["open_reports", "Open reports"], ["banned", "Banned"]].map(([k, l]) => {
      const t = el("div", "stat card"); t.append(el("strong", "", String(d[k] ?? 0)), el("span", "", l)); return t;
    }));
  }

  const btn = (text, cls, fn) => { const b = el("button", cls || "follow-button", text); b.type = "button"; b.onclick = async () => { b.disabled = true; await fn(); b.disabled = false; }; return b; };
  async function refresh() { await Promise.all([loadStats(), loadList()]); }

  async function loadList() {
    const box = $("adminList");
    if (tab === "bans") {
      const r = await call("admin_bans"); if (r.failed) return;
      if (!r.data.length) return box.replaceChildren(el("p", "empty-state", "Nobody is banned."));
      return box.replaceChildren(...r.data.map((b) => {
        const row = el("div", "card explore-row"), info = el("div", "suggestion-info");
        info.append(el("strong", "", "@" + b.username), el("small", "", (b.reason || "No reason given") + " · " + ago(b.created_at)));
        row.append(info, btn("Unban", "follow-button", async () => { if ((await call("admin_unban", { p_user: b.user_id })).failed) return; say("Unbanned @" + b.username); refresh(); }));
        return row;
      }));
    }
    const r = await call("admin_reports", { p_status: tab, p_limit: 100 }); if (r.failed) return;
    if (!r.data.length) return box.replaceChildren(el("p", "empty-state", tab === "open" ? "No open reports. 🎉" : "Nothing here."));
    box.replaceChildren(...r.data.map(reportCard));
  }

  function reportCard(rp) {
    const card = el("article", "card report-card");
    const head = el("div", "report-head");
    head.append(el("strong", "", "⚑ " + (LABEL[rp.reason] || rp.reason)), el("span", "muted", " · " + ago(rp.created_at) + " · " + rp.status));
    card.append(head);
    card.append(el("p", "report-who", "Reported @" + rp.reported + (rp.reported_banned ? " (banned)" : "") + " · filed by @" + rp.reporter));
    if (rp.details) card.append(el("p", "report-details", "“" + rp.details + "”"));
    const body = rp.post_content != null ? rp.post_content : rp.comment_content;
    if (body != null) { card.append(el("small", "", rp.post_content != null ? "Reported post:" : "Reported comment:")); card.append(el("blockquote", "report-quote", body)); }
    else card.append(el("small", "", "Reported the user (no post or comment attached)."));

    const acts = el("div", "report-actions-row");
    const done = (m) => async () => { say(m); refresh(); };
    const setStatus = (label, status) => btn(label, "follow-button", async () => { if ((await call("admin_set_report", { p_id: rp.id, p_status: status })).failed) return; done("Report marked " + status)(); });
    if (rp.status === "open") acts.append(setStatus("Dismiss", "dismissed"), setStatus("Mark reviewed", "reviewed"));
    if (rp.post_content != null) acts.append(btn("Delete post", "follow-button danger", async () => {
      if (!confirm("Delete this post permanently?")) return;
      if ((await call("admin_delete_post", { p_id: rp.post_id })).failed) return; done("Post deleted")();
    }));
    if (rp.comment_content != null) acts.append(btn("Delete comment", "follow-button danger", async () => {
      if (!confirm("Delete this comment permanently?")) return;
      if ((await call("admin_delete_comment", { p_id: rp.comment_id })).failed) return; done("Comment deleted")();
    }));
    if (!rp.reported_banned) acts.append(btn("Ban user", "follow-button danger", async () => {
      const reason = prompt("Reason for banning @" + rp.reported + " (optional):", LABEL[rp.reason] || "");
      if (reason === null) return;
      if ((await call("admin_ban", { p_user: rp.reported_id, p_reason: reason })).failed) return; done("Banned @" + rp.reported)();
    }));
    else acts.append(btn("Unban user", "follow-button", async () => { if ((await call("admin_unban", { p_user: rp.reported_id })).failed) return; done("Unbanned")(); }));
    card.append(acts);
    return card;
  }

  $("adminTabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]"); if (!b) return;
    tab = b.dataset.tab;
    $("adminTabs").querySelectorAll("button").forEach((x) => x.classList.toggle("selected", x === b));
    loadList();
  });
  refresh();
})();
