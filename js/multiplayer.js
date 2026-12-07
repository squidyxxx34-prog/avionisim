// AVIONISIM — multijoueur P2P (WebRTC via Trystero, découverte par relais Nostr publics, sans serveur)
// Chaque joueur envoie son état ~8 fois/s ; les autres avions sont extrapolés et lissés.
import * as THREE from 'three';
import { buildModel, animateModel } from './models.js';
import { toLocal, toLatLon } from './terrain.js';

const APP_ID = 'avionisim.squidyxxx34-prog.github.io/v1';
const SEND_HZ = 8;

// --- transports
async function trysteroTransport(roomId) {
  const { joinRoom } = await import('trystero');
  const room = joinRoom({ appId: APP_ID }, roomId);
  const st = room.makeAction('st'), chat = room.makeAction('chat');
  return {
    send: (type, d) => (type === 'st' ? st : chat).send(d).catch(() => { }),
    on: (type, cb) => (type === 'st' ? st : chat).onMessage((d, ctx) => cb(d, ctx.userId || ctx.peerId)),
    onJoin: (cb) => room.onUserJoin(c => cb(c.userId || c.peerId)),
    onLeave: (cb) => room.onUserLeave(c => cb(c.userId || c.peerId)),
    leave: () => room.leave().catch(() => { }),
  };
}
// onglets d'un même navigateur (debug : ?mp=local)
function localTransport(roomId) {
  const bc = new BroadcastChannel('avionisim-' + roomId), id = Math.random().toString(36).slice(2), cbs = {};
  bc.onmessage = (e) => { const m = e.data; if (m.from === id) return; (cbs[m.type] || []).forEach(f => f(m.d, m.from)); };
  return {
    send: (type, d) => bc.postMessage({ type, d, from: id }),
    on: (type, cb) => (cbs[type] = cbs[type] || []).push(cb),
    onJoin: () => { }, onLeave: (cb) => (cbs.bye = cbs.bye || []).push((d, f) => cb(f)),
    leave: () => { bc.postMessage({ type: 'bye', from: id }); bc.close(); },
  };
}

function labelSprite() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.premultiplyAlpha = true;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true, premultipliedAlpha: true }));
  sp.scale.set(0.16, 0.04, 1); sp.renderOrder = 10;
  sp.userData.draw = (l1, l2) => {
    const g = cv.getContext('2d'); g.clearRect(0, 0, 256, 64);
    g.fillStyle = 'rgba(8,12,20,0.7)'; g.beginPath(); g.roundRect(4, 4, 248, 56, 12); g.fill();
    g.fillStyle = '#5fd0ff'; g.font = '700 24px system-ui'; g.textAlign = 'center'; g.fillText(l1, 128, 29);
    g.fillStyle = '#ffffff'; g.font = '600 17px system-ui'; g.fillText(l2, 128, 52);
    tex.needsUpdate = true;
  };
  return sp;
}

export class Multi {
  constructor(scene, aircraftList, onEvent) {
    this.scene = scene; this.list = aircraftList; this.onEvent = onEvent || (() => { });
    this.peers = new Map(); this.tr = null; this.lastSend = 0; this.room = null; this.name = 'Pilote';
  }
  get count() { return this.peers.size; }
  get active() { return !!this.tr; }

  async join(roomId, name, local = false) {
    await this.leave();
    this.room = roomId; this.name = (name || 'Pilote').slice(0, 16);
    try { this.tr = local ? localTransport(roomId) : await trysteroTransport(roomId); }
    catch (e) { this.tr = null; this.onEvent({ type: 'error', msg: 'Multijoueur indisponible (réseau)' }); return false; }
    this.tr.on('st', (d, id) => this.receive(id, d));
    this.tr.on('chat', (d, id) => { const p = this.peers.get(id); this.onEvent({ type: 'chat', name: (d && d.name) || (p && p.name) || '?', text: String((d && d.text) || '').slice(0, 120) }); });
    this.tr.onJoin(() => { this.lastSend = 0; });
    this.tr.onLeave((id) => this.remove(id, true));
    this.onEvent({ type: 'joined', room: roomId });
    return true;
  }
  async leave() {
    if (this.tr) { try { await this.tr.leave(); } catch { } }
    this.tr = null;
    for (const id of [...this.peers.keys()]) this.remove(id, false);
  }
  remove(id, notify) {
    const p = this.peers.get(id); if (!p) return;
    this.scene.remove(p.M.group); this.scene.remove(p.label);
    this.peers.delete(id);
    if (notify) this.onEvent({ type: 'left', name: p.name });
  }

  receive(id, d) {
    if (!d || !Array.isArray(d.p) || d.r !== this.room) return;
    const [lx, lz] = toLocal(d.p[0], d.p[1]); const lp = [lx, d.p[2], lz];
    if (Math.hypot(lx, lz) > 300000) return;
    let p = this.peers.get(id);
    const def = this.list.find(a => a.id === d.ac) || this.list[0];
    if (!p || p.def.id !== def.id) {
      if (p) { this.scene.remove(p.M.group); this.scene.remove(p.label); }
      const M = buildModel(def), label = labelSprite();
      this.scene.add(M.group); this.scene.add(label);
      const fresh = !p;
      p = { id, def, M, label, pos: new THREE.Vector3(...lp), q: new THREE.Quaternion(...d.q), tp: new THREE.Vector3(), tq: new THREE.Quaternion(), v: new THREE.Vector3(), rt: 0, name: '', lab: 0, s: null };
      p.fake = { def, da: 0, de: 0, dr: 0, trim: 0, flapPos: 0, gearPos: 1, eng: [{ n: 0 }], tas: 0, chute: 0, chuteInfl: 0, t: 0 };
      this.peers.set(id, p);
      if (fresh) this.onEvent({ type: 'joinedPeer', name: d.n || 'Pilote' });
    }
    p.name = String(d.n || 'Pilote').slice(0, 16);
    p.ll = d.p; p.tp.fromArray(lp); p.tq.fromArray(d.q); p.v.fromArray(d.v); p.rt = performance.now(); p.s = d;
  }

  // envoi de l'état local (limité à SEND_HZ)
  shift(dx, dz) { for (const p of this.peers.values()) { p.pos.x += dx; p.pos.z += dz; if (p.ll) { const [x, z] = toLocal(p.ll[0], p.ll[1]); p.tp.x = x; p.tp.z = z; } } }
  send(pl, now) {
    if (!this.tr || !pl) return;
    if (now - this.lastSend < 1000 / SEND_HZ) return;
    this.lastSend = now;
    const r3 = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
    this.tr.send('st', {
      r: this.room, ac: pl.def.id, n: this.name, p: (() => { const [la, lo] = toLatLon(pl.pos.x, pl.pos.z); return [+la.toFixed(6), +lo.toFixed(6), +pl.pos.y.toFixed(1)]; })(), v: r3(pl.vel),
      q: [+pl.q.x.toFixed(4), +pl.q.y.toFixed(4), +pl.q.z.toFixed(4), +pl.q.w.toFixed(4)],
      g: +pl.gearPos.toFixed(2), f: +pl.flapPos.toFixed(2), e: +pl.eng[0].n.toFixed(2), de: +(pl.de + pl.trim).toFixed(2), da: +pl.da.toFixed(2), dr: +pl.dr.toFixed(2),
      c: pl.chute ? 1 : 0, x: pl.crashed ? 1 : 0, ias: Math.round(pl.ias / 0.514444), alt: Math.round(pl.pos.y / 0.3048),
    });
  }
  chat(text) { if (this.tr && text) { this.tr.send('chat', { name: this.name, text: text.slice(0, 120) }); this.onEvent({ type: 'chat', name: this.name, text, self: true }); } }

  update(dt, camera, myPos) {
    const now = performance.now();
    for (const [id, p] of this.peers) {
      const age = (now - p.rt) / 1000;
      if (age > 12) { this.remove(id, true); continue; }
      // extrapolation (dead reckoning) + lissage
      const ext = Math.min(age, 1);
      const target = p.tp.clone().addScaledVector(p.v, ext);
      const k = 1 - Math.exp(-dt * 10);
      if (p.pos.distanceTo(target) > 200) p.pos.copy(target); else p.pos.lerp(target, k);
      p.q.slerp(p.tq, k);
      p.M.group.position.copy(p.pos); p.M.group.quaternion.copy(p.q);
      const s = p.s, f = p.fake;
      f.flapPos = s.f; f.gearPos = s.g; f.eng[0].n = s.e; f.de = s.de; f.da = s.da; f.dr = s.dr; f.tas = p.v.length(); f.chute = s.c; f.chuteInfl = s.c ? Math.min(1, f.chuteInfl + dt / 2.5) : 0; f.t += dt;
      animateModel(p.M, f, dt);
      p.M.group.visible = !s.x || (now % 1000 < 500);
      const sz = Math.max(p.def.b, p.def.L);
      p.label.position.copy(p.pos).add(new THREE.Vector3(0, sz * 0.45 + 3, 0));
      if (now - p.lab > 1000) {
        p.lab = now;
        const dist = myPos ? myPos.distanceTo(p.pos) / 1852 : 0;
        p.label.userData.draw(p.name, `${p.def.name.split(' ').slice(-1)[0]} · FL${String(Math.round((s.alt || 0) / 100)).padStart(3, '0')} · ${s.ias || 0} kt · ${dist.toFixed(1)} NM`);
      }
    }
  }
  listText(myPos) {
    return [...this.peers.values()].map(p => `${p.name} (${p.def.id.toUpperCase()}) ${myPos ? (myPos.distanceTo(p.pos) / 1852).toFixed(1) : '?'} NM`);
  }
}
