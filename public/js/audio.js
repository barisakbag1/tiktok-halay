/* Procedural short effects only — no copyrighted music. */
const AudioFx = (() => {
  let ctx = null;
  let enabled = true;
  let unlocked = false;

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    return ctx;
  }

  async function unlock() {
    const c = ac();
    if (!c) return;
    try {
      if (c.state === "suspended") await c.resume();
      unlocked = true;
    } catch {
      /* bazı tarayıcılar kullanıcı jesti ister */
    }
  }

  function setEnabled(v) {
    enabled = !!v;
    if (enabled) unlock();
  }

  function isEnabled() {
    return enabled && unlocked;
  }

  function envGain(c, start, dur, peak = 0.2) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    g.connect(c.destination);
    return g;
  }

  function drum() {
    const c = ac();
    if (!isEnabled() || !c) return;
    const t = c.currentTime;
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    osc.connect(envGain(c, t, 0.22, 0.35));
    osc.start(t);
    osc.stop(t + 0.23);

    const buf = c.createBuffer(1, c.sampleRate * 0.08, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 800;
    src.connect(f);
    f.connect(envGain(c, t, 0.08, 0.18));
    src.start(t);
  }

  function confetti() {
    const c = ac();
    if (!isEnabled() || !c) return;
    const t = c.currentTime;
    for (let i = 0; i < 5; i++) {
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.value = 520 + i * 160 + Math.random() * 80;
      o.connect(envGain(c, t + i * 0.04, 0.12, 0.06));
      o.start(t + i * 0.04);
      o.stop(t + i * 0.04 + 0.13);
    }
  }

  function coin() {
    const c = ac();
    if (!isEnabled() || !c) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "square";
    o.frequency.setValueAtTime(980, t);
    o.frequency.exponentialRampToValueAtTime(1480, t + 0.08);
    o.connect(envGain(c, t, 0.14, 0.07));
    o.start(t);
    o.stop(t + 0.15);
  }

  function firework() {
    const c = ac();
    if (!isEnabled() || !c) return;
    const t = c.currentTime;
    const buf = c.createBuffer(1, c.sampleRate * 0.35, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.4);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 400;
    src.connect(f);
    f.connect(envGain(c, t, 0.35, 0.22));
    src.start(t);
  }

  function zurna() {
    const c = ac();
    if (!isEnabled() || !c) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(392, t);
    o.frequency.setValueAtTime(440, t + 0.12);
    o.frequency.setValueAtTime(349, t + 0.24);
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 900;
    f.Q.value = 4;
    o.connect(f);
    f.connect(envGain(c, t, 0.4, 0.05));
    o.start(t);
    o.stop(t + 0.42);
  }

  return { unlock, setEnabled, isEnabled, drum, confetti, coin, firework, zurna, get enabled() { return enabled; } };
})();
