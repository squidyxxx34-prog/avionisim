// AVIONISIM — sons synthétisés (WebAudio, aucun fichier)
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.lastCall = 1e9; }
  init(type) {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.6; this.master.connect(c.destination);
      const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      let b = 0; for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 4 + (Math.random() * 2 - 1) * 0.15; }
      const noise = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
      // moteur : oscillateur + bruit filtré
      this.osc = c.createOscillator(); this.osc.type = 'sawtooth';
      this.oscG = c.createGain(); this.oscG.gain.value = 0;
      this.oscF = c.createBiquadFilter(); this.oscF.type = 'lowpass'; this.oscF.frequency.value = 600;
      this.osc.connect(this.oscF).connect(this.oscG).connect(this.master); this.osc.start();
      this.whine = c.createOscillator(); this.whine.type = 'sine'; this.whG = c.createGain(); this.whG.gain.value = 0;
      this.whine.connect(this.whG).connect(this.master); this.whine.start();
      this.rumbleF = c.createBiquadFilter(); this.rumbleF.type = 'bandpass'; this.rumbleF.Q.value = 0.7;
      this.rumbleG = c.createGain(); this.rumbleG.gain.value = 0;
      noise().connect(this.rumbleF).connect(this.rumbleG).connect(this.master);
      this.windF = c.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 800;
      this.windG = c.createGain(); this.windG.gain.value = 0;
      noise().connect(this.windF).connect(this.windG).connect(this.master);
      this.horn = c.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 520;
      this.hornG = c.createGain(); this.hornG.gain.value = 0; this.horn.connect(this.hornG).connect(this.master); this.horn.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.type = type;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.6; if (m && window.speechSynthesis) speechSynthesis.cancel(); }
  thump(v) {
    if (!this.ctx || this.muted) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(90, c.currentTime); o.frequency.exponentialRampToValueAtTime(35, c.currentTime + 0.25);
    g.gain.setValueAtTime(Math.min(1, v), c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.35);
    o.connect(g).connect(this.master); o.start(); o.stop(c.currentTime + 0.4);
  }
  say(t) {
    if (this.muted || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 1.15; u.pitch = 0.8; speechSynthesis.speak(u);
  }
  update(s, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p, v) => p.setTargetAtTime(v, t, 0.08);
    const n = s.n, k = s.inside ? 0.45 : 1;
    if (s.type === 'jet') {
      set(this.oscG.gain, 0); set(this.whine.frequency, 900 + n * 2600); set(this.whG.gain, (0.015 + n * 0.035) * k);
      set(this.rumbleF.frequency, 120 + n * 500); set(this.rumbleG.gain, (0.05 + n * 0.25) * k);
    } else {
      const rpm = s.type === 'turboprop' ? 1700 : 700 + n * 2000;
      set(this.osc.frequency, rpm / 60 * (s.type === 'turboprop' ? 2.5 : 3)); set(this.oscF.frequency, 300 + n * 900);
      set(this.oscG.gain, (0.04 + n * 0.1) * k);
      set(this.whine.frequency, 1800 + n * 1500); set(this.whG.gain, s.type === 'turboprop' ? (0.01 + n * 0.02) * k : 0);
      set(this.rumbleF.frequency, 90 + n * 200); set(this.rumbleG.gain, (0.04 + n * 0.12) * k);
    }
    if (s.crashed) { set(this.oscG.gain, 0); set(this.whG.gain, 0); set(this.rumbleG.gain, 0); }
    const w = Math.min(1, s.tas / 140);
    set(this.windF.frequency, 300 + w * 1800); set(this.windG.gain, w * w * (s.inside ? 0.15 : 0.35) + (s.ground ? Math.min(0.15, s.tas / 300) : 0));
    const blink = (t % 0.5) < 0.3;
    set(this.hornG.gain, s.stall && blink ? 0.06 : s.overspeed && (t % 0.15) < 0.07 ? 0.05 : 0);
    this.horn.frequency.value = s.overspeed ? 900 : 520;
  }
}
