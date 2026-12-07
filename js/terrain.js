// AVIONISIM — terrain procédural partagé par la physique et le rendu
export const SIZE = 40000, N = 256, STEP = SIZE / N;
const D2R = Math.PI / 180;

function hash(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x, y, o = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}
function ridged(x, y) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 5; i++) { s += a * (1 - Math.abs(vnoise(x * f + 17, y * f - 9))); f *= 2.1; a *= 0.5; }
  return s;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Aéroports fictifs
export const AIRPORTS = [
  { code: 'AVNS', name: 'Avionis Intl', x: 0, z: 0, hdg: 0, len: 3200, wid: 45 },
  { code: 'MNTG', name: 'Montagne', x: 9000, z: -15000, hdg: 90, len: 2200, wid: 30 },
];

function rawHeight(x, z) {
  let h = 110 + fbm(x * 0.00011 + 3.1, z * 0.00011 - 1.7) * 420;
  const north = sstep(-2000, -14000, z);
  h += north * (ridged(x * 0.00018, z * 0.00018) - 0.35) * 2600;
  const sea = sstep(9000, 15000, x * 0.7 + z * 0.7);
  h = h * (1 - sea) - 80 * sea;
  const e = sstep(SIZE / 2, SIZE / 2 - 3500, Math.max(Math.abs(x), Math.abs(z)));
  return -80 + (h + 80) * e;
}

for (const a of AIRPORTS) {
  a.dir = [Math.sin(a.hdg * D2R), -Math.cos(a.hdg * D2R)];
  a.perp = [Math.cos(a.hdg * D2R), Math.sin(a.hdg * D2R)];
  a.elev = Math.max(15, Math.round(rawHeight(a.x, a.z)));
  const n1 = Math.round(a.hdg / 10) || 36, n2 = ((n1 + 18 - 1) % 36) + 1;
  a.n1 = String(n1).padStart(2, '0'); a.n2 = String(n2).padStart(2, '0');
}

function rwyLocal(a, x, z) {
  const dx = x - a.x, dz = z - a.z;
  return [dx * a.dir[0] + dz * a.dir[1], dx * a.perp[0] + dz * a.perp[1]];
}

function shapedHeight(x, z) {
  let h = rawHeight(x, z);
  for (const a of AIRPORTS) {
    const [al, cr] = rwyLocal(a, x, z);
    const dx = Math.max(0, Math.abs(cr) - (a.wid / 2 + 250)), dz = Math.max(0, Math.abs(al) - (a.len / 2 + 400));
    const t = sstep(0, 1500, Math.hypot(dx, dz));
    h = a.elev + (h - a.elev) * t;
  }
  return h;
}

// Grille partagée (ordre identique au PlaneGeometry pivoté : ligne = z, colonne = x)
export const H = new Float32Array((N + 1) * (N + 1));
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = shapedHeight(-SIZE / 2 + i * STEP, -SIZE / 2 + j * STEP);

export function height(x, z) {
  const fx = (x + SIZE / 2) / STEP, fz = (z + SIZE / 2) / STEP;
  if (fx < 0 || fz < 0 || fx >= N || fz >= N) return -80;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, R = N + 1;
  const a = H[j * R + i], b = H[j * R + i + 1], c = H[(j + 1) * R + i], d = H[(j + 1) * R + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function onRunway(x, z) {
  for (const a of AIRPORTS) {
    const [al, cr] = rwyLocal(a, x, z);
    if (Math.abs(al) <= a.len / 2 && Math.abs(cr) <= a.wid / 2) return a;
  }
  return null;
}
export function surface(x, z) {
  if (onRunway(x, z)) return 'rwy';
  return height(x, z) < 0.5 ? 'water' : 'grass';
}
// Ligne de vol virtuelle (ILS) : déviations LOC/GS vers la piste la plus pertinente
export function ils(px, py, pz) {
  let best = null;
  for (const a of AIRPORTS) {
    const tx = a.x - a.dir[0] * a.len / 2, tz = a.z - a.dir[1] * a.len / 2;
    const rx = px - tx, rz = pz - tz;
    const along = -(rx * a.dir[0] + rz * a.dir[1]);
    if (along < -300 || along > 30000) continue;
    const lat = rx * a.perp[0] + rz * a.perp[1];
    const loc = Math.atan2(lat, along + a.len) / D2R;
    if (Math.abs(loc) > 10) continue;
    const gs = Math.atan2(py - a.elev, Math.max(1, along + 300)) / D2R - 3;
    if (!best || along < best.dist) best = { rwy: a.code + ' ' + a.n1, loc, gs, dist: along, ap: a };
  }
  return best;
}
