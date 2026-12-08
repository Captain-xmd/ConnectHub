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
      showToast("Posted!"); loadPosts();
    } catch (e) { showToast("Could not post: " + e.message); }
    finally { btn.disabled = false; btn.textContent = "+ Publish Post"; }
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
      row.append(el("strong", "", nameOf(c.profiles) + ": "), el("span", "", c.content));
      art.append(row);
    });
    return art;
  }

  async function loadPosts() {
    const { data, error } = await db.from("posts")
      .select("id,content,created_at,user_id,media_url,media_type,profiles!posts_user_id_fkey(username,full_name,avatar_url),likes(user_id),comments(id,content,created_at,profiles!comments_user_id_fkey(username,full_name))")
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
    const { data } = await db.from("profiles").select("id,username,full_name,avatar_url").neq("id", uid).limit(30);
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

  // ---------- views, profile, settings ----------
  const paintMe = () => {
    document.querySelectorAll('[data-me="avatar"]').forEach((x) => setAv(x, profile));
    document.querySelectorAll('[data-me="name"]').forEach((x) => (x.textContent = nameOf(profile)));
    setAv($("setAvatar"), profile);
  };
  paintMe();
  const VIEWS = ["home", "explore", "notifications", "messages", "profile", "settings"];
  function show(v) {
    VIEWS.forEach((x) => $("view-" + x).classList.toggle("hidden", x !== v));
    document.querySelectorAll(".nav-link[data-view]").forEach((a) => a.classList.toggle("active", a.dataset.view === v));
    if (v === "messages") loadMessages();
    if (v === "explore") loadExplore();
    if (v === "notifications") loadNotifications();
    if (v === "profile") loadProfileView();
    if (v === "settings") { $("setName").value = profile.full_name || ""; $("setBio").value = profile.bio || ""; }
  }
  document.querySelectorAll(".nav-link[data-view]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); show(a.dataset.view); }));
  document.querySelectorAll(".nav-link[data-soon]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); showToast("Coming soon."); }));

  async function loadProfileView() {
    const count = async (t, col) => (await db.from(t).select("*", { count: "exact", head: true }).eq(col, uid)).count || 0;
    const [np, fr, fg] = await Promise.all([count("posts", "user_id"), count("follows", "following_id"), count("follows", "follower_id")]);
    const p = (await db.from("profiles").select("*").eq("id", uid).maybeSingle()).data || profile;
    const stats = el("div", "profile-stats");
    [[np, "posts"], [fr, "followers"], [fg, "following"]].forEach(([n, l]) => { const d = el("div"); d.append(el("strong", "", String(n)), el("span", "", l)); stats.append(d); });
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
    data.forEach((m) => {
      const o = m.sender_id === uid ? m.recipient_id : m.sender_id; ids.add(o);
      if (!chats.has(o)) chats.set(o, { msgs: [] }); chats.get(o).msgs.push(m);
    });
    if (ids.size) {
      const { data: ps } = await db.from("profiles").select("id,username,full_name,avatar_url").in("id", [...ids]);
      (ps || []).forEach((p) => { if (!chats.has(p.id)) chats.set(p.id, { msgs: [] }); chats.get(p.id).p = p; });
    }
    signed = new Map();
    const paths = data.filter((m) => m.media_path).map((m) => m.media_path);
    if (paths.length) { const { data: sg } = await db.storage.from("dm").createSignedUrls(paths, 3600); (sg || []).forEach((x) => x.signedUrl && signed.set(x.path, x.signedUrl)); }
    const { data: all } = await db.from("profiles").select("id,username,full_name,avatar_url").neq("id", uid).limit(100);
    $("dmPick").replaceChildren(new Option("+ New message...", ""), ...(all || []).map((p) => new Option(nameOf(p) + " (@" + p.username + ")", p.id)));
    renderChats();
  }
  function renderChats() {
    const rows = [...chats.entries()].filter(([, c]) => c.p).sort((a, b) => new Date(b[1].msgs.at(-1)?.created_at || 0) - new Date(a[1].msgs.at(-1)?.created_at || 0));
    $("dmChats").replaceChildren(...rows.map(([id, c]) => {
      const b = el("button", "dm-chat" + (id === active ? " on" : ""));
      b.append(avatar(c.p), el("span", "", nameOf(c.p) + " " ), el("small", "", c.msgs.at(-1)?.content.slice(0, 28) || "new chat"));
      b.onclick = () => { active = id; renderChats(); }; return b;
    }));
    const c = chats.get(active);
    $("dmInput").disabled = $("dmSend").disabled = $("dmMic").disabled = !c;
    $("dmHead").textContent = c?.p ? "@" + c.p.username : "Pick a conversation";
    $("dmMsgs").replaceChildren(...(c ? c.msgs : []).map((m) => { const d = el("div", "dm-msg " + (m.sender_id === uid ? "mine" : "theirs")); const url = m.media_path && signed.get(m.media_path);
      if (url) { const k = m.media_type === "video" ? "video" : m.media_type === "audio" ? "audio" : "img"; const x = el(k); x.src = url; if (k !== "img") x.controls = true; else x.alt = "Photo"; d.append(x); }
      else if (m.media_path) d.append(el("span", "", m.content)); else d.append(el("span", "", m.content));
      d.append(el("small", "", ago(m.created_at))); return d; }));
    $("dmMsgs").scrollTop = $("dmMsgs").scrollHeight;
  }
  $("dmPick").addEventListener("change", (e) => { if (e.target.value) { active = e.target.value; loadMessages(); } });
  async function sendDm() {
    const content = $("dmInput").value.trim(); if (!content || !active) return;
    const { error } = await db.from("messages").insert({ sender_id: uid, recipient_id: active, content });
    if (error) return showToast("Could not send: " + error.message);
    $("dmInput").value = ""; loadMessages();
  }
  $("dmSend").addEventListener("click", sendDm);
  $("dmInput").addEventListener("keydown", (e) => { if (e.key === "Enter") sendDm(); });
  db.channel("dm-" + uid).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "recipient_id=eq." + uid },
    () => { showToast("💬 New private message"); if (!$("view-messages").classList.contains("hidden")) loadMessages(); }).subscribe();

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
    $("exploreList").replaceChildren(...(data || []).map((p) => {
      const row = el("div", "card explore-row"), info = el("div", "suggestion-info");
      info.append(el("strong", "", nameOf(p)), el("small", "", "@" + p.username + (p.bio ? " · " + p.bio : "")));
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
    if (!data || !data.length) $("exploreList").replaceChildren(el("p", "empty-state", "No developers found."));
  }

  // ---------- notifications ----------
  const seenKey = "ch_notif_seen_" + uid;
  const getSeen = () => { try { return Number(localStorage.getItem(seenKey)) || 0; } catch { return 0; } };
  const setSeen = () => { try { localStorage.setItem(seenKey, String(Date.now())); } catch { /* ignore */ } };
  async function fetchNotifs() {
    const [c, l, f] = await Promise.all([
      db.from("comments").select("created_at,content,profiles!comments_user_id_fkey(username),posts!inner(user_id)").eq("posts.user_id", uid).neq("user_id", uid).order("created_at", { ascending: false }).limit(20),
      db.from("likes").select("created_at,profiles!likes_user_id_fkey(username),posts!inner(user_id,content)").eq("posts.user_id", uid).neq("user_id", uid).order("created_at", { ascending: false }).limit(20),
      db.from("follows").select("created_at,profiles!follows_follower_id_fkey(username)").eq("following_id", uid).order("created_at", { ascending: false }).limit(20),
    ]);
    const who = (x) => "@" + (x.profiles?.username || "someone");
    return [
      ...(c.data || []).map((x) => ({ t: x.created_at, icon: "💬", text: who(x) + " commented: " + x.content.slice(0, 60) })),
      ...(l.data || []).map((x) => ({ t: x.created_at, icon: "♥", text: who(x) + " liked your post: " + x.posts.content.slice(0, 40) })),
      ...(f.data || []).map((x) => ({ t: x.created_at, icon: "👤", text: who(x) + " started following you" })),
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

  await loadFollowing();
  loadSuggestions(); loadPosts();
})();
