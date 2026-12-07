// AVIONISIM — lois de commande : direct, fly-by-wire Airbus, pilote auto, assistances
import { G, KT, FT } from './physics.js';
const D2R = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const wrap = (a) => ((a + 540) % 360) - 180;

export class Autopilot {
  constructor() { this.on = false; this.athr = false; this.hdg = 0; this.alt = 0; this.spd = 0; this.iP = 0; this.vsT = null; this.idle = false; this.gs = false; this.flare = false; this.pitchT = null; this.mode = 'HDG'; }
  engage(pl) {
    const e = pl.euler();
    this.on = true; this.athr = true;
    this.hdg = Math.round(e.hdg); this.alt = Math.round(pl.pos.y / FT / 100) * 100 * FT;
    this.spd = Math.round(pl.ias / KT); this.iP = pl.de + pl.trim; this.thr = pl.eng[0].n;
  }
  off() { this.on = false; this.athr = false; this.vsT = null; this.idle = false; this.gs = false; this.flare = false; this.pitchT = null; this.mode = 'HDG'; }
}

// pin : {pitch, roll, yaw} pilote (-1..1, pitch>0 = cabrer) ; renvoie {de, da, dr}
export function computeControls(pl, pin, ap, assists, dt, out) {
  const d = pl.def, e = pl.euler(), V = Math.max(pl.tas, 1);
  const p = -pl.w.z, q = pl.w.x, r = -pl.w.y;
  const gamma = Math.asin(clamp(pl.vel.y / V, -1, 1));
  let de = pin.pitch, da = pin.roll, dr = pin.yaw;

  if (ap.on && ((pl.onGround && pl.airTime === 0) || Math.abs(pin.pitch) > 0.35 || Math.abs(pin.roll) > 0.35)) ap.off();

  if (ap.on) {
    const bankT = clamp(wrap(ap.hdg - e.hdg) * (ap.nav ? (d.mtow > 150000 ? 1.2 : 1.8) : 1.2), -25, 25) * D2R;
    const vsMax = d.airliner || d.engine.type === 'jet' ? 9 : 4;
    const vsT = ap.vsT != null ? ap.vsT : clamp((ap.alt - pl.pos.y) * (ap.gs ? 0.35 : 0.12), -vsMax, vsMax);
    // tenue de pente (flight path) : robuste quelle que soit l'incidence
    const gammaT = Math.asin(clamp(vsT / V, -0.5, 0.5));
    const err = clamp(gammaT - gamma, -0.12, 0.12) * 1;
    if (ap.pitchT != null) { // arrondi : tenue d'assiette
      const pe = clamp(ap.pitchT - e.pitch, -0.15, 0.15);
      const ka = ap.kpa || 4.5;
      ap.iP = clamp(ap.iP + pe * ka * 0.5 * dt, -1, 1);
      de = clamp(ap.iP + pe * ka - q * (1.2 + ka * 0.15) - pl.trim, -1, 1);
    } else {
      const kf = ap.flare ? ap.kf || 3 : 1;
      ap.iP = clamp(ap.iP + err * 1.5 * kf * dt, -1, 1);
      de = clamp(ap.iP + err * 4 * kf - q * 2 - pl.trim, -1, 1);
    }
    da = clamp((bankT - e.bank) * 2 - p * 0.8, -1, 1);
    if (ap.athr) {
      // auto-manette : PI + amortissement sur la tendance de vitesse (inertie des réacteurs)
      const ias = pl.ias / KT, sErr = ap.spd - ias;
      const acc = ap.lastIas !== undefined ? (ias - ap.lastIas) / dt : 0; ap.lastIas = ias;
      ap.accF = (ap.accF || 0) + (acc - (ap.accF || 0)) * Math.min(1, dt * 1.5);
      const jet = d.engine.type === 'jet';
      ap.thr = clamp(ap.thr + sErr * (jet ? 0.006 : 0.012) * dt, 0, 1);
      out.throttle = ap.idle ? 0 : clamp(ap.thr + sErr * (jet ? 0.012 : 0.025) - ap.accF * (jet ? 0.12 : 0.08), 0, 1);
      if (ap.idle) ap.thr = 0;
    }
  } else if (d.fbw && !pl.onGround && pl.airTime > 0.5) {
    // Normal law : commande en taux de roulis / facteur de charge, protections
    let pc;
    if (Math.abs(pin.roll) > 0.05) { pc = pin.roll * 15 * D2R; pl.fbwBank = e.bank; }
    else { const tgt = clamp(pl.fbwBank, -33 * D2R, 33 * D2R); pl.fbwBank = tgt; pc = clamp((tgt - e.bank) * 1.2, -0.26, 0.26); }
    if (e.bank > 67 * D2R) pc = Math.min(pc, -(e.bank - 67 * D2R) * 2);
    if (e.bank < -67 * D2R) pc = Math.max(pc, (-67 * D2R - e.bank) * 2);
    da = clamp((pc - p) * 2.5, -1, 1);
    const turn = G / V * Math.sin(e.bank) * Math.tan(clamp(e.bank, -1.2, 1.2));
    let qc;
    if (Math.abs(pin.pitch) > 0.05) { qc = pin.pitch * 6 * D2R + turn; pl.fbwGamma = gamma; }
    else qc = clamp((pl.fbwGamma - gamma) * 0.9, -0.05, 0.05) + turn;
    const aProt = pl.aStall - 2.5 * D2R;
    if (pl.alpha > aProt) qc = Math.min(qc, (aProt - pl.alpha) * 2);
    if (e.pitch > 30 * D2R) qc = Math.min(qc, (30 * D2R - e.pitch));
    if (e.pitch < -15 * D2R) qc = Math.max(qc, (-15 * D2R - e.pitch));
    const err = qc - q;
    pl.fbwI = clamp(pl.fbwI + err * 2.5 * dt, -1, 1);
    de = clamp(err * 5 + pl.fbwI, -1, 1);
    if (pl.alpha > pl.aStall - 1 * D2R) out.alphaFloor = true;
  } else if (d.fbw) {
    pl.fbwI = 0.15 * pin.pitch; pl.fbwBank = 0; pl.fbwGamma = gamma;
  }

  // assistance stabilité : auto-trim (avions classiques)
  if (assists.stab && !d.fbw && !ap.on && !pl.onGround && Math.abs(pin.pitch) < 0.05 && pl.stall < 0.1) {
    pl.trim = clamp(pl.trim - (q * 1.2 + gamma * 0.05) * dt, -0.6, 0.6);
  }
  // amortisseur de lacet (jets) + conjugaison automatique
  if (d.airliner || d.engine.type === 'jet') dr -= r * 1.5;
  if (assists.rudder && !pl.onGround) dr += pl.beta * 6;
  out.de = clamp(de, -1, 1); out.da = clamp(da, -1, 1); out.dr = clamp(dr, -1, 1);
  return out;
}
