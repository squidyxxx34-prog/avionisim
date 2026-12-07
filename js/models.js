// AVIONISIM — modèles 3D procéduraux (low-poly, légers pour mobile)
import * as THREE from 'three';
const D2R = Math.PI / 180;
const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });

function hexa(v) {
  const f = [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  const p = [];
  for (const q of f) { const [a, b, c, d] = q.map(i => v[i]); p.push(...a, ...b, ...c, ...a, ...c, ...d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}
// panneau (aile, empennage) : R/T = bord d'attaque racine/saumon, cordes vers +z, épaisseur selon n
function panel(R, T, cr, ct, th, n) {
  const tR = cr * th / 2, tT = ct * th / 2;
  const P = (p, dz, s, t) => [p[0] + n[0] * s * t, p[1] + n[1] * s * t, p[2] + dz + n[2] * s * t];
  return hexa([P(R, 0, -1, tR), P(R, cr, -1, tR * 0.3), P(T, ct, -1, tT * 0.3), P(T, 0, -1, tT),
    P(R, 0, 1, tR), P(R, cr, 1, tR * 0.3), P(T, ct, 1, tT * 0.3), P(T, 0, 1, tT)]);
}
// gouverne articulée : A,B = points de charnière ; ca/cb cordes
function surf(A, B, ca, cb, th, n, material) {
  const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
  const rel = (p) => [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]];
  const mesh = new THREE.Mesh(panel(rel(A), rel(B), ca, cb, th, n), material);
  const o = new THREE.Object3D(); o.position.set(...mid); o.add(mesh);
  o.userData.axis = new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).normalize();
  return o;
}

export function buildModel(def) {
  const m = def.m, L = def.L, r = m.r, rh = m.rh || 1;
  const root = new THREE.Group();
  const body = lam(m.body), stripe = lam(m.stripe), acc = lam(m.acc), dark = lam('#1c2430'), metal = lam('#9aa3ad'), black = lam('#111');
  const wingMat = lam(m.body, { side: THREE.DoubleSide }), surfMat = lam('#d9dde2', { side: THREE.DoubleSide });
  const out = { group: root, props: [], ail: [], flaps: [], elev: [], rud: [], gear: new THREE.Group(), lights: [] };

  // --- fuselage (tour)
  const prof = [], NS = 28;
  for (let i = 0; i <= NS; i++) {
    const z = -L / 2 + L * i / NS, dz = z + L / 2;
    let rr = r;
    if (dz < m.nose) { const t = dz / m.nose; rr = r * Math.sqrt(1 - (1 - t) ** 2); }
    else if (z > L / 2 - m.tail) { const t = (z - (L / 2 - m.tail)) / m.tail; rr = r * (1 - 0.88 * Math.pow(t, 1.3)); }
    prof.push(new THREE.Vector2(Math.max(rr, 0.02), z));
  }
  const fg = new THREE.LatheGeometry(prof, 18);
  fg.rotateX(Math.PI / 2);
  const pa = fg.attributes.position, tailStart = L / 2 - m.tail;
  const upAt = (z) => z > tailStart ? Math.pow((z - tailStart) / m.tail, 1.5) * m.up : 0;
  for (let i = 0; i < pa.count; i++) { const z = pa.getZ(i); pa.setY(i, pa.getY(i) * rh + upAt(z)); }
  fg.computeVertexNormals();
  root.add(new THREE.Mesh(fg, body));

  // ligne de cabine / hublots / masque cockpit
  if (m.windows) {
    for (const s of [-1, 1]) {
      const wy = r * 0.32 * rh, wx = Math.sqrt(Math.max(0.01, r * r - (r * 0.32) ** 2)) * s;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32 * Math.max(1, r / 2), L * 0.66), dark);
      win.position.set(wx * 1.0, wy, 0.02 * L); root.add(win);
      if (rh > 1.1) { const w2 = win.clone(); w2.position.y = r * rh * 0.72; w2.position.x = wx * 0.8; w2.scale.z = 0.85; root.add(w2); }
      const ch = new THREE.Mesh(new THREE.BoxGeometry(0.07, r * 0.2, L * 0.8), stripe);
      ch.position.set(wx * 0.995, wy - r * 0.32, 0); root.add(ch);
    }
    const cw = new THREE.Mesh(new THREE.BoxGeometry(r * 1.3, r * 0.28, m.nose * 0.35), dark);
    cw.position.set(0, r * 0.42 * rh, -L / 2 + m.nose * 0.62); root.add(cw); out.ext = [cw];
    if (m.mask) { const mk = new THREE.Mesh(new THREE.BoxGeometry(r * 1.7, r * 0.42, m.nose * 0.25), black); mk.position.copy(cw.position); mk.position.z += m.nose * 0.03; root.add(mk); out.ext.push(mk); }
  } else {
    // verrière
    const cg = new THREE.SphereGeometry(1, 14, 10);
    const can = new THREE.Mesh(cg, lam('#27384f'));
    can.scale.set(r * 0.78, r * 0.62, Math.max(1.0, L * 0.13));
    can.position.set(0, r * 0.45, (m.eye ? m.eye[2] : -L * 0.2) + 0.2);
    root.add(can); out.ext = [can];
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, r * 0.15, L * 0.55), stripe);
    for (const s of [-1, 1]) { const k = st.clone(); k.position.set(s * r * 0.97, -r * 0.15, 0.05 * L); root.add(k); }
  }

  // --- aile
  const half = def.b / 2, tq = Math.tan((def.sweep || 0) * D2R);
  const wy0 = m.wing === 'high' ? r * 0.95 * rh : m.wing === 'mid' ? 0 : -r * 0.6 * rh;
  const rootQC = -0.42 * half * tq + 0.05 * m.cr;
  const rootLE = rootQC - m.cr / 4, tipLE = rootLE + half * (tq + (m.cr - m.ct) / (4 * half));
  const dihT = Math.tan((m.dih || 0) * D2R);
  const wingAt = (s) => ({ le: rootLE + (tipLE - rootLE) * s, c: m.cr + (m.ct - m.cr) * s, y: wy0 + s * half * dihT, x: s * half });
  const thW = def.airliner ? 0.12 : 0.13;
  for (const s of [-1, 1]) {
    const tip = wingAt(1);
    root.add(new THREE.Mesh(panel([0, wy0, rootLE], [s * half, tip.y, tip.le], m.cr, m.ct, thW, [0, 1, 0]), wingMat));
    // aileron (60-95 %) et volets (8-58 %)
    const mk = (s0, s1, frac, th) => { const a = wingAt(s0), b = wingAt(s1); return surf([s * a.x, a.y, a.le + a.c * (1 - frac)], [s * b.x, b.y, b.le + b.c * (1 - frac)], a.c * frac, b.c * frac, th, [0, 1, 0], surfMat); };
    const ail = mk(0.62, 0.95, 0.26, 0.05); ail.userData.side = s; out.ail.push(ail); root.add(ail);
    if (def.flaps.length > 1) { const fl = mk(0.08, 0.58, 0.28, 0.06); fl.userData.side = s; out.flaps.push(fl); root.add(fl); }
    // winglets
    if (m.winglet) {
      const hgt = m.winglet === 'fence' ? def.b * 0.03 : def.b * 0.065;
      const wl = new THREE.Mesh(panel([s * half, tip.y, tip.le], [s * (half + hgt * 0.25), tip.y + hgt, tip.le + tip.c * 0.8], tip.c, tip.c * 0.35, 0.08, [1, 0, 0]), lam(m.acc, { side: THREE.DoubleSide }));
      root.add(wl);
    }
    // feux de navigation
    const nl = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.08, def.b * 0.004), 6, 4), new THREE.MeshBasicMaterial({ color: s < 0 ? '#ff2020' : '#20ff40' }));
    nl.position.set(s * half, tip.y, tip.le + tip.c * 0.3); root.add(nl);
    // hauban (aile haute)
    if (m.strut) {
      const a = new THREE.Vector3(s * r * 0.8, -r * 0.5, rootLE + m.cr * 0.3), b = new THREE.Vector3(s * half * 0.55, wy0 + half * 0.55 * dihT, wingAt(0.55).le + 0.4);
      const len = a.distanceTo(b), st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, len), body);
      st.position.copy(a).add(b).multiplyScalar(0.5); st.lookAt(b); root.add(st);
    }
  }

  // --- empennage
  const finRootZ = L / 2 - m.vc * 1.15, finRootY = r * 0.75 * rh + upAt(finRootZ + m.vc * 0.5);
  const vtan = Math.tan(m.vsw * D2R);
  const tailMat = lam(m.acc, { side: THREE.DoubleSide });
  if (m.vee) {
    for (const s of [-1, 1]) {
      const ang = 40 * D2R, R = [0, finRootY - r * 0.3, finRootZ + m.vc * 0.1];
      const T = [s * Math.cos(ang) * m.hs, R[1] + Math.sin(ang) * m.hs, R[2] + m.hs * vtan * 0.8];
      const nrm = [-s * Math.sin(ang), Math.cos(ang), 0];
      root.add(new THREE.Mesh(panel(R, T, m.vc, m.vc * 0.55, 0.1, nrm), tailMat));
      const rv = surf([R[0], R[1], R[2] + m.vc * 0.72], [T[0], T[1], T[2] + m.vc * 0.55 * 0.72], m.vc * 0.28, m.vc * 0.55 * 0.28, 0.05, nrm, surfMat);
      rv.userData.side = s; out.elev.push(rv); out.rud.push(rv); root.add(rv);
    }
  } else {
    const fR = [0, finRootY, finRootZ], fT = [0, finRootY + m.vh, finRootZ + m.vh * vtan];
    root.add(new THREE.Mesh(panel(fR, fT, m.vc, m.vc * 0.62, 0.11, [1, 0, 0]), tailMat));
    const rud = surf([0, fR[1], fR[2] + m.vc * 0.7], [0, fT[1], fT[2] + m.vc * 0.62 * 0.7], m.vc * 0.3, m.vc * 0.62 * 0.3, 0.06, [1, 0, 0], surfMat);
    out.rud.push(rud); root.add(rud);
    const hc = m.hc, hy = m.tt ? fT[1] - 0.05 : r * 0.15 * rh + upAt(L / 2 - hc), hz = m.tt ? fT[2] + m.vc * 0.62 * 0.15 : L / 2 - hc * 1.25;
    const htan = Math.tan(m.vsw * 0.75 * D2R);
    for (const s of [-1, 1]) {
      const R = [0, hy, hz], T = [s * m.hs / 2, hy + m.hs / 2 * 0.06, hz + m.hs / 2 * htan];
      root.add(new THREE.Mesh(panel(R, T, hc, hc * 0.55, 0.1, [0, 1, 0]), wingMat));
      const el = surf([R[0], R[1], R[2] + hc * 0.7], [T[0], T[1], T[2] + hc * 0.55 * 0.7], hc * 0.3, hc * 0.55 * 0.3, 0.05, [0, 1, 0], surfMat);
      el.userData.side = s; out.elev.push(el); root.add(el);
    }
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.1, r * 0.08), 6, 4), new THREE.MeshBasicMaterial({ color: '#ff3030' }));
  beacon.position.set(0, -r * rh, 0); root.add(beacon); out.beacon = beacon;

  // --- moteurs
  const propR = def.engine.type === 'turboprop' ? Math.min(1.35, def.b * 0.085) : Math.min(1.0, def.b * 0.088);
  const makeProp = (x, y, z, blades) => {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const spin = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 10).rotateX(-Math.PI / 2), lam(m.acc)); g.add(spin);
    const bl = new THREE.Group();
    for (let i = 0; i < blades; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, propR, 0.03), black); b.position.y = propR / 2; const h = new THREE.Group(); h.add(b); h.rotation.z = i * Math.PI * 2 / blades; bl.add(h); }
    g.add(bl);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(propR, 24), new THREE.MeshBasicMaterial({ color: '#222', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    g.add(disc); disc.visible = false;
    out.props.push({ blades: bl, disc }); root.add(g);
  };
  const nacelle = (x, y, z, rn, len, color) => {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const n = new THREE.Mesh(new THREE.CylinderGeometry(rn, rn * 0.75, len, 16, 1, false).rotateX(Math.PI / 2), lam(color || m.body)); g.add(n);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rn * 0.93, rn * 0.08, 6, 16), metal); lip.position.z = -len / 2; g.add(lip);
    const fan = new THREE.Mesh(new THREE.CircleGeometry(rn * 0.88, 16), dark); fan.rotation.y = Math.PI; fan.position.z = -len / 2 + 0.05; g.add(fan);
    root.add(g); return g;
  };
  for (const e of m.eng) {
    if (e.k === 'nose') makeProp(0, 0, -L / 2 - 0.15, def.engine.blades);
    else if (e.k === 'wprop') for (const s of [-1, 1]) { const w = wingAt(e.x / half); nacelle(s * e.x, w.y + 0.1, w.le + 0.5, 0.5, 4.2, m.body); makeProp(s * e.x, w.y + 0.1, w.le - 1.7, def.engine.blades); }
    else if (e.k === 'top') { const z = L / 2 - 3.0; nacelle(0, r * rh * 0.95 + 0.25 + upAt(z), z, 0.42, 2.3, m.body); }
    else if (e.k === 'rear') for (const s of [-1, 1]) {
      nacelle(s * e.x, r * 0.35, e.z, 0.5, 2.8);
      const py = new THREE.Mesh(new THREE.BoxGeometry(e.x - r * 0.8, 0.15, 1.2), body); py.position.set(s * (r * 0.8 + (e.x - r * 0.8) / 2), r * 0.35, e.z); root.add(py);
    } else if (e.k === 'wing') for (const s of [-1, 1]) {
      const w = wingAt(e.x / half), ny = w.y - e.r * 1.25, nz = w.le - e.len * 0.45;
      nacelle(s * e.x, ny, nz, e.r, e.len, m.body);
      const py = new THREE.Mesh(new THREE.BoxGeometry(e.r * 0.25, e.r * 1.0, e.len * 0.9), body); py.position.set(s * e.x, ny + e.r * 0.9, nz + e.len * 0.25); root.add(py);
    }
  }

  // --- train d'atterrissage
  const g = def.gear, wr = Math.max(0.22, g.h * 0.16);
  const leg = (x, yb, z, top, twin) => {
    const pivot = new THREE.Group(); pivot.position.set(x, top, z);
    const len = top - (yb + wr);
    const st = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.18, wr * 0.18, len, 6), metal); st.position.y = -len / 2; pivot.add(st);
    const wg = new THREE.CylinderGeometry(wr, wr, wr * 0.7, 12).rotateZ(Math.PI / 2);
    const offs = twin ? [-wr * 0.45, wr * 0.45] : [0];
    for (const o of offs) for (const zz of (twin === 2 ? [-wr * 1.1, wr * 1.1] : [0])) { const wh = new THREE.Mesh(wg, black); wh.position.set(o * 1.6, -len, zz); pivot.add(wh); }
    out.gear.add(pivot);
  };
  const big = def.airliner ? (def.mtow > 150000 ? 2 : 1) : 0;
  if (g.type === 'tri') {
    leg(0, -g.h, g.nz, -r * 0.6 * rh, def.airliner ? 1 : 0);
    for (const s of [-1, 1]) leg(s * g.track / 2, -g.h, g.mz, m.wing === 'low' ? Math.max(wy0, -r * 0.5) : -r * 0.75 * rh, big);
  } else {
    for (const s of [-1, 1]) leg(s * g.track / 2, -g.h, g.mz, -r * 0.5, 0);
    const tw = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), black); tw.position.set(0, g.th + 0.12, g.tz); out.gear.add(tw);
  }
  root.add(out.gear);

  // --- parachute CAPS
  if (def.caps) {
    const ch = new THREE.Group();
    const can = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), lam('#f2f2f2', { side: THREE.DoubleSide }));
    can.position.y = 22; ch.add(can);
    const pts = [];
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; pts.push(0, r + 0.3, 0, Math.cos(a) * 9, 22, Math.sin(a) * 9); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    ch.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#444' })));
    ch.visible = false; ch.scale.setScalar(0.01); root.add(ch); out.chute = ch;
  }

  // --- poste de pilotage simplifié (vue cockpit)
  const eye = new THREE.Vector3(...(m.eye || [-0.3, r * 0.5, -L * 0.3]));
  out.eye = eye;
  const cp = new THREE.Group(); cp.position.copy(eye);
  const pm = lam('#22262b');
  const glare = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.45), pm); glare.position.set(-eye.x * 0.0, -0.2, -0.75); cp.add(glare);
  const panelM = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.06), lam('#15181c')); panelM.position.set(0, -0.45, -0.95); cp.add(panelM);
  for (const s of [-1, 1]) { const pil = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.8, 0.035), pm); pil.position.set(s * 0.62 + (def.airliner ? 0.3 : 0), 0.15, -0.9); pil.rotation.z = -s * 0.35; pil.rotation.x = -0.4; cp.add(pil); }
  if (def.airliner) { const ctr = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.75, 0.035), pm); ctr.position.set(0.55, 0.12, -0.95); ctr.rotation.x = -0.4; cp.add(ctr); }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.6), pm); roof.position.set(0, 0.5, -0.5); cp.add(roof);
  cp.visible = false; root.add(cp); out.cockpit = cp;

  return out;
}

const _q = new THREE.Quaternion();
export function animateModel(M, pl, dt) {
  for (const a of M.ail) a.quaternion.setFromAxisAngle(a.userData.axis, -pl.da * 0.35);
  const fr = pl.flapPos / Math.max(1, pl.def.flaps.length - 1);
  for (const f of M.flaps) f.quaternion.setFromAxisAngle(f.userData.axis, fr * 0.6 * f.userData.side);
  const vee = pl.def.m.vee;
  for (const e of M.elev) {
    let ang = -(pl.de + pl.trim) * 0.4 * e.userData.side;
    if (vee) ang += pl.dr * 0.3;
    e.quaternion.setFromAxisAngle(e.userData.axis, ang);
  }
  if (!vee) for (const r of M.rud) r.quaternion.setFromAxisAngle(r.userData.axis, pl.dr * 0.45);
  const n = pl.eng[0].n;
  for (const p of M.props) {
    p.blades.rotation.z += (8 + n * 120) * dt;
    const fast = n > 0.12 || pl.tas > 25; p.disc.visible = fast; p.blades.visible = !fast || n < 0.5;
  }
  M.gear.visible = pl.gearPos > 0.02;
  M.gear.children.forEach(c => c.scale.y = Math.max(0.05, pl.gearPos));
  if (M.chute) { M.chute.visible = pl.chute > 0; if (pl.chute) M.chute.scale.setScalar(Math.max(0.05, pl.chuteInfl)); }
  M.beacon.visible = (pl.t % 1.2) < 0.15;
}
