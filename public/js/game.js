(() => {
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d", { alpha: false });
  const params = new URLSearchParams(location.search);
  const storedUser = localStorage.getItem("halay_username") || "";
  const username = (params.get("u") || params.get("username") || storedUser || "").replace(/^@/, "").trim();
  if (params.get("u") || params.get("username")) {
    localStorage.setItem("halay_username", username);
  }
  const adminKey = params.get("key") || params.get("adminKey") || "";

  const state = {
    dancers: [],
    roles: { gelin: null, damat: null, halaybasi: null, davulcu: null, zurnaci: null },
    keyif: { current: 0, goal: 300 },
    leaderboard: [],
    announcement: null,
    spotlight: null,
  };

  let cfg = { sounds: true, greenScreen: false, showStatus: true, gifts: {} };
  let greenScreen = localStorage.getItem("halay_chroma") === "1";
  let ws = null;
  let wsOk = false;
  let serverStatus = "connecting";
  let serverMessage = "Bağlanıyor…";
  let reconnectTimer = 0;
  let reconnectDelay = 1000;
  let wakeLock = null;
  let controlsTimer = 0;
  let particles = [];
  let fireworks = [];
  let t0 = performance.now();
  const avatars = new Map();
  const caches = { ground: null, groundKey: "", stars: null, starsKey: "" };

  /* ---------- layout / canvas ---------- */
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    caches.ground = null;
    caches.stars = null;
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 200));
  resize();

  function size() {
    return { w: canvas.clientWidth || window.innerWidth, h: canvas.clientHeight || window.innerHeight };
  }

  /* ---------- websocket ---------- */
  function wsUrl() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const q = username ? `?u=${encodeURIComponent(username)}` : "";
    return `${proto}//${location.host}/ws${q}`;
  }

  function connectWs() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    setConnectOverlay(true, "Bağlanıyor…", "Sunucuya bağlanılıyor. Ücretsiz sunucu uykudaysa ilk açılış 30–60 saniye sürebilir. Bu sayfayı açık tutun.");
    try {
      ws = new WebSocket(wsUrl());
    } catch (err) {
      scheduleReconnect();
      return;
    }
    ws.onopen = () => {
      wsOk = true;
      reconnectDelay = 1000;
      ws.send(JSON.stringify({ type: "hello", username }));
      setConnectOverlay(false);
      updateStatusBanner();
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      onMessage(msg);
    };
    ws.onclose = () => {
      wsOk = false;
      setConnectOverlay(true, "Bağlanıyor…", "Bağlantı koptu, yeniden deneniyor. Sunucu uyanıyorsa biraz bekleyin.");
      scheduleReconnect();
    };
    ws.onerror = () => {};
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 1.6, 8000);
      connectWs();
    }, reconnectDelay);
  }

  function onMessage(msg) {
    if (msg.type === "state") {
      Object.assign(state, msg.state || {});
      if (msg.config) applyConfig(msg.config);
      syncHud();
      return;
    }
    if (msg.type === "config" && msg.config) applyConfig(msg.config);
    if (msg.type === "status") {
      serverStatus = msg.status;
      serverMessage = msg.message || "";
      updateStatusBanner();
    }
    if (msg.type === "announcement") {
      state.announcement = msg.announcement;
      syncHud();
    }
    if (msg.type === "effect") playEffect(msg.effect);
    if (msg.type === "gift") {
      if (cfg.sounds !== false) {
        if (msg.action === "davulcu") AudioFx.drum();
        else if (msg.action === "zurnaci") AudioFx.zurna();
        else if (msg.action === "paraSac" || msg.action === "takiTak") AudioFx.coin();
        else if (msg.action === "havaiFisek" || msg.action === "spotlight") AudioFx.firework();
        else if (msg.action === "confetti") AudioFx.confetti();
        else AudioFx.drum();
      }
    }
    if (msg.type === "like" && msg.keyif) {
      state.keyif = msg.keyif;
      syncHud();
    }
  }

  function applyConfig(c) {
    cfg = { ...cfg, ...c };
    if (c.status) serverStatus = c.status;
    if (c.statusMessage) serverMessage = c.statusMessage;
    if (localStorage.getItem("halay_chroma") == null && c.greenScreen) greenScreen = true;
    if (c.sounds === false) AudioFx.setEnabled(false);
    updateStatusBanner();
    syncHud();
  }

  setInterval(() => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "ping" }));
  }, 20000);

  setInterval(() => {
    fetch("/health").catch(() => {});
  }, 40000);

  /* ---------- HUD ---------- */
  const el = {
    overlay: document.getElementById("connect-overlay"),
    connectTitle: document.getElementById("connect-title"),
    connectMsg: document.getElementById("connect-msg"),
    statusBanner: document.getElementById("status-banner"),
    statusText: document.getElementById("status-text"),
    keyifFill: document.getElementById("keyif-fill"),
    announce: document.getElementById("announce"),
    board: document.getElementById("board-list"),
    controls: document.getElementById("controls"),
    btnFull: document.getElementById("btn-full"),
    btnSound: document.getElementById("btn-sound"),
    btnChroma: document.getElementById("btn-chroma"),
    btnProva: document.getElementById("btn-prova"),
    drawer: document.getElementById("prova-drawer"),
    provaBtns: document.getElementById("prova-buttons"),
  };

  function setConnectOverlay(show, title, msg) {
    el.overlay.classList.toggle("hidden", !show);
    if (title) el.connectTitle.textContent = title;
    if (msg) el.connectMsg.textContent = msg;
  }

  function updateStatusBanner() {
    const show = !wsOk || serverStatus !== "live";
    if (!show) {
      el.statusBanner.hidden = true;
      return;
    }
    el.statusBanner.hidden = false;
    el.statusBanner.className = "";
    if (!wsOk) {
      el.statusBanner.classList.add("connecting");
      el.statusText.textContent = "Bağlanıyor…";
      return;
    }
    el.statusBanner.classList.add(serverStatus || "connecting");
    const map = {
      idle: username ? `@${username} için kullanıcı adı hazır` : "Adresi ?u=tiktokadiniz ile açın",
      connecting: serverMessage || "TikTok yayınına bağlanılıyor…",
      offline: serverMessage || "Yayın bekleniyor, canlıya geçince otomatik bağlanacak",
      error: serverMessage || "Bağlantı hatası, tekrar denenecek",
      live: "Canlı",
    };
    el.statusText.textContent = map[serverStatus] || serverMessage || "Bağlanıyor…";
  }

  function syncHud() {
    const goal = state.keyif.goal || 300;
    const pct = Math.max(0, Math.min(100, (state.keyif.current / goal) * 100));
    el.keyifFill.style.width = pct + "%";
    const now = Date.now();
    const a = state.announcement;
    if (a && a.until > now) {
      el.announce.hidden = false;
      el.announce.textContent = a.text;
    } else {
      el.announce.hidden = true;
    }
    const rows = state.leaderboard || [];
    el.board.innerHTML = rows
      .slice(0, 3)
      .map((r, i) => {
        const src = avatarSrc(r.avatarUrl, r.nickname);
        return `<li><img src="${src}" alt=""><span class="name">${i + 1}. ${escapeHtml(r.nickname)}</span><span class="coins">${r.coins}</span></li>`;
      })
      .join("");
    document.getElementById("board").style.display = rows.length ? "block" : "none";
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------- avatars ---------- */
  function avatarSrc(url, name) {
    if (!url) return `/api/avatar?name=${encodeURIComponent(name || "?")}`;
    if (url.startsWith("/") || url.startsWith("data:")) return url;
    return `/api/proxy-avatar?url=${encodeURIComponent(url)}`;
  }

  function getAvatar(url, name) {
    const src = avatarSrc(url, name);
    if (avatars.has(src)) return avatars.get(src);
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    avatars.set(src, img);
    return img;
  }

  /* ---------- effects ---------- */
  function playEffect(effect) {
    if (!effect) return;
    const { w, h } = size();
    const pos = personPos(effect.uniqueId) || { x: w / 2, y: h * 0.55 };
    const kind = effect.kind;
    if (kind === "confetti") spawnConfetti(pos.x, pos.y - 40, 90);
    if (kind === "moneyRain") spawnMoney(w / 2, 40, 70);
    if (kind === "gold") spawnGold(pos.x, pos.y, w / 2, h * 0.52, 28);
    if (kind === "fireworks") {
      for (let i = 0; i < 5; i++) {
        setTimeout(() => spawnFirework(80 + Math.random() * (w - 160), 80 + Math.random() * h * 0.35), i * 180);
      }
      if (cfg.sounds !== false) AudioFx.firework();
    }
    if (kind === "sparkle") spawnConfetti(pos.x, pos.y - 30, 30);
    if (kind === "drum" && cfg.sounds !== false) AudioFx.drum();
    if (kind === "spotlight") {
      state.spotlight = { uniqueId: effect.uniqueId, until: Date.now() + 10000 };
    }
  }

  function spawnConfetti(x, y, n) {
    for (let i = 0; i < n; i++) {
      particles.push({
        kind: "confetti",
        x, y,
        vx: (Math.random() - 0.5) * 8,
        vy: -Math.random() * 7 - 2,
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.4,
        life: 1,
        color: `hsl(${Math.random() * 360},85%,60%)`,
        w: 6 + Math.random() * 5,
        h: 3 + Math.random() * 3,
      });
    }
  }
  function spawnMoney(x, y, n) {
    for (let i = 0; i < n; i++) {
      particles.push({
        kind: "coin",
        x: x + (Math.random() - 0.5) * 220,
        y: y - Math.random() * 40,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 1.5 + Math.random() * 2.5,
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 0.25,
        life: 1.2,
        r: 7 + Math.random() * 4,
      });
    }
  }
  function spawnGold(x, y, tx, ty, n) {
    for (let i = 0; i < n; i++) {
      particles.push({
        kind: "gold",
        x: x + (Math.random() - 0.5) * 20,
        y: y,
        tx: tx + (Math.random() - 0.5) * 50,
        ty: ty + (Math.random() - 0.5) * 20,
        life: 1,
        delay: i * 0.03,
        r: 6,
      });
    }
  }
  function spawnFirework(x, y) {
    fireworks.push({ x, y, age: 0, color: `hsl(${Math.random() * 360},90%,65%)`, seeds: 28 + Math.floor(Math.random() * 12) });
  }

  function stepEffects(dt) {
    for (const p of particles) {
      p.life -= dt * 0.55;
      if (p.kind === "gold") {
        const k = 1 - Math.max(0, p.life);
        p.drawX = p.x + (p.tx - p.x) * k;
        p.drawY = p.y + (p.ty - p.y) * k - Math.sin(k * Math.PI) * 60;
      } else {
        p.vy += (p.kind === "coin" ? 0.08 : 0.16);
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr || 0;
      }
    }
    particles = particles.filter((p) => p.life > 0);
    for (const f of fireworks) f.age += dt;
    fireworks = fireworks.filter((f) => f.age < 1.2);
  }

  function drawEffects(c, w, h) {
    for (const p of particles) {
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.kind === "confetti") {
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.fillStyle = p.color;
        c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      } else if (p.kind === "coin" || p.kind === "gold") {
        const x = p.drawX ?? p.x;
        const y = p.drawY ?? p.y;
        c.translate(x, y);
        c.rotate(p.rot || 0);
        c.fillStyle = "#e6c35c";
        c.beginPath();
        c.ellipse(0, 0, p.r, p.r * 0.7, 0, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = "#9a6b12";
        c.lineWidth = 1;
        c.stroke();
        c.fillStyle = "#fff3b0";
        c.font = "bold 8px sans-serif";
        c.textAlign = "center";
        c.fillText("₺", 0, 3);
      }
      c.restore();
    }
    for (const f of fireworks) {
      const burst = Math.min(1, f.age / 0.15);
      for (let i = 0; i < f.seeds; i++) {
        const a = (i / f.seeds) * Math.PI * 2;
        const dist = burst * 70 * (0.6 + (i % 5) * 0.1) * (1 - f.age * 0.4);
        c.globalAlpha = Math.max(0, 1 - f.age);
        c.fillStyle = f.color;
        c.beginPath();
        c.arc(f.x + Math.cos(a) * dist, f.y + Math.sin(a) * dist, 2.2, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }
  }

  /* ---------- scene cache ---------- */
  function starField(w, h) {
    const key = w + "x" + h;
    if (caches.stars && caches.starsKey === key) return caches.stars;
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const o = off.getContext("2d");
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h * 0.5;
      const r = Math.random() * 1.4;
      o.fillStyle = `rgba(255,255,230,${0.4 + Math.random() * 0.6})`;
      o.beginPath();
      o.arc(x, y, r, 0, Math.PI * 2);
      o.fill();
    }
    caches.stars = off;
    caches.starsKey = key;
    return off;
  }

  function groundField(w, h, gy) {
    const key = `${w}x${h}-${gy}`;
    if (caches.ground && caches.groundKey === key) return caches.ground;
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const o = off.getContext("2d");
    const grad = o.createLinearGradient(0, gy, 0, h);
    grad.addColorStop(0, "#c48a4a");
    grad.addColorStop(0.4, "#a86c38");
    grad.addColorStop(1, "#6d4024");
    o.fillStyle = grad;
    o.fillRect(0, gy, w, h - gy);
    o.strokeStyle = "rgba(80,40,16,.25)";
    o.lineWidth = 1;
    const cell = 28;
    for (let y = gy; y < h; y += cell * 0.7) {
      const odd = Math.floor((y - gy) / (cell * 0.7)) % 2;
      for (let x = -20 + (odd ? cell / 2 : 0); x < w + 20; x += cell) {
        o.beginPath();
        rounded(o, x, y, cell - 4, cell * 0.6, 4);
        o.fillStyle = `rgba(${160 + ((x * 13 + y * 7) % 40)}, ${90 + ((x + y) % 30)}, ${40 + (x % 20)}, 0.45)`;
        o.fill();
        o.stroke();
      }
    }
    caches.ground = off;
    caches.groundKey = key;
    return off;
  }

  function rounded(c, x, y, w, h, r) {
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /* ---------- layout helpers ---------- */
  function layout() {
    const { w, h } = size();
    const portrait = h >= w * 1.05;
    const dancerN = (state.dancers && state.dancers.length) || 0;
    // Slightly smaller on narrow phones; shrink further as the circle fills.
    let scale = Math.min(w / 430, h / 900, 1.55);
    if (w <= 430) scale *= 0.86;
    scale *= Math.max(0.78, 1 - Math.max(0, dancerN - 8) * 0.03);
    scale = Math.max(0.7, scale);
    const reservedBottom = portrait ? 18 : 16;
    const reservedTop = portrait ? h * 0.31 : h * 0.20;
    const maxFoot = h - reservedBottom - 8;
    // Character height is ~110*scale; ry must clear the couple so front dancers don't overlap them.
    const minRy = 118 * scale;
    const ry = Math.max(minRy, Math.min((maxFoot - reservedTop) * 0.36, portrait ? h * 0.16 : h * 0.22));
    const cy = Math.min(maxFoot - ry - 4, portrait ? h * 0.72 : h * 0.74);
    const bodyW = 52 * scale;
    const minRx = dancerN > 2 ? (bodyW * 0.58) / Math.sin(Math.PI / Math.max(dancerN, 6)) : w * 0.3;
    const rx = Math.min(w * (portrait ? 0.42 : 0.37) - 8, Math.max(minRx, w * (portrait ? 0.38 : 0.32)));
    const gy = cy - ry;
    return { w, h, portrait, cx: w / 2, cy, rx, ry, scale, gy, reservedBottom, reservedTop };
  }

  function dancerAngle(i, n) {
    if (n <= 1) return Math.PI / 2;
    const step = (Math.PI * 2) / n;
    return Math.PI / 2 + step * (i - (n - 1));
  }

  function sortDancers(list) {
    const hid = state.roles.halaybasi?.uniqueId;
    const reserved = new Set(
      [state.roles.gelin, state.roles.damat, state.roles.davulcu, state.roles.zurnaci]
        .filter(Boolean)
        .map((r) => r.uniqueId)
    );
    const arr = list.filter((d) => !reserved.has(d.uniqueId) || d.uniqueId === hid);
    if (hid) {
      arr.sort((a, b) => (a.uniqueId === hid ? 1 : 0) - (b.uniqueId === hid ? 1 : 0) || a.joinedAt - b.joinedAt);
    }
    return arr;
  }

  const posMap = new Map();

  function personPos(uniqueId) {
    if (!uniqueId) return null;
    if (posMap.has(uniqueId)) return posMap.get(uniqueId);
    return null;
  }

  function depthScale(y, cy, ry, scale) {
    const t = (y - (cy - ry)) / Math.max(1, ry * 2);
    return scale * (0.9 + 0.16 * Math.max(0, Math.min(1, t)));
  }

  /* ---------- realistic background ---------- */
  const bgPortrait = new Image();
  bgPortrait.decoding = "async";
  bgPortrait.src = "/assets/village-square-portrait.jpg";
  const bgLandscape = new Image();
  bgLandscape.decoding = "async";
  bgLandscape.src = "/assets/village-square-landscape.jpg";

  function drawCoverImage(c, img, w, h, portrait) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const sc = Math.max(w / iw, h / ih);
    const dw = iw * sc;
    const dh = ih * sc;
    const dx = (w - dw) / 2;
    // Keep the cobblestone plaza visible when cropping.
    const dy = portrait ? (h - dh) / 2 : Math.min(0, h - dh);
    c.drawImage(img, dx, dy, dw, dh);
  }

  function drawBackground(c, w, h, portrait) {
    if (greenScreen) {
      c.fillStyle = "#00FF00";
      c.fillRect(0, 0, w, h);
      return;
    }
    const preferred = portrait ? bgPortrait : bgLandscape;
    const fallback = portrait ? bgLandscape : bgPortrait;
    const img = preferred.complete && preferred.naturalWidth ? preferred
      : fallback.complete && fallback.naturalWidth ? fallback
      : null;
    if (img) {
      drawCoverImage(c, img, w, h, portrait);
    } else {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#0b1026");
      g.addColorStop(0.45, "#2a1848");
      g.addColorStop(0.7, "#5a3a28");
      g.addColorStop(1, "#3a2414");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#3d2a18";
      c.fillRect(0, h * 0.5, w, h * 0.5);
    }
    // Soft vignette for depth; keeps characters readable at the edges.
    const vg = c.createRadialGradient(w * 0.5, h * 0.58, Math.min(w, h) * 0.25, w * 0.5, h * 0.55, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(0.7, "rgba(0,0,0,0.12)");
    vg.addColorStop(1, "rgba(0,0,0,0.42)");
    c.fillStyle = vg;
    c.fillRect(0, 0, w, h);
  }

  /* ---------- detailed human dancers & tags ---------- */
  function normalizeNameToken(s) {
    return String(s || "")
      .toLocaleLowerCase("tr")
      .replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u")
      .replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
      .replace(/[^a-z]+/g, " ")
      .trim()
      .split(/\s+/)[0] || "";
  }

  const FEMALE_NAMES = new Set("ayse elif zeynep selin merve dilara fatma hatice emine meryem hulya gul canan esra pinar sibel leyla derya cemile nuran filiz seda burcu ozlem yasemin melike buse ceren ece irem naz defne asli busra evrim funda gamze hande ilknur jale kamile lale mine necla oya pelin ruya sevil tulay umran yildiz zahide nihal serap sema tuba tugba vildan yeliz zehra zeliha ayla nur nuriye semra songul yagmur elifnur meryem nuray sehriban damla ebru elif su".split(" "));
  const MALE_NAMES = new Set("mehmet ahmet mustafa ali hasan huseyin ibrahim ismail osman yusuf burak emre can murat cem omer orhan kenan kaan emir enes furkan burhan cenk erdem fatih gokhan halil ilker kemal levent musa nihat onur polat recai salih taner ugur volkan yasin zafer baris caner serkan tolga umut yavuz zeki hakan ercan emrecan ahmetcan yusufali adem bakir berk cagri dogan erhan ferhat gokce haluk ihsan kazim mahmut nazim orcun ramazan selim tarik ufuk yigit zafer".split(" "));

  function isFemale(opt) {
    if (opt.kind === "gelin") return true;
    if (opt.kind === "damat") return false;
    const tokens = [opt.name, opt.nickname, opt.uniqueId].flatMap((v) =>
      String(v || "").split(/[\s_]+/).map(normalizeNameToken).filter(Boolean)
    );
    for (const t of tokens) {
      if (FEMALE_NAMES.has(t)) return true;
      if (MALE_NAMES.has(t)) return false;
    }
    const id = opt.uniqueId || opt.name || "";
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h % 2 === 0;
  }

  function skinTone(hue) {
    const pal = ["#f3d0b0", "#e8b896", "#f6d7bc", "#d9a57a", "#f0c4a0", "#eac09a"];
    return pal[Math.abs(hue | 0) % pal.length];
  }

  function hairColor(hue) {
    const pal = ["#2a1a12", "#3d2416", "#1a1210", "#5a3318", "#2c1c14", "#4a2a12"];
    return pal[Math.abs((hue | 0) + 2) % pal.length];
  }

  function clothColors(hue, kind, woman) {
    const h = Math.abs(hue | 0) % 360;
    if (kind === "gelin") {
      return { dress: "#f7f4ef", trim: "#e8d5a0", sash: "#b0152e", veil: "rgba(255,255,255,0.9)", gold: "#d4b24a" };
    }
    if (kind === "damat") {
      return { jacket: "#1a1e2c", pant: "#14161e", shirt: "#f4f0e8", tie: "#8b1e3a", gold: "#d4b24a" };
    }
    return {
      main: `hsl(${h}, 62%, 40%)`,
      dark: `hsl(${h}, 58%, 26%)`,
      light: `hsl(${h}, 60%, 52%)`,
      scarf: `hsl(${(h + 36) % 360}, 58%, 34%)`,
      vest: `hsl(${(h + 330) % 360}, 55%, 28%)`,
      shirt: "#f3efe4",
      salwar: `hsl(${h}, 32%, 28%)`,
      gold: "#d4b24a",
    };
  }

  /* ---------- detailed human dancers ---------- */
  function fillEllipse(c, x, y, rx, ry, fill) {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  }

  function drawLimb(c, x1, y1, x2, y2, width, color) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }

  function personMetrics(x, y, s, phase) {
    const bob = Math.sin(phase) * 2.0 * s;
    const shimmy = Math.sin(phase * 7.2) * 1.7 * s;
    const step = Math.sin(phase);
    const headR = 10.2 * s;
    const headCy = y - 100 * s + bob;
    const headTop = headCy - headR - 1.2 * s;
    const chin = headCy + headR * 0.95;
    const shoulderY = chin + 5.5 * s;
    const waistY = shoulderY + 27 * s;
    const hipY = shoulderY + 36 * s;
    const handY = shoulderY + 16 * s;
    return { bob, shimmy, step, headR, headCy, headTop, chin, shoulderY, waistY, hipY, handY, footY: y };
  }

  function drawPerson(c, opt) {
    const { x, y, scale: s, phase, kind, hue, mendil, highlight, now } = opt;
    const woman = isFemale(opt);
    const m = personMetrics(x, y, s, phase);
    const { shimmy, step, headR, headCy, headTop, chin, shoulderY, waistY, hipY, handY, footY } = m;
    const skin = skinTone(hue);
    const hair = hairColor(hue);
    const col = clothColors(hue, kind, woman);

    const shL = shoulderY + shimmy;
    const shR = shoulderY - shimmy;
    const shX = 13.5 * s;
    const armOut = 24 * s;
    const lx = x - armOut;
    const rxarm = x + armOut;
    const ly = handY + shimmy * 0.4 + Math.cos(phase) * 3 * s;
    const ryarm = handY - shimmy * 0.4 - Math.cos(phase) * 3 * s;

    c.save();

    c.fillStyle = "rgba(0,0,0,0.16)";
    c.beginPath();
    c.ellipse(x, footY + 3 * s, 22 * s, 6.5 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(0,0,0,0.28)";
    c.beginPath();
    c.ellipse(x, footY + 3 * s, 14 * s, 4.2 * s, 0, 0, Math.PI * 2);
    c.fill();

    if (highlight && highlight > now) {
      c.strokeStyle = "rgba(255,230,120,0.9)";
      c.lineWidth = 2.2 * s;
      c.beginPath();
      c.ellipse(x, (headCy + footY) / 2, 28 * s, 58 * s, 0, 0, Math.PI * 2);
      c.stroke();
    }

    const liftL = Math.max(0, step) * 5 * s;
    const liftR = Math.max(0, -step) * 5 * s;
    const footLX = x - 6.5 * s + step * 3.5 * s;
    const footRX = x + 6.5 * s - step * 3.5 * s;
    const footLY = footY - liftL;
    const footRY = footY - liftR;

    if (!woman || kind === "damat") {
      const pant = kind === "damat" ? col.pant : col.salwar;
      c.fillStyle = pant;
      c.strokeStyle = "rgba(0,0,0,0.45)";
      c.lineWidth = Math.max(1, 1.1 * s);
      c.beginPath();
      c.moveTo(x - 2 * s, hipY);
      c.quadraticCurveTo(x - 20 * s, hipY + 20 * s, footLX - 6 * s, footLY - 2 * s);
      c.lineTo(footLX + 6 * s, footLY - 2 * s);
      c.quadraticCurveTo(x - 4 * s, hipY + 16 * s, x, hipY + 4 * s);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(x + 2 * s, hipY);
      c.quadraticCurveTo(x + 20 * s, hipY + 20 * s, footRX + 6 * s, footRY - 2 * s);
      c.lineTo(footRX - 6 * s, footRY - 2 * s);
      c.quadraticCurveTo(x + 4 * s, hipY + 16 * s, x, hipY + 4 * s);
      c.closePath();
      c.fill();
      c.stroke();
      // Light fold so dark şalvar still reads on the dark archway.
      c.strokeStyle = "rgba(255,230,200,0.18)";
      c.lineWidth = Math.max(1, 1.2 * s);
      c.beginPath();
      c.moveTo(x - 7 * s, hipY + 6 * s);
      c.quadraticCurveTo(x - 12 * s, hipY + 22 * s, footLX, footLY - 4 * s);
      c.moveTo(x + 7 * s, hipY + 6 * s);
      c.quadraticCurveTo(x + 12 * s, hipY + 22 * s, footRX, footRY - 4 * s);
      c.stroke();
    }

    c.fillStyle = kind === "gelin" ? "#f0e6d8" : "#1a1410";
    c.beginPath();
    c.ellipse(footLX, footLY + 1 * s, 6.2 * s, 3 * s, 0, 0, Math.PI * 2);
    c.ellipse(footRX, footRY + 1 * s, 6.2 * s, 3 * s, 0, 0, Math.PI * 2);
    c.fill();

    if (kind === "gelin") {
      c.fillStyle = "rgba(255,255,255,0.88)";
      c.beginPath();
      c.moveTo(x, headCy - headR - 4 * s);
      c.quadraticCurveTo(x - 28 * s, chin, x - 22 * s, waistY);
      c.lineTo(x - 8 * s, waistY - 6 * s);
      c.lineTo(x + 8 * s, waistY - 6 * s);
      c.lineTo(x + 22 * s, waistY);
      c.quadraticCurveTo(x + 28 * s, chin, x, headCy - headR - 4 * s);
      c.closePath();
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.95)";
      c.lineWidth = 1.6 * s;
      c.beginPath();
      c.ellipse(x, headCy - 2 * s, headR + 6 * s, headR + 5 * s, 0, Math.PI, 0);
      c.stroke();
    }

    if (kind === "gelin") {
      c.fillStyle = col.dress;
      c.beginPath();
      c.moveTo(x - 10 * s, shoulderY + 4 * s);
      c.lineTo(x + 10 * s, shoulderY + 4 * s);
      c.lineTo(x + 11 * s, waistY);
      c.quadraticCurveTo(x + 30 * s, hipY + 8 * s, x + 24 * s, footY - 5 * s);
      c.lineTo(x - 24 * s, footY - 5 * s);
      c.quadraticCurveTo(x - 30 * s, hipY + 8 * s, x - 11 * s, waistY);
      c.closePath();
      c.fill();
      c.strokeStyle = col.trim;
      c.lineWidth = 1.4 * s;
      c.beginPath();
      c.moveTo(x - 22 * s, footY - 8 * s);
      c.lineTo(x + 22 * s, footY - 8 * s);
      c.stroke();
      c.fillStyle = col.sash;
      c.beginPath();
      c.rect(x - 13 * s, waistY - 3 * s, 26 * s, 7 * s);
      c.fill();
      c.strokeStyle = col.gold;
      c.lineWidth = 1;
      c.strokeRect(x - 13 * s, waistY - 3 * s, 26 * s, 7 * s);
    } else if (kind === "damat") {
      c.fillStyle = col.shirt;
      c.beginPath();
      c.moveTo(x - 10 * s, shoulderY);
      c.lineTo(x + 10 * s, shoulderY);
      c.lineTo(x + 9 * s, waistY + 6 * s);
      c.lineTo(x - 9 * s, waistY + 6 * s);
      c.closePath();
      c.fill();
      c.fillStyle = col.jacket;
      c.beginPath();
      c.moveTo(x - 14 * s, shoulderY - 1 * s);
      c.lineTo(x - 1.5 * s, shoulderY + 2 * s);
      c.lineTo(x - 3 * s, hipY + 2 * s);
      c.lineTo(x - 13 * s, hipY);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(x + 14 * s, shoulderY - 1 * s);
      c.lineTo(x + 1.5 * s, shoulderY + 2 * s);
      c.lineTo(x + 3 * s, hipY + 2 * s);
      c.lineTo(x + 13 * s, hipY);
      c.closePath();
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.12)";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x - 1.5 * s, shoulderY + 2 * s);
      c.lineTo(x - 3 * s, hipY);
      c.moveTo(x + 1.5 * s, shoulderY + 2 * s);
      c.lineTo(x + 3 * s, hipY);
      c.stroke();
      c.fillStyle = col.tie;
      c.beginPath();
      c.moveTo(x - 2 * s, shoulderY + 6 * s);
      c.lineTo(x + 2 * s, shoulderY + 6 * s);
      c.lineTo(x + 1.4 * s, waistY - 2 * s);
      c.lineTo(x, waistY + 2 * s);
      c.lineTo(x - 1.4 * s, waistY - 2 * s);
      c.closePath();
      c.fill();
    } else if (woman) {
      c.fillStyle = col.main;
      c.beginPath();
      c.moveTo(x - 10 * s, shoulderY + 3 * s);
      c.lineTo(x + 10 * s, shoulderY + 3 * s);
      c.lineTo(x + 11 * s, waistY);
      c.quadraticCurveTo(x + 26 * s, hipY + 6 * s, x + 20 * s, footY - 5 * s);
      c.lineTo(x - 20 * s, footY - 5 * s);
      c.quadraticCurveTo(x - 26 * s, hipY + 6 * s, x - 11 * s, waistY);
      c.closePath();
      c.fill();
      c.fillStyle = col.dark;
      c.beginPath();
      c.moveTo(x - 10 * s, shoulderY + 3 * s);
      c.lineTo(x + 10 * s, shoulderY + 3 * s);
      c.lineTo(x + 9 * s, waistY - 1 * s);
      c.lineTo(x - 9 * s, waistY - 1 * s);
      c.closePath();
      c.fill();
      c.strokeStyle = col.gold;
      c.lineWidth = 1.5 * s;
      c.beginPath();
      c.moveTo(x - 18 * s, footY - 8 * s);
      c.lineTo(x + 18 * s, footY - 8 * s);
      c.stroke();
      c.fillStyle = col.gold;
      for (let i = -3; i <= 3; i++) {
        c.beginPath();
        c.arc(x + i * 3.2 * s, waistY + 2 * s, 1.15 * s, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      c.fillStyle = col.shirt;
      c.beginPath();
      c.moveTo(x - 11 * s, shoulderY);
      c.lineTo(x + 11 * s, shoulderY);
      c.lineTo(x + 9 * s, waistY + 4 * s);
      c.lineTo(x - 9 * s, waistY + 4 * s);
      c.closePath();
      c.fill();
      c.fillStyle = col.vest;
      c.beginPath();
      c.moveTo(x - 12 * s, shoulderY);
      c.lineTo(x - 2 * s, shoulderY + 3 * s);
      c.lineTo(x - 4 * s, waistY + 3 * s);
      c.lineTo(x - 12 * s, waistY + 1 * s);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(x + 12 * s, shoulderY);
      c.lineTo(x + 2 * s, shoulderY + 3 * s);
      c.lineTo(x + 4 * s, waistY + 3 * s);
      c.lineTo(x + 12 * s, waistY + 1 * s);
      c.closePath();
      c.fill();
      c.strokeStyle = col.gold;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x - 2 * s, shoulderY + 3 * s);
      c.lineTo(x - 4 * s, waistY + 3 * s);
      c.moveTo(x + 2 * s, shoulderY + 3 * s);
      c.lineTo(x + 4 * s, waistY + 3 * s);
      c.stroke();
      c.fillStyle = col.main;
      c.fillRect(x - 10 * s, waistY - 2 * s, 20 * s, 5 * s);
    }

    drawLimb(c, x - shX, shL, lx, ly, 5.2 * s, skin);
    drawLimb(c, x + shX, shR, rxarm, ryarm, 5.2 * s, skin);
    const sleeve = kind === "damat" ? col.jacket : kind === "gelin" ? col.dress : woman ? col.dark : col.shirt;
    drawLimb(c, x - shX, shL, x - shX - 7 * s, shL + 8 * s, 6.4 * s, sleeve);
    drawLimb(c, x + shX, shR, x + shX + 7 * s, shR + 8 * s, 6.4 * s, sleeve);
    fillEllipse(c, lx, ly, 2.5 * s, 2.3 * s, skin);
    fillEllipse(c, rxarm, ryarm, 2.5 * s, 2.3 * s, skin);

    if (mendil) {
      const mx = rxarm + 6 * s;
      const my = ryarm + Math.sin(phase * 2.4) * 10 * s;
      c.fillStyle = "#e31b3a";
      c.beginPath();
      c.moveTo(rxarm, ryarm);
      c.quadraticCurveTo(mx + 10 * s, my - 8 * s, mx + 2 * s, my + 16 * s);
      c.quadraticCurveTo(mx - 11 * s, my + 2 * s, rxarm, ryarm);
      c.closePath();
      c.fill();
      c.strokeStyle = "#9b1028";
      c.lineWidth = 1;
      c.stroke();
    }

    if (opt.drum) {
      c.save();
      c.translate(x - 22 * s, hipY + 4 * s);
      c.rotate(-0.2);
      c.fillStyle = "#5a2e14";
      c.beginPath();
      c.ellipse(0, 0, 13 * s, 16 * s, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#f3e3bf";
      c.beginPath();
      c.ellipse(0, 0, 10 * s, 13 * s, 0, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#3a1c0c";
      c.lineWidth = 1.2 * s;
      c.stroke();
      c.restore();
      c.strokeStyle = "#c9a06a";
      c.lineWidth = 1.8 * s;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(lx, ly);
      c.lineTo(x - 22 * s, hipY - 2 * s + Math.sin(phase * 8) * 5 * s);
      c.stroke();
    }

    if (opt.zurna) {
      c.save();
      c.translate(x + 7 * s, headCy + 4 * s);
      c.rotate(-0.45 + Math.sin(phase) * 0.08);
      c.fillStyle = "#d4a82a";
      c.fillRect(0, -2 * s, 20 * s, 4 * s);
      c.beginPath();
      c.moveTo(20 * s, -4 * s);
      c.lineTo(29 * s, 0);
      c.lineTo(20 * s, 4 * s);
      c.closePath();
      c.fill();
      c.restore();
    }

    c.fillStyle = skin;
    c.fillRect(x - 3.2 * s, chin - 1 * s, 6.4 * s, 7 * s);

    fillEllipse(c, x, headCy - 1 * s, headR + 1.2 * s, headR + 1.6 * s, hair);
    fillEllipse(c, x, headCy, headR, headR * 1.08, skin);

    if (kind === "gelin") {
      c.fillStyle = hair;
      c.beginPath();
      c.ellipse(x, headCy - 3 * s, headR + 1 * s, headR * 0.7, 0, Math.PI, 0);
      c.fill();
      c.strokeStyle = col.gold;
      c.lineWidth = 1.6 * s;
      c.beginPath();
      c.arc(x, headCy - 1 * s, headR + 1.5 * s, Math.PI * 1.1, Math.PI * 1.9);
      c.stroke();
    } else if (woman) {
      c.fillStyle = col.scarf;
      c.beginPath();
      c.ellipse(x, headCy - 3.2 * s, headR + 3 * s, headR + 1.8 * s, 0, Math.PI, 0);
      c.fill();
      c.beginPath();
      c.moveTo(x + headR * 0.55, headCy + 1 * s);
      c.quadraticCurveTo(x + headR * 1.7, chin + 2 * s, x + headR * 0.7, chin + 11 * s);
      c.quadraticCurveTo(x + headR * 1.1, chin + 2 * s, x + headR * 0.4, headCy + 4 * s);
      c.closePath();
      c.fill();
      c.fillStyle = col.scarf;
      c.beginPath();
      c.ellipse(x, headCy - 4 * s, headR + 0.6 * s, headR * 0.55, 0, Math.PI, 0);
      c.fill();
      c.fillStyle = col.gold;
      for (let i = -3; i <= 3; i++) {
        const a = Math.PI + (i + 3) * (Math.PI / 6);
        c.beginPath();
        c.arc(x + Math.cos(a) * (headR + 1.5 * s), headCy - 2 * s + Math.sin(a) * (headR * 0.15), 1.15 * s, 0, Math.PI * 2);
        c.fill();
      }
    } else {
      c.fillStyle = hair;
      c.beginPath();
      c.ellipse(x, headCy - 3.4 * s, headR + 0.8 * s, headR * 0.72, 0, Math.PI, 0);
      c.fill();
      c.beginPath();
      c.arc(x - headR * 0.85, headCy, headR * 0.45, 0, Math.PI * 2);
      c.arc(x + headR * 0.85, headCy, headR * 0.45, 0, Math.PI * 2);
      c.fill();
    }

    const eyeY = headCy - 1.6 * s;
    const eyeDX = 3.5 * s;
    c.fillStyle = "#fff";
    c.beginPath();
    c.ellipse(x - eyeDX, eyeY, 2.15 * s, 2.35 * s, 0, 0, Math.PI * 2);
    c.ellipse(x + eyeDX, eyeY, 2.15 * s, 2.35 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#2a1c10";
    c.beginPath();
    c.arc(x - eyeDX, eyeY + 0.2 * s, 1.25 * s, 0, Math.PI * 2);
    c.arc(x + eyeDX, eyeY + 0.2 * s, 1.25 * s, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(x - eyeDX - 0.4 * s, eyeY - 0.5 * s, 0.55 * s, 0, Math.PI * 2);
    c.arc(x + eyeDX - 0.4 * s, eyeY - 0.5 * s, 0.55 * s, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = hair;
    c.lineWidth = Math.max(1, 1.15 * s);
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(x - eyeDX - 2.1 * s, eyeY - 3.1 * s);
    c.quadraticCurveTo(x - eyeDX, eyeY - 3.8 * s, x - eyeDX + 2.1 * s, eyeY - 3.0 * s);
    c.moveTo(x + eyeDX - 2.1 * s, eyeY - 3.0 * s);
    c.quadraticCurveTo(x + eyeDX, eyeY - 3.8 * s, x + eyeDX + 2.1 * s, eyeY - 3.1 * s);
    c.stroke();
    c.strokeStyle = "rgba(120,70,50,0.55)";
    c.lineWidth = Math.max(1, 1.05 * s);
    c.beginPath();
    c.moveTo(x, headCy + 0.4 * s);
    c.quadraticCurveTo(x + 1.4 * s, headCy + 3.2 * s, x, headCy + 4.2 * s);
    c.stroke();
    c.strokeStyle = "rgba(140,60,70,0.7)";
    c.beginPath();
    c.arc(x, headCy + 5.4 * s, 2.6 * s, 0.2, Math.PI - 0.2);
    c.stroke();
    c.fillStyle = "rgba(220,90,100,0.18)";
    c.beginPath();
    c.ellipse(x - 5.6 * s, headCy + 3.2 * s, 2.2 * s, 1.5 * s, 0, 0, Math.PI * 2);
    c.ellipse(x + 5.6 * s, headCy + 3.2 * s, 2.2 * s, 1.5 * s, 0, 0, Math.PI * 2);
    c.fill();
    if (!woman && ((hue | 0) % 5 === 0) && kind !== "gelin") {
      c.fillStyle = hair;
      c.beginPath();
      c.ellipse(x - 2.4 * s, headCy + 4.6 * s, 2.6 * s, 1.0 * s, -0.2, 0, Math.PI * 2);
      c.ellipse(x + 2.4 * s, headCy + 4.6 * s, 2.6 * s, 1.0 * s, 0.2, 0, Math.PI * 2);
      c.fill();
    }
    if (woman) {
      c.fillStyle = col.gold || "#d4b24a";
      c.beginPath();
      c.arc(x - headR + 1 * s, chin - 1 * s, 1.2 * s, 0, Math.PI * 2);
      c.arc(x + headR - 1 * s, chin - 1 * s, 1.2 * s, 0, Math.PI * 2);
      c.fill();
    }

    c.restore();
    return { headTop, handY, lx, ly, rx: rxarm, ry: ryarm, footY, s };
  }

  function measureTag(c, name, roleTag, s, canvasW) {
    const fontSize = Math.max(10, Math.round(10.5 * Math.min(s, 1.15)));
    c.font = `700 ${fontSize}px Nunito, system-ui, sans-serif`;
    const av = Math.max(14, Math.min(18, 15 * s));
    const maxText = Math.max(52, Math.min(100, canvasW * 0.26));
    let label = (name || "").slice(0, 14);
    if (c.measureText(label).width > maxText) {
      while (label.length && c.measureText(label + "…").width > maxText) label = label.slice(0, -1);
      label += "…";
    }
    const textW = c.measureText(label).width;
    const roleSize = roleTag ? Math.max(8, fontSize - 1) : 0;
    const innerH = Math.max(av, fontSize + (roleTag ? roleSize + 1 : 0));
    const padX = 4;
    return {
      w: av + 6 + textW + padX * 2,
      h: innerH + 5,
      fontSize,
      av,
      label,
      roleSize,
      padX,
      roleTag: roleTag || "",
    };
  }

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function tagsOverlap(a, b, pad) {
    return (
      a.cx - a.w / 2 < b.cx + b.w / 2 + pad &&
      a.cx + a.w / 2 > b.cx - b.w / 2 - pad &&
      a.top < b.top + b.h + pad &&
      a.top + a.h > b.top - pad
    );
  }

  function resolveTags(specs, canvasW) {
    const boxes = specs.map((sp) => {
      const m = sp.measure;
      return {
        ...sp,
        cx: clamp(sp.preferX, m.w / 2 + 4, canvasW - m.w / 2 - 4),
        top: sp.bottom - m.h - (sp.stagger || 0),
        w: m.w,
        h: m.h,
      };
    });
    for (let pass = 0; pass < 12; pass++) {
      boxes.sort((a, b) => a.cx - b.cx);
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          if (b.cx - a.cx > (a.w + b.w) / 2 + 24) break;
          if (!tagsOverlap(a, b, 4)) continue;
          const need = (a.w + b.w) / 2 + 6 - (b.cx - a.cx);
          if (need > 0) {
            a.cx -= need / 2;
            b.cx += need / 2;
            a.cx = clamp(a.cx, a.w / 2 + 4, canvasW - a.w / 2 - 4);
            b.cx = clamp(b.cx, b.w / 2 + 4, canvasW - b.w / 2 - 4);
          }
          if (tagsOverlap(a, b, 4)) {
            const lift = (a.footY || 0) <= (b.footY || 0) ? a : b;
            lift.top -= 10;
          }
        }
      }
    }
    for (const b of boxes) {
      if (b.top < 8) b.top = 8;
    }
    return boxes;
  }

  function drawNameTagAt(c, box, avatarUrl, highlight) {
    const { cx, top, w, h, measure: m, name } = box;
    const bx = cx - w / 2;
    const by = top;
    c.fillStyle = "rgba(14, 8, 20, 0.86)";
    c.beginPath();
    rounded(c, bx, by, w, h, 10);
    c.fill();
    c.strokeStyle = highlight ? "rgba(240,195,107,0.95)" : "rgba(255,230,180,0.4)";
    c.lineWidth = highlight ? 1.6 : 1;
    c.stroke();

    const img = getAvatar(avatarUrl, name);
    const acx = bx + m.padX + m.av / 2;
    const acy = by + h / 2;
    c.save();
    c.beginPath();
    c.arc(acx, acy, m.av / 2, 0, Math.PI * 2);
    c.closePath();
    c.clip();
    if (img.complete && img.naturalWidth) {
      c.drawImage(img, acx - m.av / 2, acy - m.av / 2, m.av, m.av);
    } else {
      c.fillStyle = "#6a3048";
      c.fill();
    }
    c.restore();
    c.strokeStyle = "rgba(240,195,107,0.75)";
    c.lineWidth = 1;
    c.beginPath();
    c.arc(acx, acy, m.av / 2, 0, Math.PI * 2);
    c.stroke();

    const textX = acx + m.av / 2 + 5;
    c.textAlign = "left";
    c.textBaseline = "middle";
    if (m.roleTag) {
      c.fillStyle = "#fff6e4";
      c.font = `700 ${m.fontSize}px Nunito, system-ui, sans-serif`;
      c.fillText(m.label, textX, acy - m.roleSize * 0.45);
      c.fillStyle = "#f0c36b";
      c.font = `800 ${m.roleSize}px Nunito, system-ui, sans-serif`;
      c.fillText(m.roleTag, textX, acy + m.fontSize * 0.55);
    } else {
      c.fillStyle = "#fff6e4";
      c.font = `700 ${m.fontSize}px Nunito, system-ui, sans-serif`;
      c.fillText(m.label, textX, acy);
    }
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    return top;
  }

  function roundedFill(c, x, y, w, h, r) {
    c.beginPath();
    rounded(c, x, y, w, h, r);
    c.fill();
  }

  function drawBubble(c, x, y, text, s, canvasW) {
    const msg = String(text).slice(0, 26);
    c.font = `700 ${Math.max(10, 11 * Math.min(s, 1.2))}px Nunito, system-ui, sans-serif`;
    const tw = Math.min(170, c.measureText(msg).width);
    const bw = tw + 16;
    const bh = 22;
    const cxb = Math.max(bw / 2 + 4, Math.min((canvasW || size().w) - bw / 2 - 4, x));
    const bx = cxb - bw / 2;
    const by = y - bh - 4;
    c.fillStyle = "rgba(255,248,230,0.96)";
    c.strokeStyle = "rgba(120,40,40,0.45)";
    c.lineWidth = 1;
    c.beginPath();
    rounded(c, bx, by, bw, bh, 8);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(cxb - 6, by + bh);
    c.lineTo(x, by + bh + 7);
    c.lineTo(cxb + 6, by + bh);
    c.closePath();
    c.fill();
    c.fillStyle = "#4a2030";
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillText(msg, cxb, by + 15);
  }

  /* ---------- main scene ---------- */
  function drawFrame(now) {
    const L = layout();
    const { w, h, portrait, cx, cy, rx, ry, scale } = L;
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, w, h);
    drawBackground(ctx, w, h, portrait);

    posMap.clear();

    const actors = [];
    const davul = state.roles.davulcu;
    const zurna = state.roles.zurnaci;
    const musScale = scale * 0.88;
    const dpos = { x: Math.max(86, cx - rx * 0.70), y: cy - ry - 22 * scale };
    const zpos = { x: Math.min(w - 86, cx + rx * 0.70), y: cy - ry - 22 * scale };
    actors.push({
      x: dpos.x, y: dpos.y, scale: musScale, phase: t * 8,
      name: davul?.nickname || "Davulcu", uniqueId: davul?.uniqueId || "__davul",
      avatarUrl: davul?.avatarUrl || "", hue: 25, kind: "musician", drum: true,
      roleTag: "Davulcu", highlight: 0, comment: "",
    });
    posMap.set(davul?.uniqueId || "__davul", dpos);
    actors.push({
      x: zpos.x, y: zpos.y, scale: musScale, phase: t * 7.2,
      name: zurna?.nickname || "Zurnacı", uniqueId: zurna?.uniqueId || "__zurna",
      avatarUrl: zurna?.avatarUrl || "", hue: 48, kind: "musician", zurna: true,
      roleTag: "Zurnacı", highlight: 0, comment: "",
    });
    posMap.set(zurna?.uniqueId || "__zurna", zpos);

    const gelin = state.roles.gelin;
    const damat = state.roles.damat;
    const coupleScale = scale * 1.08;
    const gap = Math.max(64 * coupleScale, 28 * coupleScale + 36 * scale);
    const gpos = { x: cx - gap, y: cy + 6 };
    const mpos = { x: cx + gap, y: cy + 6 };
    actors.push({
      x: gpos.x, y: gpos.y, scale: coupleScale, phase: t * 3,
      name: gelin?.nickname || "Gelin", uniqueId: gelin?.uniqueId || "__gelin",
      avatarUrl: gelin?.avatarUrl || "", hue: 8, kind: "gelin", roleTag: "Gelin",
      highlight: gelin ? Date.now() + 1 : 0, comment: "", now,
    });
    actors.push({
      x: mpos.x, y: mpos.y, scale: coupleScale, phase: t * 3 + 1,
      name: damat?.nickname || "Damat", uniqueId: damat?.uniqueId || "__damat",
      avatarUrl: damat?.avatarUrl || "", hue: 22, kind: "damat", roleTag: "Damat",
      highlight: damat ? Date.now() + 1 : 0, comment: "", now,
    });
    if (gelin) posMap.set(gelin.uniqueId, gpos);
    if (damat) posMap.set(damat.uniqueId, mpos);

    const dancers = sortDancers(state.dancers || []);
    const n = dancers.length;
    const hid = state.roles.halaybasi?.uniqueId;
    const positions = [];
    for (let i = 0; i < n; i++) {
      const ang = dancerAngle(i, Math.max(n, 6));
      const x = cx + Math.cos(ang) * rx;
      const y = cy + Math.sin(ang) * ry + 8;
      const d = dancers[i];
      const ps = depthScale(y, cy, ry, scale);
      const isHead = hid && d.uniqueId === hid;
      const comment = d.commentUntil > now ? d.lastComment : "";
      positions.push({ x, y, ang, i, d, ps });
      posMap.set(d.uniqueId, { x, y });
      actors.push({
        x, y, scale: ps, phase: t * 6 + i * 0.5,
        name: d.nickname, uniqueId: d.uniqueId, avatarUrl: d.avatarUrl,
        hue: d.hue || 20, kind: "dancer",
        comment, highlight: d.highlightUntil,
        mendil: isHead, roleTag: isHead ? "Halaybaşı" : "",
        now, stagger: (i % 2) * 18 + (x < cx ? 4 : 0),
      });
    }

    if (positions.length > 1) {
      ctx.strokeStyle = "rgba(255, 220, 160, 0.45)";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      positions.forEach((p, i) => {
        const hy = p.y - 82 * p.ps;
        i === 0 ? ctx.moveTo(p.x, hy) : ctx.lineTo(p.x, hy);
      });
      ctx.stroke();
    }

    const drawn = [];
    const drawOrder = actors.slice().sort((a, b) => a.y - b.y);
    for (const a of drawOrder) {
      a.now = now;
      const pose = drawPerson(ctx, a);
      drawn.push({ actor: a, pose });
    }

    const specs = drawn.map((d, idx) => {
      const a = d.actor;
      const measure = measureTag(ctx, a.name, a.roleTag, a.scale, w);
      return {
        id: a.uniqueId || idx,
        preferX: a.x,
        bottom: d.pose.headTop - 6,
        measure,
        name: a.name,
        avatarUrl: a.avatarUrl,
        highlight: !!(a.highlight && a.highlight > now),
        comment: a.comment,
        s: a.scale,
        footY: a.y,
        stagger: a.stagger || 0,
      };
    });
    const placed = resolveTags(specs, w);
    for (const box of placed) {
      drawNameTagAt(ctx, box, box.avatarUrl, box.highlight);
      if (box.comment) {
        drawBubble(ctx, box.cx, box.top - 2, box.comment, box.s, w);
      }
    }

    if (!n) {
      ctx.font = "700 14px Nunito, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,246,228,.85)";
      ctx.fillText("Yorum yaz, halaya katıl!", cx, cy + ry + 56 * scale);
    }

    stepEffects(0.016);
    drawEffects(ctx, w, h);

    const sp = state.spotlight;
    if (sp && sp.until > now) {
      const target = personPos(sp.uniqueId) || { x: cx, y: cy };
      ctx.fillStyle = "rgba(0,0,0,.72)";
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(target.x, target.y - 40 * scale, 20, target.x, target.y - 40 * scale, 170 * scale);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(0.55, "rgba(0,0,0,.55)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(255,240,180,.12)";
      ctx.beginPath();
      ctx.arc(target.x, target.y - 40 * scale, 80 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    syncHudTick(now);
  }

  let lastAnn = "";
  function syncHudTick(now) {
    const a = state.announcement;
    const text = a && a.until > now ? a.text : "";
    if (text !== lastAnn) {
      lastAnn = text;
      syncHud();
    }
  }

  function loop(now) {
    drawFrame(now);
    requestAnimationFrame(loop);
  }

  /* ---------- chrome: fullscreen, wake, sound ---------- */
  async function requestWake() {
    try {
      if (!navigator.wakeLock) return;
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    } catch { /* iOS veya izin yok */ }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") requestWake();
  });

  async function toggleFull() {
    const node = document.documentElement;
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        const fn = node.requestFullscreen || node.webkitRequestFullscreen;
        if (fn) await fn.call(node);
      } else {
        const fn = document.exitFullscreen || document.webkitExitFullscreen;
        if (fn) await fn.call(document);
      }
    } catch { /* iOS desteklemez */ }
    AudioFx.unlock();
    requestWake();
  }

  function bumpControls() {
    el.controls.classList.remove("dimmed");
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => el.controls.classList.add("dimmed"), 5000);
  }

  el.btnFull.addEventListener("click", toggleFull);
  el.btnSound.addEventListener("click", () => {
    AudioFx.setEnabled(!AudioFx.enabled);
    el.btnSound.textContent = AudioFx.enabled ? "🔊 Ses" : "🔇 Ses";
    AudioFx.unlock();
  });
  el.btnChroma.addEventListener("click", () => {
    greenScreen = !greenScreen;
    localStorage.setItem("halay_chroma", greenScreen ? "1" : "0");
    el.btnChroma.textContent = greenScreen ? "🟩 Fon açık" : "🟩 Fon";
  });

  canvas.addEventListener("pointerdown", () => {
    bumpControls();
    AudioFx.unlock();
    requestWake();
  });
  el.controls.addEventListener("pointerdown", bumpControls);

  /* ---------- prova drawer ---------- */
  if (adminKey) {
    el.btnProva.hidden = false;
    const gifts = [
      ["Yorum", { type: "chat", comment: "Maşallah! 💃" }],
      ["Katıl", { type: "join" }],
      ["Beğeni +40", { type: "like", count: 40 }],
      ["Takip", { type: "follow" }],
      ["Gül (1)", { type: "gift", giftName: "Rose", coins: 1 }],
      ["Parmak Kalp", { type: "gift", giftName: "Finger Heart", coins: 5 }],
      ["Halaybaşı", { type: "gift", giftName: "Perfume", coins: 10 }],
      ["Zurnacı", { type: "gift", giftName: "Ice Cream Cone", coins: 20 }],
      ["Davulcu", { type: "gift", giftName: "Doughnut", coins: 30 }],
      ["Para saç", { type: "gift", giftName: "Money Gun", coins: 99 }],
      ["Takı tak", { type: "gift", giftName: "Necklace", coins: 100 }],
      ["Havai fişek", { type: "gift", giftName: "Festival", coins: 199 }],
      ["Gelin", { type: "gift", giftName: "Gelin", coins: 499 }],
      ["Damat", { type: "gift", giftName: "Damat", coins: 499 }],
      ["Spot ışığı", { type: "gift", giftName: "Lion", coins: 1000 }],
      ["Demo sahne", { type: "demo" }],
      ["Sıfırla", { type: "reset" }],
    ];
    el.provaBtns.innerHTML = gifts
      .map(([label], i) => `<button type="button" data-i="${i}">${label}</button>`)
      .join("");
    el.provaBtns.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button");
      if (!btn) return;
      const payload = gifts[Number(btn.dataset.i)][1];
      sendTest(payload);
      AudioFx.unlock();
    });
    el.btnProva.addEventListener("click", () => {
      el.drawer.hidden = !el.drawer.hidden;
    });
    document.getElementById("btn-close-prova").addEventListener("click", () => {
      el.drawer.hidden = true;
    });
  }

  function sendTest(payload) {
    if (ws && ws.readyState === 1) {
      const { type: event, ...rest } = payload;
      ws.send(JSON.stringify({ type: "test", event, key: adminKey, ...rest }));
      return;
    }
    fetch("/api/test/event", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Key": adminKey },
      body: JSON.stringify({ ...payload, key: adminKey }),
    }).catch(() => {});
  }

  /* ---------- boot ---------- */
  if (greenScreen) el.btnChroma.textContent = "🟩 Fon açık";
  bumpControls();
  requestWake();
  connectWs();
  requestAnimationFrame(loop);

  document.addEventListener("click", () => AudioFx.unlock(), { once: true });
  document.addEventListener("touchstart", () => AudioFx.unlock(), { once: true });
})();
