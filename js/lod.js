// AVIONISIM — rendu du sol par tuiles adaptatives (quadtree Web Mercator, façon Google Earth)
// Chaque tuile = maillage drapé sur le relief + sa propre image satellite ; plus on est proche, plus le zoom est élevé.
import * as THREE from 'three';
import { T, height, toLocal, toLatLon, lonToX, latToY } from './terrain.js';

export const SOURCES = {
  esri: { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, max: 18, name: 'Esri World Imagery (HD)', attrib: 'Imagerie © Esri, Maxar, Earthstar Geographics' },
  eox: { url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`, max: 14, name: 'Sentinel-2 cloudless (EOX)', attrib: 'Imagerie : Sentinel-2 cloudless 2020 © EOX (CC BY-NC-SA)' },
};
const xToLon = (x, z) => x / 2 ** z * 360 - 180;
const yToLat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return Math.atan(Math.sinh(n)) * 180 / Math.PI; };

export class TerrainLOD {
  constructor(scene, { source = 'esri', mobile = false, anisotropy = 4 } = {}) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.src = SOURCES[source] || SOURCES.esri;
    this.zmax = Math.min(this.src.max, mobile ? 16 : 17);
    this.K = mobile ? 1.7 : 2.2; this.N = mobile ? 12 : 16; this.maxLoad = mobile ? 6 : 10;
    this.tiles = new Map(); this.loading = 0; this.queue = new Map(); this.aniso = anisotropy;
    this.drawn = new Set(); this.gen = -1; this.failRoots = 0; this.ready = false; this.lastSel = 0;
    this.placeholder = new THREE.MeshLambertMaterial({ color: '#6a7552' });
  }
  setSource(s) { if (SOURCES[s] && SOURCES[s] !== this.src) { this.src = SOURCES[s]; this.zmax = Math.min(this.src.max, this.zmax); this.clear(true); } }
  key(z, x, y) { return z + '/' + x + '/' + y; }
  get(z, x, y) {
    const k = this.key(z, x, y); let t = this.tiles.get(k);
    if (!t) { t = { z, x, y, k, tex: null, state: 0, mesh: null, mgen: -1, used: 0 }; this.tiles.set(k, t); }
    return t;
  }
  request(t, prio) { if (t.state === 0) { const q = this.queue.get(t.k); if (!q || q.prio > prio) this.queue.set(t.k, { t, prio }); } }
  pump() {
    if (this.loading >= this.maxLoad || !this.queue.size) return;
    const list = [...this.queue.values()].sort((a, b) => a.prio - b.prio);
    for (const { t } of list) {
      if (this.loading >= this.maxLoad) break;
      this.queue.delete(t.k); if (t.state !== 0) continue;
      t.state = 1; this.loading++;
      const img = new Image(); img.crossOrigin = 'anonymous';
      const done = (ok) => {
        this.loading--;
        if (!ok) { t.state = 3; if (t.z <= 8) this.failRoots++; return; }
        const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
        t.tex = tex; t.state = 2;
        if (t.mesh) t.mesh.material.map = tex, t.mesh.material.needsUpdate = true;
      };
      const to = setTimeout(() => { img.src = ''; done(false); }, 20000);
      img.onload = () => { clearTimeout(to); done(true); };
      img.onerror = () => { clearTimeout(to); done(false); };
      img.src = this.src.url(t.z, t.x, t.y);
    }
    this.queue.clear(); // les demandes sont réémises à chaque sélection, triées par distance
  }
  buildMesh(t) {
    const N = this.N, z = t.z, pos = [], uv = [], idx = [];
    const lon0 = xToLon(t.x, z), lon1 = xToLon(t.x + 1, z);
    let minH = Infinity;
    for (let j = 0; j <= N; j++) {
      const lat = yToLat(t.y + j / N, z);
      for (let i = 0; i <= N; i++) {
        const lon = lon0 + (lon1 - lon0) * i / N, [x, zz] = toLocal(lat, lon), h = height(x, zz);
        pos.push(x, h, zz); uv.push(i / N, 1 - j / N); if (h < minH) minH = h;
      }
    }
    const R = N + 1;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * R + i, b = a + 1, c = a + R, d = c + 1; idx.push(a, c, b, b, c, d); }
    // jupes (évitent les fissures entre niveaux de détail)
    const size = this.sizeOf(t), drop = Math.max(8, size * 0.015), base = pos.length / 3;
    const edge = [];
    for (let i = 0; i <= N; i++) edge.push(i);
    for (let j = 1; j <= N; j++) edge.push(j * R + N);
    for (let i = N - 1; i >= 0; i--) edge.push(N * R + i);
    for (let j = N - 1; j >= 1; j--) edge.push(j * R);
    edge.push(0);
    edge.forEach((v, n) => { pos.push(pos[v * 3], pos[v * 3 + 1] - drop, pos[v * 3 + 2]); uv.push(uv[v * 2], uv[v * 2 + 1]); });
    for (let n = 0; n < edge.length - 1; n++) { const a = edge[n], b = edge[n + 1], c = base + n, d = base + n + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, t.tex ? new THREE.MeshLambertMaterial({ map: t.tex, color: '#f4f4f0', side: THREE.DoubleSide }) : this.placeholder);
    m.receiveShadow = true; m.matrixAutoUpdate = false;
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); }
    t.mesh = m; t.mgen = T.gen; this.group.add(m);
  }
  sizeOf(t) { const lat = yToLat(t.y + 0.5, t.z); return 40075016 * Math.cos(lat * Math.PI / 180) / 2 ** t.z; }
  center(t) { const lat = yToLat(t.y + 0.5, t.z), lon = xToLon(t.x + 0.5, t.z); return toLocal(lat, lon); }

  update(cam, now = performance.now()) {
    if (!T.ready) return;
    if (this.gen !== T.gen) { this.gen = T.gen; for (const t of this.tiles.values()) if (t.mesh) { t.mesh.visible = false; } }
    if (now - this.lastSel < 120) { this.pump(); return; }
    this.lastSel = now;
    const [la, lo] = toLatLon(cam.position.x, cam.position.z), camH = Math.max(1, cam.position.y - height(cam.position.x, cam.position.z));
    const z0 = 8, R = 120000;
    const [laN] = toLatLon(cam.position.x, cam.position.z - R), [laS] = toLatLon(cam.position.x, cam.position.z + R);
    const [, loW] = toLatLon(cam.position.x - R, cam.position.z), [, loE] = toLatLon(cam.position.x + R, cam.position.z);
    const x0 = Math.floor(lonToX(loW, z0)), x1 = Math.floor(lonToX(loE, z0)), y0 = Math.floor(latToY(laN, z0)), y1 = Math.floor(latToY(laS, z0));
    const draw = new Set(); let rootsReady = 0, roots = 0;
    const visit = (t) => {
      t.used = now;
      const [cx, cz] = this.center(t), size = this.sizeOf(t), half = size / 2;
      const dx = Math.max(0, Math.abs(cam.position.x - cx) - half), dz = Math.max(0, Math.abs(cam.position.z - cz) - half);
      const d = Math.hypot(dx, dz, camH);
      if (Math.hypot(cx - cam.position.x, cz - cam.position.z) - half * 1.42 > R) return;
      if (t.z < this.zmax && d < size * this.K) {
        const kids = [this.get(t.z + 1, t.x * 2, t.y * 2), this.get(t.z + 1, t.x * 2 + 1, t.y * 2), this.get(t.z + 1, t.x * 2, t.y * 2 + 1), this.get(t.z + 1, t.x * 2 + 1, t.y * 2 + 1)];
        let ok = true;
        for (const k of kids) { if (k.state !== 2) { ok = false; if (k.state === 0) this.request(k, d / size + t.z * 0.01); } }
        if (ok) { for (const k of kids) visit(k); return; }
      }
      if (t.state === 0) this.request(t, d / size);
      draw.add(t);
    };
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) { const t = this.get(z0, tx, ty); roots++; if (t.state === 2) rootsReady++; visit(t); }
    this.ready = rootsReady >= roots * 0.7;
    for (const t of this.drawn) if (!draw.has(t) && t.mesh) t.mesh.visible = false;
    for (const t of draw) {
      if (!t.mesh || t.mgen !== T.gen) this.buildMesh(t);
      else if (t.tex && t.mesh.material === this.placeholder) { t.mesh.material = new THREE.MeshLambertMaterial({ map: t.tex, color: '#f4f4f0', side: THREE.DoubleSide }); }
      t.mesh.visible = true;
    }
    this.drawn = draw;
    this.pump();
    if (this.tiles.size > 900) this.evict(now);
  }
  evict(now) {
    const old = [...this.tiles.values()].filter(t => !this.drawn.has(t) && t.state !== 1 && now - t.used > 15000).sort((a, b) => a.used - b.used);
    for (const t of old.slice(0, old.length - 300)) {
      if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); if (t.mesh.material !== this.placeholder) t.mesh.material.dispose(); }
      if (t.tex) t.tex.dispose();
      this.tiles.delete(t.k);
    }
  }
  clear(textures) {
    for (const t of this.tiles.values()) { if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); if (t.mesh.material !== this.placeholder) t.mesh.material.dispose(); } if (textures && t.tex) t.tex.dispose(); }
    if (textures) this.tiles.clear(); else for (const t of this.tiles.values()) t.mesh = null;
    this.drawn = new Set();
  }
}
