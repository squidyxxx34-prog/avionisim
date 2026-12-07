// AVIONISIM — aéroports réels : taxiways, parkings, terminaux, hangars depuis OpenStreetMap (Overpass API)
import * as THREE from 'three';
import { toLocal, toLatLon, height, T } from './terrain.js';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

export async function fetchOSM(ap, timeoutMs = 20000) {
  const r = (ap.rad || 3000) + 600;
  const [s, w] = toLatLon(-r + (ap.cx || 0), r + (ap.cz || 0)), [n, e] = toLatLon(r + (ap.cx || 0), -r + (ap.cz || 0));
  const bb = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
  const q = `[out:json][timeout:25];(way["aeroway"~"^(taxiway|taxilane|apron|terminal|hangar|control_tower|tower)$"](${bb});way["building"](${bb}););out geom qt 8000;`;
  for (const url of ENDPOINTS) {
    try {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), timeoutMs);
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) continue;
      const j = await res.json();
      if (j && j.elements) return parseOSM(j.elements);
    } catch { }
  }
  return null;
}

export function parseOSM(elements) {
  const out = { taxiways: [], aprons: [], buildings: [] };
  for (const el of elements) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
    const t = el.tags || {}, pts = el.geometry.map(g => toLocal(g.lat, g.lon));
    const a = t.aeroway;
    if (a === 'taxiway' || a === 'taxilane') out.taxiways.push({ pts, w: parseFloat(t.width) || (a === 'taxilane' ? 12 : 21) });
    else if (a === 'apron') { if (pts.length > 3) out.aprons.push({ pts }); }
    else if (pts.length > 3) {
      let h = parseFloat(t.height) || (parseFloat(t['building:levels']) * 3.6) || 0;
      const kind = a === 'terminal' || t.building === 'terminal' ? 'terminal' : a === 'hangar' || t.building === 'hangar' ? 'hangar' : (a === 'control_tower' || a === 'tower' || t['tower:type'] === 'airport_control') ? 'tower' : 'other';
      if (!h) h = kind === 'terminal' ? 20 : kind === 'hangar' ? 18 : kind === 'tower' ? 40 : 9;
      out.buildings.push({ pts, h, kind, area: Math.abs(polyArea(pts)) });
    }
  }
  out.buildings.sort((p, q) => q.area - p.area);
  out.buildings.length = Math.min(out.buildings.length, 1800);
  return out;
}

function polyArea(p) { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
function clean(pts) { const p = pts.slice(); if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop(); return p; }

// --- géométries fusionnées (peu de draw calls, idéal mobile)
class GB {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, col) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b); }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
  }
}

export function buildOSM(data, group) {
  const flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const C = (h) => new THREE.Color(h);
  const apronC = C('#8a8c8e'), twyC = C('#3c3e42'), lineC = C('#e8c22a'), edgeC = C('#d8d8d0');
  // parkings
  const ga = new GB();
  for (const ap of data.aprons) {
    let pts = clean(ap.pts); if (pts.length < 3) continue;
    if (polyArea(pts) < 0) pts = pts.reverse();
    const tris = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
    const V = pts.map(p => [p[0], height(p[0], p[1]) + 0.06, p[1]]);
    for (const [a, b, c] of tris) ga.tri(V[a], V[c], V[b], apronC);
  }
  if (ga.p.length) group.add(ga.mesh(flatMat));
  // taxiways (rubans drapés sur le relief) + axe jaune
  const gt = new GB(), gl = new GB();
  for (const tw of data.taxiways) {
    const P = densify(tw.pts, 40);
    ribbon(gt, P, tw.w / 2, 0.1, twyC);
    ribbon(gl, P, 0.3, 0.16, lineC);
  }
  if (gt.p.length) group.add(gt.mesh(flatMat));
  if (gl.p.length) group.add(gl.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // bâtiments extrudés
  const gb = new GB(), cols = { terminal: [C('#b9c3cc'), C('#5c7488')], hangar: [C('#d8d8d4'), C('#9aa0a6')], tower: [C('#e2e2de'), C('#3d5368')], other: [C('#d2c7b4'), C('#9b6b55')] };
  let tower = null;
  for (const b of data.buildings) {
    let pts = clean(b.pts); if (pts.length < 3) continue;
    if (polyArea(pts) < 0) pts = pts.reverse();
    let base = Infinity; for (const p of pts) base = Math.min(base, height(p[0], p[1]));
    const top = base + b.h, [wall, roof] = cols[b.kind];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      gb.quad([a[0], base - 1, a[1]], [c[0], base - 1, c[1]], [c[0], top, c[1]], [a[0], top, a[1]], wall);
    }
    const tris = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
    for (const [i, j, k] of tris) gb.tri([pts[i][0], top, pts[i][1]], [pts[k][0], top, pts[k][1]], [pts[j][0], top, pts[j][1]], roof);
    if (b.kind === 'tower' && !tower) { const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length; tower = new THREE.Vector3(cx, top + 3, cz); }
  }
  if (gb.p.length) { const m = gb.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = false; group.add(m); }
  return { tower, count: data.buildings.length + data.taxiways.length + data.aprons.length };
}

function densify(pts, maxSeg) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(d / maxSeg);
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
function ribbon(gb, P, hw, lift, col) {
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * hw, nz = dx / l * hw;
    const ya = height(a[0], a[1]) + lift, yb = height(b[0], b[1]) + lift;
    gb.quad([a[0] - nx, ya, a[1] - nz], [a[0] + nx, ya, a[1] + nz], [b[0] + nx, yb, b[1] + nz], [b[0] - nx, yb, b[1] - nz], col);
    // jonction arrondie simple
    if (i > 0) { const s = 6; for (let k = 0; k < s; k++) { const t0 = k / s * Math.PI * 2, t1 = (k + 1) / s * Math.PI * 2; gb.tri([a[0], ya, a[1]], [a[0] + Math.cos(t1) * hw, ya, a[1] + Math.sin(t1) * hw], [a[0] + Math.cos(t0) * hw, ya, a[1] + Math.sin(t0) * hw], col); } }
  }
}
