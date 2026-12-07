// AVIONISIM — modèle de vol 6 degrés de liberté
// Repère avion (Three.js) : x = droite, y = haut, -z = avant. Origine au centre de gravité.
import * as THREE from 'three';

export const G = 9.80665, KT = 0.514444, FT = 0.3048;
const D2R = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Vitesse conventionnelle (CAS) <-> vraie (TAS), avec compressibilité
const A0 = 340.294, P0 = 101325;
export function tasToCas(V, atm) {
  const M = V / atm.a, qc = atm.p * (Math.pow(1 + 0.2 * M * M, 3.5) - 1);
  return A0 * Math.sqrt(5 * (Math.pow(qc / P0 + 1, 2 / 7) - 1));
}
export function casToTas(C, atm) {
  const qc = P0 * (Math.pow(1 + 0.2 * (C / A0) ** 2, 3.5) - 1);
  return atm.a * Math.sqrt(5 * (Math.pow(qc / atm.p + 1, 2 / 7) - 1));
}

// Atmosphère standard ISA
export function atmos(h) {
  h = Math.max(-500, h);
  let T, p;
  if (h < 11000) { T = 288.15 - 0.0065 * h; p = 101325 * Math.pow(T / 288.15, 5.2559); }
  else { T = 216.65; p = 22632 * Math.exp(-(h - 11000) / 6341.6); }
  const rho = p / (287.05 * T);
  return { T, p, rho, a: Math.sqrt(1.4 * 287.05 * T), sigma: rho / 1.225 };
}

const AERO = { Cma: -1.0, Cmq: -14, Cmde: 0.5, Clb: -0.09, Clp: -0.48, Clr: 0.1, Clda: 0.06, Cnb: 0.07, Cnr: -0.12, Cndr: 0.035, Cnda: -0.006, Cnp: -0.03, Cyb: -0.45 };

// temporaires (pas d'allocation dans la boucle)
const _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();
const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vh = new THREE.Vector3(), _ld = new THREE.Vector3();
const _Fl = new THREE.Vector3(), _Fw = new THREE.Vector3(), _Ml = new THREE.Vector3(), _Mw = new THREE.Vector3();
const _r = new THREE.Vector3(), _vp = new THREE.Vector3(), _f = new THREE.Vector3(), _fw = new THREE.Vector3(), _sd = new THREE.Vector3();
const _t = new THREE.Vector3(), _wind = new THREE.Vector3(), _Iw = new THREE.Vector3(), _ax = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);

export class Plane {
  constructor(def) {
    this.def = def;
    const a = this.a = Object.assign({}, AERO, def.aero || {});
    if (a.Cm0 === undefined) a.Cm0 = -a.Cma * 0.04;
    this.AR = def.b * def.b / def.S;
    const tl = Math.tan((def.sweep || 0) * D2R);
    this.CLa = 2 * Math.PI * this.AR / (2 + Math.sqrt(this.AR * this.AR * (1 + tl * tl) + 4));
    this.k = 1 / (Math.PI * def.e * this.AR);
    this.c = def.S / def.b;
    this.dry = def.mass - def.fuel;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion(); this.w = new THREE.Vector3();
    this.I = new THREE.Vector3();
    this.eng = Array.from({ length: def.engine.n }, () => ({ n: 0 }));
    this.buildPoints();
    this.reset();
  }

  wingY() { const m = this.def.m; return m.wing === 'high' ? m.r * 0.95 : m.wing === 'mid' ? 0 : -m.r * 0.6; }

  buildPoints() {
    const d = this.def, g = d.gear, m = d.m, h = g.h, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const P = this.pts = [];
    if (g.type === 'tri') {
      P.push({ p: V(0, -h, g.nz), kind: 'nose', steer: true, gear: true });
      P.push({ p: V(-g.track / 2, -h, g.mz), kind: 'main', gear: true });
      P.push({ p: V(g.track / 2, -h, g.mz), kind: 'main', gear: true });
      const tz = d.L / 2 * 0.95;
      P.push({ p: V(0, -h + (tz - g.mz) * Math.tan((d.airliner ? 11 : 14) * D2R), tz), kind: 'tailstrike' });
    } else {
      P.push({ p: V(-g.track / 2, -h, g.mz), kind: 'main', gear: true });
      P.push({ p: V(g.track / 2, -h, g.mz), kind: 'main', gear: true });
      P.push({ p: V(0, g.th, g.tz), kind: 'tail', steer: true, gear: true });
    }
    const wy = this.wingY() + d.b / 2 * Math.tan((m.dih || 0) * D2R);
    P.push({ p: V(-d.b / 2, wy, 0), kind: 'wingtip' }, { p: V(d.b / 2, wy, 0), kind: 'wingtip' });
    P.push({ p: V(0, -m.r * 0.4, -d.L / 2), kind: 'nosecone' });
    P.push({ p: V(0, -m.r * (m.rh || 1), 0), kind: 'belly' }, { p: V(0, -m.r * (m.rh || 1), -d.L * 0.28), kind: 'belly' });
  }

  get mass() { return this.dry + this.fuel; }

  updateInertia() {
    const m = this.mass, d = this.def;
    const roll = m * (0.2 * d.b) ** 2, pitch = m * (0.17 * d.L) ** 2;
    this.I.set(pitch, (roll + pitch) * 0.95, roll);
  }

  reset() {
    this.pos.set(0, 0, 0); this.vel.set(0, 0, 0); this.q.identity(); this.w.set(0, 0, 0);
    this.fuel = this.def.fuel; this.updateInertia();
    this.eng.forEach(e => e.n = 0.05);
    this.flapPos = 0; this.gearPos = 1; this.spoiler = 0; this.de = 0; this.da = 0; this.dr = 0; this.trim = 0;
    this.chute = 0; this.chuteInfl = 0; this.crashed = null; this.onGround = false; this.wow = 0;
    this.airTime = 0; this.t = 0; this.events = []; this.nz = 1; this.peakG = 1; this.tdTimer = -1;
    this.alpha = 0; this.beta = 0; this.ias = 0; this.tas = 0; this.mach = 0; this.stall = 0; this.tailStrike = 0;
    this.agl = 0; this.rev = false; this.thrust = 0; this.fbwI = 0; this.fbwBank = 0; this.fbwGamma = 0;
  }

  // poussée totale (N) pour un régime n (0..1)
  thrustOne(n, V, atm, M) {
    const e = this.def.engine;
    if (this.fuel <= 0) return 0;
    if (e.type === 'jet') return e.thrust * Math.max(n, 0.04) * Math.pow(atm.sigma, 0.9) * (1 - 0.5 * M + 0.25 * M * M);
    const f = e.type === 'turboprop' ? Math.min(1, 1.65 * atm.sigma) : e.turbo ? Math.min(1, atm.sigma / 0.45) : Math.max(0, 1.132 * atm.sigma - 0.132);
    const P = e.power * Math.max(n, 0.03) * f;
    const Ts = e.power / (e.type === 'turboprop' ? 38 : 44), V0 = 0.8 * e.power / Ts;
    return 0.8 * P / Math.sqrt(V * V + V0 * V0);
  }

  flapData() {
    const fl = this.def.flaps, i = Math.min(Math.floor(this.flapPos), fl.length - 1), j = Math.min(i + 1, fl.length - 1), t = this.flapPos - i;
    const L = (k) => fl[i][k] + (fl[j][k] - fl[i][k]) * t;
    return { cl: L('cl'), clmax: L('clmax'), cd: L('cd'), cm: L('cm') };
  }

  liftCoef(al, cl0, clmax) {
    const clmin = this.def.sym ? -clmax : -clmax * 0.7;
    const aS = (clmax - cl0) / this.CLa, aN = (clmin - cl0) / this.CLa, fp = 1.05 * Math.sin(2 * al);
    let cl, sf = 0;
    if (al > aS) { const t = clamp((al - aS) / 0.14, 0, 1); cl = clmax * (1 - t) + fp * t; sf = clamp((al - aS) / 0.1, 0, 1); }
    else if (al < aN) { const t = clamp((aN - al) / 0.14, 0, 1); cl = clmin * (1 - t) + fp * t; sf = clamp((aN - al) / 0.1, 0, 1); }
    else cl = cl0 + this.CLa * al;
    this.aStall = aS;
    return [cl, sf];
  }

  // c : {de, da, dr, throttle, brake, flaps(idx), gearDown, spoiler(0..1), rev, chute}
  step(dt, c, env) {
    if (this.crashed) return;
    const d = this.def, a = this.a, m = this.mass, eT = d.engine.type;
    this.t += dt;

    // --- systèmes
    const fT = clamp(c.flaps, 0, d.flaps.length - 1);
    this.flapPos += clamp(fT - this.flapPos, -dt * 0.4, dt * 0.4);
    if (d.gear.retract) this.gearPos = clamp(this.gearPos + (c.gearDown ? 1 : -1) * dt / (d.airliner ? 7 : 4), 0, 1);
    let spT = c.spoiler * 0.5;
    if (d.airliner && this.onGround && c.throttle < 0.08 && this.tas > 15) spT = 1; // ground spoilers
    this.spoiler += clamp(spT - this.spoiler, -dt, dt);
    const rate = 2.5 * dt;
    this.de += clamp(c.de - this.de, -rate, rate);
    this.da += clamp(c.da - this.da, -rate * 1.4, rate * 1.4);
    this.dr += clamp(c.dr - this.dr, -rate, rate);
    if (c.chute && d.caps && !this.chute) { this.chute = 1; this.events.push({ type: 'caps' }); }

    // --- moteurs
    const atm = this.atm = atmos(this.pos.y);
    const tau = eT === 'jet' ? 1.2 : eT === 'turboprop' ? 0.8 : 0.35;
    for (const e of this.eng) {
      const tgt = this.fuel > 0 ? clamp(c.throttle, 0, 1) : 0;
      const tt = eT === 'jet' ? tau * (1 + 3 * (1 - e.n)) : tau;
      e.n += (tgt - e.n) * Math.min(1, dt / tt);
    }

    // --- aéro
    env.wind(this.pos, this.t, _wind);
    _va.copy(this.vel).sub(_wind);
    _qi.copy(this.q).invert();
    _vb.copy(_va).applyQuaternion(_qi);
    const V = _vb.length();
    this.tas = V; this.mach = V / atm.a; this.ias = tasToCas(V, atm);
    const u = -_vb.z, wv = _vb.y;
    const alpha = this.alpha = V > 0.5 ? Math.atan2(-wv, u) : 0;
    const beta = this.beta = V > 0.5 ? Math.asin(clamp(_vb.x / V, -1, 1)) : 0;
    const qbar = 0.5 * atm.rho * V * V;
    const p = -this.w.z, q = this.w.x, r = -this.w.y;
    const iV = V > 3 ? 1 / (2 * V) : 0;
    const ph = p * d.b * iV, qh = q * this.c * iV, rh = r * d.b * iV;
    const fl = this.flapData();
    let [CL, sf] = this.liftCoef(alpha, d.CL0 + fl.cl, d.CLmax + fl.clmax);
    this.stall = sf;
    CL *= 1 - 0.5 * this.spoiler;
    const hg = Math.max(0.5, this.pos.y - env.height(this.pos.x, this.pos.z));
    this.agl = hg - d.gear.h;
    const ge = (16 * hg / d.b) ** 2, phi = ge / (1 + ge);
    CL *= 1 + 0.15 * (1 - phi); // effet de sol : surcroît de portance (coussin à l'arrondi)
    let CD = d.CD0 + fl.cd + d.gear.cd * this.gearPos + 0.07 * this.spoiler + this.k * phi * CL * CL + 0.5 * beta * beta + 1.2 * Math.sin(alpha) ** 2 * sf;
    const mc = d.mcrit || 0.7;
    if (this.mach > mc) CD += 25 * (this.mach - mc) ** 3;
    const CY = a.Cyb * beta;
    const Cl = a.Clb * beta + a.Clp * (1 - 1.7 * sf) * ph + a.Clr * rh + a.Clda * this.da;
    const Cm = a.Cm0 + a.Cma * alpha + a.Cmq * qh + a.Cmde * clamp(this.de + this.trim, -1, 1) + fl.cm - 0.25 * sf * Math.sign(alpha);
    const Cn = a.Cnb * beta + a.Cnr * rh + a.Cndr * this.dr + a.Cnda * this.da + a.Cnp * ph;

    _vh.copy(_vb).normalize();
    _ld.crossVectors(X, _vh).normalize();
    _Fl.set(0, 0, 0);
    if (V > 0.5) {
      _Fl.addScaledVector(_ld, qbar * d.S * CL).addScaledVector(_vh, -qbar * d.S * CD);
      _Fl.x += qbar * d.S * CY;
    }
    // poussée
    let T = 0;
    for (const e of this.eng) T += this.thrustOne(e.n, V, atm, this.mach);
    const canRev = (d.engine.rev && this.onGround);
    this.rev = c.rev && canRev;
    if (this.rev) T *= -0.4;
    this.thrust = T;
    _Fl.z -= T;

    _Ml.set(qbar * d.S * this.c * Cm, -qbar * d.S * d.b * Cn, -qbar * d.S * d.b * Cl);
    // effets hélice (monomoteur) : couple + souffle hélicoïdal / facteur P
    if (d.engine.n === 1 && eT !== 'jet') {
      const P = d.engine.power * this.eng[0].n;
      const lowV = clamp(1.3 - V / 45, 0, 1.3);
      _Ml.z += P / 700 * lowV;
      _Ml.y += T * d.b * 0.006 * (1 + 4 * Math.max(alpha, 0)) * lowV;
    }
    // décrochage : abattée aléatoire d'une aile
    if (sf > 0) _Ml.z += Math.sin(this.t * 1.7 + Math.sin(this.t * 0.6) * 3) * sf * qbar * d.S * d.b * 0.012;
    // turbulence
    if (env.turb > 0) {
      const k = env.turb * qbar * d.S * d.b * 0.0012;
      _Ml.z += k * Math.sin(this.t * 2.3 + Math.sin(this.t * 0.9) * 2);
      _Ml.x += k * 0.5 * Math.sin(this.t * 1.9 + 1.3);
    }

    _Fw.copy(_Fl).applyQuaternion(this.q);
    _Mw.set(0, 0, 0);

    // parachute CAPS
    if (this.chute) {
      this.chuteInfl = Math.min(1, this.chuteInfl + dt / 2.5);
      const CdA = 2 * m * G / (1.225 * 8.5 * 8.5) * this.chuteInfl;
      const Va = _va.length();
      if (Va > 0.5) {
        _f.copy(_va).multiplyScalar(-0.5 * atm.rho * Va * CdA);
        _r.set(0, d.m.r + 1.5, 0).applyQuaternion(this.q);
        _Fw.add(_f); _t.crossVectors(_r, _f); _Mw.add(_t);
      }
      this.w.multiplyScalar(1 - Math.min(1, dt * 2));
      this.eng.forEach(e => e.n = Math.min(e.n, 0.05));
    }

    // --- contact sol
    let wowCount = 0;
    this.tailStrike = Math.max(0, this.tailStrike - dt);
    const surfType = env.surface(this.pos.x, this.pos.z);
    for (const pt of this.pts) {
      if (pt.gear && this.gearPos < 0.95) continue;
      _r.copy(pt.p).applyQuaternion(this.q);
      const px = this.pos.x + _r.x, pz = this.pos.z + _r.z, py = this.pos.y + _r.y;
      const hT = env.height(px, pz), pen = hT - py;
      if (pen <= 0) continue;
      _vp.crossVectors(this.w.clone().applyQuaternion(this.q), _r).add(this.vel);
      const vn = _vp.y;
      if (pt.gear) {
        const k = m * G / 0.5, cdmp = 2 * (vn < 0 ? 0.4 : 1.1) * Math.sqrt(k * m / 3);
        const Nf = Math.max(0, k * pen - cdmp * vn);
        if (this.airTime > 1 && vn < -0.3) this.touchdown(vn, surfType);
        if (this.crashed) return;
        wowCount++;
        _fw.set(0, 0, -1).applyQuaternion(this.q);
        if (pt.steer) {
          const maxS = (d.airliner ? 8 : 12) + 50 * clamp(1 - this.tas / 25, 0, 1);
          _fw.applyAxisAngle(_ax.set(0, 1, 0).applyQuaternion(this.q), (pt.kind === 'tail' ? 1 : -1) * this.dr * maxS * D2R);
        }
        _fw.y = 0; _fw.normalize();
        _sd.crossVectors(_fw, UP);
        const vl = _vp.dot(_fw), vs = _vp.dot(_sd);
        const muR = (surfType === 'rwy' ? 0.015 : 0.06) + (pt.kind === 'main' ? c.brake * 0.55 : 0);
        const Fl = -clamp(vl * Nf * 4, -muR * Nf, muR * Nf);
        const Fs = -clamp(vs * Nf * 3, -0.8 * Nf, 0.8 * Nf);
        _f.set(0, Nf, 0).addScaledVector(_fw, Fl).addScaledVector(_sd, Fs);
      } else {
        // points durs : bout d'aile, nez, queue, ventre
        const spd = _vp.length();
        if (pt.kind === 'wingtip' || pt.kind === 'nosecone') { if (spd > 8 || vn < -2) return this.crash(pt.kind === 'wingtip' ? 'Bout d\'aile au sol' : 'Impact du nez'); }
        else if (pt.kind === 'tailstrike') { if (vn < -3) return this.crash('Tail strike violent'); if (d.airliner) { if (this.tailStrike <= 0) this.events.push({ type: 'tailstrike' }); this.tailStrike = 1; } }
        else if (pt.kind === 'belly') { if (vn < -3) return this.crash('Impact du fuselage'); if (this.gearPos > 0.95 && vn < -1.5) return this.crash('Train effondré'); }
        if (surfType === 'water') return this.crash('Amerrissage');
        const k = m * G / 0.1, cdmp = 2 * 0.9 * Math.sqrt(k * m / 3);
        const Nf = Math.max(0, k * pen - cdmp * vn);
        _f.set(_vp.x, 0, _vp.z);
        const sh = _f.length();
        _f.multiplyScalar(sh > 0.01 ? -Math.min(0.45 * Nf, sh * Nf * 3) / sh : 0);
        _f.y = Nf;
      }
      _Fw.add(_f); _t.crossVectors(_r, _f); _Mw.add(_t);
    }
    this.onGround = wowCount > 0;
    if (this.onGround) { if (surfType === 'water' && this.tas > 2) return this.crash('Amerrissage'); this.airTime = 0; }
    else this.airTime += dt;

    // facteur de charge
    const nz = _Fw.clone().applyQuaternion(_qi).y / (m * G);
    this.nz += (nz - this.nz) * Math.min(1, dt * 8);
    if (this.tdTimer >= 0) { this.tdTimer += dt; this.peakG = Math.max(this.peakG, this.nz); if (this.tdTimer > 0.6) { this.events.push({ type: 'landing', fpm: this.tdFpm, g: this.peakG, surf: this.tdSurf }); this.tdTimer = -1; } }
    if (!this.onGround && (this.nz > d.nmax * 1.6 || this.nz < -d.nmax * 0.7)) return this.crash('Rupture structurelle (facteur de charge ' + this.nz.toFixed(1) + ' G)');
    if (this.ias > d.vne * KT * 1.3) return this.crash('Rupture structurelle (survitesse)');

    // --- intégration (Euler semi-implicite)
    _Fw.divideScalar(m); _Fw.y -= G;
    this.vel.addScaledVector(_Fw, dt);
    this.pos.addScaledVector(this.vel, dt);
    _Mw.applyQuaternion(_qi); _Ml.add(_Mw);
    const I = this.I;
    _Iw.set(I.x * this.w.x, I.y * this.w.y, I.z * this.w.z);
    _t.crossVectors(this.w, _Iw);
    this.w.x += (_Ml.x - _t.x) / I.x * dt;
    this.w.y += (_Ml.y - _t.y) / I.y * dt;
    this.w.z += (_Ml.z - _t.z) / I.z * dt;
    const wl = this.w.length();
    if (wl > 1e-9) { _dq.setFromAxisAngle(_ax.copy(this.w).divideScalar(wl), wl * dt); this.q.multiply(_dq).normalize(); }

    // carburant
    let ff = 0;
    if (eT === 'jet') ff = Math.abs(T) * 1.6e-5 + this.eng.length * 0.02;
    else for (const e of this.eng) ff += d.engine.power * Math.max(e.n, 0.05) * (eT === 'turboprop' ? 9.5e-8 : 7e-8);
    this.fuelFlow = ff;
    this.fuel = Math.max(0, this.fuel - ff * dt);
  }

  touchdown(vn, surf) {
    if (this.tdTimer >= 0) return;
    const lim = this.chute ? 12 : (this.def.airliner ? 3.6 : 4.2);
    if (-vn > lim * 1.35) return this.crash('Atterrissage trop dur (' + Math.round(vn * 196.85) + ' ft/min)');
    this.tdFpm = vn * 196.85; this.tdSurf = surf; this.tdTimer = 0; this.peakG = this.nz;
  }

  crash(reason) { if (!this.crashed) { this.crashed = reason; this.events.push({ type: 'crash', reason }); } }

  // --- utilitaires d'attitude
  euler() {
    const f = _t.set(0, 0, -1).applyQuaternion(this.q), up = _ax.set(0, 1, 0).applyQuaternion(this.q);
    const pitch = Math.asin(clamp(f.y, -1, 1));
    let hdg = Math.atan2(f.x, -f.z) / D2R; if (hdg < 0) hdg += 360;
    const right = _r.set(1, 0, 0).applyQuaternion(this.q);
    const bank = Math.atan2(-right.y, up.y);
    return { pitch, bank, hdg };
  }

  // place l'avion en vol équilibré : altitude h (m), IAS (kt), cap (deg), pente (deg)
  setTrimmedFlight(pos, hdg, iasKt, gammaDeg = 0) {
    const d = this.def, a = this.a, atm = atmos(pos.y);
    const V = casToTas(iasKt * KT, atm), qbar = 0.5 * atm.rho * V * V, m = this.mass, g = gammaDeg * D2R;
    const fl = this.flapData();
    const CL = m * G * Math.cos(g) / (qbar * d.S);
    const al = (CL - d.CL0 - fl.cl) / this.CLa;
    this.trim = clamp(-(a.Cm0 + a.Cma * al + fl.cm) / a.Cmde, -1, 1);
    this.fbwI = this.trim; this.trim = d.fbw ? 0 : this.trim;
    this.de = d.fbw ? this.fbwI : 0;
    this.pos.copy(pos);
    this.q.setFromEuler(new THREE.Euler(al + g, -hdg * D2R, 0, 'YXZ'));
    this.vel.set(Math.sin(hdg * D2R) * Math.cos(g), Math.sin(g), -Math.cos(hdg * D2R) * Math.cos(g)).multiplyScalar(V);
    const CD = d.CD0 + fl.cd + d.gear.cd * this.gearPos + this.k * CL * CL + (this.def.mcrit && V / atm.a > d.mcrit ? 25 * (V / atm.a - d.mcrit) ** 3 : 0);
    const need = qbar * d.S * CD + m * G * Math.sin(g);
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2, T = this.eng.length * this.thrustOne(mid, V, atm, V / atm.a); if (T < need) lo = mid; else hi = mid; }
    this.eng.forEach(e => e.n = (lo + hi) / 2);
    this.airTime = 5; this.fbwGamma = g;
    return (lo + hi) / 2;
  }
}
