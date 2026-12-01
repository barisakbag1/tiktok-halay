(() => {
  const params = new URLSearchParams(location.search);
  let key = params.get("key") || params.get("adminKey") || sessionStorage.getItem("halay_admin") || "";
  const gate = document.getElementById("gate");
  const panel = document.getElementById("panel");
  const keyInput = document.getElementById("key");
  const logEl = document.getElementById("log");
  const statusEl = document.getElementById("live-status");
  const giftGrid = document.getElementById("gift-grid");
  const nameInput = document.getElementById("fake-name");
  const commentInput = document.getElementById("comment");
  const storedUser = localStorage.getItem("halay_username") || "";
  const username = (params.get("u") || storedUser || "").replace(/^@/, "");

  const gifts = [
    { label: "🌹 Gül (1)", giftName: "Rose", coins: 1 },
    { label: "💕 Parmak Kalp (5)", giftName: "Finger Heart", coins: 5 },
    { label: "🎗️ Halaybaşı (10)", giftName: "Perfume", coins: 10 },
    { label: "🎺 Zurnacı (20)", giftName: "Ice Cream Cone", coins: 20 },
    { label: "🥁 Davulcu (30)", giftName: "Doughnut", coins: 30 },
    { label: "💸 Para saç (99)", giftName: "Money Gun", coins: 99 },
    { label: "🪙 Takı tak (100)", giftName: "Necklace", coins: 100 },
    { label: "🎆 Havai fişek (199)", giftName: "Festival", coins: 199 },
    { label: "👰 Gelin (499)", giftName: "Gelin", coins: 499 },
    { label: "🤵 Damat (499)", giftName: "Damat", coins: 499 },
    { label: "🔦 Spot (1000)", giftName: "Lion", coins: 1000 },
  ];

  giftGrid.innerHTML = gifts
    .map((g, i) => `<button type="button" data-g="${i}">${g.label}</button>`)
    .join("");

  function userPayload() {
    const nickname = nameInput.value.trim();
    if (!nickname) return {};
    const uniqueId = nickname.toLowerCase().replace(/\s+/g, "_").slice(0, 20);
    return { user: { uniqueId, nickname } };
  }

  async function send(payload) {
    const body = { ...payload, ...userPayload(), key };
    const res = await fetch("/api/test/event", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Key": key },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      logEl.textContent = data.error || "İstek reddedildi";
      if (res.status === 401) lock();
      return false;
    }
    logEl.textContent = "Gönderildi: " + (payload.giftName || payload.type);
    return true;
  }

  function showPanel() {
    gate.hidden = true;
    panel.hidden = false;
    sessionStorage.setItem("halay_admin", key);
    const q = new URLSearchParams();
    if (username) q.set("u", username);
    if (key) q.set("key", key);
    document.getElementById("open-game").href = "/?" + q.toString();
  }

  function lock() {
    gate.hidden = false;
    panel.hidden = true;
    sessionStorage.removeItem("halay_admin");
  }

  async function tryEnter(k) {
    key = (k || keyInput.value || "").trim();
    if (!key) return;
    const res = await fetch("/api/admin/ok?key=" + encodeURIComponent(key));
    if (!res.ok) {
      logEl.textContent = "Anahtar hatalı";
      lock();
      return;
    }
    showPanel();
  }

  document.getElementById("btn-enter").addEventListener("click", () => tryEnter());
  keyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") tryEnter();
  });

  document.getElementById("btn-chat").addEventListener("click", () => {
    send({ type: "chat", comment: commentInput.value || "Maşallah!" });
  });
  document.getElementById("btn-demo").addEventListener("click", () => send({ type: "demo" }));
  document.getElementById("btn-reset").addEventListener("click", () => send({ type: "reset" }));
  document.querySelectorAll("[data-ev]").forEach((btn) => {
    btn.addEventListener("click", () => send(JSON.parse(btn.dataset.ev)));
  });
  giftGrid.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button");
    if (!btn) return;
    const g = gifts[Number(btn.dataset.g)];
    send({ type: "gift", giftName: g.giftName, coins: g.coins });
  });

  async function poll() {
    try {
      const r = await fetch("/api/status");
      const s = await r.json();
      const map = {
        live: "Canlı" + (s.username ? " @" + s.username : ""),
        connecting: "TikTok'a bağlanıyor…",
        offline: "Yayın yok, bekleniyor",
        error: "Hata, tekrar denenecek",
        idle: "Kullanıcı adı yok",
      };
      statusEl.textContent = "Durum: " + (map[s.status] || s.status) + (s.dancers ? ` · ${s.dancers} oyuncu` : "");
    } catch {
      statusEl.textContent = "Durum: sunucuya bağlanılamadı";
    }
  }
  setInterval(poll, 4000);
  poll();

  if (key) tryEnter(key);
})();
