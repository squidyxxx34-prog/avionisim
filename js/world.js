// AVIONISIM — monde : terrain réel, mer, pistes texturées, PAPI, forêts, nuages, ciel
import * as THREE from 'three';
import { IN, OUT, T, height, isWater, fbm, rwyElev, threshold } from './terrain.js';
import { buildOSM } from './osm.js';

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function runwayTexture(rw) {
  const W = 256, H = 4096, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#35373b'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 12000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)'; g.fillRect(Math.random() * W, Math.random() * H, 2, 3); }
  // traces de pneus dans les zones de toucher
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
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function cloudTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  for (let i = 0; i < 14; i++) {
    const x = 34 + Math.random() * 60, y = 40 + Math.random() * 48, r = 18 + Math.random() * 28;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const COL = { grass: new THREE.Color('#5f7d3c'), grass2: new THREE.Color('#86904c'), field: new THREE.Color('#a59a5c'), forest: new THREE.Color('#34502b'), rock: new THREE.Color('#7b7368'), snow: new THREE.Color('#f1f3f6'), sand: new THREE.Color('#cdbf90'), sea: new THREE.Color('#2b5674'), dry: new THREE.Color('#a68f63') };
function colorAt(c, x, z, h, ny, water, lat) {
  if (water) return c.copy(COL.sea);
  const n = fbm(x * 0.0007, z * 0.0007, 3), n2 = fbm(x * 0.003 + 5, z * 0.003, 2);
  const arid = Math.abs(lat) < 35 && Math.abs(lat) > 15 ? 0.6 : 0;
  if (h < 1.2) return c.copy(COL.sand);
  c.copy(COL.grass).lerp(COL.grass2, n * 0.5 + 0.5);
  if (n2 > 0.25) c.lerp(COL.field, 0.5);
  if (arid) c.lerp(COL.dry, arid);
  if (h > 450 + n * 250) c.lerp(COL.forest, Math.min(1, (h - 450) / 400));
  const snowLine = 2600 - Math.max(0, Math.abs(lat) - 40) * 60;
  if (h > snowLine - 500 + n * 200) c.lerp(COL.rock, Math.min(1, (h - snowLine + 500) / 400));
  if (ny < 0.8) c.lerp(COL.rock, Math.min(1, (0.8 - ny) * 3.5));
  if (h > snowLine + n * 300 && ny > 0.6) c.copy(COL.snow);
  return c;
}

export function buildWorld(scene, quality = 1) {
  const HORIZON = new THREE.Color('#bcd3ea');
  scene.fog = new THREE.Fog(HORIZON, 4000, 60000 + quality * 15000);
  scene.add(new THREE.HemisphereLight('#dbe9ff', '#5a6b3a', 1.0));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2); sun.position.set(0.45, 1, 0.3).multiplyScalar(500); scene.add(sun); scene.add(sun.target);

  // ciel
  const skyG = new THREE.SphereGeometry(110000, 32, 16), sc = [], cH = new THREE.Color('#cadcf0'), cZ = new THREE.Color('#2c6cc0'), tmp = new THREE.Color();
  const sp = skyG.attributes.position;
  for (let i = 0; i < sp.count; i++) { const t = Math.max(0, sp.getY(i) / 110000); tmp.copy(cH).lerp(cZ, Math.pow(t, 0.55)); sc.push(tmp.r, tmp.g, tmp.b); }
  skyG.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
  const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -1; scene.add(sky);

  let area = null, papis = [], clouds = null;
  const ctex = cloudTexture();
  const RED = new THREE.Color('#ff2a1a'), WHITE = new THREE.Color('#ffffff');

  function terrainMesh(cfg, H, Wm, skipInner) {
    const n = cfg.n, R = n + 1, pos = new Float32Array(R * R * 3), col = new Float32Array(R * R * 3);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const k = j * R + i; pos[k * 3] = -cfg.size / 2 + i * cfg.step; pos[k * 3 + 1] = H[k] - (skipInner ? 4 : 0); pos[k * 3 + 2] = -cfg.size / 2 + j * cfg.step; }
    const idx = [], all = [];
    const lim = IN.size / 2 - IN.step * 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * R + i, b = a + 1, c = a + R, d = c + 1; all.push(a, c, b, b, c, d);
      if (skipInner) { const x0 = -cfg.size / 2 + i * cfg.step, z0 = -cfg.size / 2 + j * cfg.step; if (x0 > -lim && x0 + cfg.step < lim && z0 > -lim && z0 + cfg.step < lim) continue; }
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(all); g.computeVertexNormals(); g.setIndex(idx);
    const nrm = g.attributes.normal, c = new THREE.Color();
    for (let k = 0; k < R * R; k++) { colorAt(c, pos[k * 3], pos[k * 3 + 2], H[k], nrm.getY(k), Wm[k], T.ref.lat); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = !skipInner;
    return m;
  }

  function rebuild() {
    if (area) { scene.remove(area); area.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
    area = new THREE.Group(); scene.add(area); papis = [];
    const R = rng(1234);
    area.add(terrainMesh(IN, T.H, T.W, false));
    area.add(terrainMesh(OUT, T.HO, T.WO, true));
    // pistes
    for (const rw of T.runways) {
      const g = new THREE.PlaneGeometry(rw.wid, rw.len, 1, Math.max(2, Math.round(rw.len / 150))); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position, base = (rw.e1 + rw.e2) / 2;
      for (let i = 0; i < p.count; i++) { const al = rw.len / 2 - p.getZ(i); p.setY(i, rwyElev(rw, al) - base + 0.12); }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: runwayTexture(rw) }));
      m.position.set(rw.cx, base, rw.cz); m.rotation.y = -rw.hdg * Math.PI / 180; m.receiveShadow = true; area.add(m);
      // PAPI des deux côtés
      for (const end of [0, 1]) {
        const th = threshold(rw, end), left = end ? rw.perp : [-rw.perp[0], -rw.perp[1]], lights = [];
        const px = th.x + th.dir[0] * 300, pz = th.z + th.dir[1] * 300;
        for (let i = 0; i < 4; i++) {
          const o = rw.wid / 2 + 15 + (3 - i) * 9, s = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#fff', sizeAttenuation: false, fog: false }));
          s.scale.set(0.011, 0.011, 1); s.position.set(px + left[0] * o, height(px + left[0] * o, pz + left[1] * o) + 1.2, pz + left[1] * o);
          area.add(s); lights.push(s);
        }
        papis.push({ lights, x: px, z: pz, dir: th.dir, e: th.e });
        // feux d'approche (barrette blanche)
        if (rw.len > 1800) for (let k = 1; k <= 8; k++) {
          const ax = th.x - th.dir[0] * k * 60, az = th.z - th.dir[1] * k * 60;
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#fff7d0', sizeAttenuation: false, fog: false })); s.scale.set(0.004, 0.004, 1);
          s.position.set(ax, height(ax, az) + 2, az); area.add(s);
        }
      }
    }
    // tour générique par aéroport (remplacée par la vraie si OSM la fournit)
    for (const ap of T.airports) {
      const rws = T.runways.filter(r => r.ap === ap), main = rws.reduce((a, b) => (b.len > a.len ? b : a));
      const off = main.wid / 2 + 260, tx = main.cx + main.perp[0] * off, tz = main.cz + main.perp[1] * off;
      ap.tower = new THREE.Vector3(tx, height(tx, tz) + 45, tz);
      ap.generic = { main, off };
    }
    // forêts
    const nT = Math.round(4500 * quality), trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: '#2f4b27' }), nT);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let placed = 0;
    for (let i = 0; i < nT * 5 && placed < nT; i++) {
      const x = (R() - 0.5) * IN.size * 0.92, z = (R() - 0.5) * IN.size * 0.92, h = height(x, z);
      if (h < 5 || h > 2000 || isWater(x, z) || fbm(x * 0.0005, z * 0.0005, 3) < 0) continue;
      if (T.airports.some(a => Math.hypot(x - a.cx, z - a.cz) < a.rad + 500)) continue;
      if (Math.abs(height(x + 40, z) - h) > 25) continue;
      const sz = 9 + R() * 10;
      for (let j = 0; j < 4 && placed < nT; j++) {
        const xx = x + (R() - 0.5) * 160, zz = z + (R() - 0.5) * 160;
        p.set(xx, height(xx, zz) + sz * 0.42, zz); s.set(sz * 0.35, sz, sz * 0.35);
        trees.setMatrixAt(placed++, mtx.compose(p, q, s));
      }
    }
    trees.count = placed; area.add(trees);
    // nuages
    if (clouds) scene.remove(clouds);
    clouds = new THREE.Group();
    const base = (T.main ? T.main.elev * 0.3048 : 0) + 1500;
    for (let i = 0; i < Math.round(60 * quality); i++) {
      const cx = (R() - 0.5) * 50000, cz = (R() - 0.5) * 50000, cy = base + R() * 900;
      for (let j = 0; j < 6; j++) {
        const sp2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: 0.9 }));
        const sz = 500 + R() * 700; sp2.scale.set(sz * 1.6, sz, 1);
        sp2.position.set(cx + (R() - 0.5) * 900, cy + (R() - 0.5) * 140, cz + (R() - 0.5) * 900);
        clouds.add(sp2);
      }
    }
    scene.add(clouds);
  }

  // aéroport générique si OSM indisponible
  function genericAirports() {
    const g = new THREE.Group(), bm = new THREE.MeshLambertMaterial({ color: '#d6d2c8' }), rm = new THREE.MeshLambertMaterial({ color: '#7d8a96' }), am = new THREE.MeshLambertMaterial({ color: '#86888b' });
    for (const ap of T.airports) {
      const { main, off } = ap.generic, rot = -main.hdg * Math.PI / 180;
      const ax = main.cx + main.perp[0] * off * 0.75, az = main.cz + main.perp[1] * off * 0.75;
      const apron = new THREE.Mesh(new THREE.PlaneGeometry(220, Math.min(main.len * 0.4, 900)).rotateX(-Math.PI / 2), am);
      apron.position.set(ax, height(ax, az) + 0.06, az); apron.rotation.y = rot; g.add(apron);
      for (let i = 0; i < 5; i++) {
        const al = (i - 2) * 130, bx = ax + main.perp[0] * 170 + main.dir[0] * al, bz = az + main.perp[1] * 170 + main.dir[1] * al;
        const b = new THREE.Mesh(new THREE.BoxGeometry(80, 16, 60), i % 2 ? bm : rm); b.position.set(bx, height(bx, bz) + 8, bz); b.rotation.y = rot; g.add(b);
      }
      const tw = new THREE.Group(), sh = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 40, 10), bm); sh.position.y = 20; tw.add(sh);
      const cab = new THREE.Mesh(new THREE.CylinderGeometry(7, 5.5, 6, 10), new THREE.MeshLambertMaterial({ color: '#2a3d52' })); cab.position.y = 43; tw.add(cab);
      tw.position.set(ap.tower.x, ap.tower.y - 45, ap.tower.z); g.add(tw);
    }
    area.add(g); return g;
  }

  return {
    sun, sky,
    rebuild,
    applyOSM(ap, data) {
      if (!data) { genericAirports(); return 0; }
      const g = new THREE.Group(), r = buildOSM(data, g); area.add(g);
      if (r.tower) ap.tower = r.tower;
      if (r.count < 5) genericAirports();
      return r.count;
    },
    genericAirports,
    update(cam) {
      sky.position.copy(cam.position);
      for (const P of papis) {
        const along = -((cam.position.x - P.x) * P.dir[0] + (cam.position.z - P.z) * P.dir[1]);
        const vis = along > 0 && along < 15000;
        const ang = Math.atan2(cam.position.y - P.e - 1.2, Math.max(1, along)) * 180 / Math.PI, th = [3.5, 3.17, 2.83, 2.5];
        P.lights.forEach((l, i) => { l.visible = vis; l.material.color.copy(ang > th[i] ? WHITE : RED); });
      }
    }
  };
}
