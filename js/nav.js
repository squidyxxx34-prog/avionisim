// AVIONISIM — navigation : routes entre aéroports, LNAV/VNAV, capture LOC/GS, arrondi et freinage automatiques
import { AIRPORTS_DB } from './airports.js';
import { toLocal, toLatLon, gcDist, gcBearing, bestLanding, maxRunwayLen, height, FT, NM } from './terrain.js';
import { KT } from './physics.js';
const D2R = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const wrap = (a) => ((a + 540) % 360) - 180;

export function destPoint(lat, lon, brg, dist) {
  const R = 6371000, d = dist / R, b = brg * D2R, p1 = lat * D2R, l1 = lon * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / D2R, ((l2 / D2R + 540) % 360) - 180];
}

// trajets possibles depuis un aéroport pour un avion (autonomie + longueur de piste)
export function routesFrom(depIcao, def) {
  const dep = AIRPORTS_DB.find(a => a.icao === depIcao);
  return AIRPORTS_DB.filter(a => a !== dep).map(a => {
    const nm = gcDist(dep.lat, dep.lon, a.lat, a.lon) / NM, rw = maxRunwayLen(a.icao);
    const time = nm / def.tas + 0.35;
    const ok = nm <= def.range * 0.92 && rw >= def.minRwy;
    return { a, nm, time, ok, why: nm > def.range * 0.92 ? 'autonomie' : rw < def.minRwy ? `piste ${Math.round(rw)} m` : '' };
  }).sort((p, q) => p.nm - q.nm);
}
export const fmtTime = (h) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export class Route {
  constructor(depIcao, destIcao, def, windFrom) {
    this.dep = AIRPORTS_DB.find(a => a.icao === depIcao); this.dest = AIRPORTS_DB.find(a => a.icao === destIcao); this.def = def;
    this.land = bestLanding(destIcao, windFrom, def.minRwy);
    this.thr = [this.land.lat, this.land.lon];
    this.fafNm = def.airliner || def.engine.type === 'jet' ? 10 : 6;
    this.faf = destPoint(this.land.lat, this.land.lon, (this.land.hdg + 180) % 360, this.fafNm * NM);
    const nm = gcDist(this.dep.lat, this.dep.lon, this.dest.lat, this.dest.lon) / NM;
    this.totalNm = nm;
    this.cruiseFt = Math.round(Math.min(def.cruise[0], Math.max(4000 + this.dest.elev, nm * 160 + 3000)) / 1000) * 1000;
    this.phase = 'CRZ'; this.done = false;
  }
  // carburant de mission (kg) : trajet + 30 min / 10 % de réserve
  fuelPlan() { const d = this.def, burn = this.totalNm / d.range * d.fuelMax * 0.9; return Math.min(d.fuelMax, Math.max(d.fuelMax * 0.25, burn * 1.1 + d.fuelMax * 0.1)); }

  // calcul de la navigation ; si `ap` actif en mode NAV, pilote l'avion jusqu'à l'atterrissage
  update(pl, ap, ctl, dt) {
    const d = this.def, [la, lo] = toLatLon(pl.pos.x, pl.pos.z);
    const distNm = gcDist(la, lo, this.dest.lat, this.dest.lon) / NM;
    const fafNmTo = gcDist(la, lo, this.faf[0], this.faf[1]) / NM;
    const brgDest = gcBearing(la, lo, this.dest.lat, this.dest.lon), brgFaf = gcBearing(la, lo, this.faf[0], this.faf[1]);
    const gs = Math.max(30, Math.hypot(pl.vel.x, pl.vel.z) / KT);
    const hdgR = this.land.hdg, dir = [Math.sin(hdgR * D2R), -Math.cos(hdgR * D2R)], perp = [-dir[1], dir[0]];
    const [tx, tz] = toLocal(this.thr[0], this.thr[1]), rx = pl.pos.x - tx, rz = pl.pos.z - tz;
    const along = -(rx * dir[0] + rz * dir[1]), cross = rx * perp[0] + rz * perp[1];
    const thrElev = Math.abs(along) < 30000 ? height(tx, tz) : this.dest.elev * FT;
    const gpAlt = thrElev + d.gear.h + Math.tan(3 * D2R) * (along + 300);
    const ra = pl.pos.y - height(pl.pos.x, pl.pos.z) - d.gear.h;
    const fafAlt = thrElev + Math.tan(3 * D2R) * (this.fafNm * NM + 300);
    const info = { distNm, brg: this.phase === 'CRZ' ? brgFaf : hdgR, brgDest, eta: (fafNmTo + this.fafNm) / gs, phase: this.phase, dest: this.dest.icao, rwy: this.land.id, cruiseFt: this.cruiseFt };
    if (!ap || !ap.on || !ap.nav) { info.phase = this.phase === 'ROLL' || this.phase === 'DONE' ? this.phase : 'NAV'; return this.rollout(info, pl, ctl, cross, hdgR); }

    const vappr = d.vref + 5;
    if (this.phase === 'CRZ') {
      ap.hdg = Math.round(brgFaf);
      const prof = fafAlt + Math.max(0, fafNmTo - 2) / 3 * 1000 * FT; // pente 3:1
      // altitude de sécurité : relief sur les 15 km devant + 1000 ft (hors finale)
      let msa = 0; const fx = Math.sin(brgFaf * D2R), fz = -Math.cos(brgFaf * D2R), lim = Math.min(15000, fafNmTo * NM);
      for (let s = 0; s <= lim; s += 500) msa = Math.max(msa, height(pl.pos.x + fx * s, pl.pos.z + fz * s));
      ap.alt = Math.max(Math.min(this.cruiseFt * FT, prof), msa + 1000 * FT);
      ap.spd = ap.alt > 10000 * FT ? d.cruise[1] : Math.min(fafNmTo < 20 ? vappr + 45 : 250, d.cruise[1]);
      if (fafNmTo < 14 && ctl.flaps < 1 && d.flaps.length > 1) ctl.flaps = 1;
      if (fafNmTo < 2.5 || (along > 0 && along < (this.fafNm + 2) * NM && Math.abs(cross) < 2500 && Math.abs(wrap(pl.euler().hdg - hdgR)) < 75)) this.phase = 'APP';
    } else if (this.phase === 'APP' || this.phase === 'FIN') {
      const k = this.phase === 'FIN' ? 0.035 : 0.02;
      ap.hdg = Math.round((hdgR + clamp(-cross * k, -35, 35) + 360) % 360);
      if (this.phase === 'APP') { ap.alt = Math.max(fafAlt, gpAlt); if (pl.pos.y >= gpAlt - 20 && Math.abs(cross) < 600) { this.phase = 'FIN'; } }
      else { ap.alt = gpAlt; ap.vsT = -Math.tan(3 * D2R) * Math.hypot(pl.vel.x, pl.vel.z) + clamp((gpAlt - pl.pos.y) * 0.12, -2.5, 2.5); }
      ap.spd = this.phase === 'FIN' ? vappr : vappr + 25;
      ctl.gearDown = true;
      if (this.phase === 'FIN' || along < (this.fafNm + 1) * NM) ctl.flaps = Math.max(ctl.flaps, Math.min(d.flaps.length - 1, along < (this.fafNm - 1) * NM ? d.flaps.length - 1 : Math.ceil((d.flaps.length - 1) / 2)));
      const tauF = this.def.airliner ? (this.def.mtow > 75000 ? 4.6 : 3.8) : 2.6;
      if (this.phase === 'FIN' && ra < Math.min(40, tauF * Math.max(1, -pl.vel.y))) this.phase = 'FLARE';
    } else if (this.phase === 'FLARE') {
      const e = pl.euler();
      if (this.p0 === undefined) { this.p0 = e.pitch; this.ra0 = Math.max(ra, 1); }
      const maxP = (this.def.airliner ? 8.5 : 12) * D2R, tau = this.def.airliner ? (this.def.mtow > 75000 ? 4.6 : 3.8) : 2.6;
      const vsT = -Math.max(0.4, Math.max(0, ra) / tau), vs = pl.vel.y;
      const cand = clamp(this.p0 + 0.04 * (vsT - vs), this.p0, maxP);
      this.pT = Math.max(this.pT ?? this.p0, cand); ap.pitchT = this.pT; // on ne rend jamais la main en arrondi
      ap.hdg = Math.round(hdgR); ap.spd = vappr;
      if (vs > 0.2) ap.idle = true;
      if (ra < (this.def.airliner ? 5 : 8)) ap.idle = true;
    }
    info.phase = this.phase;
    return info;
  }
  // roulage après toucher en atterrissage auto : freinage, reverse, tenue d'axe
  rollout(info, pl, ctl, cross, hdgR) {
    if ((this.phase === 'FLARE' || this.phase === 'ROLL') && pl.onGround) {
      this.phase = 'ROLL'; info.phase = 'ROLL';
      const ias = pl.ias / KT, e = pl.euler();
      ctl.throttle = 0; ctl.rev = !!this.def.engine.rev && ias > 60; ctl.brake = ias > 5 ? 0.7 : 1;
      info.yaw = clamp(-cross * 0.04 - wrap(e.hdg - hdgR) * 0.12, -1, 1);
      if (ias < 20) { this.phase = 'DONE'; ctl.rev = false; info.phase = 'DONE'; info.arrived = true; }
    }
    return info;
  }
}
