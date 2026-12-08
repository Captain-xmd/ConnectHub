"use strict";
(async function main() {
  const cfg = window.CONNECTHUB || {};
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const toast = $("toast");
  const showToast = (m) => { toast.textContent = m; toast.classList.add("show"); clearTimeout(showToast.t); showToast.t = setTimeout(() => toast.classList.remove("show"), 2500); };
  const COLORS = ["", "purple", "orange", "green"];
  const nameOf = (p) => (p && (p.full_name || p.username)) || "Unknown";
  const avatar = (p, extra) => { const a = el("div", "avatar " + COLORS[(nameOf(p).charCodeAt(0) || 0) % 4] + (extra || ""), nameOf(p)[0].toUpperCase()); return a; };
  const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : Math.floor(s / 86400) + " d ago"; };

  const TIKTOK = /https?:\/\/(?:www\.)?tiktok\.com\/@[\w.\-]+\/video\/(\d{8,25})/i;
  const tiktokId = (t) => (t.match(TIKTOK) || [])[1];

  // Turns ```lang ... ``` into code blocks (textContent only, so code can never run as HTML)
  function renderBody(content) {
    const wrap = el("div", "post-body");
    content.split(/```/).forEach((part, i) => {
      if (i % 2 === 0) { if (part.trim()) wrap.append(el("p", "post-content", part.trim())); return; }
      const m = part.match(/^([\w+#-]*)\n?([\s\S]*)$/), box = el("div", "code-block");
      const bar = el("div", "code-bar"), copy = el("button", "", "copy"); copy.dataset.act = "copycode";
      bar.append(el("span", "", (m && m[1]) || "code"), copy);
      const pre = el("pre"), code = el("code", "", ((m && m[2]) || part).replace(/\n$/, ""));
      pre.append(code); box.append(bar, pre); wrap.append(box);
    });
    return wrap;
  }

  const posts = $("postsContainer");
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) { posts.replaceChildren(el("p", "empty-state", "Add your Supabase keys to js/config.js to start.")); return; }
  const db = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const { data: { session } } = await db.auth.getSession();
  if (!session) return location.replace("login.html");
  const uid = session.user.id;

  const { data: me } = await db.from("profiles").select("*").eq("id", uid).maybeSingle();
  const profile = me || { username: session.user.email.split("@")[0], full_name: "" };
  document.querySelectorAll('[data-me="avatar"]').forEach((a) => (a.textContent = nameOf(profile)[0].toUpperCase()));
  document.querySelectorAll('[data-me="name"]').forEach((n) => (n.textContent = nameOf(profile)));
  document.querySelectorAll('[data-me="handle"]').forEach((n) => (n.textContent = "@" + profile.username));
  $("logoutLink").addEventListener("click", async (e) => { e.preventDefault(); await db.auth.signOut(); location.href = "login.html"; });

  let filter = "For you", following = new Set(), open = new Set();

  // composer
  $("postInput").addEventListener("input", (e) => ($("characterCount").textContent = e.target.value.length + " / 2000"));
  $("publishButton").addEventListener("click", async () => {
    const content = $("postInput").value.trim();
    if (!content) return showToast("Please write something first.");
    const { error } = await db.from("posts").insert({ user_id: uid, content });
    if (error) return showToast("Could not post: " + error.message);
    $("postInput").value = ""; $("characterCount").textContent = "0 / 2000";
    showToast("Posted!"); loadPosts();
  });

  async function loadFollowing() {
    const { data } = await db.from("follows").select("following_id").eq("follower_id", uid);
    following = new Set((data || []).map((r) => r.following_id));
  }

  function renderPost(p) {
    const mine = p.user_id === uid, liked = p.likes.some((l) => l.user_id === uid);
    const art = el("article", "card post");
    art.dataset.id = p.id;
    const head = el("div", "post-header"), who = el("div", "post-author");
    who.append(el("strong", "", nameOf(p.profiles)), el("span", "", "@" + (p.profiles?.username || "?") + " · " + ago(p.created_at)));
    head.append(avatar(p.profiles), who);
    if (mine) { const d = el("button", "more-button", "Delete"); d.dataset.act = "delete"; head.append(d); }
    const stats = el("div", "post-stats");
    stats.append(el("span", "", "♡ " + p.likes.length + " likes"), el("span", "", p.comments.length + " comments"));
    const acts = el("div", "post-actions");
    const like = el("button", "action-button like-button" + (liked ? " liked" : ""), liked ? "♥ Liked" : "♡ Like"); like.dataset.act = "like";
    const cm = el("button", "action-button comment-button", "◯ Comment"); cm.dataset.act = "comment";
    const sh = el("button", "action-button share-button", "↗ Share"); sh.dataset.act = "share";
    acts.append(like, cm, sh);
    art.append(head, renderBody(p.content));
    const vid = tiktokId(p.content);
    if (vid) {
      const box = el("div", "video-embed"), f = el("iframe");
      f.src = "https://www.tiktok.com/embed/v2/" + vid; // id is digits only (validated by regex)
      f.loading = "lazy"; f.allowFullscreen = true; f.allow = "encrypted-media; fullscreen";
      f.title = "TikTok video"; f.referrerPolicy = "strict-origin-when-cross-origin";
      box.append(f); art.append(box);
    }
    art.append(stats, acts);
    const area = el("div", "comment-area" + (open.has(p.id) ? "" : " hidden"));
    const inp = el("input"); inp.maxLength = 500; inp.placeholder = "Write a comment...";
    const send = el("button", "comment-submit", "Send"); send.dataset.act = "send";
    area.append(inp, send); art.append(area);
    p.comments.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).forEach((c) => {
      const row = el("div", "post-content comment-row");
      row.append(el("strong", "", nameOf(c.profiles) + ": "), el("span", "", c.content));
      art.append(row);
    });
    return art;
  }

  async function loadPosts() {
    const { data, error } = await db.from("posts")
      .select("id,content,created_at,user_id,profiles!posts_user_id_fkey(username,full_name),likes(user_id),comments(id,content,created_at,profiles!comments_user_id_fkey(username,full_name))")
      .order("created_at", { ascending: false }).limit(50);
    if (error) return showToast("Could not load posts: " + error.message);
    let list = data;
    if (filter === "Following") list = list.filter((p) => following.has(p.user_id) || p.user_id === uid);
    if (filter === "Videos") list = list.filter((p) => tiktokId(p.content));
    if (filter === "Popular") list = [...list].sort((a, b) => b.likes.length - a.likes.length);
    posts.replaceChildren(...list.map(renderPost));
    applySearch();
  }

  function applySearch() {
    const q = $("searchInput").value.trim().toLowerCase();
    let n = 0;
    posts.querySelectorAll(".post").forEach((p) => { const ok = p.textContent.toLowerCase().includes(q); p.classList.toggle("hidden", !ok); if (ok) n++; });
    $("emptyState").classList.toggle("hidden", n !== 0);
  }
  $("searchInput").addEventListener("input", applySearch);

  posts.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const art = b.closest(".post"), id = Number(art.dataset.id), act = b.dataset.act;
    if (act === "copycode") {
      try { await navigator.clipboard.writeText(b.closest(".code-block").querySelector("code").textContent); b.textContent = "copied!"; setTimeout(() => (b.textContent = "copy"), 1500); } catch { showToast("Could not copy."); }
      return;
    }
    if (act === "like") {
      const liked = b.classList.contains("liked");
      const { error } = liked ? await db.from("likes").delete().match({ post_id: id, user_id: uid }) : await db.from("likes").insert({ post_id: id, user_id: uid });
      if (error) return showToast(error.message); loadPosts();
    } else if (act === "comment") {
      const a = art.querySelector(".comment-area"); a.classList.toggle("hidden");
      a.classList.contains("hidden") ? open.delete(id) : (open.add(id), a.querySelector("input").focus());
    } else if (act === "send") {
      const inp = art.querySelector(".comment-area input"), content = inp.value.trim();
      if (!content) return showToast("Write a comment first.");
      const { error } = await db.from("comments").insert({ post_id: id, user_id: uid, content });
      if (error) return showToast(error.message); open.add(id); loadPosts();
    } else if (act === "delete") {
      if (!confirm("Delete this post?")) return;
      const { error } = await db.from("posts").delete().eq("id", id);
      if (error) return showToast(error.message); showToast("Post deleted."); loadPosts();
    } else if (act === "share") {
      const text = art.querySelector(".post-content").textContent;
      try { navigator.share ? await navigator.share({ title: "ConnectHub", text }) : (await navigator.clipboard.writeText(text), showToast("Post copied!")); } catch { /* cancelled */ }
    }
  });

  document.querySelectorAll(".filter-button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".filter-button").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected"); filter = b.textContent.trim(); loadPosts();
  }));

  async function loadSuggestions() {
    const { data } = await db.from("profiles").select("id,username,full_name").neq("id", uid).limit(30);
    const box = $("suggestions");
    const people = (data || []).filter((p) => !following.has(p.id)).slice(0, 5);
    box.replaceChildren(...(people.length ? people : [null]).map((p) => {
      if (!p) return el("small", "", "You're following everyone. 🎉");
      const row = el("div", "suggestion"), info = el("div", "suggestion-info");
      info.append(el("strong", "", nameOf(p)), el("small", "", "@" + p.username));
      const btn = el("button", "follow-button", "Follow");
      btn.onclick = async () => {
        const on = !btn.classList.contains("following");
        const { error } = on ? await db.from("follows").insert({ follower_id: uid, following_id: p.id }) : await db.from("follows").delete().match({ follower_id: uid, following_id: p.id });
        if (error) return showToast(error.message);
        btn.classList.toggle("following", on); btn.textContent = on ? "Following" : "Follow";
        on ? following.add(p.id) : following.delete(p.id);
      };
      row.append(avatar(p), info, btn); return row;
    }));
  }

  await loadFollowing();
  loadSuggestions(); loadPosts();
})();
