"use strict";
// Cosmetic effects for the login page: matrix rain + typed boot sequence.
(function () {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const c = document.getElementById("rain");
  if (c && !reduce) {
    const x = c.getContext("2d"), size = 16, chars = "01{}[]<>/\\;=+*#$&ABCDEF";
    let drops = [];
    const resize = () => { c.width = innerWidth; c.height = innerHeight; drops = Array.from({ length: Math.ceil(c.width / size) }, () => Math.random() * c.height / size); };
    resize(); addEventListener("resize", resize);
    setInterval(() => {
      x.fillStyle = "rgba(2,6,10,.12)"; x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = "#00ff9c"; x.font = size + "px monospace";
      drops.forEach((y, i) => {
        x.fillText(chars[Math.floor(Math.random() * chars.length)], i * size, y * size);
        if (y * size > c.height && Math.random() > 0.975) drops[i] = 0;
        drops[i]++;
      });
    }, 60);
  }

  const t = document.getElementById("term");
  if (!t) return;
  const lines = [
    "root@connecthub:~$ ./boot --secure",
    "[ok] establishing secure channel ..... done",
    "[ok] loading developer community ..... done",
    "[ok] 0 intruders detected",
    "$ sudo auth --user",
    "awaiting credentials",
  ];
  (async () => {
    for (const line of lines) {
      const p = document.createElement("p"); t.append(p);
      for (let i = 1; i <= line.length; i++) { p.textContent = line.slice(0, i); if (!reduce) await sleep(16); }
      if (!reduce) await sleep(160);
    }
    const cur = document.createElement("span"); cur.className = "cursor"; cur.textContent = "_";
    t.lastChild.append(cur);
  })();
})();
