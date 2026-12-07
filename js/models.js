// AVIONISIM — modèles 3D procéduraux détaillés : fuselage profilé + livrée texturée, ailes à profil NACA,
// nacelles avec soufflante, trains articulés (rentrée animée), feux, gouvernes mobiles, PBR
import * as THREE from 'three';
const D2R = Math.PI / 180, V3 = (x, y, z) => new THREE.Vector3(x, y, z);

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.05, envMapIntensity: 0.55, ...o });

// --- profil NACA 4 chiffres (cambrure m, position p), points du BF au BA (extrados) puis retour (intrados)
function airfoil(t, m = 0.02, p = 0.4, n = 11) {
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 - Math.cos(i / n * Math.PI)) / 2;
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const yc = m ? (x < p ? m / (p * p) * (2 * p * x - x * x) : m / ((1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x)) : 0;
    up.push([x, yc + yt]); lo.push([x, yc - yt]);
  }
  return [...up.reverse(), ...lo.slice(1)];
}
// lissage par sections : s = [{le: Vector3, c, t, n: axe d'épaisseur, d: axe de corde, cam}]
function loft(secs, cap = true) {
  const pos = [], idx = [];
  const rings = secs.map(s => {
    const af = airfoil(s.t, s.cam ?? 0.02), d = s.d || V3(0, 0, 1);
    return af.map(([x, y]) => s.le.clone().addScaledVector(d, x * s.c).addScaledVector(s.n, y * s.c));
  });
  const K = rings[0].length;
  rings.forEach(r => r.forEach(p => pos.push(p.x, p.y, p.z)));
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < K - 1; k++) {
    const a = i * K + k, b = a + 1, c = a + K, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  if (cap) {
    const last = rings[rings.length - 1], ci = pos.length / 3, ctr = last.reduce((s, p) => s.add(p), V3(0, 0, 0)).divideScalar(K);
    pos.push(ctr.x, ctr.y, ctr.z);
    const off = (rings.length - 1) * K; for (let k = 0; k < K - 1; k++) idx.push(off + k, off + k + 1, ci);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function lathe(profile, seg = 20) { const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(Math.max(r, 0.001), z)), seg); g.rotateX(Math.PI / 2); return g; }
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o; };
function between(a, b, r, m) { // cylindre entre deux points
  const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r, r, len, 8); g.translate(0, len / 2, 0);
  const o = mesh(g, m); o.position.copy(a); o.quaternion.setFromUnitVectors(V3(0, 1, 0), b.clone().sub(a).normalize()); return o;
}

// --- fuselage : sections elliptiques, UV pour la livrée
function fuselageSection(m, L, z) {
  const R = m.r, Hh = m.r * (m.rh || 1) * (m.ga ? 1.12 : 1), dz = z + L / 2;
  if (dz < m.nose) {
    const t = dz / m.nose;
    if (m.ga) { const s = Math.sqrt(1 - (1 - t) ** 2); return { w: R * (0.48 + 0.52 * s), yT: Hh * (0.25 + 0.75 * s ** 1.3) - Hh * 0.1, yB: -Hh * (0.5 + 0.5 * s) }; }
    const yc = -0.22 * Hh * (1 - t) ** 2;
    return { w: R * Math.sqrt(1 - (1 - t) ** 2.3), yT: yc + (Hh - yc) * Math.pow(1 - (1 - t) ** 1.6, 0.62), yB: yc - (Hh + yc) * Math.sqrt(1 - (1 - t) ** 2.4) };
  }
  if (dz > L - m.tail) {
    const t = (dz - (L - m.tail)) / m.tail, up = m.up, endH = 0.14 * Hh;
    return { w: R * (1 - 0.86 * t ** 1.25), yT: Hh + (up + endH - Hh) * t ** (m.ga ? 1.1 : 2.0), yB: -Hh + (up - endH + Hh) * t ** (m.ga ? 1.0 : 0.95) };
  }
  return { w: R, yT: Hh, yB: -Hh };
}
function fuselageGeo(m, L, NS = 64, NR = 28) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS, s = (1 - Math.cos(u * Math.PI)) / 2 * 0.35 + u * 0.65, z = -L / 2 + L * s;
    const S = fuselageSection(m, L, z), yc = (S.yT + S.yB) / 2;
    for (let k = 0; k <= NR; k++) {
      const th = k / NR * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
      const sq = m.ga ? 1 : 1; // super-ellipse possible
      pos.push(S.w * sn * sq, c >= 0 ? yc + (S.yT - yc) * c : yc + (yc - S.yB) * c, z);
      uv.push(s, k / NR);
    }
  }
  const R = NR + 1;
  for (let i = 0; i < NS; i++) for (let k = 0; k < NR; k++) { const a = i * R + k, b = a + 1, c = a + R, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// --- livrée : canvas (x = position le long du fuselage, y = angle autour, 0 = dessus, 0.25 = côté droit)
function livery(def, m) {
  const L = def.L, W = 2048, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), Hh = m.r * (m.rh || 1) * (m.ga ? 1.12 : 1);
  const X = (dz) => dz / L * W;
  const Yside = (y, side) => { const th = Math.acos(Math.max(-1, Math.min(1, y / Hh))); return side > 0 ? th / (2 * Math.PI) * H : H - th / (2 * Math.PI) * H; };
  const pxm = W / L, pym = H / (2 * Math.PI * Hh); // px par mètre
  g.fillStyle = m.body; g.fillRect(0, 0, W, H);
  const sides = [1, -1];
  // ventre gris (airliners)
  if (m.windows) { g.fillStyle = '#c8ccd1'; g.fillRect(0, H * 0.36, W, H * 0.28); }
  // bande de décoration
  for (const s of sides) {
    g.fillStyle = m.stripe;
    const y1 = Yside(m.windows ? -0.08 * Hh : -0.05 * Hh, s), y2 = Yside(m.windows ? -0.3 * Hh : -0.28 * Hh, s);
    g.beginPath(); g.moveTo(X(m.nose * 0.7), Math.min(y1, y2)); g.lineTo(W, Math.min(y1, y2) - (s > 0 ? 40 : -40) * 0); g.lineTo(W, Math.max(y1, y2)); g.lineTo(X(m.nose * 0.7), Math.max(y1, y2)); g.fill();
    if (!m.windows) { g.fillStyle = m.acc; const y3 = Yside(-0.38 * Hh, s), y4 = Yside(-0.46 * Hh, s); g.fillRect(X(m.nose * 0.5), Math.min(y3, y4), W, Math.abs(y4 - y3)); }
  }
  g.fillStyle = '#121a24';
  if (m.windows) {
    // hublots
    const wy = 0.3 * Hh, ww = 0.26 * pxm, wh = 0.36 * pym, pitch = 0.53 * pxm;
    const doors = [m.nose + 2.2, L * 0.47, L - m.tail - 1.2];
    for (const s of sides) {
      const yc = Yside(wy, s);
      for (let x = X(m.nose + 3.0); x < X(L - m.tail - 0.4); x += pitch) {
        if (doors.some(d => Math.abs(x - X(d)) < 1.3 * pxm)) continue;
        rrect(g, x - ww / 2, yc - wh / 2, ww, wh, Math.min(ww, wh) * 0.45); g.fill();
      }
      if ((m.rh || 1) > 1.1) { const y2 = Yside(0.74 * Hh, s); for (let x = X(m.nose + 5); x < X(L - m.tail - 3); x += pitch) { rrect(g, x - ww / 2, y2 - wh / 2, ww, wh * 0.9, ww * 0.4); g.fill(); } }
      // portes
      g.strokeStyle = 'rgba(40,50,60,0.75)'; g.lineWidth = 2;
      for (const d of doors) { const dw = (d === L * 0.47 ? 0.6 : 0.95) * pxm, dh = (d === L * 0.47 ? 1.0 : 1.9) * pym, y0 = Yside(d === L * 0.47 ? 0.25 * Hh : 0.15 * Hh, s); rrect(g, X(d) - dw / 2, y0 - dh / 2, dw, dh, 6); g.stroke(); }
      // titres
      g.save(); g.fillStyle = m.acc; const fs = 0.95 * pym;
      g.translate(X(m.nose + 4 + L * 0.06), Yside(0.62 * Hh, s)); g.scale(s > 0 ? -1 : 1, s > 0 ? 1 : -1);
      g.font = `900 ${fs}px Arial`; g.textAlign = s > 0 ? 'right' : 'left'; g.textBaseline = 'middle'; g.fillText('AVIONISIM', 0, 0); g.restore();
    }
    // pare-brise
    for (const s of sides) for (let i = 0; i < 3; i++) {
      const th0 = (14 + i * 22) * D2R, th1 = th0 + 18 * D2R, x0 = X(m.nose * (0.58 + i * 0.07)), x1 = X(m.nose * (0.8 + i * 0.05));
      const y0 = (s > 0 ? th0 : 2 * Math.PI - th0) / (2 * Math.PI) * H, y1 = (s > 0 ? th1 : 2 * Math.PI - th1) / (2 * Math.PI) * H;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1 - (x1 - x0) * 0.15, y0); g.lineTo(x1, y1); g.lineTo(x0 + (x1 - x0) * 0.12, y1); g.fill();
    }
    if (m.mask) { g.fillStyle = '#0d0d0f'; g.fillRect(X(m.nose * 0.5), 0, X(m.nose * 0.42), H * 0.22); g.fillRect(X(m.nose * 0.5), H * 0.78, X(m.nose * 0.42), H * 0.22); }
  } else {
    // aviation légère / affaires : verrière + vitres cabine
    const cab0 = m.cab0 ?? m.nose * 1.05, cab1 = m.cab1 ?? m.nose * 1.05 + (m.bizjet ? L * 0.35 : L * 0.2);
    g.fillStyle = '#1a2533';
    // pare-brise (dessus avant de la cabine)
    g.beginPath(); g.moveTo(X(cab0 - 0.5), H * 0.0); g.lineTo(X(cab0 + 0.4), H * 0.0); g.lineTo(X(cab0 + 0.3), H * 0.16); g.lineTo(X(cab0 - 0.6), H * 0.13); g.fill();
    g.beginPath(); g.moveTo(X(cab0 - 0.5), H); g.lineTo(X(cab0 + 0.4), H); g.lineTo(X(cab0 + 0.3), H * 0.84); g.lineTo(X(cab0 - 0.6), H * 0.87); g.fill();
    for (const s of sides) {
      if (m.bizjet) { const wy = Yside(0.25 * Hh, s); for (let x = X(cab0 + 1.2); x < X(cab1); x += 0.95 * pxm) { g.beginPath(); g.ellipse(x, wy, 0.22 * pxm, 0.3 * pym, 0, 0, 7); g.fill(); } }
      else { const yA = Yside(0.68 * Hh, s), yB = Yside(0.02 * Hh, s); rrect(g, X(cab0 + 0.1), Math.min(yA, yB), X(cab1 - cab0), Math.abs(yB - yA), 14); g.fill(); g.fillStyle = m.body; g.fillRect(X(cab0 + (cab1 - cab0) * 0.48), Math.min(yA, yB), 0.08 * pxm, Math.abs(yB - yA)); g.fillStyle = '#1a2533'; }
      // immatriculation
      g.save(); g.fillStyle = m.stripe; const fs = (m.bizjet ? 0.55 : 0.42) * pym;
      g.translate(X(L - m.tail * 0.62), Yside(0.1 * Hh, s)); g.scale(s > 0 ? -1 : 1, s > 0 ? 1 : -1);
      g.font = `800 ${fs}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(m.reg || 'F-GAVS', 0, 0); g.restore();
    }
  }
  if (m.windows) for (const s of sides) { g.save(); g.fillStyle = '#4a5560'; g.translate(X(L - m.tail * 0.7), Yside(0.25 * Hh, s)); g.scale(s > 0 ? -1 : 1, s > 0 ? 1 : -1); g.font = `700 ${0.45 * pym}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(m.reg || 'F-WAVS', 0, 0); g.restore(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
  return t;
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// gouverne articulée (charnière A→B)
function surf(A, B, ca, cb, th, n, mat) {
  const mid = A.clone().add(B).multiplyScalar(0.5);
  const g = loft([{ le: A.clone().sub(mid), c: ca, t: th, n, cam: 0 }, { le: B.clone().sub(mid), c: cb, t: th, n, cam: 0 }], false);
  const o = new THREE.Object3D(); o.position.copy(mid); o.add(mesh(g, mat));
  o.userData.axis = B.clone().sub(A).normalize();
  return o;
}

export function buildModel(def) {
  const m = { ...def.m }, L = def.L, r = m.r, rh = m.rh || 1;
  m.ga = !def.airliner && !(def.engine.type === 'jet') && !m.windows;
  m.bizjet = def.engine.type === 'jet' && !def.airliner;
  const Hh = r * rh * (m.ga ? 1.12 : 1);
  const root = new THREE.Group();
  const paintMap = livery(def, m);
  const body = std('#ffffff', { map: paintMap, roughness: 0.32, metalness: 0.05 });
  const wingMat = std(m.windows ? '#dfe2e6' : m.body, { side: THREE.DoubleSide, roughness: 0.38 });
  const accMat = std(m.acc, { side: THREE.DoubleSide, roughness: 0.35 }), stripeMat = std(m.stripe, { roughness: 0.35 });
  const surfMat = std(m.windows ? '#cfd3d8' : m.body, { side: THREE.DoubleSide, roughness: 0.4 });
  const metal = std('#a9b0b8', { metalness: 0.85, roughness: 0.28 }), chrome = std('#e4e8ec', { metalness: 1, roughness: 0.12 });
  const dark = std('#20262e', { roughness: 0.6 }), rubber = std('#141414', { roughness: 0.92 }), nacMat = std(m.windows ? '#e9ebee' : m.body, { roughness: 0.3, metalness: 0.1 });
  const out = { group: root, props: [], fans: [], ail: [], flaps: [], elev: [], rud: [], gearLegs: [], lights: { strobe: [], beacon: [], land: [] }, ext: [] };

  // --- fuselage
  root.add(mesh(fuselageGeo(m, L, m.ga ? 48 : 70, m.ga ? 24 : 30), body));
  const secAt = (z) => fuselageSection(m, L, z);

  // --- aile
  const half = def.b / 2, tq = Math.tan((def.sweep || 0) * D2R);
  const wy0 = m.wing === 'high' ? Hh * 0.92 : m.wing === 'mid' ? 0 : -Hh * 0.62;
  const tLE = tq + (m.cr - m.ct) / (4 * half) * 0.9, dih = Math.tan((m.dih || 0) * D2R);
  const rootQC = -0.42 * half * tq + 0.05 * m.cr, rootLE = rootQC - m.cr / 4;
  const kink = def.airliner ? 0.36 : 0;
  const ck = def.airliner ? m.ct + (m.cr - m.ct) * 0.42 : 0;
  const teK = rootLE + kink * half * tLE + ck;
  const chordAt = (s) => def.airliner && s < kink ? teK - (rootLE + s * half * tLE) : (def.airliner ? ck + (m.ct - ck) * (s - kink) / (1 - kink) : m.cr + (m.ct - m.cr) * s);
  const W = (s) => ({ x: s * half, y: wy0 + s * half * dih, le: rootLE + s * half * tLE, c: chordAt(s) });
  const tRoot = def.airliner ? 0.15 : 0.15, tTip = def.airliner ? 0.105 : 0.12;
  for (const sd of [-1, 1]) {
    const S = (def.airliner ? [0, kink, 0.7, 1] : [0, 0.5, 1]).map(s => { const w = W(s); return { le: V3(sd * w.x, w.y, w.le), c: w.c, t: tRoot + (tTip - tRoot) * s, n: V3(-sd * dih * 0.0, 1, 0) }; });
    root.add(mesh(loft(S), wingMat));
    // aileron, volets
    const mk = (s0, s1, frac) => { const a = W(s0), b = W(s1); return surf(V3(sd * a.x, a.y, a.le + a.c * (1 - frac)), V3(sd * b.x, b.y, b.le + b.c * (1 - frac)), a.c * frac * 1.02, b.c * frac * 1.02, 0.07, V3(0, 1, 0), surfMat); };
    const ail = mk(def.airliner ? 0.74 : 0.6, def.airliner ? 0.94 : 0.95, 0.25); ail.userData.side = sd; out.ail.push(ail); root.add(ail);
    if (def.flaps.length > 1) {
      const segs = def.airliner ? [[0.06, kink], [kink, 0.72]] : [[0.08, 0.58]];
      for (const [a, b] of segs) { const f = mk(a, b, def.airliner ? 0.28 : 0.27); f.userData.side = sd; out.flaps.push(f); root.add(f); }
    }
    // carénages de rails de volets
    if (def.airliner) for (const s of [0.24, 0.44, 0.62]) {
      const w = W(s), f = mesh(new THREE.SphereGeometry(1, 10, 8), wingMat);
      f.scale.set(w.c * 0.05, w.c * 0.07, w.c * 0.32); f.position.set(sd * w.x, w.y - w.c * 0.06, w.le + w.c * 0.95); root.add(f);
    }
    // winglets
    if (m.winglet) {
      const w = W(1), hgt = m.winglet === 'fence' ? def.b * 0.035 : def.b * 0.06;
      const wl = loft([{ le: V3(sd * w.x, w.y, w.le), c: w.c, t: 0.1, n: V3(sd, 0, 0), cam: 0 },
        { le: V3(sd * (w.x + hgt * 0.12), w.y + hgt * 0.35, w.le + w.c * 0.25), c: w.c * 0.7, t: 0.09, n: V3(sd, 0, 0), cam: 0 },
        { le: V3(sd * (w.x + hgt * 0.22), w.y + hgt, w.le + w.c * 0.85), c: w.c * 0.32, t: 0.08, n: V3(sd, 0, 0), cam: 0 }]);
      root.add(mesh(wl, accMat));
      if (m.winglet === 'fence') { const f2 = loft([{ le: V3(sd * w.x, w.y, w.le), c: w.c * 0.6, t: 0.1, n: V3(sd, 0, 0), cam: 0 }, { le: V3(sd * w.x, w.y - hgt * 0.5, w.le + w.c * 0.5), c: w.c * 0.25, t: 0.08, n: V3(sd, 0, 0), cam: 0 }]); root.add(mesh(f2, accMat)); }
    }
    // feux
    const w1 = W(1), navPos = V3(sd * (half + 0.05), w1.y, w1.le + w1.c * 0.2);
    root.add(light(navPos, sd < 0 ? '#ff2020' : '#20ff40', Math.max(0.08, def.b * 0.004), 0.9 + def.b * 0.02));
    const st = light(navPos.clone().add(V3(0, 0, w1.c * 0.5)), '#ffffff', Math.max(0.07, def.b * 0.003), 1.6 + def.b * 0.05); out.lights.strobe.push(st); root.add(st);
    // hauban (aile haute)
    if (m.strut) {
      const a = V3(sd * r * 0.85, -Hh * 0.55, rootLE + m.cr * 0.35), b = V3(sd * half * 0.56, wy0 + half * 0.56 * dih - 0.05, W(0.56).le + W(0.56).c * 0.35);
      const st2 = between(a, b, 0.045, wingMat); st2.scale.set(1.8, 1, 0.8); root.add(st2);
    }
  }
  // carénage voilure-fuselage
  if (def.airliner) { const bf = mesh(new THREE.SphereGeometry(1, 20, 12), body.clone()); bf.material.map = null; bf.material.color.set('#c8ccd1'); bf.scale.set(r * 0.98, Hh * 0.42, m.cr * 0.95); bf.position.set(0, -Hh * 0.62, rootLE + m.cr * 0.5); root.add(bf); }

  // --- empennage
  const vtan = Math.tan(m.vsw * D2R), finRootZ = L / 2 - m.vc * 1.08;
  const finY = secAt(finRootZ + m.vc * 0.4).yT - 0.05;
  if (m.vee) {
    for (const sd of [-1, 1]) {
      const ang = 38 * D2R, Rr = V3(0, finY - r * 0.15, finRootZ + m.vc * 0.15);
      const Tt = V3(sd * Math.cos(ang) * m.hs, Rr.y + Math.sin(ang) * m.hs, Rr.z + m.hs * vtan * 0.75), nrm = V3(-sd * Math.sin(ang), Math.cos(ang), 0);
      root.add(mesh(loft([{ le: Rr, c: m.vc, t: 0.1, n: nrm, cam: 0 }, { le: Tt, c: m.vc * 0.55, t: 0.09, n: nrm, cam: 0 }]), accMat));
      const rv = surf(Rr.clone().add(V3(0, 0, m.vc * 0.7)), Tt.clone().add(V3(0, 0, m.vc * 0.55 * 0.7)), m.vc * 0.3, m.vc * 0.55 * 0.3, 0.05, nrm, surfMat);
      rv.userData.side = sd; out.elev.push(rv); root.add(rv);
    }
  } else {
    const fR = V3(0, finY, finRootZ), fT = V3(0, finY + m.vh, finRootZ + m.vh * vtan);
    root.add(mesh(loft([{ le: fR, c: m.vc, t: 0.11, n: V3(1, 0, 0), cam: 0 }, { le: fT, c: m.vc * (m.tt ? 0.75 : 0.6), t: 0.1, n: V3(1, 0, 0), cam: 0 }]), accMat));
    // dérive dorsale
    if (!m.ga || def.engine.type !== 'piston') root.add(mesh(loft([{ le: V3(0, finY - 0.02, finRootZ - m.vc * 0.5), c: m.vc * 0.55, t: 0.06, n: V3(1, 0, 0), cam: 0 }, { le: V3(0, finY + m.vh * 0.22, finRootZ + m.vh * 0.22 * vtan), c: m.vc * 0.2, t: 0.05, n: V3(1, 0, 0), cam: 0 }]), accMat));
    const ctip = m.vc * (m.tt ? 0.75 : 0.6);
    const rud = surf(fR.clone().add(V3(0, 0.05, m.vc * 0.7)), fT.clone().add(V3(0, 0, ctip * 0.7)), m.vc * 0.3, ctip * 0.3, 0.06, V3(1, 0, 0), surfMat);
    out.rud.push(rud); root.add(rud);
    const hc = m.hc, hy = m.tt ? fT.y : secAt(L / 2 - hc * 0.9).yT * 0.25 + (m.up || 0) * 0.55, hz = m.tt ? fT.z + ctip * 0.05 : L / 2 - hc * 1.3;
    const htan = Math.tan(m.vsw * 0.78 * D2R);
    for (const sd of [-1, 1]) {
      const Rr = V3(0, hy, hz), Tt = V3(sd * m.hs / 2, hy + m.hs / 2 * (def.airliner ? 0.1 : 0.04), hz + m.hs / 2 * htan);
      root.add(mesh(loft([{ le: Rr, c: hc, t: 0.1, n: V3(0, 1, 0), cam: 0 }, { le: Tt, c: hc * 0.45, t: 0.09, n: V3(0, 1, 0), cam: 0 }]), wingMat));
      const el = surf(Rr.clone().add(V3(0, 0, hc * 0.72)), Tt.clone().add(V3(0, 0, hc * 0.45 * 0.72)), hc * 0.28, hc * 0.45 * 0.28, 0.05, V3(0, 1, 0), surfMat);
      el.userData.side = sd; out.elev.push(el); root.add(el);
    }
  }
  // feux anticollision + feu de queue
  for (const y of [Hh * 1.0, -Hh * 1.0]) { const b = light(V3(0, y, -L * 0.05), '#ff2a2a', Math.max(0.09, r * 0.06), 1.4 + r); out.lights.beacon.push(b); root.add(b); }
  root.add(light(V3(0, secAt(L / 2 - 0.1).yT, L / 2 + 0.05), '#ffffff', 0.07, 0.8));

  // --- moteurs
  const propR = def.engine.type === 'turboprop' ? Math.min(1.35, def.b * 0.085) : Math.min(1.0, def.b * 0.088);
  const makeProp = (pos, blades) => {
    const g = new THREE.Group(); g.position.copy(pos);
    g.add(mesh(lathe([[0, -0.42], [0.12, -0.36], [0.2, -0.22], [0.24, 0], [0.24, 0.05]], 18), std(m.acc, { metalness: 0.4, roughness: 0.25 })));
    const bl = new THREE.Group();
    for (let i = 0; i < blades; i++) {
      const b = mesh(loft([{ le: V3(0.06, 0.15, -0.03), c: propR * 0.16, t: 0.12, n: V3(0, 0, 1), d: V3(-1, 0, 0.35).normalize(), cam: 0.03 }, { le: V3(0.04, propR, 0.0), c: propR * 0.08, t: 0.1, n: V3(0, 0, 1), d: V3(-1, 0, 0.6).normalize(), cam: 0.02 }]), std('#1b1b1b', { roughness: 0.5 }));
      const h = new THREE.Group(); h.add(b); h.rotation.z = i * Math.PI * 2 / blades; bl.add(h);
    }
    g.add(bl);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(propR, 32), new THREE.MeshBasicMaterial({ color: '#222', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    disc.visible = false; g.add(disc);
    out.props.push({ blades: bl, disc }); root.add(g); return g;
  };
  const jetNacelle = (pos, R, len, opt = {}) => {
    const g = new THREE.Group(); g.position.copy(pos);
    const z0 = -len / 2;
    g.add(mesh(lathe([[R * 0.84, z0 + 0.02], [R * 0.92, z0 - 0.03], [R * 0.99, z0 + len * 0.08], [R, z0 + len * 0.3], [R * 0.95, z0 + len * 0.62], [R * 0.78, z0 + len * 0.86]], 28), nacMat));
    g.add(mesh(lathe([[R * 0.84, z0 + 0.02], [R * 0.82, z0 + len * 0.3]], 24), dark)); // paroi interne (vue depuis l'avant)
    g.children[1].material = std('#3a4048', { side: THREE.BackSide, roughness: 0.5 });
    const lip = mesh(new THREE.TorusGeometry(R * 0.88, R * 0.045, 8, 28), chrome); lip.position.z = z0; g.add(lip);
    // soufflante
    const fan = new THREE.Group(); fan.position.z = z0 + len * 0.18;
    fan.add(mesh(lathe([[0, -R * 0.42], [R * 0.16, -R * 0.3], [R * 0.3, -R * 0.05], [R * 0.32, 0]], 16), std('#d8dce0', { metalness: 0.9, roughness: 0.2 })));
    const bladeG = new THREE.BoxGeometry(R * 0.1, R * 0.52, 0.03); bladeG.translate(0, R * 0.56, 0);
    for (let i = 0; i < 20; i++) { const b = new THREE.Mesh(bladeG, metal); b.rotation.z = i / 20 * Math.PI * 2; b.rotation.y = 0.45; fan.add(b); }
    g.add(fan); out.fans.push(fan);
    // tuyère primaire + cône
    g.add(mesh(lathe([[R * 0.62, z0 + len * 0.8], [R * 0.52, z0 + len * 1.02]], 20), std('#8f949a', { metalness: 0.7, roughness: 0.35 })));
    g.add(mesh(lathe([[R * 0.4, z0 + len * 0.95], [R * 0.25, z0 + len * 1.12], [0.01, z0 + len * 1.2]], 16), std('#5a5d61', { metalness: 0.6, roughness: 0.4 })));
    root.add(g); return g;
  };
  for (const e of m.eng) {
    if (e.k === 'nose') makeProp(V3(0, m.ga ? Hh * 0.05 : 0, -L / 2 - 0.12), def.engine.blades);
    else if (e.k === 'wprop') for (const sd of [-1, 1]) {
      const w = W(e.x / half), nac = new THREE.Group(); nac.position.set(sd * e.x, w.y + 0.12, w.le + 0.6);
      nac.add(mesh(lathe([[0.3, -2.3], [0.5, -1.6], [0.56, -0.4], [0.5, 1.5], [0.18, 3.2]], 18), nacMat));
      for (const s2 of [-1, 1]) { const ex = mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.4, 8), dark); ex.rotation.z = Math.PI / 2; ex.position.set(s2 * 0.5, 0.05, -1.3); nac.add(ex); }
      root.add(nac); makeProp(V3(sd * e.x, w.y + 0.12, w.le + 0.6 - 2.6), def.engine.blades);
    }
    else if (e.k === 'top') {
      const z = L / 2 - 3.1, y = secAt(z).yT + 0.45;
      jetNacelle(V3(0, y, z), 0.42, 2.4);
      root.add(mesh(loft([{ le: V3(0, y - 0.45, z - 0.9), c: 1.8, t: 0.12, n: V3(1, 0, 0), cam: 0 }, { le: V3(0, y - 0.1, z - 0.6), c: 1.4, t: 0.1, n: V3(1, 0, 0), cam: 0 }]), nacMat));
    }
    else if (e.k === 'rear') for (const sd of [-1, 1]) {
      const y = r * 0.35;
      jetNacelle(V3(sd * e.x, y, e.z), 0.5, 2.9);
      root.add(mesh(loft([{ le: V3(sd * r * 0.7, y, e.z - 0.7), c: 1.6, t: 0.14, n: V3(0, 1, 0), cam: 0 }, { le: V3(sd * (e.x - 0.35), y, e.z - 0.5), c: 1.3, t: 0.12, n: V3(0, 1, 0), cam: 0 }]), nacMat));
    }
    else if (e.k === 'wing') for (const sd of [-1, 1]) {
      const w = W(e.x / half), ny = w.y - e.r * 1.28, nz = w.le - e.len * 0.42;
      jetNacelle(V3(sd * e.x, ny, nz), e.r, e.len);
      root.add(mesh(loft([{ le: V3(sd * e.x, ny + e.r * 0.85, nz - e.len * 0.15), c: e.len * 0.95, t: 0.11, n: V3(1, 0, 0), cam: 0 }, { le: V3(sd * e.x, w.y + 0.05, w.le + w.c * 0.02 - e.len * 0.08), c: w.c * 0.85 + e.len * 0.1, t: 0.08, n: V3(1, 0, 0), cam: 0 }]), nacMat));
    }
  }

  // --- train d'atterrissage
  const g = def.gear, wr = Math.max(0.2, g.h * (def.airliner ? 0.17 : 0.15));
  const gearRoot = new THREE.Group(); root.add(gearRoot); out.gear = gearRoot;
  const wheel = (parent, x, y, z, rad, wid) => {
    const t = mesh(new THREE.TorusGeometry(rad * 0.7, rad * 0.3, 10, 22), rubber); t.rotation.y = Math.PI / 2; t.position.set(x, y, z); t.scale.z = wid / (rad * 0.6); parent.add(t);
    const hub = mesh(new THREE.CylinderGeometry(rad * 0.45, rad * 0.45, wid * 0.9, 14), metal); hub.rotation.z = Math.PI / 2; hub.position.set(x, y, z); parent.add(hub);
  };
  const leg = (x, z, topY, kind, wheels) => {
    const pv = new THREE.Group(); pv.position.set(x, topY, z);
    const axleY = -g.h + wr - topY;
    if (m.ga && !g.retract && kind !== 'nose') {
      // jambe en lame d'acier + carénage de roue
      const bot = V3(x > 0 ? 0.35 : -0.35, axleY, 0); pv.add(between(V3(0, 0, 0), bot, 0.05, wingMat));
      wheel(pv, bot.x, bot.y, 0, wr, wr * 0.6);
      const pant = mesh(new THREE.SphereGeometry(1, 14, 10), std(m.body, { roughness: 0.35 })); pant.scale.set(wr * 0.55, wr * 0.75, wr * 2.0); pant.position.set(bot.x, bot.y + wr * 0.1, wr * 0.15); pv.add(pant);
    } else {
      const oleo = mesh(new THREE.CylinderGeometry(wr * 0.2, wr * 0.2, -axleY * 0.62, 10), std('#7b828a', { metalness: 0.6, roughness: 0.35 })); oleo.position.y = axleY * 0.31; pv.add(oleo);
      const piston = mesh(new THREE.CylinderGeometry(wr * 0.13, wr * 0.13, -axleY * 0.45, 10), chrome); piston.position.y = axleY * 0.78; pv.add(piston);
      const torque = mesh(new THREE.BoxGeometry(wr * 0.08, -axleY * 0.25, wr * 0.35), metal); torque.position.set(0, axleY * 0.72, wr * 0.22); torque.rotation.x = 0.4; pv.add(torque);
      if (wheels === 4 || wheels === 6) {
        const bog = mesh(new THREE.BoxGeometry(wr * 0.3, wr * 0.3, wr * (wheels === 6 ? 5.2 : 3.4)), metal); bog.position.y = axleY; pv.add(bog);
        const rows = wheels === 6 ? [-1.25, 0, 1.25] : [-0.8, 0.8];
        for (const rz of rows) for (const sx of [-1, 1]) wheel(pv, sx * wr * 0.55, axleY, rz * wr * 1.6, wr, wr * 0.55);
      } else if (wheels === 2) { for (const sx of [-1, 1]) wheel(pv, sx * wr * 0.5, axleY, 0, wr, wr * 0.5); const ax = mesh(new THREE.CylinderGeometry(wr * 0.1, wr * 0.1, wr * 1.2, 8), metal); ax.rotation.z = Math.PI / 2; ax.position.y = axleY; pv.add(ax); }
      else wheel(pv, 0, axleY, 0, wr, wr * 0.55);
      if (g.retract) { const door = mesh(new THREE.BoxGeometry(0.03, -axleY * 0.8, wr * 1.6), std(m.windows ? '#dfe2e6' : m.body, { roughness: 0.4 })); door.position.set((x > 0 ? 1 : -1) * wr * (wheels > 1 ? 1.15 : 0.55), axleY * 0.45, 0); pv.add(door); }
      if (kind === 'nose' && def.airliner) { const ll = light(V3(0, axleY * 0.55, -wr * 0.4), '#fffbe8', 0.08, 2.5); out.lights.land.push(ll); pv.add(ll); }
    }
    pv.userData = { kind, side: Math.sign(x) || 1 };
    gearRoot.add(pv); out.gearLegs.push(pv);
  };
  if (g.type === 'tri') {
    leg(0, g.nz, secAt(g.nz).yB * 0.6, 'nose', def.airliner || m.bizjet ? 2 : 1);
    const mw = def.mtow > 150000 ? (def.mtow > 400000 ? 6 : 4) : def.airliner ? 2 : 1;
    for (const sd of [-1, 1]) leg(sd * g.track / 2, g.mz, m.wing === 'low' ? Math.max(wy0, secAt(g.mz).yB * 0.5) : secAt(g.mz).yB * 0.65, 'main', mw);
    if (def.mtow > 400000) for (const sd of [-1, 1]) leg(sd * g.track * 0.22, g.mz + 3.2, secAt(g.mz).yB * 0.6, 'main', 4); // trains de fuselage A380
  } else {
    for (const sd of [-1, 1]) leg(sd * g.track / 2, g.mz, -Hh * 0.55, 'main', 1);
    const tw = new THREE.Group(); tw.position.set(0, g.th + 0.14, g.tz); wheel(tw, 0, 0, 0, 0.14, 0.08); gearRoot.add(tw);
  }

  // --- parachute CAPS
  if (def.caps) {
    const ch = new THREE.Group();
    const can = mesh(new THREE.SphereGeometry(9, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), std('#f2f2f2', { side: THREE.DoubleSide, roughness: 0.8 }));
    can.position.y = 22; ch.add(can);
    for (let i = 0; i < 24; i += 2) { const gore = mesh(new THREE.SphereGeometry(9.02, 2, 10, i / 24 * Math.PI * 2, Math.PI * 2 / 24, 0, Math.PI / 2), std('#e03030', { side: THREE.DoubleSide })); gore.position.y = 22; ch.add(gore); }
    const pts = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; pts.push(0, Hh + 0.3, 0, Math.cos(a) * 9, 22, Math.sin(a) * 9); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    ch.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#555' })));
    ch.visible = false; ch.scale.setScalar(0.01); root.add(ch); out.chute = ch;
  }

  // --- antennes
  const ant = mesh(new THREE.BoxGeometry(0.02, Math.max(0.15, r * 0.12), Math.max(0.12, r * 0.1)), dark); ant.position.set(0, Hh + Math.max(0.07, r * 0.06), -L * 0.12); root.add(ant);

  // --- poste de pilotage simplifié (vue cockpit)
  const eye = V3(...(m.eye || [-0.3, r * 0.5, -L * 0.3])); out.eye = eye;
  const cp = new THREE.Group(); cp.position.copy(eye);
  const pm = std('#23272c', { roughness: 0.8 });
  const glare = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.45), pm); glare.position.set(0, -0.2, -0.75); cp.add(glare);
  const panelM = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.06), std('#15181c')); panelM.position.set(0, -0.47, -0.95); cp.add(panelM);
  for (const sd of [-1, 1]) { const pil = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.8, 0.035), pm); pil.position.set(sd * 0.62 + (def.airliner ? 0.3 : 0), 0.15, -0.9); pil.rotation.z = -sd * 0.35; pil.rotation.x = -0.4; cp.add(pil); }
  if (def.airliner) { const ctr = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.75, 0.035), pm); ctr.position.set(0.55, 0.12, -0.95); ctr.rotation.x = -0.4; cp.add(ctr); }
  cp.visible = false; root.add(cp); out.cockpit = cp;

  return out;
}

const glowTex = (() => { let t = null; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); t = new THREE.CanvasTexture(c); t.premultiplyAlpha = true; return t; }; })();
function light(pos, color, r, glow) {
  const g = new THREE.Group(); g.position.copy(pos);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ color })));
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.45, premultipliedAlpha: true }));
  s.scale.setScalar(glow * 0.45); g.add(s);
  return g;
}

export function animateModel(M, pl, dt) {
  for (const a of M.ail) a.quaternion.setFromAxisAngle(a.userData.axis, -pl.da * 0.35);
  const fr = pl.flapPos / Math.max(1, pl.def.flaps.length - 1);
  for (const f of M.flaps) f.quaternion.setFromAxisAngle(f.userData.axis, fr * 0.6 * f.userData.side);
  const vee = pl.def.m.vee;
  for (const e of M.elev) { let ang = -(pl.de + pl.trim) * 0.4 * e.userData.side; if (vee) ang += pl.dr * 0.3; e.quaternion.setFromAxisAngle(e.userData.axis, ang); }
  for (const r of M.rud) r.quaternion.setFromAxisAngle(r.userData.axis, pl.dr * 0.45);
  const n = pl.eng[0].n;
  for (const p of M.props) { p.blades.rotation.z += (8 + n * 120) * dt; const fast = n > 0.12 || pl.tas > 25; p.disc.visible = fast; p.blades.visible = !fast || n < 0.5; }
  for (const f of M.fans) f.rotation.z += (6 + n * 60) * dt;
  // rentrée du train
  const gp = pl.gearPos, k = 1 - gp;
  for (const lg of M.gearLegs) {
    if (lg.userData.kind === 'nose') lg.rotation.x = k * Math.PI * 0.55;
    else lg.rotation.z = -lg.userData.side * k * Math.PI * 0.5;
  }
  M.gear.visible = !pl.def.gear.retract || gp > 0.02;
  if (M.chute) { M.chute.visible = pl.chute > 0; if (pl.chute) M.chute.scale.setScalar(Math.max(0.05, pl.chuteInfl)); }
  const t = pl.t;
  M.lights.beacon.forEach(b => b.visible = (t % 1.2) < 0.15);
  M.lights.strobe.forEach(s => s.visible = (t % 1.0) < 0.06 || ((t % 1.0) > 0.12 && (t % 1.0) < 0.17));
  M.lights.land.forEach(l => l.visible = gp > 0.9);
}
