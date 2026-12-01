import express from "express";
import { createServer } from "http";
import { WebSocketServer } from "ws";
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from "tiktok-live-connector";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, "config.json");
const PUBLIC_DIR = path.join(__dirname, "public");

function readConfig() {
  const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  return raw;
}

let config = readConfig();

try {
  fs.watch(CONFIG_PATH, { persistent: false }, () => {
    try {
      config = readConfig();
      game.configVersion = Date.now();
      broadcast({ type: "config", config: publicConfig() });
      console.log("[config] yeniden yüklendi");
    } catch (err) {
      console.error("[config] okunamadı:", err.message);
    }
  });
} catch {
  /* bazı ortamlar watch desteklemez */
}

const PORT = Number(process.env.PORT) || Number(config.port) || 3456;
const ADMIN_KEY = process.env.ADMIN_KEY || config.adminKey || "prova";
const SIGN_API_KEY = process.env.SIGN_API_KEY || process.env.EULER_API_KEY || config.signApiKey || "";

function defaultUsername() {
  return sanitizeUsername(process.env.TIKTOK_USERNAME || config.username || "");
}

function sanitizeUsername(value) {
  if (!value) return "";
  return String(value)
    .trim()
    .replace(/^https?:\/\/(www\.)?tiktok\.com\/@/i, "")
    .replace(/^@/, "")
    .replace(/\/.*$/, "")
    .trim();
}

function publicConfig() {
  return {
    username: tiktok.username || defaultUsername(),
    joinMode: config.joinMode || "comment",
    maxDancers: config.maxDancers || 20,
    greenScreen: !!config.greenScreen,
    sounds: config.sounds !== false,
    showStatus: config.showStatus !== false,
    keyifBarGoal: config.keyifBarGoal || 300,
    gifts: config.gifts || {},
    status: tiktok.status,
    statusMessage: tiktok.message,
    viewerCount: tiktok.viewerCount,
  };
}

function adminOk(req) {
  const key =
    req.get("x-admin-key") ||
    req.query.key ||
    req.body?.key ||
    req.query.adminKey;
  return key && String(key) === String(ADMIN_KEY);
}

function normalizeName(s) {
  return String(s || "")
    .toLocaleLowerCase("tr")
    .trim()
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\s+/g, " ");
}

function avatarOf(user) {
  if (!user) return "";
  return (
    user.profilePictureUrl ||
    user.profilePicture?.url?.[0] ||
    user.profilePicture?.urls?.[0] ||
    user.userAvatar?.url?.[0] ||
    user.avatarThumb?.url?.[0] ||
    user.avatarThumb?.url ||
    user.avatarMedium?.url?.[0] ||
    ""
  );
}

function userInfo(user, fallback = {}) {
  return {
    uniqueId:
      user?.uniqueId ||
      user?.displayId ||
      (user?.userId ? `id${user.userId}` : "") ||
      fallback.uniqueId ||
      "misafir",
    nickname: user?.nickname || user?.uniqueId || user?.displayId || fallback.nickname || "Misafir",
    avatarUrl: avatarOf(user) || fallback.avatarUrl || "",
  };
}

function emptyRoles() {
  return {
    gelin: null,
    damat: null,
    halaybasi: null,
    davulcu: null,
    zurnaci: null,
  };
}

function createGame() {
  return {
    dancers: [],
    roles: emptyRoles(),
    keyif: { current: 0, goal: config.keyifBarGoal || 300 },
    leaderboard: [],
    effects: [],
    announcement: null,
    spotlight: null,
    configVersion: Date.now(),
  };
}

const game = createGame();

const tiktok = {
  username: defaultUsername(),
  status: "idle", // idle | connecting | live | offline | error
  message: "Kullanıcı adı bekleniyor",
  viewerCount: 0,
  connection: null,
  wanted: true,
};

const clients = new Set();

function snapshot() {
  return {
    type: "state",
    state: {
      dancers: game.dancers,
      roles: game.roles,
      keyif: game.keyif,
      leaderboard: game.leaderboard.slice(0, 8),
      announcement: game.announcement,
      spotlight: game.spotlight,
    },
    config: publicConfig(),
  };
}

function broadcast(payload) {
  const data = JSON.stringify(payload);
  for (const ws of clients) {
    if (ws.readyState === 1) {
      try {
        ws.send(data);
      } catch {
        /* yoksay */
      }
    }
  }
}

function broadcastState() {
  broadcast(snapshot());
}

function announce(text, kind = "info", ttl = 4000) {
  game.announcement = { text, kind, until: Date.now() + ttl };
  broadcast({ type: "announcement", announcement: game.announcement });
}

function emitEffect(effect) {
  const payload = { type: "effect", effect: { ...effect, id: Date.now() + Math.random() } };
  broadcast(payload);
}

function findDancer(uniqueId) {
  return game.dancers.find((d) => d.uniqueId === uniqueId);
}

function evictIfNeeded() {
  const max = config.maxDancers || 20;
  if (game.dancers.length <= max) return;
  const protectedIds = new Set(
    Object.values(game.roles)
      .filter(Boolean)
      .map((r) => r.uniqueId)
  );
  const evictable = game.dancers
    .filter((d) => !protectedIds.has(d.uniqueId))
    .sort((a, b) => a.joinedAt - b.joinedAt);
  while (game.dancers.length > max && evictable.length) {
    const old = evictable.shift();
    game.dancers = game.dancers.filter((d) => d.uniqueId !== old.uniqueId);
  }
}

function upsertDancer(user, opts = {}) {
  const u = userInfo(user);
  let dancer = findDancer(u.uniqueId);
  if (!dancer) {
    dancer = {
      uniqueId: u.uniqueId,
      nickname: u.nickname,
      avatarUrl: u.avatarUrl,
      joinedAt: Date.now(),
      highlightUntil: 0,
      lastComment: "",
      commentUntil: 0,
      hue: hashHue(u.uniqueId),
    };
    game.dancers.push(dancer);
    evictIfNeeded();
  } else {
    dancer.nickname = u.nickname || dancer.nickname;
    if (u.avatarUrl) dancer.avatarUrl = u.avatarUrl;
  }
  if (opts.highlight) {
    dancer.highlightUntil = Date.now() + (opts.highlightMs || 6000);
  }
  if (opts.comment) {
    dancer.lastComment = String(opts.comment).slice(0, 80);
    dancer.commentUntil = Date.now() + 6000;
  }
  return dancer;
}

function hashHue(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

function addCoins(user, coins) {
  if (!coins || coins <= 0) return;
  const u = userInfo(user);
  let row = game.leaderboard.find((r) => r.uniqueId === u.uniqueId);
  if (!row) {
    row = { uniqueId: u.uniqueId, nickname: u.nickname, avatarUrl: u.avatarUrl, coins: 0 };
    game.leaderboard.push(row);
  }
  row.coins += coins;
  row.nickname = u.nickname || row.nickname;
  if (u.avatarUrl) row.avatarUrl = u.avatarUrl;
  game.leaderboard.sort((a, b) => b.coins - a.coins);
}

function assignRole(role, user, bid, { protect = false } = {}) {
  const u = userInfo(user);
  const current = game.roles[role];
  if (protect && current && (current.bid || 0) >= bid && current.uniqueId !== u.uniqueId) {
    announce(
      `${current.nickname} ${roleLabel(role)} olarak kalıyor (daha yüksek hediye gerekir)`,
      "info",
      3500
    );
    return false;
  }
  game.roles[role] = { ...u, bid, since: Date.now() };
  upsertDancer(user, { highlight: true, highlightMs: 8000 });
  return true;
}

function roleLabel(role) {
  return (
    {
      gelin: "Gelin",
      damat: "Damat",
      halaybasi: "Halaybaşı",
      davulcu: "Davulcu",
      zurnaci: "Zurnacı",
    }[role] || role
  );
}

function resolveAction(giftName, coins) {
  const gifts = config.gifts || {};
  const norm = normalizeName(giftName);
  let named = null;
  for (const [action, rule] of Object.entries(gifts)) {
    for (const n of rule.names || []) {
      const nn = normalizeName(n);
      if (!nn) continue;
      const exact = norm === nn;
      const giftContainsName = nn.length >= 4 && (norm === nn || norm.startsWith(nn + " ") || norm.endsWith(" " + nn) || norm.includes(" " + nn + " "));
      if (exact || giftContainsName) {
        const score = exact ? 1000 + nn.length : nn.length;
        if (!named || score > named.score) named = { action, score };
      }
    }
  }
  if (named) return named.action;

  let best = null;
  let bestMin = -1;
  for (const [action, rule] of Object.entries(gifts)) {
    const min = Number(rule.minCoins ?? 0);
    if (coins >= min && min > bestMin) {
      best = action;
      bestMin = min;
    } else if (coins >= min && min === bestMin) {
      if (action === "gelin" || action === "damat") {
        /* çakışmayı applyGift çözer */
        if (best !== "gelin" && best !== "damat") best = "coupleRole";
      }
    }
  }
  return best;
}

function pickCoupleRole(user) {
  const g = game.roles.gelin;
  const d = game.roles.damat;
  const id = userInfo(user).uniqueId;
  if (g?.uniqueId === id) return "gelin";
  if (d?.uniqueId === id) return "damat";
  if (!g) return "gelin";
  if (!d) return "damat";
  return (g.bid || 0) <= (d.bid || 0) ? "gelin" : "damat";
}

function applyGift(user, giftName, coins, { giftId } = {}) {
  const action = resolveAction(giftName, coins) || "joinHighlight";
  addCoins(user, coins);
  upsertDancer(user, { highlight: true });

  const event = { action, giftName, coins, user: userInfo(user), giftId };

  switch (action) {
    case "joinHighlight":
      upsertDancer(user, { highlight: true, highlightMs: 7000 });
      emitEffect({ kind: "sparkle", uniqueId: event.user.uniqueId });
      announce(`${event.user.nickname} halaya katıldı! 🌹`, "gift", 2500);
      break;
    case "confetti":
      emitEffect({ kind: "confetti", uniqueId: event.user.uniqueId });
      announce(`${event.user.nickname} konfeti patlattı! 💕`, "gift", 2500);
      break;
    case "halaybasi":
      assignRole("halaybasi", user, coins);
      announce(`${event.user.nickname} HALAYBAŞI oldu! 🎗️`, "role", 4000);
      emitEffect({ kind: "confetti", uniqueId: event.user.uniqueId });
      break;
    case "zurnaci":
      assignRole("zurnaci", user, coins);
      announce(`${event.user.nickname} ZURNACI oldu! 🎺`, "role", 4000);
      break;
    case "davulcu":
      assignRole("davulcu", user, coins);
      announce(`${event.user.nickname} DAVULCU oldu! 🥁`, "role", 4000);
      emitEffect({ kind: "drum", uniqueId: event.user.uniqueId });
      break;
    case "paraSac":
      emitEffect({ kind: "moneyRain", uniqueId: event.user.uniqueId });
      announce(`${event.user.nickname} para saçtı! 💸`, "gift", 4000);
      break;
    case "takiTak":
      emitEffect({ kind: "gold", uniqueId: event.user.uniqueId });
      announce(`${event.user.nickname} gelin-damada takı taktı! 🪙`, "gift", 4000);
      break;
    case "havaiFisek":
      emitEffect({ kind: "fireworks", uniqueId: event.user.uniqueId });
      announce(`${event.user.nickname} havai fişek yaktı! 🎆`, "gift", 4000);
      break;
    case "gelin":
    case "damat":
    case "coupleRole": {
      const role = action === "coupleRole" ? pickCoupleRole(user) : action;
      const ok = assignRole(role, user, coins, { protect: true });
      if (ok) {
        announce(`${event.user.nickname} ${roleLabel(role).toUpperCase()} oldu! 💍`, "role", 5000);
        emitEffect({ kind: "fireworks", uniqueId: event.user.uniqueId });
        emitEffect({ kind: "gold", uniqueId: event.user.uniqueId });
      }
      break;
    }
    case "spotlight":
      game.spotlight = {
        uniqueId: event.user.uniqueId,
        nickname: event.user.nickname,
        until: Date.now() + 10000,
      };
      announce(`Işıklar sönsün, spot yansın! 🔦  ${event.user.nickname}`, "spotlight", 6000);
      emitEffect({ kind: "spotlight", uniqueId: event.user.uniqueId });
      break;
    default:
      upsertDancer(user, { highlight: true });
  }

  broadcast({ type: "gift", ...event });
  broadcastState();
  return action;
}

function handleChat(user, comment) {
  const mode = config.joinMode || "comment";
  if (mode === "comment" || mode === "enter") {
    const isNew = !findDancer(userInfo(user).uniqueId);
    upsertDancer(user, { comment, highlight: isNew, highlightMs: 3000 });
    if (isNew) announce(`${userInfo(user).nickname} halaya katıldı 💃`, "join", 2000);
  } else {
    const existing = findDancer(userInfo(user).uniqueId);
    if (existing) upsertDancer(user, { comment });
  }
  broadcast({
    type: "chat",
    user: userInfo(user),
    comment: String(comment || "").slice(0, 80),
  });
  broadcastState();
}

function handleMember(user) {
  const mode = config.joinMode || "comment";
  if (mode === "enter") {
    upsertDancer(user);
    announce(`${userInfo(user).nickname} halaya katıldı`, "join", 2000);
    broadcastState();
  }
  broadcast({ type: "member", user: userInfo(user) });
}

function handleLike(user, likeCount) {
  const add = Math.max(0, Number(likeCount) || 0);
  if (add <= 0) return;
  game.keyif.goal = config.keyifBarGoal || 300;
  game.keyif.current += add;
  if (game.keyif.current >= game.keyif.goal) {
    game.keyif.current = 0;
    emitEffect({ kind: "fireworks", reason: "keyif" });
    announce("Keyif çubuğu doldu! Havai fişekler! 🎆", "keyif", 4500);
  }
  broadcast({ type: "like", user: userInfo(user), likeCount: add, keyif: game.keyif });
  broadcastState();
}

function handleFollow(user) {
  announce(`${userInfo(user).nickname} takip etti! 💖`, "follow", 3000);
  broadcast({ type: "follow", user: userInfo(user) });
}

function resetGame() {
  Object.assign(game, createGame());
  broadcastState();
}

/* ---------------- TikTok bağlantı döngüsü ---------------- */

let connectLoopRunning = false;

function setTikTokStatus(status, message) {
  tiktok.status = status;
  tiktok.message = message;
  broadcast({ type: "status", status, message, username: tiktok.username, viewerCount: tiktok.viewerCount });
}

async function disconnectTikTok() {
  const conn = tiktok.connection;
  tiktok.connection = null;
  if (conn) {
    try {
      await conn.disconnect();
    } catch {
      try {
        conn.disconnect();
      } catch {
        /* yoksay */
      }
    }
  }
}

function attachTikTokListeners(connection) {
  connection.on(ControlEvent.CONNECTED, (state) => {
    setTikTokStatus("live", `Yayına bağlandı (oda ${state?.roomId || ""})`.trim());
    console.log("[tiktok] bağlandı", tiktok.username, state?.roomId || "");
  });

  connection.on(ControlEvent.DISCONNECTED, () => {
    if (tiktok.status === "live") {
      setTikTokStatus("offline", "Yayın kapandı, yeniden denenecek…");
    }
    console.log("[tiktok] bağlantı koptu");
  });

  connection.on(ControlEvent.ERROR, (err) => {
    const msg = describeTikTokError(err);
    console.error("[tiktok] hata:", msg);
  });

  connection.on(WebcastEvent.CHAT, (data) => {
    handleChat(data.user, data.comment);
  });

  connection.on(WebcastEvent.GIFT, (data) => {
    const giftType = data.giftDetails?.giftType ?? data.giftType;
    if (giftType === 1 && !data.repeatEnd) {
      broadcast({
        type: "giftStreak",
        user: userInfo(data.user),
        giftName: data.giftDetails?.giftName || "Hediye",
        repeatCount: data.repeatCount || 1,
      });
      return;
    }
    const name = data.giftDetails?.giftName || data.extendedGiftInfo?.name || `Hediye #${data.giftId || ""}`;
    const unit =
      data.diamondCount ??
      data.extendedGiftInfo?.diamondCount ??
      data.giftDetails?.diamondCount ??
      0;
    const count = Number(data.repeatCount || 1);
    const coins = Number(unit) * (giftType === 1 ? count : Math.max(1, count));
    applyGift(data.user, name, coins || Number(unit) || 0, { giftId: data.giftId });
  });

  connection.on(WebcastEvent.MEMBER, (data) => {
    handleMember(data.user);
  });

  connection.on(WebcastEvent.LIKE, (data) => {
    handleLike(data.user, data.likeCount || 1);
  });

  connection.on(WebcastEvent.FOLLOW, (data) => {
    handleFollow(data.user);
  });

  connection.on(WebcastEvent.SOCIAL, (data) => {
    const action = String(data.action || data.displayType || "").toLowerCase();
    if (action.includes("follow")) handleFollow(data.user);
  });

  connection.on(WebcastEvent.ROOM_USER, (data) => {
    if (typeof data.viewerCount === "number") {
      tiktok.viewerCount = data.viewerCount;
      broadcast({ type: "viewers", viewerCount: data.viewerCount });
    }
  });

  connection.on(WebcastEvent.STREAM_END, () => {
    setTikTokStatus("offline", "Yayın bitti, yeniden denenecek…");
  });
}

/*
 * tiktok-live-connector 2.5.0 hatası: isSecure() ters yazılmış, bu yüzden
 * www.tiktok.com isteklerini https yerine http:// ile atıyor ve oda kimliği
 * alınamıyor. HTTP istemcisinin getBaseUrl metodunu https'e zorluyoruz.
 */
let httpsPatched = false;
function patchTikTokHttpClient(connection) {
  if (httpsPatched) return;
  try {
    const proto = Object.getPrototypeOf(connection.webClient);
    if (proto && typeof proto.getBaseUrl === "function") {
      proto.getBaseUrl = function (host) {
        if (String(host).includes("://")) return String(host).replace(/\/+$/, "");
        const local = /^(localhost|127\.|\[::1\]|::1)/.test(String(host));
        return `${local ? "http" : "https"}://${host}`;
      };
      httpsPatched = true;
    }
  } catch (err) {
    console.warn("[tiktok] https yaması uygulanamadı:", err?.message || err);
  }
}

function describeTikTokError(err) {
  const parts = [];
  const push = (e) => {
    if (!e) return;
    const m = e?.message || e?.info || String(e);
    if (m && !parts.includes(m)) parts.push(m);
  };
  push(err);
  push(err?.exception);
  const subs = err?.config?.requestErrs || err?.exception?.config?.requestErrs || err?.requestErrs || [];
  for (const sub of subs) push(sub);
  return parts.join(" | ").slice(0, 1500);
}

function classifyTikTokError(err, msg) {
  const name = err?.name || err?.constructor?.name || "";
  if (name === "UserOfflineError" || /isn't online|not online|not live|LIVE_NOT_FOUND|user_not_found/i.test(msg)) {
    return "offline";
  }
  if (/Anonymous access is not available|x-api-key|lack of permission|status 401|status 403|API key/i.test(msg)) {
    return "needKey";
  }
  if (/Rate Limit|status 429|too many/i.test(msg)) return "rateLimit";
  if (/Business plan|pricing/i.test(msg)) return "plan";
  return "other";
}

async function connectLoop() {
  if (connectLoopRunning) return;
  connectLoopRunning = true;
  while (tiktok.wanted) {
    const username = sanitizeUsername(tiktok.username || defaultUsername());
    tiktok.username = username;
    if (!username) {
      setTikTokStatus("idle", "TikTok kullanıcı adı yok. Adresi ?u=kullaniciadi ile açın.");
      await sleep(2500);
      continue;
    }
    if (tiktok.status !== "live") {
      setTikTokStatus("connecting", `@${username} yayınına bağlanılıyor…`);
    }
    // Not: enableExtendedGiftInfo Euler'in ücretli (Business) planını istiyor,
    // bu yüzden kapalı. Hediye adı/değeri zaten giftDetails içinde geliyor.
    const options = { enableExtendedGiftInfo: !!config.extendedGiftInfo };
    if (SIGN_API_KEY) options.signApiKey = SIGN_API_KEY;
    const connection = new TikTokLiveConnection(username, options);
    patchTikTokHttpClient(connection);
    tiktok.connection = connection;
    attachTikTokListeners(connection);
    try {
      await connection.connect();
      while (tiktok.connection === connection && tiktok.wanted) {
        await sleep(2000);
        if (tiktok.status !== "live" && tiktok.connection === connection) {
          break;
        }
      }
    } catch (err) {
      const msg = describeTikTokError(err);
      const kind = classifyTikTokError(err, msg);
      tiktok.lastError = msg;
      tiktok.lastErrorKind = kind;
      tiktok.lastErrorAt = new Date().toISOString();
      if (kind === "offline") {
        setTikTokStatus("offline", `@${username} şu an yayında değil, tekrar denenecek…`);
      } else if (kind === "needKey") {
        setTikTokStatus(
          "error",
          SIGN_API_KEY
            ? "SIGN_API_KEY geçersiz görünüyor. Euler Stream anahtarını kontrol edin."
            : "Bağlantı için ücretsiz Euler Stream anahtarı (SIGN_API_KEY) gerekli."
        );
      } else if (kind === "rateLimit") {
        setTikTokStatus("error", "Bağlantı limiti doldu, biraz sonra tekrar denenecek…");
      } else {
        setTikTokStatus("error", "Bağlantı kurulamadı, tekrar denenecek…");
      }
      console.warn(`[tiktok] bağlanamadı (${kind}):`, msg);
    } finally {
      if (tiktok.connection === connection) {
        await disconnectTikTok();
      }
    }
    const wait = Number(config.retryMs) || 15000;
    await sleep(wait);
  }
  connectLoopRunning = false;
}

function requestWatch(username) {
  const next = sanitizeUsername(username);
  if (!next) return;
  if (next === tiktok.username && (tiktok.status === "live" || tiktok.status === "connecting")) {
    return;
  }
  const changed = next !== tiktok.username;
  tiktok.username = next;
  if (changed) {
    console.log("[tiktok] izlenecek hesap:", next);
    disconnectTikTok().catch(() => {});
    setTikTokStatus("connecting", `@${next} yayınına bağlanılıyor…`);
  }
  if (!connectLoopRunning) connectLoop();
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/* ---------------- HTTP + WS ---------------- */

const app = express();
app.set("trust proxy", true);
app.use(express.json({ limit: "512kb" }));

app.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    status: tiktok.status,
    message: tiktok.message || null,
    username: tiktok.username || null,
    signApiKey: SIGN_API_KEY ? "set" : "missing",
    lastError: tiktok.lastError || null,
    lastErrorKind: tiktok.lastErrorKind || null,
    lastErrorAt: tiktok.lastErrorAt || null,
    clients: clients.size,
    uptime: process.uptime(),
  });
});

app.get("/api/config", (_req, res) => {
  res.json(publicConfig());
});

app.get("/api/admin/ok", (req, res) => {
  if (!adminOk(req)) {
    res.status(401).json({ ok: false });
    return;
  }
  res.json({ ok: true });
});

app.get("/api/status", (_req, res) => {
  res.json({
    status: tiktok.status,
    message: tiktok.message,
    username: tiktok.username,
    viewerCount: tiktok.viewerCount,
    dancers: game.dancers.length,
  });
});

app.get("/api/state", (_req, res) => {
  res.json(snapshot());
});

app.get("/api/avatar", async (req, res) => {
  const name = String(req.query.name || req.query.u || "M");
  const hue = hashHue(name);
  const initial = (name.trim()[0] || "?").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="hsl(${hue},70%,62%)"/>
      <stop offset="100%" stop-color="hsl(${(hue + 40) % 360},75%,42%)"/>
    </linearGradient></defs>
    <circle cx="64" cy="64" r="64" fill="url(#g)"/>
    <text x="64" y="84" text-anchor="middle" font-family="system-ui,sans-serif" font-size="58" font-weight="700" fill="white">${escapeXml(initial)}</text>
  </svg>`;
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(svg);
});

app.get("/api/proxy-avatar", async (req, res) => {
  const url = String(req.query.url || "");
  if (!/^https?:\/\//i.test(url)) {
    res.status(400).end();
    return;
  }
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 TikTokHalay/1.0", Referer: "https://www.tiktok.com/" },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      res.status(404).end();
      return;
    }
    const ctype = r.headers.get("content-type") || "image/jpeg";
    res.setHeader("Content-Type", ctype);
    res.setHeader("Cache-Control", "public, max-age=600");
    const buf = Buffer.from(await r.arrayBuffer());
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

app.post("/api/watch", (req, res) => {
  const username = sanitizeUsername(req.body?.username || req.query.u);
  if (!username) {
    res.status(400).json({ ok: false, error: "kullanıcı adı gerekli" });
    return;
  }
  requestWatch(username);
  res.json({ ok: true, username, status: tiktok.status });
});

app.post("/api/test/event", (req, res) => {
  if (!adminOk(req)) {
    res.status(401).json({ ok: false, error: "Geçersiz anahtar" });
    return;
  }
  try {
    const result = dispatchTestEvent(req.body || {});
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post("/api/test/reset", (req, res) => {
  if (!adminOk(req)) {
    res.status(401).json({ ok: false, error: "Geçersiz anahtar" });
    return;
  }
  resetGame();
  res.json({ ok: true });
});

app.post("/api/test/demo", (req, res) => {
  if (!adminOk(req)) {
    res.status(401).json({ ok: false, error: "Geçersiz anahtar" });
    return;
  }
  seedDemo();
  res.json({ ok: true, state: snapshot().state });
});

app.get("/prova", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "prova.html"));
});

app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

function escapeXml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const FAKE_USERS = [
  { uniqueId: "ayse_demir", nickname: "Ayşe Demir" },
  { uniqueId: "mehmet_k", nickname: "Mehmet K." },
  { uniqueId: "elifyildiz", nickname: "Elif Yıldız" },
  { uniqueId: "can_ozturk", nickname: "Can Öztürk" },
  { uniqueId: "zeynep34", nickname: "Zeynep" },
  { uniqueId: "emrecan", nickname: "Emre Can" },
  { uniqueId: "selin_ak", nickname: "Selin" },
  { uniqueId: "burakg", nickname: "Burak G." },
  { uniqueId: "merveyilmaz", nickname: "Merve Yılmaz" },
  { uniqueId: "ahmetcan", nickname: "Ahmet Can" },
  { uniqueId: "dilaraaa", nickname: "Dilara" },
  { uniqueId: "yusufali", nickname: "Yusuf Ali" },
];

function fakeUser(partial) {
  const base = FAKE_USERS[Math.floor(Math.random() * FAKE_USERS.length)];
  const u = { ...base, ...(partial || {}) };
  if (!u.avatarUrl) u.avatarUrl = `/api/avatar?name=${encodeURIComponent(u.nickname)}`;
  u.profilePictureUrl = u.avatarUrl;
  return u;
}

function dispatchTestEvent(body) {
  const type = body.event || (body.type !== "test" ? body.type : null);
  const user = fakeUser(body.user);
  switch (type) {
    case "chat":
    case "comment":
      handleChat(user, body.comment || body.text || "Maşallah! 💃");
      return { type: "chat", user };
    case "join":
    case "member":
      handleMember({ ...user, _force: true });
      if ((config.joinMode || "comment") !== "enter") {
        upsertDancer(user);
        announce(`${userInfo(user).nickname} halaya katıldı`, "join", 2000);
        broadcastState();
      }
      return { type: "member", user };
    case "like":
      handleLike(user, Number(body.count || body.likeCount || 25));
      return { type: "like" };
    case "follow":
      handleFollow(user);
      return { type: "follow", user };
    case "gift": {
      const name = body.giftName || body.gift || "Rose";
      const coins = Number(body.coins ?? body.diamondCount ?? lookupGiftCoins(name));
      const action = applyGift(user, name, coins);
      return { type: "gift", action, coins, user };
    }
    case "reset":
      resetGame();
      return { type: "reset" };
    case "demo":
      seedDemo();
      return { type: "demo" };
    default:
      throw new Error("Bilinmeyen olay tipi: " + type);
  }
}

function lookupGiftCoins(name) {
  const gifts = config.gifts || {};
  const norm = normalizeName(name);
  for (const rule of Object.values(gifts)) {
    if ((rule.names || []).some((n) => normalizeName(n) === norm)) {
      return rule.minCoins || 1;
    }
  }
  return 1;
}

function seedDemo() {
  resetGame();
  const people = FAKE_USERS.map((u) => fakeUser(u));
  for (const p of people) upsertDancer(p);
  assignRole("gelin", people[0], 499);
  assignRole("damat", people[1], 499);
  assignRole("halaybasi", people[2], 10);
  assignRole("davulcu", people[3], 30);
  assignRole("zurnaci", people[4], 20);
  people[2].lastComment = "Haydi halaya!";
  const d = findDancer(people[2].uniqueId);
  if (d) {
    d.lastComment = "Haydi halaya!";
    d.commentUntil = Date.now() + 20000;
  }
  const d2 = findDancer(people[5].uniqueId);
  if (d2) {
    d2.lastComment = "Maşallah 💕";
    d2.commentUntil = Date.now() + 20000;
  }
  for (const p of people) addCoins(p, 5 + Math.floor(Math.random() * 400));
  game.keyif.current = Math.floor((config.keyifBarGoal || 300) * 0.62);
  announce("Düğün halayı başlıyor! 💃🥁", "info", 4000);
  emitEffect({ kind: "confetti" });
  broadcastState();
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
  clients.add(ws);
  const url = new URL(req.url, "http://localhost");
  const u = sanitizeUsername(url.searchParams.get("u") || url.searchParams.get("username") || "");
  if (u) requestWatch(u);
  ws.send(JSON.stringify(snapshot()));
  ws.on("message", (buf) => {
    let msg;
    try {
      msg = JSON.parse(String(buf));
    } catch {
      return;
    }
    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", status: tiktok.status, message: tiktok.message }));
      return;
    }
    if (msg.type === "hello" || msg.type === "watch") {
      if (msg.username) requestWatch(msg.username);
      ws.send(JSON.stringify(snapshot()));
      return;
    }
    if (msg.type === "test") {
      if (String(msg.key || "") !== String(ADMIN_KEY)) {
        ws.send(JSON.stringify({ type: "error", error: "Geçersiz anahtar" }));
        return;
      }
      try {
        const result = dispatchTestEvent(msg);
        ws.send(JSON.stringify({ type: "testResult", result }));
      } catch (err) {
        ws.send(JSON.stringify({ type: "error", error: err.message }));
      }
    }
  });
  ws.on("close", () => clients.delete(ws));
  ws.on("error", () => clients.delete(ws));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("========================================");
  console.log("  TikTok Halay / Düğün oyunu hazır");
  console.log(`  Oyun : http://localhost:${PORT}/`);
  console.log(`  Prova: http://localhost:${PORT}/prova?key=${ADMIN_KEY}`);
  console.log("========================================");
  if (defaultUsername()) {
    tiktok.username = defaultUsername();
  }
  connectLoop();
});

process.on("SIGTERM", () => {
  tiktok.wanted = false;
  disconnectTikTok().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000);
});
