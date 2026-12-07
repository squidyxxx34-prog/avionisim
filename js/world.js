// AVIONISIM — monde : terrain, eau, pistes, PAPI, forêts, ville, nuages, ciel
import * as THREE from 'three';
import { SIZE, N, H, height, AIRPORTS, fbm } from './terrain.js';

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function runwayTexture(ap) {
  const W = 256, Hh = 4096, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const g = cv.getContext('2d');
  g.fillStyle = '#34363a'; g.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)'; g.fillRect(Math.random() * W, Math.random() * Hh, 2, 3); }
  const pxL = Hh / ap.len, pxW = W / ap.wid;
  g.fillStyle = '#e9e9e4';
  g.fillRect(pxW * 0.6, 0, pxW * 0.9, Hh); g.fillRect(W - pxW * 1.5, 0, pxW * 0.9, Hh);
  // axe
  for (let y = 60 * pxL; y < Hh - 60 * pxL; y += 60 * pxL) g.fillRect(W / 2 - pxW * 0.45, y, pxW * 0.9, 36 * pxL);
  const end = (flip, num) => {
    g.save(); if (flip) { g.translate(W, Hh); g.rotate(Math.PI); }
    // piano
    const n = 12, sw = (W - pxW * 6) / (n * 2);
    for (let i = 0; i < n; i++) { g.fillRect(pxW * 3 + i * sw * 2 + sw * 0.5, Hh - 36 * pxL, sw, 30 * pxL); }
    // numéro
    g.font = `bold ${Math.round(30 * pxL)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.save(); g.translate(W / 2, Hh - 50 * pxL); g.scale(pxW * 1.6 / pxL * 0.9, 1); g.fillText(num, 0, 0); g.restore();
    // point d'aboutissement + TDZ
    g.fillRect(W / 2 - pxW * 9, Hh - 400 * pxL, pxW * 4, 60 * pxL); g.fillRect(W / 2 + pxW * 5, Hh - 400 * pxL, pxW * 4, 60 * pxL);
    for (let k = 1; k < 4; k++) for (let j = 0; j < 3 - (k > 1 ? 1 : 0); j++) { g.fillRect(W / 2 - pxW * (7 + j * 1.6), Hh - (150 + 150 * k) * pxL + (k === 2 ? 150 * pxL : 0), pxW * 1, 22 * pxL); g.fillRect(W / 2 + pxW * (6 + j * 1.6), Hh - (150 + 150 * k) * pxL + (k === 2 ? 150 * pxL : 0), pxW * 1, 22 * pxL); }
    g.restore();
  };
  end(false, ap.n1); end(true, ap.n2);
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

export function buildWorld(scene, quality = 1) {
  const R = rng(1234);
  const HORIZON = new THREE.Color('#bcd3ea');
  scene.fog = new THREE.Fog(HORIZON, 3000, 38000 + quality * 6000);
  scene.add(new THREE.HemisphereLight('#dbe9ff', '#5a6b3a', 1.15));
  const sun = new THREE.DirectionalLight('#fff6e5', 1.9); sun.position.set(0.5, 1, 0.35); scene.add(sun);

  // ciel
  const skyG = new THREE.SphereGeometry(70000, 32, 16), sc = [], cH = new THREE.Color('#c9dcef'), cZ = new THREE.Color('#2f6fc0'), tmp = new THREE.Color();
  const sp = skyG.attributes.position;
  for (let i = 0; i < sp.count; i++) { const t = Math.max(0, sp.getY(i) / 70000); tmp.copy(cH).lerp(cZ, Math.pow(t, 0.55)); sc.push(tmp.r, tmp.g, tmp.b); }
  skyG.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
  const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -1; scene.add(sky);

  // terrain
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, N, N); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) pos.setY(k, H[k]);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  const grass = new THREE.Color('#5d7f3a'), grass2 = new THREE.Color('#7c8f47'), forest = new THREE.Color('#33522a'), rock = new THREE.Color('#7a7166'), snow = new THREE.Color('#f2f4f7'), sand = new THREE.Color('#cbbd8c'), sea = new THREE.Color('#2d4f6b');
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), z = pos.getZ(k), h = pos.getY(k), ny = nrm.getY(k), n = fbm(x * 0.0009, z * 0.0009, 3);
    if (h < 1) c.copy(sea); else if (h < 8) c.copy(sand);
    else { c.copy(grass).lerp(grass2, n * 0.5 + 0.5); if (h > 500 + n * 200) c.lerp(forest, Math.min(1, (h - 500) / 300)); if (h > 1300 + n * 250) c.copy(rock); if (ny < 0.78) c.lerp(rock, Math.min(1, (0.78 - ny) * 4)); if (h > 2000 + n * 300) c.copy(snow); }
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })));

  const water = new THREE.Mesh(new THREE.PlaneGeometry(200000, 200000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#2f5a7c' }));
  water.position.y = 0.2; scene.add(water);

  // pistes, PAPI, aérogares
  const papis = [];
  const papiMat = () => new THREE.SpriteMaterial({ color: '#fff', sizeAttenuation: false, fog: false, depthTest: true });
  for (const ap of AIRPORTS) {
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(ap.wid, ap.len).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: runwayTexture(ap), polygonOffset: true, polygonOffsetFactor: -4 }));
    rw.position.set(ap.x, ap.elev + 0.08, ap.z); rw.rotation.y = -ap.hdg * Math.PI / 180; scene.add(rw);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(260, ap.len * 0.45).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#6d6f72', polygonOffset: true, polygonOffsetFactor: -2 }));
    const off = ap.wid / 2 + 220;
    apron.position.set(ap.x + ap.perp[0] * off, ap.elev + 0.05, ap.z + ap.perp[1] * off); apron.rotation.y = rw.rotation.y; scene.add(apron);
    // bâtiments
    const bm = new THREE.MeshLambertMaterial({ color: '#d6d2c8' }), rm = new THREE.MeshLambertMaterial({ color: '#8a3b2e' });
    for (let i = 0; i < 5; i++) {
      const al = -ap.len * 0.18 + i * 120, o2 = off + 170;
      const b = new THREE.Mesh(new THREE.BoxGeometry(70, 18, 55), i % 2 ? bm : rm);
      b.position.set(ap.x + ap.perp[0] * o2 + ap.dir[0] * al, ap.elev + 9, ap.z + ap.perp[1] * o2 + ap.dir[1] * al); b.rotation.y = rw.rotation.y; scene.add(b);
    }
    const tw = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 38, 10), bm); shaft.position.y = 19; tw.add(shaft);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(7, 5.5, 6, 10), new THREE.MeshLambertMaterial({ color: '#2a3d52' })); cab.position.y = 41; tw.add(cab);
    const tAl = ap.len * 0.15, tO = off + 120;
    tw.position.set(ap.x + ap.perp[0] * tO + ap.dir[0] * tAl, ap.elev, ap.z + ap.perp[1] * tO + ap.dir[1] * tAl); scene.add(tw);
    ap.tower = tw.position.clone().add(new THREE.Vector3(0, 44, 0));
    // PAPI (côté gauche, 300 m après le seuil)
    const tx = ap.x - ap.dir[0] * ap.len / 2, tz = ap.z - ap.dir[1] * ap.len / 2;
    const lights = [];
    for (let i = 0; i < 4; i++) {
      const o = -(ap.wid / 2 + 15 + (3 - i) * 9), s = new THREE.Sprite(papiMat());
      s.scale.set(0.012, 0.012, 1);
      s.position.set(tx + ap.dir[0] * 300 + ap.perp[0] * o, ap.elev + 1.2, tz + ap.dir[1] * 300 + ap.perp[1] * o);
      scene.add(s); lights.push(s);
    }
    papis.push({ ap, lights, x: tx + ap.dir[0] * 300, z: tz + ap.dir[1] * 300 });
  }

  // forêts
  const nT = Math.round(2600 * quality);
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: '#2e4d27' }), nT);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let placed = 0;
  for (let i = 0; i < nT * 4 && placed < nT; i++) {
    const x = (R() - 0.5) * SIZE * 0.9, z = (R() - 0.5) * SIZE * 0.9, h = height(x, z);
    if (h < 10 || h > 1500) continue;
    if (fbm(x * 0.0004, z * 0.0004, 3) < -0.05) continue;
    let near = false;
    for (const ap of AIRPORTS) if (Math.hypot(x - ap.x, z - ap.z) < ap.len * 0.75 + 600) near = true;
    if (near || Math.abs(height(x + 30, z) - h) > 14) continue;
    const sz = 9 + R() * 10;
    for (let j = 0; j < 3 && placed < nT; j++) {
      const xx = x + (R() - 0.5) * 120, zz = z + (R() - 0.5) * 120;
      p.set(xx, height(xx, zz) + sz * 0.45, zz); s.set(sz * 0.35, sz, sz * 0.35);
      trees.setMatrixAt(placed++, mtx.compose(p, q, s));
    }
  }
  trees.count = placed; scene.add(trees);

  // ville
  const nB = Math.round(320 * quality);
  const town = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), nB);
  const tc = new THREE.Color(); let nb = 0;
  for (let i = 0; i < nB * 3 && nb < nB; i++) {
    const x = -4200 + (R() - 0.5) * 2600, z = 3800 + (R() - 0.5) * 2600, h = height(x, z);
    if (h < 3) continue;
    const w = 12 + R() * 22, hh = 6 + R() * R() * 45;
    p.set(x, h + hh / 2, z); s.set(w, hh, w * (0.6 + R() * 0.8));
    town.setMatrixAt(nb, mtx.compose(p, q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * 0.3), s));
    town.setColorAt(nb++, tc.setHSL(0.08 + R() * 0.05, 0.15, 0.55 + R() * 0.3));
  }
  town.count = nb; q.identity(); scene.add(town);

  // nuages
  const ctex = cloudTexture(), clouds = new THREE.Group();
  for (let i = 0; i < Math.round(55 * quality); i++) {
    const cx = (R() - 0.5) * 36000, cz = (R() - 0.5) * 36000, cy = 1700 + R() * 900;
    for (let j = 0; j < 6; j++) {
      const sp2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: 0.9 }));
      const sz = 500 + R() * 700; sp2.scale.set(sz * 1.6, sz, 1);
      sp2.position.set(cx + (R() - 0.5) * 900, cy + (R() - 0.5) * 140, cz + (R() - 0.5) * 900);
      clouds.add(sp2);
    }
  }
  scene.add(clouds);

  const RED = new THREE.Color('#ff2a1a'), WHITE = new THREE.Color('#ffffff');
  return {
    sky,
    update(cam) {
      sky.position.copy(cam.position);
      for (const P of papis) {
        const along = -((cam.position.x - P.x) * P.ap.dir[0] + (cam.position.z - P.z) * P.ap.dir[1]);
        const ang = Math.atan2(cam.position.y - P.ap.elev - 1.2, Math.max(1, along)) * 180 / Math.PI;
        const th = [3.5, 3.17, 2.83, 2.5];
        P.lights.forEach((l, i) => l.material.color.copy(ang > th[i] ? WHITE : RED));
        const vis = along > 0 && along < 15000;
        P.lights.forEach(l => l.visible = vis);
      }
    }
  };
}
