// AVIONISIM — entrées : clavier, tactile (joystick / manette des gaz / palonnier), inclinaison, manette
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Input {
  constructor(onAction) {
    this.onAction = onAction;
    this.pitch = 0; this.roll = 0; this.yaw = 0; this.throttle = 0; this.brake = 0;
    this.keys = new Set(); this.joy = { x: 0, y: 0, active: false }; this.rud = 0; this.brakeHold = false;
    this.tilt = false; this.tiltRef = null; this.tiltVal = { x: 0, y: 0 };
    this.look = { yaw: 0, pitch: 0 }; this.orbit = { yaw: 0, pitch: 0.25, dist: 1 };
    this.setupKeys(); this.setupTouch(); this.setupLook();
  }

  setupKeys() {
    const map = { KeyF: 'flapsDn', KeyY: 'flapsUp', KeyG: 'gear', KeyC: 'view', KeyP: 'pause', KeyH: 'ap', KeyN: 'spoiler', KeyT: 'rev', KeyK: 'caps', Escape: 'menu', BracketLeft: 'trimDn', BracketRight: 'trimUp', KeyM: 'mute', KeyR: 'reset', KeyI: 'pfd', Enter: 'chat' };
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (!e.repeat && map[e.code]) { this.onAction(map[e.code]); }
      if (e.code === 'Digit0') this.throttle = 1; else if (/^Digit[1-9]$/.test(e.code)) this.throttle = (+e.code.slice(5)) / 10;
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  setupTouch() {
    const joy = document.getElementById('joy'), knob = document.getElementById('knob');
    const thr = document.getElementById('thr'), thrKnob = document.getElementById('thrKnob'), thrFill = document.getElementById('thrFill');
    const rud = document.getElementById('rud'), rudKnob = document.getElementById('rudKnob');
    this.ui = { thrKnob, thrFill, rudKnob, knob };
    const drag = (el, fn, end) => {
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); el._id = e.pointerId; fn(e); e.preventDefault(); });
      el.addEventListener('pointermove', (e) => { if (el._id === e.pointerId) fn(e); });
      const up = (e) => { if (el._id === e.pointerId) { el._id = null; end && end(); } };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
    drag(joy, (e) => {
      const r = joy.getBoundingClientRect(), R = r.width / 2;
      let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      this.joy = { x, y, active: true }; knob.style.transform = `translate(${x * R * 0.6}px,${y * R * 0.6}px)`;
    }, () => { this.joy = { x: 0, y: 0, active: false }; knob.style.transform = ''; });
    drag(thr, (e) => { const r = thr.getBoundingClientRect(); this.throttle = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); });
    drag(rud, (e) => { const r = rud.getBoundingClientRect(); this.rud = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1); }, () => { this.rud = 0; });
    document.querySelectorAll('[data-act]').forEach(b => {
      const a = b.dataset.act;
      if (a === 'brake') {
        b.addEventListener('pointerdown', (e) => { this.brakeHold = true; b.classList.add('on'); e.preventDefault(); });
        const up = () => { this.brakeHold = false; b.classList.remove('on'); };
        b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
      } else b.addEventListener('click', (e) => { e.stopPropagation(); this.onAction(a); });
    });
  }

  setupLook() {
    const cv = document.getElementById('gl');
    let last = null, id = null, pinch = null;
    cv.addEventListener('pointerdown', (e) => { id = e.pointerId; last = { x: e.clientX, y: e.clientY }; });
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || !last) return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y; last = { x: e.clientX, y: e.clientY };
      this.look.yaw = clamp(this.look.yaw - dx * 0.006, -2.6, 2.6); this.look.pitch = clamp(this.look.pitch - dy * 0.005, -1.0, 1.2);
      this.orbit.yaw -= dx * 0.008; this.orbit.pitch = clamp(this.orbit.pitch + dy * 0.006, -0.3, 1.4);
    });
    const end = () => { id = null; last = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('dblclick', () => { this.look.yaw = 0; this.look.pitch = 0; });
    cv.addEventListener('wheel', (e) => { this.orbit.dist = clamp(this.orbit.dist * (e.deltaY > 0 ? 1.1 : 0.9), 0.4, 4); }, { passive: true });
    cv.addEventListener('touchstart', (e) => { if (e.touches.length === 2) pinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }, { passive: true });
    cv.addEventListener('touchmove', (e) => { if (e.touches.length === 2 && pinch) { const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); this.orbit.dist = clamp(this.orbit.dist * pinch / d, 0.4, 4); pinch = d; } }, { passive: true });
  }

  async enableTilt(on) {
    this.tilt = on; this.tiltRef = null;
    if (!on) return;
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') { this.tilt = false; return; } } catch { this.tilt = false; return; }
    }
    if (!this._tiltBound) {
      this._tiltBound = true;
      addEventListener('deviceorientation', (e) => {
        if (!this.tilt || e.beta == null) return;
        const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
        let roll, pitch;
        if (ang === 90) { roll = e.beta; pitch = -e.gamma; } else if (ang === -90 || ang === 270) { roll = -e.beta; pitch = e.gamma; } else { roll = e.gamma; pitch = e.beta; }
        if (!this.tiltRef) this.tiltRef = { roll, pitch };
        this.tiltVal.x = clamp((roll - this.tiltRef.roll) / 30, -1, 1);
        this.tiltVal.y = clamp((pitch - this.tiltRef.pitch) / 25, -1, 1);
      });
    }
  }

  update(dt) {
    const k = this.keys, ramp = (cur, tgt, r) => cur + clamp(tgt - cur, -r * dt, r * dt);
    let tp = 0, tr = 0, ty = 0;
    if (k.has('ArrowDown') || k.has('KeyS')) tp += 1;
    if (k.has('ArrowUp') || k.has('KeyW')) tp -= 1;
    if (k.has('ArrowLeft') || k.has('KeyA')) tr -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) tr += 1;
    if (k.has('KeyQ') || k.has('KeyZ')) ty -= 1;
    if (k.has('KeyE') || k.has('KeyX')) ty += 1;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('Equal') || k.has('NumpadAdd') || k.has('PageUp')) this.throttle = clamp(this.throttle + dt * 0.5, 0, 1);
    if (k.has('ControlLeft') || k.has('ControlRight') || k.has('Minus') || k.has('NumpadSubtract') || k.has('PageDown')) this.throttle = clamp(this.throttle - dt * 0.5, 0, 1);
    this.brake = (k.has('KeyB') || k.has('Space') || this.brakeHold) ? 1 : 0;
    // tactile / inclinaison
    if (this.joy.active) { tp = this.joy.y; tr = this.joy.x; }
    if (this.tilt) { tp = this.tiltVal.y; tr = this.tiltVal.x; }
    if (this.invert && (this.joy.active || this.tilt)) tp = -tp;
    if (this.rud) ty = this.rud;
    // manette (Gamepad API)
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (gp) {
      const dz = (v) => Math.abs(v) < 0.08 ? 0 : v;
      if (dz(gp.axes[0]) || dz(gp.axes[1])) { tr = dz(gp.axes[0]); tp = dz(gp.axes[1]); }
      if (dz(gp.axes[2])) ty = dz(gp.axes[2]);
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      if (b(7)) this.throttle = clamp(this.throttle + dt * 0.5, 0, 1);
      if (b(6)) this.throttle = clamp(this.throttle - dt * 0.5, 0, 1);
      if (b(4)) this.brake = 1;
      this._gpPrev = this._gpPrev || [];
      [[0, 'flapsDn'], [1, 'flapsUp'], [2, 'gear'], [3, 'view'], [9, 'pause']].forEach(([i, a]) => { if (b(i) && !this._gpPrev[i]) this.onAction(a); this._gpPrev[i] = b(i); });
    }
    const analog = this.joy.active || this.tilt || gp;
    // courbe exponentielle pour la précision
    const expo = (v) => Math.sign(v) * (0.35 * Math.abs(v) + 0.65 * v * v);
    this.pitch = analog ? expo(tp) : ramp(this.pitch, tp * 0.8, 2.2);
    this.roll = analog ? expo(tr) : ramp(this.roll, tr * 0.9, 3);
    this.yaw = (this.rud || gp) ? ty : ramp(this.yaw, ty, 3);
    // affichage tactile
    this.ui.thrKnob.style.bottom = `calc(${this.throttle * 100}% - 18px)`;
    this.ui.thrFill.style.height = `${this.throttle * 100}%`;
    this.ui.rudKnob.style.left = `calc(${(this.yaw + 1) * 50}% - 18px)`;
  }
}
