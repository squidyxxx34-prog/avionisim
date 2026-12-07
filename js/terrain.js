// AVIONISIM — terrain réel (tuiles d'élévation Terrarium / AWS Open Data) + vrais aéroports
// Repère local : x = est, z = sud (-z = nord), y = altitude (m). Origine = aéroport choisi.
import { AIRPORTS_DB } from './airports.js';

export const FT = 0.3048;
const D2R = Math.PI / 180;
const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
export const IN = { size: 64000, n: 384 }, OUT = { size: 200000, n: 160 };
IN.step = IN.size / IN.n; OUT.step = OUT.size / OUT.n;

export const T = { ref: { lat: 0, lon: 0 }, H: null, W: null, HO: null, airports: [], runways: [], real: false, ready: false };
let kx = 111320, kz = 110540;

export function toLocal(lat, lon) { return [(lon - T.ref.lon) * kx, -(lat - T.ref.lat) * kz]; }
export function toLatLon(x, z) { return [T.ref.lat - z / kz, T.ref.lon + x / kx]; }
function setRef(lat, lon) {
  T.ref = { lat, lon }; const p = lat * D2R;
  kz = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
  kx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p);
}

// --- bruit (relief de secours hors ligne)
function hash(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x, y, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// --- tuiles Terrarium
const lonToX = (lon, z) => (lon + 180) / 360 * 2 ** z;
const latToY = (lat, z) => { const r = lat * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
function loadTile(z, x, y) {
  return new Promise((res) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    const to = setTimeout(() => res(null), 15000);
    img.onload = () => {
      clearTimeout(to);
      try {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
        for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        res(h);
      } catch { res(null); }
    };
    img.onerror = () => { clearTimeout(to); res(null); };
    img.src = `${TILE_URL}${z}/${x}/${y}.png`;
  });
}
async function makeSampler(z, half) {
  const [la0] = toLatLon(0, half), [la1] = toLatLon(0, -half), [, lo0] = toLatLon(-half, 0), [, lo1] = toLatLon(half, 0);
  const x0 = Math.floor(lonToX(lo0, z)), x1 = Math.floor(lonToX(lo1, z)), y0 = Math.floor(latToY(la1, z)), y1 = Math.floor(latToY(la0, z));
  const jobs = [], tiles = new Map();
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) jobs.push(loadTile(z, tx, ty).then(h => { if (h) tiles.set(tx + ',' + ty, h); }));
  await Promise.all(jobs);
  if (tiles.size < jobs.length * 0.6) return null;
  const px = (ix, iy) => { const t = tiles.get((ix >> 8) + ',' + (iy >> 8)); return t ? t[(iy & 255) * 256 + (ix & 255)] : 0; };
  return (lat, lon) => {
    const fx = lonToX(lon, z) * 256 - 0.5, fy = latToY(lat, z) * 256 - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const a = px(ix, iy), b = px(ix + 1, iy), c = px(ix, iy + 1), d = px(ix + 1, iy + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

// --- aéroports / pistes
function makeRunway(ap, r) {
  const [x1, z1] = toLocal(r.p[0], r.p[1]), [x2, z2] = toLocal(r.p[2], r.p[3]);
  const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), dir = [dx / len, dz / len], perp = [-dir[1], dir[0]];
  let hdg = Math.atan2(dx, -dz) / D2R; if (hdg < 0) hdg += 360;
  return { ap, l: r.l, h: r.h, x1, z1, x2, z2, cx: (x1 + x2) / 2, cz: (z1 + z2) / 2, len, wid: r.w, dir, perp, hdg, e1: r.e[0] * FT, e2: r.e[1] * FT };
}
export function rwyLocal(rw, x, z) { const dx = x - rw.x1, dz = z - rw.z1; return [dx * rw.dir[0] + dz * rw.dir[1], dx * rw.perp[0] + dz * rw.perp[1]]; }
export const rwyElev = (rw, al) => rw.e1 + (rw.e2 - rw.e1) * Math.min(1, Math.max(0, al / rw.len));

function procHeight(x, z, base) {
  let h = base + fbm(x * 0.00011 + 3.1, z * 0.00011 - 1.7) * 380;
  h += Math.max(0, fbm(x * 0.00006 - 7, z * 0.00006 + 2, 3)) * 2200 * (ridged(x * 0.00018, z * 0.00018));
  return h;
}
function ridged(x, y) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < 5; i++) { s += a * (1 - Math.abs(vnoise(x * f + 17, y * f - 9))); f *= 2.1; a *= 0.5; } return s; }

function flatten(grid, n, step, size) {
  const R = n + 1;
  for (const ap of T.airports) {
    const rws = T.runways.filter(r => r.ap === ap);
    const sloped = rws.some(r => Math.abs(r.e1 - r.e2) > 12);
    if (!sloped) {
      const cx = rws.reduce((s, r) => s + r.cx, 0) / rws.length, cz = rws.reduce((s, r) => s + r.cz, 0) / rws.length;
      let rad = 0; for (const r of rws) rad = Math.max(rad, Math.hypot(r.x1 - cx, r.z1 - cz), Math.hypot(r.x2 - cx, r.z2 - cz));
      rad += rws.some(r => r.len > 1500) ? 600 : 250;
      const el = ap.elev * FT;
      ap.cx = cx; ap.cz = cz; ap.rad = rad;
      forArea(cx, cz, rad + 1400, n, step, size, (k, x, z) => { const t = sstep(rad, rad + 1400, Math.hypot(x - cx, z - cz)); grid[k] = el + (grid[k] - el) * t; });
    } else { ap.cx = rws[0].cx; ap.cz = rws[0].cz; ap.rad = rws[0].len / 2 + 150; }
    for (const rw of rws) {
      forArea(rw.cx, rw.cz, rw.len / 2 + 900, n, step, size, (k, x, z) => {
        const [al, cr] = rwyLocal(rw, x, z);
        const dA = Math.max(0, Math.max(-al, al - rw.len) - 250), dC = Math.max(0, Math.abs(cr) - (rw.wid / 2 + 110));
        const t = sstep(0, 550, Math.hypot(dA, dC)), tg = rwyElev(rw, al);
        grid[k] = tg + (grid[k] - tg) * t;
      });
    }
  }
}
function forArea(cx, cz, rad, n, step, size, fn) {
  const R = n + 1, i0 = Math.max(0, Math.floor((cx - rad + size / 2) / step)), i1 = Math.min(n, Math.ceil((cx + rad + size / 2) / step));
  const j0 = Math.max(0, Math.floor((cz - rad + size / 2) / step)), j1 = Math.min(n, Math.ceil((cz + rad + size / 2) / step));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * R + i, -size / 2 + i * step, -size / 2 + j * step);
}

// charge la zone autour d'un aéroport (async). onStatus(texte) pour l'écran de chargement.
export async function loadArea(icao, onStatus = () => { }) {
  const ap0 = AIRPORTS_DB.find(a => a.icao === icao) || AIRPORTS_DB[0];
  setRef(ap0.lat, ap0.lon);
  T.ready = false;
  T.airports = AIRPORTS_DB.filter(a => { const [x, z] = toLocal(a.lat, a.lon); return Math.abs(x) < IN.size / 2 - 4000 && Math.abs(z) < IN.size / 2 - 4000; });
  T.runways = []; for (const a of T.airports) for (const r of a.rw) T.runways.push(makeRunway(a, r));
  T.main = ap0;
  onStatus('Téléchargement du relief réel…');
  let sIn = null, sOut = null;
  try { [sIn, sOut] = await Promise.all([makeSampler(10, IN.size / 2 + 2000), makeSampler(8, OUT.size / 2 + 5000)]); } catch { }
  T.real = !!sIn;
  onStatus(T.real ? 'Construction du terrain…' : 'Hors ligne : relief procédural…');
  const base = ap0.elev * FT;
  const build = (cfg, sampler) => {
    const R = cfg.n + 1, g = new Float32Array(R * R), w = new Uint8Array(R * R);
    for (let j = 0; j <= cfg.n; j++) for (let i = 0; i <= cfg.n; i++) {
      const x = -cfg.size / 2 + i * cfg.step, z = -cfg.size / 2 + j * cfg.step;
      let h;
      if (sampler) { const [la, lo] = toLatLon(x, z); h = sampler(la, lo); }
      else h = procHeight(x, z, base);
      if (h < -6) { h = 0; w[j * R + i] = 1; }
      g[j * R + i] = h;
    }
    return [g, w];
  };
  [T.H, T.W] = build(IN, sIn);
  [T.HO, T.WO] = build(OUT, sOut || sIn);
  flatten(T.H, IN.n, IN.step, IN.size);
  T.ready = true;
  return T;
}

function bil(g, cfg, x, z) {
  const fx = (x + cfg.size / 2) / cfg.step, fz = (z + cfg.size / 2) / cfg.step;
  if (fx < 0 || fz < 0 || fx >= cfg.n || fz >= cfg.n) return null;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, R = cfg.n + 1;
  const a = g[j * R + i], b = g[j * R + i + 1], c = g[(j + 1) * R + i], d = g[(j + 1) * R + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function height(x, z) {
  if (!T.ready) return 0;
  const h = bil(T.H, IN, x, z); if (h !== null) return h;
  const h2 = bil(T.HO, OUT, x, z); return h2 !== null ? h2 : 0;
}
export function isWater(x, z) {
  const g = T.W, fx = Math.round((x + IN.size / 2) / IN.step), fz = Math.round((z + IN.size / 2) / IN.step);
  if (fx < 0 || fz < 0 || fx > IN.n || fz > IN.n) return height(x, z) <= 0.5;
  return g[fz * (IN.n + 1) + fx] === 1;
}
export function onRunway(x, z) {
  for (const rw of T.runways) { const [al, cr] = rwyLocal(rw, x, z); if (al >= -30 && al <= rw.len + 30 && Math.abs(cr) <= rw.wid / 2 + 3) return rw; }
  return null;
}
export function surface(x, z) { if (onRunway(x, z)) return 'rwy'; return isWater(x, z) ? 'water' : 'grass'; }

// approche ILS virtuelle vers le seuil le plus pertinent
export function ils(px, py, pz, hdgDeg) {
  let best = null;
  for (const rw of T.runways) for (const end of [0, 1]) {
    const tx = end ? rw.x2 : rw.x1, tz = end ? rw.z2 : rw.z1, dir = end ? [-rw.dir[0], -rw.dir[1]] : rw.dir;
    const rx = px - tx, rz = pz - tz, along = -(rx * dir[0] + rz * dir[1]);
    if (along < -300 || along > 30000) continue;
    const lat = rx * -dir[1] + rz * dir[0], loc = Math.atan2(lat, along + rw.len) / D2R;
    if (Math.abs(loc) > 10) continue;
    const rhdg = (rw.hdg + (end ? 180 : 0)) % 360, dh = Math.abs(((hdgDeg - rhdg + 540) % 360) - 180);
    if (hdgDeg !== undefined && dh > 60) continue;
    const el = end ? rw.e2 : rw.e1, gs = Math.atan2(py - el, Math.max(1, along + 300)) / D2R - 3;
    const score = Math.abs(loc) + along / 20000;
    if (!best || score < best.score) best = { rwy: rw.ap.icao + ' ' + (end ? rw.h : rw.l), loc, gs, dist: along, score };
  }
  return best;
}
// seuil d'une piste : end 0 = seuil "l", 1 = seuil "h"
export function threshold(rw, end) {
  return end ? { x: rw.x2, z: rw.z2, e: rw.e2, dir: [-rw.dir[0], -rw.dir[1]], hdg: (rw.hdg + 180) % 360, id: rw.h } : { x: rw.x1, z: rw.z1, e: rw.e1, dir: rw.dir, hdg: rw.hdg, id: rw.l };
}
