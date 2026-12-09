"use strict";
(async function main() {
  const cfg = window.CONNECTHUB || {};
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const toast = $("toast");
  const showToast = (m) => { toast.textContent = m; toast.classList.add("show"); clearTimeout(showToast.t); showToast.t = setTimeout(() => toast.classList.remove("show"), 2500); };
  const COLORS = ["", "purple", "orange", "green"];
  const nameOf = (p) => (p && (p.full_name || p.username)) || "Unknown";
  const AV_PREFIX = cfg.SUPABASE_URL + "/storage/v1/object/public/avatars/";
  function setAv(node, p) {
    const u = p && p.avatar_url;
    if (u && u.startsWith(AV_PREFIX) && !/["'()\\\s]/.test(u)) { node.style.backgroundImage = 'url("' + u + '")'; node.style.backgroundSize = "cover"; node.style.backgroundPosition = "center"; node.textContent = ""; }
    else { node.style.backgroundImage = ""; node.textContent = nameOf(p)[0].toUpperCase(); }
  }
  const avatar = (p, extra) => { const a = el("div", "avatar " + COLORS[(nameOf(p).charCodeAt(0) || 0) % 4] + (extra || "")); setAv(a, p); return a; };
  const friendly = (e) => (/row-level security/i.test((e && e.message) || "") ? "Your account is restricted, or this person has blocked you." : (e && e.message) || "Something went wrong.");
  const nameLink = (p) => { const b = el("button", "name-link", nameOf(p)); b.type = "button"; b.onclick = () => openProfile(p); return b; };
  function statsRow(p, np, fr, fg) {
    const stats = el("div", "profile-stats");
    [[np, "posts", null], [fr, "followers", "followers"], [fg, "following", "following"]].forEach(([n, l, kind]) => {
      const d = el(kind ? "button" : "div", kind ? "stat-btn" : "");
      if (kind) { d.type = "button"; d.onclick = () => openFollowList(p, kind); d.setAttribute("aria-label", "Show " + l); }
      d.append(el("strong", "", String(n)), el("span", "", l)); stats.append(d);
    });
    return stats;
  }
  const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : Math.floor(s / 86400) + " d ago"; };

  const TIKTOK = /https?:\/\/(?:www\.)?tiktok\.com\/@[\w.\-]+\/video\/(\d{8,25})/i;
  const tiktokId = (t) => (t.match(TIKTOK) || [])[1];

  // Turns ```lang ... ``` into code blocks (textContent only, so code can never run as HTML)
  // Hashtags (same rule as the trending_hashtags SQL function). Built with textContent only.
  const TOKEN = /(^|[^A-Za-z0-9_&])(?:#([0-9_]*[A-Za-z][A-Za-z0-9_]{0,29})|@([A-Za-z0-9_]{3,20}))/g;
  function richText(node, text) {
    let last = 0, m; TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(text))) {
      const start = m.index + m[1].length, tag = m[2], who = m[3];
      if (start > last) node.append(document.createTextNode(text.slice(last, start)));
      const a = el("button", tag ? "hashtag" : "mention", (tag ? "#" : "@") + (tag || who)); a.type = "button";
      if (tag) { a.dataset.act = "tag"; a.dataset.tag = tag.toLowerCase(); } else { a.dataset.act = "mention"; a.dataset.user = who.toLowerCase(); }
      node.append(a); last = start + 1 + (tag || who).length;
    }
    if (last < text.length) node.append(document.createTextNode(text.slice(last)));
  }

  function renderBody(content) {
    const wrap = el("div", "post-body");
    content.split(/```/).forEach((part, i) => {
      if (i % 2 === 0) { if (part.trim()) { const p = el("p", "post-content"); richText(p, part.trim()); wrap.append(p); } return; }
      const m = part.match(/^([\w+#-]*)\n?([\s\S]*)$/), box = el("div", "code-block");
      const bar = el("div", "code-bar"), copy = el("button", "", "copy"); copy.dataset.act = "copycode";
      bar.append(el("span", "", (m && m[1]) || "code"), copy);
      const pre = el("pre"), codeText = ((m && m[2]) || part).replace(/\n$/, ""), code = el("code", "", codeText);
      try { if (window.CHHighlight) code.replaceChildren(window.CHHighlight(codeText, m && m[1])); } catch { code.textContent = codeText; }
      pre.append(code); box.append(bar, pre); wrap.append(box);
    });
    return wrap;
  }

  const POST_SEL = "*,profiles!posts_user_id_fkey(username,full_name,avatar_url),likes(user_id),comments(*,profiles!comments_user_id_fkey(username,full_name))";
  const posts = $("postsContainer");
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) { posts.replaceChildren(el("p", "empty-state", "Add your Supabase keys to js/config.js to start.")); return; }
  const db = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const { data: { session } } = await db.auth.getSession();
  if (!session) return location.replace("login.html");
  const uid = session.user.id;

  // ---------- single-tab session ----------
  // Only one tab/window (including the installed app) may run ConnectHub at a time. The newest one wins;
  // older ones show a "use here" screen. Tabs talk through localStorage "storage" events.
  const TAB_KEY = "ch_active_tab", tabId = crypto.randomUUID();
  let tabActive = true, myTs = 0;
  const claimTab = () => { myTs = Date.now(); try { localStorage.setItem(TAB_KEY, tabId + "|" + myTs); } catch { /* storage blocked: no limit */ } };
  const otherIsNewer = (v) => {
    if (!v) return false;
    const [id, ts] = v.split("|");
    return id !== tabId && (Number(ts) > myTs || (Number(ts) === myTs && id > tabId));   // ties broken by id so two tabs never both give up
  };
  function giveUpTab() {
    if (!tabActive) return; tabActive = false;
    try { db.removeAllChannels(); } catch { /* ignore */ }
    document.querySelectorAll("video,audio").forEach((m) => m.pause());
    $("otherTab").classList.remove("hidden");
  }
  addEventListener("storage", (e) => { if (e.key === TAB_KEY && otherIsNewer(e.newValue)) giveUpTab(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden || !tabActive) return; try { if (otherIsNewer(localStorage.getItem(TAB_KEY))) giveUpTab(); } catch { /* ignore */ } });
  $("otherTabUse").onclick = () => { claimTab(); location.reload(); };
  claimTab();

  const { data: me } = await db.from("profiles").select("*").eq("id", uid).maybeSingle();
  const profile = me || { username: session.user.email.split("@")[0], full_name: "" };
  document.querySelectorAll('[data-me="avatar"]').forEach((a) => (a.textContent = nameOf(profile)[0].toUpperCase()));
  document.querySelectorAll('[data-me="name"]').forEach((n) => (n.textContent = nameOf(profile)));
  document.querySelectorAll('[data-me="handle"]').forEach((n) => (n.textContent = "@" + profile.username));
  $("logoutLink").addEventListener("click", async (e) => {
    e.preventDefault();
    // Revoke on the server if we can, but ALWAYS wipe the local session: if the network call fails,
    // supabase-js keeps the session and login.html would sign you straight back in.
    try { const reg = await navigator.serviceWorker?.getRegistration(), sub = reg && await reg.pushManager.getSubscription(); if (sub) await db.rpc("remove_push_subscription", { p_endpoint: sub.endpoint }); } catch { /* push not set up */ }
    try { await db.auth.signOut(); } catch { /* offline or already expired */ }
    try { await db.auth.signOut({ scope: "local" }); } catch { /* ignore */ }
    try { Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* storage blocked */ }
    location.replace("login.html");
  });

  let filter = "For you", following = new Set(), open = new Set(), blocked = new Set();
  const baseTitle = document.title;

  // ---------- media upload ----------
  const MAX_MB = { image: 5, video: 50, audio: 10 };
  const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav" };
  async function upload(bucket, file, type) {
    const ext = EXT[type], kind = type.split("/")[0];
    if (!ext || !MAX_MB[kind]) throw new Error("This file type is not allowed (use JPG, PNG, WebP, GIF, MP4 or WebM).");
    if (file.size > MAX_MB[kind] * 1048576) throw new Error("File too big (max " + MAX_MB[kind] + " MB for " + kind + "s).");
    const path = uid + "/" + crypto.randomUUID() + "." + ext;
    const { error } = await db.storage.from(bucket).upload(path, file, { contentType: type });
    if (error) throw error;
    return { path, kind };
  }
  let postFile = null;
  $("postFile").addEventListener("change", (e) => { postFile = e.target.files[0] || null; $("postFileName").textContent = postFile ? "📎 " + postFile.name.slice(0, 24) : ""; });

  // composer
  $("postInput").addEventListener("input", (e) => ($("characterCount").textContent = e.target.value.length + " / 2000"));
  $("publishButton").addEventListener("click", async () => {
    const content = $("postInput").value.trim();
    if (!content && !postFile) return showToast("Write something or attach a photo/video.");
    const btn = $("publishButton"); btn.disabled = true; btn.textContent = "Posting...";
    try {
      const row = { user_id: uid, content: content || (postFile.type.startsWith("video") ? "🎬" : "📷") };
      if (postFile) { const u = await upload("posts", postFile, postFile.type); row.media_url = db.storage.from("posts").getPublicUrl(u.path).data.publicUrl; row.media_type = u.kind; }
      const { error } = await db.from("posts").insert(row);
      if (error) throw error;
      $("postInput").value = ""; $("characterCount").textContent = "0 / 2000";
      postFile = null; $("postFile").value = ""; $("postFileName").textContent = "";
      showToast("Posted!"); loadPosts(); loadTrends();
    } catch (e) { showToast("Could not post: " + friendly(e)); }
    finally { btn.disabled = false; btn.textContent = "+ Publish Post"; }
  });

  async function loadFollowing() {
    const { data } = await db.from("follows").select("following_id").eq("follower_id", uid);
    following = new Set((data || []).map((r) => r.following_id));
  }

  function renderPost(p) {
    const mine = p.user_id === uid, liked = p.likes.some((l) => l.user_id === uid);
    const art = el("article", "card post");
    art.dataset.id = p.id; art.dataset.uid = p.user_id; art.dataset.uname = p.profiles?.username || "";
    const head = el("div", "post-header"), who = el("div", "post-author");
    const an = el("button", "name-link", nameOf(p.profiles)); an.type = "button"; an.dataset.act = "user"; an.dataset.uid = p.user_id;
    who.append(an, el("span", "", "@" + (p.profiles?.username || "?") + " · " + ago(p.created_at) + (p.edited_at ? " · edited" : "")));
    art.dataset.raw = p.content || "";
    head.append(avatar(p.profiles), who);
    if (mine) {
      const ed = el("button", "more-button small", "✎ Edit"); ed.dataset.act = "edit"; ed.type = "button";
      const d = el("button", "more-button", "Delete"); d.dataset.act = "delete"; head.append(ed, d);
    }
    else {
      const r = el("button", "more-button small", "⚑ Report"); r.dataset.act = "report"; r.type = "button";
      const bl = el("button", "more-button small", "⛔ Block"); bl.dataset.act = "block"; bl.type = "button";
      head.append(r, bl);
    }
    const stats = el("div", "post-stats");
    stats.append(el("span", "", "♡ " + p.likes.length + " likes"), el("span", "", p.comments.length + " comments"));
    const acts = el("div", "post-actions");
    const like = el("button", "action-button like-button" + (liked ? " liked" : ""), liked ? "♥ Liked" : "♡ Like"); like.dataset.act = "like";
    const cm = el("button", "action-button comment-button", "◯ Comment"); cm.dataset.act = "comment";
    const sh = el("button", "action-button share-button", "↗ Share"); sh.dataset.act = "share";
    acts.append(like, cm, sh);
    art.append(head, renderBody(p.content));
    if (p.media_url && p.media_url.startsWith(cfg.SUPABASE_URL + "/storage/v1/object/public/posts/")) {
      const m = el("div", "post-media");
      if (p.media_type === "video") { const v = el("video"); v.src = p.media_url; v.controls = true; v.preload = "metadata"; v.playsInline = true; m.append(v); }
      else { const i = el("img"); i.src = p.media_url; i.loading = "lazy"; i.alt = "Photo"; m.append(i); }
      art.append(m);
    }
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
      const cn = el("button", "name-link", nameOf(c.profiles)); cn.type = "button"; cn.dataset.act = "user"; cn.dataset.uid = c.user_id || "";
      const cs = el("span"); richText(cs, c.content);
      row.append(cn, document.createTextNode(": "), cs);
      row.dataset.raw = c.content;
      if (c.edited_at) row.append(el("small", "muted", " (edited)"));
      if (c.user_id === uid) { const ec = el("button", "mini-link", "edit"); ec.type = "button"; ec.dataset.act = "editc"; ec.dataset.cid = c.id; row.append(ec); }
      if (c.user_id && c.user_id !== uid) { const r = el("button", "mini-link", "report"); r.type = "button"; r.dataset.act = "reportc"; r.dataset.cid = c.id; r.dataset.uid = c.user_id; row.append(r); }
      art.append(row);
    });
    return art;
  }

  async function loadPosts() {
    const { data, error } = await db.from("posts")
      .select(POST_SEL)
      .order("created_at", { ascending: false }).limit(50);
    if (error) return showToast("Could not load posts: " + error.message);
    let list = data.filter((p) => !blocked.has(p.user_id)).map((p) => ({ ...p, comments: p.comments.filter((c) => !blocked.has(c.user_id)) }));
    if (filter === "Following") list = list.filter((p) => following.has(p.user_id) || p.user_id === uid);
    if (filter === "Videos") list = list.filter((p) => tiktokId(p.content));
    if (filter === "Popular") list = [...list].sort((a, b) => b.likes.length - a.likes.length);
    posts.replaceChildren(...list.map(renderPost));
    if (viewUser && !$("view-user").classList.contains("hidden")) loadUserPosts();
    if (curView === "post") loadPostDetail();
    applySearch();
  }

  function applySearch() {
    const q = $("searchInput").value.trim().toLowerCase();
    const tagRe = q.length > 1 && q[0] === "#" ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![a-z0-9_])") : null;
    let n = 0;
    posts.querySelectorAll(".post").forEach((p) => { const t = p.textContent.toLowerCase(), ok = tagRe ? tagRe.test(t) : t.includes(q); p.classList.toggle("hidden", !ok); if (ok) n++; });
    $("emptyState").classList.toggle("hidden", n !== 0);
  }
  $("searchInput").addEventListener("input", applySearch);

  async function onPostClick(e) {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const art = b.closest(".post"), id = Number(art.dataset.id), act = b.dataset.act;
    if (act === "copycode") {
      try { await navigator.clipboard.writeText(b.closest(".code-block").querySelector("code").textContent); b.textContent = "copied!"; setTimeout(() => (b.textContent = "copy"), 1500); } catch { showToast("Could not copy."); }
      return;
    }
    if (act === "tag") { searchByTag(b.dataset.tag); return; }
    if (act === "edit") { startEditPost(art, id); return; }
    if (act === "editc") { startEditComment(b.closest(".comment-row") || b.parentElement, Number(b.dataset.cid)); return; }
    if (act === "mention") { openProfileByName(b.dataset.user); return; }
    if (act === "user") { if (b.dataset.uid) openProfile(b.dataset.uid); return; }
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
      if (error) return showToast(error.message); showToast("Post deleted."); if (curView === "post") goBack(); loadPosts(); loadTrends();
    } else if (act === "report") { openReport({ user: art.dataset.uid, post: id });
    } else if (act === "reportc") { openReport({ user: b.dataset.uid, comment: Number(b.dataset.cid) });
    } else if (act === "block") { blockUser(art.dataset.uid, art.dataset.uname);
    } else if (act === "share") {
      const text = art.querySelector(".post-content").textContent;
      try { navigator.share ? await navigator.share({ title: "ConnectHub", text }) : (await navigator.clipboard.writeText(text), showToast("Post copied!")); } catch { /* cancelled */ }
    }
  }
  posts.addEventListener("click", onPostClick);
  $("userPosts").addEventListener("click", onPostClick);
  $("postDetail").addEventListener("click", onPostClick);

  // ---------- tap a post to open it ----------
  const INTERACTIVE = "a,button,input,textarea,select,video,audio,iframe,label,.code-block,.comment-area,.post-edit,.comment-edit";
  function onPostOpen(e) {
    const art = e.target.closest(".post");
    if (!art || e.target.closest(INTERACTIVE)) return;
    if (window.getSelection && String(window.getSelection()).length) return;   // user is selecting text
    openPost(Number(art.dataset.id));
  }
  posts.addEventListener("click", onPostOpen);
  $("userPosts").addEventListener("click", onPostOpen);

  let backTo = "home", openPostId = null;
  async function openPost(id) {
    if (!id) return;
    if (curView !== "post") backTo = curView;
    openPostId = id; open.add(id);
    show("post");
    history.replaceState(null, "", "#post-" + id);
    window.scrollTo({ top: 0 });
    $("postDetail").replaceChildren(el("small", "muted", "Loading..."));
    await loadPostDetail();
  }
  async function loadPostDetail() {
    const id = openPostId; if (!id) return;
    const { data, error } = await db.from("posts").select(POST_SEL).eq("id", id).maybeSingle();
    if (id !== openPostId) return;
    if (error) return showToast("Could not load post: " + error.message);
    if (!data || blocked.has(data.user_id)) { $("postDetail").replaceChildren(el("p", "empty-state", "This post is no longer available.")); return; }
    data.comments = data.comments.filter((c) => !blocked.has(c.user_id));
    $("postDetail").replaceChildren(renderPost(data));
  }
  function goBack() {
    openPostId = null;
    const to = backTo === "user" && !viewUser ? "home" : backTo;
    show(to);
    if (to === "user" && viewUser) history.replaceState(null, "", "#@" + viewUser.username);
    window.scrollTo({ top: 0 });
  }
  $("postBack").onclick = goBack;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && curView === "post" && !e.target.closest("input,textarea")) goBack(); });

  document.querySelectorAll(".filter-button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".filter-button").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected"); filter = b.textContent.trim(); loadPosts();
  }));

  async function loadSuggestions() {
    const { data } = await db.from("profiles").select("id,username,full_name,avatar_url").neq("id", uid).limit(30);
    const box = $("suggestions");
    const people = (data || []).filter((p) => !following.has(p.id) && !blocked.has(p.id)).slice(0, 5);
    box.replaceChildren(...(people.length ? people : [null]).map((p) => {
      if (!p) return el("small", "", "You're following everyone. 🎉");
      const row = el("div", "suggestion"), info = el("div", "suggestion-info");
      info.append(nameLink(p), el("small", "", "@" + p.username));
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

  // ---------- views, profile, settings ----------
  const paintMe = () => {
    document.querySelectorAll('[data-me="avatar"]').forEach((x) => setAv(x, profile));
    document.querySelectorAll('[data-me="name"]').forEach((x) => (x.textContent = nameOf(profile)));
    setAv($("setAvatar"), profile);
  };
  paintMe();
  const VIEWS = ["home", "explore", "notifications", "messages", "profile", "user", "post", "settings"];
  let curView = "home";
  function show(v) {
    if (v !== "user" && v !== "post" && location.hash) history.replaceState(null, "", location.pathname + location.search);
    curView = v;
    VIEWS.forEach((x) => $("view-" + x).classList.toggle("hidden", x !== v));
    document.querySelectorAll(".nav-link[data-view]").forEach((a) => a.classList.toggle("active", a.dataset.view === v));
    if (v === "messages") loadMessages();
    if (v === "explore") loadExplore();
    if (v === "notifications") loadNotifications();
    if (v === "profile") loadProfileView();
    if (v === "settings") { $("setName").value = profile.full_name || ""; $("setBio").value = profile.bio || ""; renderBlockedList(); refreshPushUI(); }
  }
  document.querySelectorAll(".nav-link[data-view]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); show(a.dataset.view); }));
  document.querySelectorAll(".nav-link[data-soon]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); showToast("Coming soon."); }));

  async function loadProfileView() {
    const count = async (t, col) => (await db.from(t).select("*", { count: "exact", head: true }).eq(col, uid)).count || 0;
    const [np, fr, fg] = await Promise.all([count("posts", "user_id"), count("follows", "following_id"), count("follows", "follower_id")]);
    const p = (await db.from("profiles").select("*").eq("id", uid).maybeSingle()).data || profile;
    const stats = statsRow(p, np, fr, fg);
    $("profileBox").replaceChildren(avatar(p, " large"), el("h2", "", nameOf(p)), el("p", "muted", "@" + p.username),
      el("p", "bio", p.bio || "No bio yet. Add one in Settings."), stats,
      el("small", "", "Joined " + new Date(p.created_at || Date.now()).toLocaleDateString()));
  }
  $("saveProfile").addEventListener("click", async () => {
    const full_name = $("setName").value.trim(), bio = $("setBio").value.trim().slice(0, 160);
    const { error } = await db.from("profiles").update({ full_name, bio }).eq("id", uid);
    if (error) return showToast("Could not save: " + error.message);
    Object.assign(profile, { full_name, bio }); paintMe(); showToast("Profile saved.");
  });
  $("savePass").addEventListener("click", async () => {
    const pw = $("setPass").value;
    if (pw.length < 8) return showToast("Password must be at least 8 characters.");
    const { error } = await db.auth.updateUser({ password: pw });
    if (error) return showToast(error.message);
    $("setPass").value = ""; showToast("Password changed.");
  });

  // ---------- private messages ----------
  let chats = new Map(), active = null, signed = new Map();
  async function loadMessages() {
    const { data, error } = await db.from("messages").select("*").order("created_at", { ascending: true }).limit(500);
    if (error) return showToast("Messages: " + error.message);
    chats = new Map(); const ids = new Set(active ? [active] : []);
    data.filter((m) => !blocked.has(m.sender_id === uid ? m.recipient_id : m.sender_id)).forEach((m) => {
      const o = m.sender_id === uid ? m.recipient_id : m.sender_id; ids.add(o);
      if (!chats.has(o)) chats.set(o, { msgs: [] }); chats.get(o).msgs.push(m);
      if (m.recipient_id === uid && m.read_at === null) chats.get(o).unread = (chats.get(o).unread || 0) + 1;
    });
    if (ids.size) {
      const { data: ps } = await db.from("profiles").select("id,username,full_name,avatar_url").in("id", [...ids]);
      (ps || []).forEach((p) => { if (!chats.has(p.id)) chats.set(p.id, { msgs: [] }); chats.get(p.id).p = p; });
    }
    signed = new Map();
    const paths = data.filter((m) => m.media_path).map((m) => m.media_path);
    if (paths.length) { const { data: sg } = await db.storage.from("dm").createSignedUrls(paths, 3600); (sg || []).forEach((x) => x.signedUrl && signed.set(x.path, x.signedUrl)); }
    const { data: all } = await db.from("profiles").select("id,username,full_name,avatar_url").neq("id", uid).limit(100);
    $("dmPick").replaceChildren(new Option("+ New message...", ""), ...(all || []).filter((p) => !blocked.has(p.id)).map((p) => new Option(nameOf(p) + " (@" + p.username + ")", p.id)));
    renderChats();
  }
  function renderChats() {
    const rows = [...chats.entries()].filter(([, c]) => c.p).sort((a, b) => new Date(b[1].msgs.at(-1)?.created_at || 0) - new Date(a[1].msgs.at(-1)?.created_at || 0));
    $("dmChats").replaceChildren(...rows.map(([id, c]) => {
      const b = el("button", "dm-chat" + (id === active ? " on" : ""));
      b.append(avatar(c.p), el("span", "", nameOf(c.p) + " " ), ...(c.unread && id !== active ? [el("b", "badge dm-unread", String(c.unread))] : []), el("small", "", c.msgs.at(-1)?.content.slice(0, 28) || "new chat"));
      b.onclick = () => { active = id; renderChats(); }; return b;
    }));
    const c = chats.get(active);
    $("dmInput").disabled = $("dmSend").disabled = $("dmMic").disabled = !c;
    $("dmHeadName").textContent = c?.p ? "@" + c.p.username + (isOnline(active) ? " · ● online" : "") : "Pick a conversation";
    $("dmHeadActions").classList.toggle("hidden", !c?.p);
    $("dmMsgs").replaceChildren(...(c ? c.msgs : []).map((m) => { const d = el("div", "dm-msg " + (m.sender_id === uid ? "mine" : "theirs")); const url = m.media_path && signed.get(m.media_path);
      if (url) { const k = m.media_type === "video" ? "video" : m.media_type === "audio" ? "audio" : "img"; const x = el(k); x.src = url; if (k !== "img") x.controls = true; else x.alt = "Photo"; d.append(x); }
      else if (m.media_path) d.append(el("span", "", m.content)); else d.append(el("span", "", m.content));
      d.append(el("small", "", ago(m.created_at) + (m.edited_at ? " · edited" : ""))); if (m.sender_id === uid) d.append(dmActions(m)); return d; }));
    $("dmMsgs").scrollTop = $("dmMsgs").scrollHeight;
    markRead(active);
  }
  $("dmPick").addEventListener("change", (e) => { if (e.target.value) { active = e.target.value; loadMessages(); } });
  async function sendDm() {
    const content = $("dmInput").value.trim(); if (!content || !active) return;
    const { error } = await db.from("messages").insert({ sender_id: uid, recipient_id: active, content });
    if (error) return showToast("Could not send: " + friendly(error));
    $("dmInput").value = ""; loadMessages();
  }
  // ---------- edit / delete your own messages (needs schema_v7.sql) ----------
  function dmActions(m) {
    const bar = el("span", "dm-actions");
    const mk = (t, title, fn) => { const b = el("button", "dm-act", t); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); b.onclick = fn; return b; };
    if (!m.media_path) bar.append(mk("✎", "Edit message", (e) => startEdit(m, e.currentTarget.closest(".dm-msg"))));
    bar.append(mk("🗑", "Delete message", () => deleteMsg(m)));
    return bar;
  }
  function startEdit(m, d) {
    const box = el("div", "dm-edit"), inp = el("input"); inp.value = m.content; inp.maxLength = 1000; inp.setAttribute("aria-label", "Edit message");
    const save = el("button", "follow-button", "Save"), cancel = el("button", "follow-button", "Cancel");
    save.type = cancel.type = "button";
    const done = async () => {
      const content = inp.value.trim();
      if (!content || content === m.content) return renderChats();
      save.disabled = true;
      const { data, error } = await db.from("messages").update({ content, edited_at: new Date().toISOString() }).eq("id", m.id).eq("sender_id", uid).select("id");
      if (error) { save.disabled = false; return showToast("Could not edit: " + friendly(error)); }
      if (!data || !data.length) { save.disabled = false; return showToast("Could not edit. Run supabase/schema_v7.sql first."); }
      showToast("Message edited."); loadMessages();
    };
    save.onclick = done; cancel.onclick = () => renderChats();
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") done(); if (e.key === "Escape") renderChats(); });
    box.append(inp, el("span", "dm-edit-btns")); box.lastChild.append(save, cancel);
    d.replaceChildren(box); inp.focus();
  }
  async function deleteMsg(m) {
    if (!confirm("Delete this message? It will disappear for both of you.")) return;
    const { data, error } = await db.from("messages").delete().eq("id", m.id).eq("sender_id", uid).select("id");
    if (error) return showToast("Could not delete: " + friendly(error));
    if (!data || !data.length) return showToast("Could not delete. Run supabase/schema_v7.sql first.");
    if (m.media_path) await db.storage.from("dm").remove([m.media_path]).catch(() => null);
    showToast("Message deleted."); loadMessages();
  }
  $("dmSend").addEventListener("click", sendDm);
  $("dmInput").addEventListener("keydown", (e) => { if (e.key === "Enter") sendDm(); });
  db.channel("dm-" + uid).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "recipient_id=eq." + uid },
    (payload) => {
      if (payload.new && blocked.has(payload.new.sender_id)) return;
      showToast("💬 New private message");
      if (!$("view-messages").classList.contains("hidden")) loadMessages(); else updateMsgBadge();
    })
    // The other person edited a message: refresh if the text changed (ignores plain read-receipt updates).
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: "recipient_id=eq." + uid }, (payload) => {
      const n = payload.new; if (!n || $("view-messages").classList.contains("hidden")) return;
      const known = [...chats.values()].flatMap((c) => c.msgs).find((x) => x.id === n.id);
      if (!known || known.content !== n.content) loadMessages();
    })
    // The other person deleted a message (delete events carry only the id, so match it against what we have).
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (payload) => {
      const id = payload.old && payload.old.id; updateMsgBadge();
      if ($("view-messages").classList.contains("hidden")) return;
      if ([...chats.values()].some((c) => c.msgs.some((x) => x.id === id))) loadMessages();
    })
    .subscribe();

  // ---------- unread message badge ----------
  // Needs supabase/schema_v5.sql (messages.read_at). Without it the badge simply stays hidden.
  async function markRead(id) {
    const c = chats.get(id);
    if (!c || !c.unread || $("view-messages").classList.contains("hidden")) return;
    c.unread = 0;
    const now = new Date().toISOString();
    c.msgs.forEach((m) => { if (m.recipient_id === uid && m.read_at === null) m.read_at = now; });
    await db.from("messages").update({ read_at: now }).eq("recipient_id", uid).eq("sender_id", id).is("read_at", null);
    updateMsgBadge();
  }
  async function updateMsgBadge() {
    const { data, error } = await db.from("messages").select("sender_id").eq("recipient_id", uid).is("read_at", null).limit(500);
    if (error) return;
    const n = (data || []).filter((r) => !blocked.has(r.sender_id)).length;
    $("msgBadge").textContent = n > 99 ? "99+" : String(n);
    $("msgBadge").classList.toggle("hidden", !n);
    document.title = (n ? "(" + n + ") " : "") + baseTitle;
    try { if (navigator.setAppBadge) { n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } } catch { /* not supported */ }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) updateMsgBadge(); });

  // ---------- DM media + voice notes ----------
  async function sendDmMedia(file, type) {
    if (!active) return showToast("Pick a conversation first.");
    try {
      const u = await upload("dm", file, type);
      const content = u.kind === "audio" ? "🎤 Voice note" : u.kind === "video" ? "🎬 Video" : "📷 Photo";
      const { error } = await db.from("messages").insert({ sender_id: uid, recipient_id: active, content, media_path: u.path, media_type: u.kind });
      if (error) throw error;
      loadMessages();
    } catch (e) { showToast(e.message); }
  }
  $("dmFile").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) sendDmMedia(f, f.type); });
  let rec = null;
  $("dmMic").addEventListener("click", async () => {
    if (rec) { rec.stop(); return; }
    if (!active) return showToast("Pick a conversation first.");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return showToast("Voice notes need HTTPS and a modern browser.");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4", chunks = [];
      rec = new MediaRecorder(stream, { mimeType: type });
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); rec = null;
        $("dmMic").classList.remove("rec"); $("dmMic").textContent = "🎤";
        const blob = new Blob(chunks, { type }); if (blob.size) sendDmMedia(blob, type);
      };
      rec.start(); $("dmMic").classList.add("rec"); $("dmMic").textContent = "⏹";
      setTimeout(() => rec && rec.state === "recording" && rec.stop(), 120000);
    } catch { showToast("Microphone access was blocked."); }
  });

  // ---------- explore ----------
  let exploreTimer;
  $("exploreQ").addEventListener("input", () => { clearTimeout(exploreTimer); exploreTimer = setTimeout(loadExplore, 250); });
  async function loadExplore() {
    const q = $("exploreQ").value.trim().replace(/[^\p{L}\p{N}_ .-]/gu, "");
    let req = db.from("profiles").select("id,username,full_name,bio,avatar_url").neq("id", uid).limit(30);
    if (q) req = req.or("username.ilike.%" + q + "%,full_name.ilike.%" + q + "%");
    const { data, error } = await req;
    if (error) return showToast(error.message);
    const shown = (data || []).filter((p) => !blocked.has(p.id));
    $("exploreList").replaceChildren(...shown.map((p) => {
      const row = el("div", "card explore-row"), info = el("div", "suggestion-info");
      info.append(nameLink(p), el("small", "", "@" + p.username + (p.bio ? " · " + p.bio : "")));
      const f = el("button", "follow-button" + (following.has(p.id) ? " following" : ""), following.has(p.id) ? "Following" : "Follow");
      f.onclick = async () => {
        const on = !f.classList.contains("following");
        const { error: er } = on ? await db.from("follows").insert({ follower_id: uid, following_id: p.id }) : await db.from("follows").delete().match({ follower_id: uid, following_id: p.id });
        if (er) return showToast(er.message);
        f.classList.toggle("following", on); f.textContent = on ? "Following" : "Follow"; on ? following.add(p.id) : following.delete(p.id);
      };
      const m = el("button", "follow-button", "Message"); m.onclick = () => { active = p.id; show("messages"); };
      row.append(avatar(p), info, f, m); return row;
    }));
    if (!shown.length) $("exploreList").replaceChildren(el("p", "empty-state", "No developers found."));
  }

  // ---------- notifications ----------
  const seenKey = "ch_notif_seen_" + uid;
  const getSeen = () => { try { return Number(localStorage.getItem(seenKey)) || 0; } catch { return 0; } };
  const setSeen = () => { try { localStorage.setItem(seenKey, String(Date.now())); } catch { /* ignore */ } };
  async function fetchNotifs() {
    const [c, l, f, mn] = await Promise.all([
      db.from("comments").select("created_at,user_id,content,profiles!comments_user_id_fkey(username),posts!inner(user_id)").eq("posts.user_id", uid).neq("user_id", uid).order("created_at", { ascending: false }).limit(20),
      db.from("likes").select("created_at,user_id,profiles!likes_user_id_fkey(username),posts!inner(user_id,content)").eq("posts.user_id", uid).neq("user_id", uid).order("created_at", { ascending: false }).limit(20),
      db.from("follows").select("created_at,follower_id,profiles!follows_follower_id_fkey(username)").eq("following_id", uid).order("created_at", { ascending: false }).limit(20),
      db.from("mentions").select("created_at,by_id,post_id,profiles!mentions_by_id_fkey(username),posts(content)").eq("mentioned_id", uid).order("created_at", { ascending: false }).limit(20),
    ]);
    const who = (x) => "@" + (x.profiles?.username || "someone");
    return [
      ...(c.data || []).filter((x) => !blocked.has(x.user_id)).map((x) => ({ t: x.created_at, icon: "💬", text: who(x) + " commented: " + x.content.slice(0, 60) })),
      ...(l.data || []).filter((x) => !blocked.has(x.user_id)).map((x) => ({ t: x.created_at, icon: "♥", text: who(x) + " liked your post: " + x.posts.content.slice(0, 40) })),
      ...(f.data || []).filter((x) => !blocked.has(x.follower_id)).map((x) => ({ t: x.created_at, icon: "👤", text: who(x) + " started following you" })),
      ...(mn.data || []).filter((x) => !blocked.has(x.by_id)).map((x) => ({ t: x.created_at, icon: "＠", text: who(x) + " mentioned you: " + ((x.posts && x.posts.content) || "").slice(0, 50) })),
    ].filter((n) => n.t).sort((a, b) => new Date(b.t) - new Date(a.t)).slice(0, 30);
  }
  async function loadNotifications() {
    const items = await fetchNotifs(), seen = getSeen();
    $("notifList").replaceChildren(...(items.length ? items.map((n) => {
      const r = el("div", "card explore-row" + (new Date(n.t) > seen ? " unread" : ""));
      const i = el("div", "suggestion-info"); i.append(el("strong", "", n.icon + " " + n.text), el("small", "", ago(n.t)));
      r.append(i); return r;
    }) : [el("p", "empty-state", "Nothing yet. Post something and invite friends!")]));
    setSeen(); $("notifBadge").classList.add("hidden");
  }
  async function updateBadge() {
    if (!localStorage.getItem(seenKey)) return setSeen();
    const n = (await fetchNotifs()).filter((x) => new Date(x.t) > getSeen()).length;
    $("notifBadge").textContent = n; $("notifBadge").classList.toggle("hidden", !n);
  }
  try { updateBadge(); } catch { /* ignore */ }

  // ---------- profile picture ----------
  $("avatarFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      if (!f.type.startsWith("image/")) throw new Error("Please choose an image.");
      const u = await upload("avatars", f, f.type);
      const url = db.storage.from("avatars").getPublicUrl(u.path).data.publicUrl;
      const { error } = await db.from("profiles").update({ avatar_url: url }).eq("id", uid);
      if (error) throw error;
      profile.avatar_url = url; paintMe(); showToast("Profile picture updated.");
    } catch (er) { showToast(er.message); }
  });

  // ---------- statuses (disappear after 24 hours) ----------
  let statusGroups = [], sv = { g: 0, i: 0, timer: null }, stFile = null;
  async function loadStatuses() {
    const since = new Date(Date.now() - 864e5).toISOString();
    const { data, error } = await db.from("statuses").select("id,user_id,content,media_url,media_type,created_at,profiles!statuses_user_id_fkey(username,full_name,avatar_url)").gte("created_at", since).order("created_at", { ascending: true });
    if (error) return;
    const map = new Map();
    data.forEach((s) => { if (!map.has(s.user_id)) map.set(s.user_id, { p: s.profiles, uid: s.user_id, items: [] }); map.get(s.user_id).items.push(s); });
    statusGroups = [...map.values()].sort((a, b) => (b.uid === uid) - (a.uid === uid) || new Date(b.items.at(-1).created_at) - new Date(a.items.at(-1).created_at));
    const add = el("button", "st-bubble"); add.type = "button";
    const av = avatar(profile); av.append(el("b", "st-plus", "+")); add.append(av, el("span", "", "Add status"));
    add.onclick = () => $("statusNew").classList.remove("hidden");
    $("statusBar").replaceChildren(add, ...statusGroups.map((g, gi) => {
      const b = el("button", "st-bubble ring"); b.type = "button";
      b.append(avatar(g.p || {}), el("span", "", g.uid === uid ? "You" : nameOf(g.p).split(" ")[0]));
      b.onclick = () => openStatus(gi); return b;
    }));
  }
  const openStatus = (gi) => { sv.g = gi; sv.i = 0; $("statusView").classList.remove("hidden"); showStatus(); };
  const closeStatus = () => { clearTimeout(sv.timer); $("statusView").classList.add("hidden"); $("stBody").replaceChildren(); };
  function showStatus() {
    clearTimeout(sv.timer);
    const g = statusGroups[sv.g]; if (!g) return closeStatus();
    const s = g.items[sv.i], body = $("stBody");
    $("stWho").textContent = (g.uid === uid ? "You" : nameOf(g.p)) + " · " + ago(s.created_at);
    $("stBars").replaceChildren(...g.items.map((_, k) => el("i", k <= sv.i ? "on" : "")));
    $("stDel").classList.toggle("hidden", g.uid !== uid);
    body.replaceChildren();
    const ok = s.media_url && s.media_url.startsWith(cfg.SUPABASE_URL + "/storage/v1/object/public/posts/");
    body.className = "st-body" + (ok ? "" : " textonly");
    if (ok && s.media_type === "video") { const v = el("video"); v.src = s.media_url; v.autoplay = true; v.controls = true; v.playsInline = true; v.onended = nextStatus; body.append(v); }
    else { if (ok) { const i = el("img"); i.src = s.media_url; i.alt = "Status"; body.append(i); } sv.timer = setTimeout(nextStatus, 5000); }
    if (s.content) body.append(el("p", "st-text", s.content));
  }
  function nextStatus() {
    const g = statusGroups[sv.g];
    if (sv.i < g.items.length - 1) sv.i++; else if (sv.g < statusGroups.length - 1) { sv.g++; sv.i = 0; } else return closeStatus();
    showStatus();
  }
  function prevStatus() { if (sv.i > 0) sv.i--; else if (sv.g > 0) { sv.g--; sv.i = statusGroups[sv.g].items.length - 1; } showStatus(); }
  $("stNext").onclick = nextStatus; $("stPrev").onclick = prevStatus; $("stClose").onclick = closeStatus;
  $("stDel").onclick = async () => {
    const s = statusGroups[sv.g].items[sv.i]; if (!confirm("Delete this status?")) return;
    const { error } = await db.from("statuses").delete().eq("id", s.id);
    if (error) return showToast(error.message);
    closeStatus(); loadStatuses(); showToast("Status deleted.");
  };
  $("stFile").addEventListener("change", (e) => { stFile = e.target.files[0] || null; $("stFileName").textContent = stFile ? "📎 " + stFile.name.slice(0, 22) : ""; });
  $("stCancel").onclick = () => $("statusNew").classList.add("hidden");
  $("stPost").onclick = async () => {
    const content = $("stText").value.trim();
    if (!content && !stFile) return showToast("Write something or attach a photo/video.");
    const btn = $("stPost"); btn.disabled = true;
    try {
      const row = { user_id: uid, content };
      if (stFile) { const u = await upload("posts", stFile, stFile.type); row.media_url = db.storage.from("posts").getPublicUrl(u.path).data.publicUrl; row.media_type = u.kind; }
      const { error } = await db.from("statuses").insert(row); if (error) throw error;
      $("stText").value = ""; stFile = null; $("stFile").value = ""; $("stFileName").textContent = "";
      $("statusNew").classList.add("hidden"); showToast("Status posted for 24 hours."); loadStatuses();
    } catch (e) { showToast("Could not post status: " + e.message); }
    finally { btn.disabled = false; }
  };
  loadStatuses();

  // ---------- welcome screen (first visit on this browser) ----------
  try {
    const key = "ch_welcomed_" + uid;
    if (!localStorage.getItem(key)) {
      $("welcomeTitle").textContent = "WELCOME TO THE DARK WEB, @" + profile.username.toUpperCase();
      $("welcome").classList.remove("hidden");
      $("welcomeBtn").onclick = () => { $("welcome").classList.add("hidden"); localStorage.setItem(key, "1"); };
    }
  } catch { /* storage blocked: skip welcome */ }

  // ---------- trending hashtags (real counts from the last 7 days) ----------
  function searchByTag(tag) {
    $("searchInput").value = "#" + tag; show("home"); applySearch(); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function loadTrends() {
    const box = $("trendList"); if (!box) return;
    const { data, error } = await db.rpc("trending_hashtags", { days: 7, lim: 6 });
    if (error) return box.replaceChildren(el("small", "", "Trending needs supabase/schema_v5.sql."));
    if (!data || !data.length) return box.replaceChildren(el("small", "", "No hashtags yet. Add #tags to your posts!"));
    box.replaceChildren(...data.map((t) => {
      const d = el("div", "trend"); d.setAttribute("role", "button"); d.tabIndex = 0;
      d.append(el("small", "", "Trending · last 7 days"), el("strong", "", "#" + t.tag), el("small", "", t.uses + (Number(t.uses) === 1 ? " post" : " posts")));
      const go = () => searchByTag(t.tag);
      d.addEventListener("click", go); d.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      return d;
    }));
  }

  // ---------- report ----------
  let reportTarget = null;
  function openReport(t) {
    if (!t || !t.user || t.user === uid) return;
    reportTarget = t; $("reportReason").value = "spam"; $("reportDetails").value = ""; $("reportModal").classList.remove("hidden");
  }
  const closeReport = () => { $("reportModal").classList.add("hidden"); reportTarget = null; };
  $("reportCancel").onclick = closeReport;
  $("reportModal").addEventListener("click", (e) => { if (e.target === $("reportModal")) closeReport(); });
  $("reportSend").onclick = async () => {
    if (!reportTarget) return;
    const row = { reporter_id: uid, reported_user_id: reportTarget.user, reason: $("reportReason").value, details: $("reportDetails").value.trim().slice(0, 500) };
    if (reportTarget.post) row.post_id = reportTarget.post;
    if (reportTarget.comment) row.comment_id = reportTarget.comment;
    const btn = $("reportSend"); btn.disabled = true;
    const { error } = await db.from("reports").insert(row);
    btn.disabled = false;
    if (error) return showToast(error.code === "23505" ? "You already reported this." : "Could not send report: " + error.message);
    closeReport(); showToast("Report sent. Thank you for keeping ConnectHub safe.");
  };
  $("dmReport").onclick = () => active && openReport({ user: active });
  $("dmBlock").onclick = () => active && blockUser(active, chats.get(active)?.p?.username);

  // ---------- block / unblock ----------
  async function loadBlocks() {
    const { data } = await db.from("blocks").select("blocked_id").eq("blocker_id", uid);
    blocked = new Set((data || []).map((r) => r.blocked_id));
  }
  async function blockUser(id, uname) {
    if (!id || id === uid) return;
    if (!confirm("Block @" + (uname || "this user") + "? You will stop seeing their posts and comments, and they will not be able to message you.")) return;
    const { error } = await db.from("blocks").insert({ blocker_id: uid, blocked_id: id });
    if (error && error.code !== "23505") return showToast("Could not block: " + error.message);
    blocked.add(id); following.delete(id);
    await db.from("follows").delete().match({ follower_id: uid, following_id: id });
    if (active === id) active = null;
    showToast("User blocked.");
    loadPosts(); loadSuggestions(); updateMsgBadge(); renderBlockedList();
    if (!$("view-messages").classList.contains("hidden")) loadMessages();
  }
  async function unblockUser(id) {
    const { error } = await db.from("blocks").delete().match({ blocker_id: uid, blocked_id: id });
    if (error) return showToast("Could not unblock: " + error.message);
    blocked.delete(id); showToast("User unblocked."); renderBlockedList(); loadPosts(); loadSuggestions(); updateMsgBadge();
  }
  async function renderBlockedList() {
    const box = $("blockedList"), ids = [...blocked];
    if (!ids.length) return box.replaceChildren(el("small", "", "You have not blocked anyone."));
    const { data } = await db.from("profiles").select("id,username,full_name,avatar_url").in("id", ids);
    box.replaceChildren(...(data || []).map((p) => {
      const row = el("div", "suggestion"), info = el("div", "suggestion-info");
      info.append(nameLink(p), el("small", "", "@" + p.username));
      const btn = el("button", "follow-button", "Unblock"); btn.type = "button"; btn.onclick = () => unblockUser(p.id);
      row.append(avatar(p), info, btn); return row;
    }));
  }

  // ---------- edit posts & comments (needs schema_v8.sql) ----------
  function startEditPost(art, id) {
    const body = art.querySelector(".post-body");
    if (!body || art.querySelector(".post-edit")) return;
    const box = el("div", "post-edit"), ta = el("textarea"), row = el("div", "report-actions");
    ta.value = art.dataset.raw || ""; ta.maxLength = 2000; ta.rows = 4; ta.setAttribute("aria-label", "Edit post");
    const save = el("button", "primary-button", "Save"), cancel = el("button", "follow-button", "Cancel"); save.type = cancel.type = "button";
    cancel.onclick = () => box.replaceWith(body);
    save.onclick = async () => {
      const content = ta.value.trim();
      if (!content) return showToast("A post cannot be empty.");
      if (content === (art.dataset.raw || "")) return box.replaceWith(body);
      save.disabled = true;
      const { data, error } = await db.from("posts").update({ content, edited_at: new Date().toISOString() }).eq("id", id).eq("user_id", uid).select("id");
      if (error) { save.disabled = false; return showToast("Could not edit: " + friendly(error)); }
      if (!data || !data.length) { save.disabled = false; return showToast("Could not edit. Run supabase/schema_v8.sql first."); }
      showToast("Post updated."); loadPosts(); loadTrends();
    };
    row.append(cancel, save); box.append(ta, row); body.replaceWith(box); ta.focus();
  }
  function startEditComment(row, cid) {
    if (!row || row.querySelector(".comment-edit")) return;
    const old = row.dataset.raw || "", kids = [...row.childNodes];
    const box = el("div", "comment-edit"), inp = el("input"); inp.value = old; inp.maxLength = 500; inp.setAttribute("aria-label", "Edit comment");
    const save = el("button", "follow-button", "Save"), cancel = el("button", "follow-button", "Cancel"); save.type = cancel.type = "button";
    const close = () => row.replaceChildren(...kids);
    const done = async () => {
      const content = inp.value.trim();
      if (!content) return showToast("A comment cannot be empty.");
      if (content === old) return close();
      save.disabled = true;
      const { data, error } = await db.from("comments").update({ content, edited_at: new Date().toISOString() }).eq("id", cid).eq("user_id", uid).select("id");
      if (error) { save.disabled = false; return showToast("Could not edit: " + friendly(error)); }
      if (!data || !data.length) { save.disabled = false; return showToast("Could not edit. Run supabase/schema_v8.sql first."); }
      showToast("Comment updated."); loadPosts();
    };
    save.onclick = done; cancel.onclick = close;
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") done(); if (e.key === "Escape") close(); });
    box.append(inp, save, cancel); row.replaceChildren(box); inp.focus();
  }

  // ---------- followers / following lists ----------
  async function openFollowList(p, kind) {
    const col = kind === "followers" ? "following_id" : "follower_id", other = kind === "followers" ? "follower_id" : "following_id";
    $("listTitle").textContent = "> " + kind + " · @" + p.username;
    $("listBody").replaceChildren(el("small", "", "Loading..."));
    $("listModal").classList.remove("hidden");
    const { data, error } = await db.from("follows").select("created_at,profiles!follows_" + other + "_fkey(id,username,full_name,avatar_url,bio)").eq(col, p.id).order("created_at", { ascending: false }).limit(200);
    if (error) return $("listBody").replaceChildren(el("small", "", "Could not load: " + error.message));
    const rows = (data || []).map((r) => r.profiles).filter((x) => x && !blocked.has(x.id));
    if (!rows.length) return $("listBody").replaceChildren(el("small", "", kind === "followers" ? "No followers yet." : "Not following anyone yet."));
    $("listBody").replaceChildren(...rows.map((x) => {
      const row = el("div", "suggestion"), info = el("div", "suggestion-info");
      info.append(nameLink(x), el("small", "", "@" + x.username));
      row.append(avatar(x), info);
      if (x.id !== uid) {
        const f = el("button", "follow-button" + (following.has(x.id) ? " following" : ""), following.has(x.id) ? "Following" : "Follow"); f.type = "button";
        f.onclick = async () => {
          const on = !following.has(x.id);
          const { error: er } = on ? await db.from("follows").insert({ follower_id: uid, following_id: x.id }) : await db.from("follows").delete().match({ follower_id: uid, following_id: x.id });
          if (er) return showToast(er.message);
          on ? following.add(x.id) : following.delete(x.id);
          f.textContent = on ? "Following" : "Follow"; f.classList.toggle("following", on); loadSuggestions();
        };
        row.append(f);
      }
      return row;
    }));
  }
  const closeList = () => $("listModal").classList.add("hidden");
  $("listClose").onclick = closeList;
  $("listModal").addEventListener("click", (e) => { if (e.target === $("listModal")) closeList(); });
  $("listBody").addEventListener("click", (e) => { if (e.target.closest(".name-link")) closeList(); });

  // ---------- push notifications (needs schema_v8.sql, api/push.js and VAPID_PUBLIC_KEY in js/config.js) ----------
  const pushOK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const keyBytes = (b64) => { const raw = atob((b64 + "=".repeat((4 - b64.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  const getSub = async () => { const reg = await navigator.serviceWorker.getRegistration(); return reg ? reg.pushManager.getSubscription() : null; };
  const saveSub = (sub) => { const j = sub.toJSON(); return db.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }); };
  async function refreshPushUI() {
    const btn = $("pushToggle"), note = $("pushNote");
    if (!pushOK) { btn.disabled = true; btn.textContent = "🔔 Push unavailable"; note.textContent = "This browser can't do push. On iPhone, install the app first: Share, then Add to Home Screen."; return; }
    if (!cfg.VAPID_PUBLIC_KEY) { btn.disabled = true; btn.textContent = "🔔 Push not set up"; note.textContent = "The site owner still needs to add VAPID_PUBLIC_KEY to js/config.js."; return; }
    if (Notification.permission === "denied") { btn.disabled = true; btn.textContent = "🔔 Push blocked"; note.textContent = "You blocked notifications for this site. Allow them in your browser's site settings, then reload."; return; }
    btn.disabled = false; note.textContent = "";
    btn.textContent = (await getSub()) ? "🔕 Turn off push notifications" : "🔔 Turn on push notifications";
  }
  $("pushToggle").addEventListener("click", async () => {
    const btn = $("pushToggle"); btn.disabled = true;
    try {
      const existing = await getSub();
      if (existing) {
        await db.rpc("remove_push_subscription", { p_endpoint: existing.endpoint }); await existing.unsubscribe();
        showToast("Push notifications turned off.");
      } else {
        if ((await Notification.requestPermission()) !== "granted") { showToast("Notifications were not allowed."); return; }
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.VAPID_PUBLIC_KEY) });
        const { error } = await saveSub(sub);
        if (error) { await sub.unsubscribe(); throw error; }
        showToast("Push notifications are on 🔔");
      }
    } catch (e) { showToast("Push failed: " + ((e && e.message) || "try again")); }
    finally { btn.disabled = false; refreshPushUI(); }
  });
  // Keep this device registered to whoever is signed in (e.g. after switching accounts on a shared browser).
  (async () => { try { if (pushOK && cfg.VAPID_PUBLIC_KEY && Notification.permission === "granted") { const sub = await getSub(); if (sub) await saveSub(sub); } } catch { /* ignore */ } })();

  // ---------- public profile pages ----------
  let viewUser = null;
  async function openProfileByName(name) {
    name = String(name || "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!name) return;
    const { data } = await db.from("profiles").select("*").eq("username", name).maybeSingle();
    if (!data) return showToast("No user called @" + name + ".");
    openProfile(data);
  }
  async function openProfile(who) {
    let p = who;
    if (typeof who === "string") {
      if (who === uid) return show("profile");
      p = (await db.from("profiles").select("*").eq("id", who).maybeSingle()).data;
    }
    if (!p) return showToast("Profile not found.");
    if (p.id === uid) return show("profile");
    viewUser = p; show("user");
    history.replaceState(null, "", "#@" + p.username);
    window.scrollTo({ top: 0 });
    renderUserProfile(); loadUserPosts();
  }
  async function renderUserProfile() {
    const p = viewUser; if (!p) return;
    const count = async (t, col) => (await db.from(t).select("*", { count: "exact", head: true }).eq(col, p.id)).count || 0;
    const [np, fr, fg] = await Promise.all([count("posts", "user_id"), count("follows", "following_id"), count("follows", "follower_id")]);
    if (!viewUser || viewUser.id !== p.id) return;
    const stats = statsRow(p, np, fr, fg);
    const actions = el("div", "user-actions"), btn = (t, fn) => { const b = el("button", "follow-button", t); b.type = "button"; b.onclick = fn; return b; };
    if (blocked.has(p.id)) {
      actions.append(btn("Unblock", async () => { await unblockUser(p.id); renderUserProfile(); loadUserPosts(); }));
    } else {
      const f = btn(following.has(p.id) ? "Following" : "Follow", async () => {
        const on = !following.has(p.id);
        const { error } = on ? await db.from("follows").insert({ follower_id: uid, following_id: p.id }) : await db.from("follows").delete().match({ follower_id: uid, following_id: p.id });
        if (error) return showToast(error.message);
        on ? following.add(p.id) : following.delete(p.id); loadSuggestions(); renderUserProfile();
      });
      if (following.has(p.id)) f.classList.add("following");
      actions.append(f,
        btn("✉ Message", () => { active = p.id; show("messages"); }),
        btn("⚑ Report", () => openReport({ user: p.id })),
        btn("⛔ Block", async () => { await blockUser(p.id, p.username); if (blocked.has(p.id)) show("home"); }));
    }
    $("userBox").replaceChildren(avatar(p, " large"), el("h2", "", nameOf(p)), el("p", "muted", "@" + p.username), el("span", "online-tag" + (isOnline(p.id) ? "" : " hidden"), "● online now"),
      el("p", "bio", p.bio || "No bio yet."), stats, actions, el("small", "", "Joined " + new Date(p.created_at || Date.now()).toLocaleDateString()));
  }
  async function loadUserPosts() {
    const p = viewUser; if (!p) return;
    if (blocked.has(p.id)) return $("userPosts").replaceChildren(el("p", "empty-state", "You blocked this user."));
    const { data, error } = await db.from("posts").select(POST_SEL).eq("user_id", p.id).order("created_at", { ascending: false }).limit(50);
    if (error) return showToast("Could not load posts: " + error.message);
    if (!viewUser || viewUser.id !== p.id) return;
    const list = data.map((x) => ({ ...x, comments: x.comments.filter((c) => !blocked.has(c.user_id)) }));
    $("userPosts").replaceChildren(...(list.length ? list.map(renderPost) : [el("p", "empty-state", "No posts yet.")]));
  }
  $("userBack").onclick = () => show("home");


  // ---------- who is online (Supabase Realtime Presence, no database changes needed) ----------
  const ONLINE_KEY = "ch_show_online_" + uid;
  const showMeOnline = () => { try { return localStorage.getItem(ONLINE_KEY) !== "0"; } catch { return true; } };
  let onlineMap = new Map(), presCh = null;
  const isOnline = (id) => id === uid ? showMeOnline() : onlineMap.has(id);
  function renderOnline() {
    const list = [...onlineMap.values()].filter((p) => p.id !== uid && !blocked.has(p.id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const total = list.length + (showMeOnline() ? 1 : 0);
    $("onlineCount").textContent = "● " + total + " online";
    $("onlineNum").textContent = list.length ? "(" + list.length + ")" : "";
    const mk = (p, cls) => {
      const row = el("div", "suggestion online-row"), info = el("div", "suggestion-info"), av = avatar(p);
      av.classList.add("has-dot"); av.append(el("i", "online-dot"));
      info.append(nameLink(p), el("small", "", "@" + p.username));
      row.append(av, info); return row;
    };
    $("onlineList").replaceChildren(...(list.length ? list.slice(0, 12).map(mk) : [el("small", "", "Nobody else is online right now.")]));
    const strip = $("onlineStrip");
    strip.classList.toggle("hidden", !list.length);
    strip.replaceChildren(el("span", "online-strip-label", "● Online"), ...list.slice(0, 20).map((p) => {
      const b = el("button", "st-bubble"); b.type = "button";
      const av = avatar(p); av.classList.add("has-dot"); av.append(el("i", "online-dot"));
      b.append(av, el("span", "", nameOf(p).split(" ")[0])); b.onclick = () => openProfile(p); return b;
    }));
    // keep "online" labels on open profile / chat in sync
    if (viewUser) { const t = document.querySelector("#userBox .online-tag"); if (t) t.classList.toggle("hidden", !isOnline(viewUser.id)); }
    if (active && chats.get(active)?.p) $("dmHeadName").textContent = "@" + chats.get(active).p.username + (isOnline(active) ? " · ● online" : "");
  }
  function startPresence() {
    presCh = db.channel("online-users", { config: { presence: { key: uid } } });
    presCh.on("presence", { event: "sync" }, () => {
      const m = new Map();
      Object.values(presCh.presenceState()).forEach((arr) => arr.forEach((x) => { if (x && x.id) m.set(x.id, x); }));
      onlineMap = m; renderOnline();
    }).subscribe(async (status) => { if (status === "SUBSCRIBED") trackMe(); });
  }
  async function trackMe() {
    if (!presCh) return;
    try {
      if (showMeOnline()) await presCh.track({ id: uid, username: profile.username, full_name: profile.full_name || "", avatar_url: profile.avatar_url || "" });
      else await presCh.untrack();
    } catch { /* offline: presence resumes on reconnect */ }
  }
  $("showOnline").checked = showMeOnline();
  $("showOnline").addEventListener("change", (e) => { try { localStorage.setItem(ONLINE_KEY, e.target.checked ? "1" : "0"); } catch { /* ignore */ } trackMe(); renderOnline(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && tabActive) trackMe(); });
  startPresence();

  // ---------- admin link + banned notice (needs schema_v6.sql) ----------
  db.rpc("is_admin").then(({ data }) => { if (data === true) $("adminLink").classList.remove("hidden"); }).catch(() => {});
  db.rpc("am_i_banned").then(({ data }) => {
    if (data === true) { $("publishButton").disabled = true; showToast("Your account is restricted: you can read, but not post or message."); }
  }).catch(() => {});

  await Promise.all([loadFollowing(), loadBlocks()]);
  loadSuggestions(); loadPosts(); loadTrends(); updateMsgBadge();
  // Deep link from the installed app's shortcut (e.g. index.html#messages)
  function routeHash() {
    const h = location.hash.slice(1);
    if (/^post-\d+$/.test(h)) { if (openPostId !== Number(h.slice(5))) openPost(Number(h.slice(5))); }
    else if (VIEWS.includes(h) && h !== "user" && h !== "post") show(h);
    else if (h.startsWith("@")) openProfileByName(h.slice(1));
  }
  if (location.hash) routeHash();
  addEventListener("hashchange", routeHash);   // e.g. tapping a push notification while the app is already open
})();
