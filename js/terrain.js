// AVIONISIM — monde continu : relief réel (Terrarium / AWS Open Data) + imagerie satellite (Sentinel-2 cloudless, EOX)
// chargés par tuiles autour de l'avion, avec origine flottante. Repère local : x = est, z = sud, y = altitude (m).
import { AIRPORTS_DB } from './airports.js';

export const FT = 0.3048, NM = 1852;
const D2R = Math.PI / 180;
const ELEV_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const SAT_URL = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`;
export const ATTRIB = 'Relief : Mapzen Terrarium / AWS · Imagerie : Sentinel-2 cloudless 2020 © EOX (Copernicus) · Aéroports : OurAirports · Bâtiments : © OpenStreetMap';
export const IN = { size: 64000, n: 384 }, OUT = { size: 220000, n: 176 };
IN.step = IN.size / IN.n; OUT.step = OUT.size / OUT.n;

export const T = { ref: { lat: 0, lon: 0 }, P: null, H: null, W: null, HO: null, WO: null, airports: [], runways: [], real: false, ready: false, main: null, tex: null, gen: 0 };

// --- projection locale
function makeProj(lat, lon) {
  const p = lat * D2R;
  return { lat, lon, kz: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p), kx: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) };
}
export function toLocal(lat, lon, P = T.P) { return [(lon - P.lon) * P.kx, -(lat - P.lat) * P.kz]; }
export function toLatLon(x, z, P = T.P) { return [P.lat - z / P.kz, P.lon + x / P.kx]; }

// --- géodésie
export function gcDist(la1, lo1, la2, lo2) {
  const p1 = la1 * D2R, p2 = la2 * D2R, dp = p2 - p1, dl = (lo2 - lo1) * D2R;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}
export function gcBearing(la1, lo1, la2, lo2) {
  const p1 = la1 * D2R, p2 = la2 * D2R, dl = (lo2 - lo1) * D2R;
  const b = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / D2R;
  return (b + 360) % 360;
}

// --- bruit (relief de secours)
function hash(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x, y, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// --- tuiles (cache LRU partagé)
export const lonToX = (lon, z) => (lon + 180) / 360 * 2 ** z;
export const latToY = (lat, z) => { const r = lat * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
const cache = new Map();
function cached(key, fn) {
  if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
  const p = fn(); cache.set(key, p);
  if (cache.size > 700) cache.delete(cache.keys().next().value);
  return p;
}
function loadImage(url, ms = 20000) {
  return new Promise((res) => {
    if (typeof Image === 'undefined') return res(null);
    const img = new Image(); img.crossOrigin = 'anonymous';
    const to = setTimeout(() => res(null), ms);
    img.onload = () => { clearTimeout(to); res(img); };
    img.onerror = () => { clearTimeout(to); res(null); };
    img.src = url;
  });
}
function elevTile(z, x, y) {
  return cached(`e${z}/${x}/${y}`, async () => {
    const img = await loadImage(ELEV_URL(z, x, y)); if (!img) return null;
    try {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return h;
    } catch { return null; }
  });
}
const satTile = (z, x, y) => cached(`s${z}/${x}/${y}`, () => loadImage(SAT_URL(z, x, y)));

function bbox(P, cx, cz, half) {
  const [la0] = toLatLon(cx, cz + half, P), [la1] = toLatLon(cx, cz - half, P), [, lo0] = toLatLon(cx - half, cz, P), [, lo1] = toLatLon(cx + half, cz, P);
  return { la0, la1, lo0, lo1 };
}
async function elevSampler(z, P, half) {
  const b = bbox(P, 0, 0, half);
  const x0 = Math.floor(lonToX(b.lo0, z)), x1 = Math.floor(lonToX(b.lo1, z)), y0 = Math.floor(latToY(b.la1, z)), y1 = Math.floor(latToY(b.la0, z));
  const tiles = new Map(), jobs = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) jobs.push(elevTile(z, tx, ty).then(h => { if (h) tiles.set(tx + ',' + ty, h); }));
  await Promise.all(jobs);
  if (tiles.size < jobs.length * 0.6) return null;
  const px = (ix, iy) => { const t = tiles.get((ix >> 8) + ',' + (iy >> 8)); return t ? t[(iy & 255) * 256 + (ix & 255)] : 0; };
  return (lat, lon) => {
    const fx = lonToX(lon, z) * 256 - 0.5, fy = latToY(lat, z) * 256 - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const a = px(ix, iy), bb = px(ix + 1, iy), c = px(ix, iy + 1), d = px(ix + 1, iy + 1);
    return a + (bb - a) * u + (c - a) * v + (a - bb - c + d) * u * v;
  };
}
// mosaïque d'imagerie satellite (canvas) couvrant un carré local
export async function satMosaic(P, cx, cz, half, z, maxPx = 4096) {
  if (typeof document === 'undefined') return null;
  let b = bbox(P, cx, cz, half), x0, x1, y0, y1;
  for (; ;) {
    x0 = Math.floor(lonToX(b.lo0, z)); x1 = Math.floor(lonToX(b.lo1, z)); y0 = Math.floor(latToY(b.la1, z)); y1 = Math.floor(latToY(b.la0, z));
    if (Math.max(x1 - x0 + 1, y1 - y0 + 1) * 256 <= maxPx || z <= 3) break;
    z--;
  }
  const nx = x1 - x0 + 1, ny = y1 - y0 + 1, cv = document.createElement('canvas'); cv.width = nx * 256; cv.height = ny * 256;
  const g = cv.getContext('2d'); g.fillStyle = '#5f6e48'; g.fillRect(0, 0, cv.width, cv.height);
  let ok = 0; const jobs = [];
  const one = async (tx, ty, retry) => {
    let img = await satTile(z, tx, ty);
    if (!img && retry) { cache.delete(`s${z}/${tx}/${ty}`); img = await satTile(z, tx, ty); }
    if (img) { g.drawImage(img, (tx - x0) * 256, (ty - y0) * 256); ok++; }
  };
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) jobs.push(one(tx, ty, true));
  await Promise.all(jobs);
  if (ok < jobs.length * 0.5) return null;
  return { canvas: cv, z, x0, y0, nx, ny, P, uv(lat, lon) { return [(lonToX(lon, z) - x0) / nx, 1 - (latToY(lat, z) - y0) / ny]; } };
}

// --- aéroports
function makeRunway(ap, r, P) {
  const [x1, z1] = toLocal(r.p[0], r.p[1], P), [x2, z2] = toLocal(r.p[2], r.p[3], P);
  const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz), dir = [dx / len, dz / len], perp = [-dir[1], dir[0]];
  let hdg = Math.atan2(dx, -dz) / D2R; if (hdg < 0) hdg += 360;
  return { ap, l: r.l, h: r.h, x1, z1, x2, z2, cx: (x1 + x2) / 2, cz: (z1 + z2) / 2, len, wid: r.w, dir, perp, hdg, e1: r.e[0] * FT, e2: r.e[1] * FT };
}
export function rwyLocal(rw, x, z) { const dx = x - rw.x1, dz = z - rw.z1; return [dx * rw.dir[0] + dz * rw.dir[1], dx * rw.perp[0] + dz * rw.perp[1]]; }
export function maxRunwayLen(icao) { const a = AIRPORTS_DB.find(x => x.icao === icao); if (!a) return 0; return Math.max(...a.rw.map(r => gcDist(r.p[0], r.p[1], r.p[2], r.p[3]))); }

function procHeight(x, z, base, P) {
  const [la, lo] = toLatLon(x, z, P), gx = lo * 9000, gz = la * 9000;
  let h = base + fbm(gx * 0.00011 + 3.1, gz * 0.00011 - 1.7) * 300;
  h += Math.max(0, fbm(gx * 0.00006 - 7, gz * 0.00006 + 2, 3)) * 1800;
  return h;
}

function bilG(g, cfg, x, z) {
  const fx = (x + cfg.size / 2) / cfg.step, fz = (z + cfg.size / 2) / cfg.step;
  if (fx < 0 || fz < 0 || fx >= cfg.n || fz >= cfg.n) return null;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, R = cfg.n + 1;
  const a = g[j * R + i], b = g[j * R + i + 1], c = g[(j + 1) * R + i], d = g[(j + 1) * R + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function forArea(cx, cz, rad, cfg, fn) {
  const R = cfg.n + 1, s = cfg.size / 2, st = cfg.step;
  const i0 = Math.max(0, Math.floor((cx - rad + s) / st)), i1 = Math.min(cfg.n, Math.ceil((cx + rad + s) / st));
  const j0 = Math.max(0, Math.floor((cz - rad + s) / st)), j1 = Math.min(cfg.n, Math.ceil((cz + rad + s) / st));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * R + i, -s + i * st, -s + j * st);
}
// une surface unique par aéroport (plan des moindres carrés sur le relief réel le long des pistes) :
// des pistes qui se croisent restent toujours cohérentes, quelles que soient les données d'élévation.
function airportSurface(ap, rws, grid) {
  let n = 0, sx = 0, sz = 0, sh = 0, sxx = 0, szz = 0, sxz = 0, sxh = 0, szh = 0;
  for (const rw of rws) for (let a = 0; a <= rw.len; a += 40) {
    const x = rw.x1 + rw.dir[0] * a, z = rw.z1 + rw.dir[1] * a, h = bilG(grid, IN, x, z);
    if (h === null) continue;
    n++; sx += x; sz += z; sh += h; sxx += x * x; szz += z * z; sxz += x * z; sxh += x * h; szh += z * h;
  }
  if (n < 3) return { a: ap.elev * FT, b: 0, c: 0, slope: 0 };
  const mx = sx / n, mz = sz / n, mh = sh / n;
  const cxx = sxx / n - mx * mx, czz = szz / n - mz * mz, cxz = sxz / n - mx * mz, cxh = sxh / n - mx * mh, czh = szh / n - mz * mh;
  const det = cxx * czz - cxz * cxz;
  let b = 0, c = 0;
  if (rws.length > 1 && Math.abs(det) > 1e-3 * (cxx + czz) ** 2) { b = (cxh * czz - czh * cxz) / det; c = (czh * cxx - cxh * cxz) / det; }
  else { const d = rws[0].dir, s = (cxh * d[0] + czh * d[1]) / Math.max(1e-6, cxx * d[0] * d[0] + czz * d[1] * d[1] + 2 * cxz * d[0] * d[1]); b = s * d[0]; c = s * d[1]; }
  let slope = Math.hypot(b, c);
  if (slope > 0.2) { b *= 0.2 / slope; c *= 0.2 / slope; slope = 0.2; }
  if (slope < 0.012) { b = 0; c = 0; slope = 0; } // quasi plat : plat (le raster a du bruit)
  return { a: mh - b * mx - c * mz, b, c, slope };
}

// --- construction d'une zone (asynchrone) centrée sur lat/lon
export async function buildArea(lat, lon, opts = {}) {
  const P = makeProj(lat, lon), q = opts.quality ?? 1, onStatus = opts.onStatus || (() => { });
  const airports = AIRPORTS_DB.filter(a => { const [x, z] = toLocal(a.lat, a.lon, P); return Math.abs(x) < IN.size / 2 - 3000 && Math.abs(z) < IN.size / 2 - 3000; });
  const runways = []; for (const a of airports) for (const r of a.rw) runways.push(makeRunway(a, r, P));
  onStatus('Téléchargement du relief réel…');
  let sIn = null, sOut = null;
  try { [sIn, sOut] = await Promise.all([elevSampler(10, P, IN.size / 2 + 2000), elevSampler(8, P, OUT.size / 2 + 5000)]); } catch { }
  const nearest = AIRPORTS_DB.reduce((b, a) => gcDist(lat, lon, a.lat, a.lon) < gcDist(lat, lon, b.lat, b.lon) ? a : b);
  const base = nearest.elev * FT;
  const build = (cfg, sampler) => {
    const R = cfg.n + 1, g = new Float32Array(R * R), w = new Uint8Array(R * R);
    for (let j = 0; j <= cfg.n; j++) for (let i = 0; i <= cfg.n; i++) {
      const x = -cfg.size / 2 + i * cfg.step, z = -cfg.size / 2 + j * cfg.step;
      let h;
      if (sampler) { const [la, lo] = toLatLon(x, z, P); h = sampler(la, lo); } else h = procHeight(x, z, base, P);
      if (h < -6) { h = 0; w[j * R + i] = 1; }
      g[j * R + i] = h;
    }
    return [g, w];
  };
  onStatus('Construction du terrain…');
  const [H, W] = build(IN, sIn), [HO, WO] = build(OUT, sOut || sIn);
  for (const ap of airports) {
    const rws = runways.filter(r => r.ap === ap), S = airportSurface(ap, rws, H);
    const cx = rws.reduce((s, r) => s + r.cx, 0) / rws.length, cz = rws.reduce((s, r) => s + r.cz, 0) / rws.length;
    let rad = 0; for (const r of rws) rad = Math.max(rad, Math.hypot(r.x1 - cx, r.z1 - cz), Math.hypot(r.x2 - cx, r.z2 - cz));
    ap._s = { ...S, cx, cz, rad: rad + (rws.some(r => r.len > 1500) ? 700 : 300) };
  }
  const surf = (S, x, z) => S.a + S.b * x + S.c * z;
  for (const ap of airports) {
    const S = ap._s, rws = runways.filter(r => r.ap === ap);
    if (S.slope < 0.03) forArea(S.cx, S.cz, S.rad + 1400, IN, (k, x, z) => {
      const t = sstep(S.rad, S.rad + 1400, Math.hypot(x - S.cx, z - S.cz)), tg = surf(S, x, z);
      H[k] = tg + (H[k] - tg) * t; if (t < 0.5) W[k] = 0;
    });
    for (const rw of rws) forArea(rw.cx, rw.cz, rw.len / 2 + 1000, IN, (k, x, z) => {
      const [al, cr] = rwyLocal(rw, x, z);
      const dA = Math.max(0, Math.max(-al, al - rw.len) - 260), dC = Math.max(0, Math.abs(cr) - (rw.wid / 2 + 120));
      const t = sstep(0, 600, Math.hypot(dA, dC)), tg = surf(S, x, z);
      H[k] = tg + (H[k] - tg) * t; if (t < 0.5) W[k] = 0;
    });
  }
  for (const rw of runways) { const S = rw.ap._s; rw.e1 = surf(S, rw.x1, rw.z1); rw.e2 = surf(S, rw.x2, rw.z2); }
  // imagerie satellite
  let tex = null;
  if (opts.imagery !== false) {
    onStatus('Imagerie satellite…');
    const [inner, outer] = await Promise.all([satMosaic(P, 0, 0, IN.size / 2, q >= 1 ? 12 : 11, q >= 1 ? 4096 : 2048), satMosaic(P, 0, 0, OUT.size / 2, 9, q >= 1 ? 2048 : 1024)]);
    const patches = [];
    if (inner && opts.patches !== false) {
      const near = airports.map(a => ({ a, d: Math.hypot(a._s.cx, a._s.cz) })).filter(o => o.d < 20000).sort((p1, p2) => p1.d - p2.d).slice(0, q >= 1 ? 2 : 1);
      const ps = await Promise.all(near.map(({ a }) => {
        const half = Math.min(5000, Math.max(3000, a._s.rad + 1200));
        const cxs = Math.round(a._s.cx / IN.step) * IN.step, czs = Math.round(a._s.cz / IN.step) * IN.step, hs = Math.ceil(half / IN.step) * IN.step;
        return satMosaic(P, cxs, czs, hs, q >= 1.4 ? 15 : q >= 1 ? 14 : 13, q >= 1 ? 4096 : 2048).then(m => m && { m, cx: cxs, cz: czs, half: hs, ap: a });
      }));
      for (const p of ps) if (p) patches.push(p);
    }
    tex = { inner, outer, patches };
  }
  return { P, H, W, HO, WO, airports, runways, real: !!sIn, nearest, tex };
}

// remplace la zone courante ; renvoie le décalage [dx, dz] à appliquer aux objets existants
export function commitArea(A) {
  const off = T.P ? toLocal(T.P.lat, T.P.lon, A.P) : [0, 0];
  Object.assign(T, { P: A.P, ref: { lat: A.P.lat, lon: A.P.lon }, H: A.H, W: A.W, HO: A.HO, WO: A.WO, airports: A.airports, runways: A.runways, real: A.real, tex: A.tex, ready: true });
  T.gen++;
  return off;
}

export function height(x, z) {
  if (!T.ready) return 0;
  const h = bilG(T.H, IN, x, z); if (h !== null) return h;
  const h2 = bilG(T.HO, OUT, x, z); return h2 !== null ? h2 : 0;
}
export function isWater(x, z) {
  if (!T.ready) return false;
  const fx = Math.round((x + IN.size / 2) / IN.step), fz = Math.round((z + IN.size / 2) / IN.step);
  if (fx < 0 || fz < 0 || fx > IN.n || fz > IN.n) return height(x, z) <= 0.5;
  return T.W[fz * (IN.n + 1) + fx] === 1;
}
export function onRunway(x, z) {
  for (const rw of T.runways) { const [al, cr] = rwyLocal(rw, x, z); if (al >= -30 && al <= rw.len + 30 && Math.abs(cr) <= rw.wid / 2 + 3) return rw; }
  return null;
}
export function surface(x, z) { if (onRunway(x, z)) return 'rwy'; return isWater(x, z) ? 'water' : 'grass'; }

// guidage ILS virtuel (vers un seuil précis si `only` = {icao, id})
export function ils(px, py, pz, hdgDeg, only) {
  let best = null;
  for (const rw of T.runways) for (const end of [0, 1]) {
    if (only && (only.icao !== rw.ap.icao || only.id !== (end ? rw.h : rw.l))) continue;
    const tx = end ? rw.x2 : rw.x1, tz = end ? rw.z2 : rw.z1, dir = end ? [-rw.dir[0], -rw.dir[1]] : rw.dir;
    const rx = px - tx, rz = pz - tz, along = -(rx * dir[0] + rz * dir[1]);
    if (along < -300 || along > (only ? 80000 : 30000)) continue;
    const lat = rx * -dir[1] + rz * dir[0], loc = Math.atan2(lat, along + rw.len) / D2R;
    if (Math.abs(loc) > 10 && !only) continue;
    const rhdg = (rw.hdg + (end ? 180 : 0)) % 360, dh = Math.abs(((hdgDeg - rhdg + 540) % 360) - 180);
    if (hdgDeg !== undefined && dh > 60 && !only) continue;
    const el = end ? rw.e2 : rw.e1, gs = Math.atan2(py - el, Math.max(1, along + 300)) / D2R - 3;
    const score = Math.abs(loc) + along / 20000;
    if (!best || score < best.score) best = { rwy: rw.ap.icao + ' ' + (end ? rw.h : rw.l), loc, gs, dist: along, score, crs: rhdg, el, lat, tx, tz, dir };
  }
  return best;
}
export function threshold(rw, end) {
  return end ? { x: rw.x2, z: rw.z2, e: rw.e2, dir: [-rw.dir[0], -rw.dir[1]], hdg: (rw.hdg + 180) % 360, id: rw.h } : { x: rw.x1, z: rw.z1, e: rw.e1, dir: rw.dir, hdg: rw.hdg, id: rw.l };
}
// seuil d'arrivée conseillé : face au vent, piste la plus longue
export function bestLanding(icao, windFrom, minLen = 0) {
  const a = AIRPORTS_DB.find(x => x.icao === icao); if (!a) return null;
  let best = null;
  a.rw.forEach((r, i) => {
    const len = gcDist(r.p[0], r.p[1], r.p[2], r.p[3]);
    for (const end of [0, 1]) {
      const la = end ? r.p[2] : r.p[0], lo = end ? r.p[3] : r.p[1], la2 = end ? r.p[0] : r.p[2], lo2 = end ? r.p[1] : r.p[3];
      const hdg = gcBearing(la, lo, la2, lo2), head = Math.cos((windFrom - hdg) * D2R);
      const score = head * 800 + Math.min(len, 3500) + (len >= minLen ? 5000 : 0);
      if (!best || score > best.score) best = { score, i, end, id: end ? r.h : r.l, hdg, lat: la, lon: lo, len };
    }
  });
  return best;
}
