// AVIONISIM — monde : terrain réel texturé (imagerie satellite), mer, pistes, PAPI, aéroports, forêts, nuages, ciel
import * as THREE from 'three';
import { IN, OUT, T, height, isWater, fbm, threshold, toLatLon } from './terrain.js';
import { buildOSM } from './osm.js';
import { TerrainLOD } from './lod.js';

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const canvasTex = (cv, repeat) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } return t; };

// --- textures procédurales réutilisables
export const TEX = {};
function makeTextures() {
  const noiseTex = (base, var_, n, size = 256) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, size, size);
    for (let i = 0; i < n; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? `rgba(0,0,0,${var_ * Math.random()})` : `rgba(255,255,255,${var_ * 0.7 * Math.random()})`; g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    return cv;
  };
  TEX.asphalt = canvasTex(noiseTex('#45474b', 0.18, 9000), true);
  const conc = noiseTex('#9a9b9c', 0.12, 6000), gc = conc.getContext('2d');
  gc.strokeStyle = 'rgba(40,40,40,0.35)'; gc.lineWidth = 2; for (let i = 0; i <= 256; i += 64) { gc.beginPath(); gc.moveTo(i, 0); gc.lineTo(i, 256); gc.moveTo(0, i); gc.lineTo(256, i); gc.stroke(); }
  TEX.concrete = canvasTex(conc, true);
  const fa = document.createElement('canvas'); fa.width = fa.height = 128; const gf = fa.getContext('2d');
  gf.fillStyle = '#ffffff'; gf.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { gf.fillStyle = Math.random() < 0.85 ? '#3b4a5a' : '#c8d6e2'; gf.fillRect(x * 32 + 6, y * 32 + 8, 20, 16); }
  gf.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < 4; y++) gf.fillRect(0, y * 32 + 28, 128, 3);
  TEX.facade = canvasTex(fa, true);
  const hg = document.createElement('canvas'); hg.width = hg.height = 64; const gh = hg.getContext('2d');
  for (let x = 0; x < 64; x += 4) { gh.fillStyle = x % 8 ? '#ffffff' : '#d6d6d6'; gh.fillRect(x, 0, 4, 64); }
  TEX.cladding = canvasTex(hg, true);
  TEX.roof = canvasTex(noiseTex('#8f8f8c', 0.25, 4000, 128), true);
  TEX.grass = canvasTex(noiseTex('#ffffff', 0.25, 12000), true);
}

function runwayTexture(rw) {
  const W = 256, H = 4096, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#35373b'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 14000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)'; g.fillRect(Math.random() * W, Math.random() * H, 2, 3); }
  for (const y0 of [H * 0.1, H * 0.9]) for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(10,10,10,0.08)'; g.fillRect(W / 2 + (Math.random() - 0.5) * W * 0.35, y0 + (Math.random() - 0.5) * H * 0.12, 3 + Math.random() * 5, 30 + Math.random() * 90); }
  const pl = H / rw.len, pw = W / rw.wid;
  g.fillStyle = '#ecece6';
  g.fillRect(pw * 0.5, 0, pw * 0.9, H); g.fillRect(W - pw * 1.4, 0, pw * 0.9, H);
  for (let y = 70 * pl; y < H - 70 * pl; y += 50 * pl) g.fillRect(W / 2 - pw * 0.45, y, pw * 0.9, 30 * pl);
  const end = (flip, ident) => {
    g.save(); if (flip) { g.translate(W, H); g.rotate(Math.PI); }
    const n = rw.wid >= 44 ? 8 : rw.wid >= 29 ? 6 : 4, sw = pw * 1.8, gap = (W - pw * 6) / (n * 2);
    for (let i = 0; i < n; i++) { g.fillRect(pw * 3 + i * gap * 2 + (gap * 2 - sw) / 2, H - 36 * pl, sw, 30 * pl); g.fillRect(W - pw * 3 - (i + 1) * gap * 2 + (gap * 2 - sw) / 2, H - 36 * pl, sw, 30 * pl); }
    const num = ident.replace(/[LRC]$/, ''), let_ = ident.slice(num.length);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const fs = Math.min(30 * pl, 18 * pw * 1.5);
    g.save(); g.translate(W / 2, H - 48 * pl); g.scale(pw * 1.2 * 9 / fs * 0.55, 1); g.font = `bold ${fs}px Arial`; g.fillText(num, 0, 0); if (let_) g.fillText(let_, 0, -fs * 1.05); g.restore();
    if (rw.len > 1200) {
      g.fillRect(W / 2 - pw * 9, H - 400 * pl, pw * 4, 50 * pl); g.fillRect(W / 2 + pw * 5, H - 400 * pl, pw * 4, 50 * pl);
      for (const [d, k] of [[150, 3], [300, 3], [550, 2], [700, 2], [850, 1]]) for (let j = 0; j < k; j++) { g.fillRect(W / 2 - pw * (7 + j * 1.8), H - d * pl - 22 * pl, pw, 22 * pl); g.fillRect(W / 2 + pw * (6 + j * 1.8), H - d * pl - 22 * pl, pw, 22 * pl); }
    }
    g.restore();
  };
  end(false, rw.l); end(true, rw.h);
  return canvasTex(cv);
}

// nuages : texture alpha pure (DataTexture) — évite le bruit coloré des canvas transparents sur iOS/Safari
function cloudTexture() {
  const S = 128, d = new Uint8Array(S * S * 4), blobs = [];
  for (let i = 0; i < 14; i++) blobs.push([34 + Math.random() * 60, 40 + Math.random() * 48, 18 + Math.random() * 28]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let a = 0; for (const [bx, by, r] of blobs) { const t = Math.max(0, 1 - Math.hypot(x - bx, y - by) / r); a = a + (1 - a) * t * 0.55; }
    const k = (y * S + x) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(d, S, S); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const COL = { grass: new THREE.Color('#5f7d3c'), grass2: new THREE.Color('#86904c'), field: new THREE.Color('#a59a5c'), forest: new THREE.Color('#34502b'), rock: new THREE.Color('#7b7368'), snow: new THREE.Color('#f1f3f6'), sand: new THREE.Color('#cdbf90'), sea: new THREE.Color('#2b5674'), dry: new THREE.Color('#a68f63') };
function colorAt(c, x, z, h, ny, water, lat) {
  if (water) return c.copy(COL.sea);
  const n = fbm(x * 0.0007, z * 0.0007, 3), n2 = fbm(x * 0.003 + 5, z * 0.003, 2);
  if (h < 1.2) return c.copy(COL.sand);
  c.copy(COL.grass).lerp(COL.grass2, n * 0.5 + 0.5);
  if (n2 > 0.25) c.lerp(COL.field, 0.5);
  if (Math.abs(lat) < 35 && Math.abs(lat) > 15) c.lerp(COL.dry, 0.6);
  if (h > 450 + n * 250) c.lerp(COL.forest, Math.min(1, (h - 450) / 400));
  const snowLine = 2600 - Math.max(0, Math.abs(lat) - 40) * 60;
  if (h > snowLine - 500 + n * 200) c.lerp(COL.rock, Math.min(1, (h - snowLine + 500) / 400));
  if (ny < 0.8) c.lerp(COL.rock, Math.min(1, (0.8 - ny) * 3.5));
  if (h > snowLine + n * 300 && ny > 0.6) c.copy(COL.snow);
  return c;
}

export function buildWorld(scene, quality = 1, opts = {}) {
  makeTextures();
  const lod = opts.imagery && opts.imagery !== 'off' ? new TerrainLOD(scene, { source: opts.imagery, mobile: quality < 1, anisotropy: opts.anisotropy || 4 }) : null;
  let fallback = [];
  const HORIZON = new THREE.Color('#bcd3ea');
  scene.fog = new THREE.Fog(HORIZON, 5000, 70000 + quality * 15000);
  scene.add(new THREE.HemisphereLight('#dbe9ff', '#5a6b3a', 1.0));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2); sun.position.set(0.45, 1, 0.3).multiplyScalar(500); scene.add(sun); scene.add(sun.target);

  const skyG = new THREE.SphereGeometry(110000, 32, 16), sc = [], cH = new THREE.Color('#cadcf0'), cZ = new THREE.Color('#2c6cc0'), tmp = new THREE.Color();
  const sp = skyG.attributes.position;
  for (let i = 0; i < sp.count; i++) { const t = Math.max(0, sp.getY(i) / 110000); tmp.copy(cH).lerp(cZ, Math.pow(t, 0.55)); sc.push(tmp.r, tmp.g, tmp.b); }
  skyG.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
  const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -1; scene.add(sky);

  let area = null, papis = [], cloudsBuilt = false;
  const clouds = new THREE.Group(); scene.add(clouds);
  const ctex = cloudTexture();
  const RED = new THREE.Color('#ff2a1a'), WHITE = new THREE.Color('#ffffff');
  const airportGroups = new Map();

  function terrainMesh(cfg, H, Wm, mosaic, opts = {}) {
    const n = cfg.n, R = n + 1, pos = new Float32Array(R * R * 3), col = new Float32Array(R * R * 3), uv = new Float32Array(R * R * 2);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const k = j * R + i, x = -cfg.size / 2 + i * cfg.step, z = -cfg.size / 2 + j * cfg.step;
      pos[k * 3] = x; pos[k * 3 + 1] = H[k] - (opts.lower || 0); pos[k * 3 + 2] = z;
      if (mosaic) { const [la, lo] = toLatLon(x, z); const [u, v] = mosaic.uv(la, lo); uv[k * 2] = u; uv[k * 2 + 1] = v; }
      else { uv[k * 2] = x / 60; uv[k * 2 + 1] = z / 60; }
    }
    const idx = [], all = [];
    const inside = (x0, z0, x1, z1, sq) => x0 >= sq.x0 - 1 && x1 <= sq.x1 + 1 && z0 >= sq.z0 - 1 && z1 <= sq.z1 + 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * R + i, b = a + 1, c = a + R, d = c + 1; all.push(a, c, b, b, c, d);
      const x0 = -cfg.size / 2 + i * cfg.step, z0 = -cfg.size / 2 + j * cfg.step, x1 = x0 + cfg.step, z1 = z0 + cfg.step;
      if (opts.holes && opts.holes.some(sq => inside(x0, z0, x1, z1, sq))) continue;
      if (opts.only && !inside(x0, z0, x1, z1, opts.only)) continue;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(all); g.computeVertexNormals(); g.setIndex(idx);
    let mat;
    if (mosaic) mat = new THREE.MeshLambertMaterial({ map: canvasTex(mosaic.canvas), color: '#f2f2ee' });
    else {
      const nrm = g.attributes.normal, c = new THREE.Color();
      for (let k = 0; k < R * R; k++) { colorAt(c, pos[k * 3], pos[k * 3 + 2], H[k], nrm.getY(k), Wm[k], T.ref.lat); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: TEX.grass });
    }
    const m = new THREE.Mesh(g, mat); m.receiveShadow = !opts.lower;
    return m;
  }

  // piste drapée exactement sur le relief (même fonction height() que la physique)
  function runwayMesh(rw) {
    const nl = Math.max(4, Math.round(rw.len / 60)), nw = 4, pos = [], uv = [], idx = [];
    for (let j = 0; j <= nl; j++) for (let i = 0; i <= nw; i++) {
      const al = rw.len * j / nl, cr = rw.wid * (i / nw - 0.5);
      const x = rw.x1 + rw.dir[0] * al + rw.perp[0] * cr, z = rw.z1 + rw.dir[1] * al + rw.perp[1] * cr;
      pos.push(x, height(x, z) + 0.14, z); uv.push(i / nw, j / nl);
    }
    for (let j = 0; j < nl; j++) for (let i = 0; i < nw; i++) { const a = j * (nw + 1) + i, b = a + 1, c = a + nw + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: runwayTexture(rw), side: THREE.DoubleSide })); m.receiveShadow = true;
    return m;
  }

  function genericAirport(ap) {
    const g = new THREE.Group(), rws = T.runways.filter(r => r.ap === ap);
    if (!rws.length) return g;
    const main = rws.reduce((a, b) => (b.len > a.len ? b : a)), rot = -main.hdg * Math.PI / 180, off = main.wid / 2 + 200;
    const ax = main.cx + main.perp[0] * off, az = main.cz + main.perp[1] * off, alen = Math.min(main.len * 0.4, 900);
    const ag = new THREE.PlaneGeometry(200, alen, 4, 8).rotateX(-Math.PI / 2).rotateY(rot);
    const p = ag.attributes.position, u = ag.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + ax, z = p.getZ(i) + az; p.setXYZ(i, x, height(x, z) + 0.07, z); u.setXY(i, x / 30, z / 30); }
    ag.computeVertexNormals();
    const imagery = !!(T.tex && T.tex.inner); // l'imagerie montre déjà parkings et terminaux réels
    if (!imagery) g.add(new THREE.Mesh(ag, new THREE.MeshLambertMaterial({ map: TEX.concrete })));
    const fm = new THREE.MeshLambertMaterial({ map: TEX.facade, color: '#d8dde2' }), hm = new THREE.MeshLambertMaterial({ map: TEX.cladding, color: '#e3e3df' });
    for (let i = 0; i < (imagery ? 0 : 5); i++) {
      const al = (i - 2) * 130, bx = ax + main.perp[0] * 160 + main.dir[0] * al, bz = az + main.perp[1] * 160 + main.dir[1] * al;
      const bg = new THREE.BoxGeometry(80, 16, 60), uvs = bg.attributes.uv; for (let k = 0; k < uvs.count; k++) uvs.setXY(k, uvs.getX(k) * 6, uvs.getY(k) * 4);
      const b = new THREE.Mesh(bg, i % 2 ? hm : fm); b.position.set(bx, height(bx, bz) + 8, bz); b.rotation.y = rot; b.castShadow = true; g.add(b);
    }
    const tx = main.cx + main.perp[0] * (off + 120), tz = main.cz + main.perp[1] * (off + 120), ty = height(tx, tz);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 40, 10), new THREE.MeshLambertMaterial({ color: '#e0e0dc' })); sh.position.set(tx, ty + 20, tz); g.add(sh);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(7, 5.5, 6, 10), new THREE.MeshLambertMaterial({ color: '#2a3d52' })); cab.position.set(tx, ty + 43, tz); g.add(cab);
    ap.tower = new THREE.Vector3(tx, ty + 46, tz);
    return g;
  }

  function rebuild() {
    if (area) { scene.remove(area); area.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map && !Object.values(TEX).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } }); }
    area = new THREE.Group(); scene.add(area); papis = []; airportGroups.clear();
    const R = rng(1234 + T.gen), tex = T.tex || {};
    const holes = (tex.patches || []).map(p => ({ x0: p.cx - p.half, x1: p.cx + p.half, z0: p.cz - p.half, z1: p.cz + p.half }));
    const lim = IN.size / 2 - IN.step * 2;
    fallback = [terrainMesh(IN, T.H, T.W, tex.inner, { holes }), ...(tex.patches || []).map((p, i) => terrainMesh(IN, T.H, T.W, p.m, { only: holes[i] })), terrainMesh(OUT, T.HO, T.WO, tex.outer, { lower: 6, holes: [{ x0: -lim, x1: lim, z0: -lim, z1: lim }] })];
    fallback.forEach(m => area.add(m));
    for (const rw of T.runways) {
      area.add(runwayMesh(rw));
      for (const end of [0, 1]) {
        const th = threshold(rw, end), left = end ? rw.perp : [-rw.perp[0], -rw.perp[1]], lights = [];
        const px = th.x + th.dir[0] * 300, pz = th.z + th.dir[1] * 300;
        for (let i = 0; i < 4; i++) {
          const o = rw.wid / 2 + 15 + (3 - i) * 9, s = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#fff', sizeAttenuation: false, fog: false }));
          s.scale.set(0.011, 0.011, 1); s.position.set(px + left[0] * o, height(px + left[0] * o, pz + left[1] * o) + 1.2, pz + left[1] * o);
          area.add(s); lights.push(s);
        }
        papis.push({ lights, x: px, z: pz, dir: th.dir, e: th.e });
        if (rw.len > 1800) for (let k = 1; k <= 8; k++) {
          const ax = th.x - th.dir[0] * k * 60, az = th.z - th.dir[1] * k * 60;
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#fff7d0', sizeAttenuation: false, fog: false })); s.scale.set(0.004, 0.004, 1);
          s.position.set(ax, height(ax, az) + 2, az); area.add(s);
        }
      }
    }
    for (const ap of T.airports) { const g = genericAirport(ap); area.add(g); airportGroups.set(ap.icao, { generic: g }); }
    // forêts : placées sur les pixels « bois » de l'imagerie (ou au bruit sans imagerie)
    const nT = Math.round((lod ? 0 : tex.inner ? 2200 : 4500) * quality), trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: '#2f4b27' }), nT);
    let samp = null;
    if (tex.inner) { const s = document.createElement('canvas'); s.width = s.height = 256; const g2 = s.getContext('2d', { willReadFrequently: true }); g2.drawImage(tex.inner.canvas, 0, 0, 256, 256); samp = { d: g2.getImageData(0, 0, 256, 256).data, m: tex.inner }; }
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let placed = 0;
    for (let i = 0; i < nT * 6 && placed < nT; i++) {
      const x = (R() - 0.5) * IN.size * 0.9, z = (R() - 0.5) * IN.size * 0.9, h = height(x, z);
      if (h < 5 || h > 2100 || isWater(x, z)) continue;
      if (samp) { const [la, lo] = toLatLon(x, z), [u, v] = samp.m.uv(la, lo), px = Math.min(255, Math.max(0, Math.floor(u * 256))), py = Math.min(255, Math.max(0, Math.floor((1 - v) * 256))), k = (py * 256 + px) * 4, r = samp.d[k], gg = samp.d[k + 1], b = samp.d[k + 2]; if (!(gg >= r && gg > b && r + gg + b < 230)) continue; }
      else if (fbm(x * 0.0005, z * 0.0005, 3) < 0) continue;
      if (T.airports.some(a => Math.hypot(x - a._s.cx, z - a._s.cz) < a._s.rad + 500)) continue;
      if (Math.abs(height(x + 40, z) - h) > 25) continue;
      const sz = 9 + R() * 9;
      for (let j = 0; j < 4 && placed < nT; j++) {
        const xx = x + (R() - 0.5) * 140, zz = z + (R() - 0.5) * 140;
        p.set(xx, height(xx, zz) + sz * 0.42, zz); s.set(sz * 0.35, sz, sz * 0.35);
        trees.setMatrixAt(placed++, mtx.compose(p, q, s));
      }
    }
    trees.count = placed; area.add(trees);
    if (!cloudsBuilt) {
      cloudsBuilt = true;
      const base = T.airports[0] ? T.airports[0]._s.a : 0;
      for (let i = 0; i < Math.round(70 * quality); i++) {
        const cx = (R() - 0.5) * 60000, cz = (R() - 0.5) * 60000, cy = base + 1600 + R() * 900;
        for (let j = 0; j < 6; j++) {
          const sp2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: 0.9 }));
          const sz = 500 + R() * 700; sp2.scale.set(sz * 1.6, sz, 1);
          sp2.position.set(cx + (R() - 0.5) * 900, cy + (R() - 0.5) * 140, cz + (R() - 0.5) * 900);
          clouds.add(sp2);
        }
      }
    }
  }

  return {
    sun, sky, rebuild,
    shift(dx, dz) { clouds.position.x += dx; clouds.position.z += dz; },
    applyOSM(ap, data) {
      const ent = airportGroups.get(ap.icao); if (!ent || !data) return 0;
      if (ent.osm) area.remove(ent.osm);
      const g = new THREE.Group(), r = buildOSM(data, g);
      if (r.count < 5) return 0;
      area.add(g); ent.osm = g;
      if (ent.generic) { area.remove(ent.generic); ent.generic = null; }
      if (r.tower) ap.tower = r.tower;
      return r.count;
    },
    lod,
    update(cam) {
      sky.position.copy(cam.position);
      if (lod) { lod.update(cam); const show = !lod.ready; for (const m of fallback) m.visible = show; }
      for (const c of clouds.children) {
        const wx = c.position.x + clouds.position.x - cam.position.x, wz = c.position.z + clouds.position.z - cam.position.z;
        if (wx > 30000) c.position.x -= 60000; else if (wx < -30000) c.position.x += 60000;
        if (wz > 30000) c.position.z -= 60000; else if (wz < -30000) c.position.z += 60000;
      }
      for (const P of papis) {
        const along = -((cam.position.x - P.x) * P.dir[0] + (cam.position.z - P.z) * P.dir[1]);
        const vis = along > 0 && along < 15000;
        const ang = Math.atan2(cam.position.y - P.e - 1.2, Math.max(1, along)) * 180 / Math.PI, th = [3.5, 3.17, 2.83, 2.5];
        P.lights.forEach((l, i) => { l.visible = vis; l.material.color.copy(ang > th[i] ? WHITE : RED); });
      }
    }
  };
}
