// AVIONISIM — boucle principale
import * as THREE from 'three';
import { AIRCRAFT } from './aircraft.js';
import { Plane, KT, FT, G } from './physics.js';
import { computeControls, Autopilot } from './controls.js';
import { height, surface, AIRPORTS, ils } from './terrain.js';
import { buildWorld } from './world.js';
import { buildModel, animateModel } from './models.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { Sound } from './audio.js';

const D2R = Math.PI / 180, $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// --- réglages persistants
const DEF = { ac: 'c172', spawn: 'rwyA', windDir: 340, windKt: 6, turb: 1, quality: isTouch ? 0.6 : 1, aRudder: true, aStab: true, tilt: false, invert: false, muted: false, pfd: true };
let S = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('avionisim') || '{}') }; } catch { }
const save = () => { try { localStorage.setItem('avionisim', JSON.stringify(S)); } catch { } };

// --- rendu
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !isTouch, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, S.quality < 1 ? 1 : S.quality > 1 ? 2 : 1.5));
renderer.setSize(innerWidth, innerHeight);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 90000);
const world = buildWorld(scene, S.quality);
const hud = new HUD($('hud'));
const sound = new Sound(); sound.muted = S.muted;
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); hud.resize(); });

// --- état du vol
let pl = null, M = null, def = null, running = false, paused = false, view = 'chase', camInit = true;
const ap = new Autopilot();
const ctl = { de: 0, da: 0, dr: 0, throttle: 0, brake: 0, flaps: 0, gearDown: true, spoiler: 0, rev: false, chute: false };
const cOut = {};
const VIEWS = ['chase', 'cockpit', 'orbit', 'tower', 'flyby'];
const VIEW_FR = { chase: 'Poursuite', cockpit: 'Cockpit', orbit: 'Orbite', tower: 'Tour', flyby: 'Passage' };
let lastRA = 1e9, callouts = new Set();

const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.3, depthWrite: false }));
scene.add(shadow);

const wv = new THREE.Vector3();
const env = {
  height, surface, turb: 0,
  wind(p, t, out) {
    const d = S.windDir * D2R, spd = S.windKt * KT;
    const agl = Math.max(1, p.y - height(p.x, p.z));
    const prof = clamp(0.55 + 0.45 * Math.log(agl) / Math.log(300), 0.4, 1.15);
    out.set(-Math.sin(d), 0, Math.cos(d)).multiplyScalar(spd * prof);
    const k = S.turb * 1.6 * Math.min(1, agl / 60);
    if (k) out.add(wv.set(Math.sin(t * 0.9 + Math.sin(t * 0.31) * 3) + 0.5 * Math.sin(t * 2.7), 0.6 * Math.sin(t * 1.3 + Math.sin(t * 0.47) * 2) + 0.3 * Math.sin(t * 3.1), Math.sin(t * 0.77 + 1.7) + 0.5 * Math.sin(t * 2.3)).multiplyScalar(k));
    return out;
  }
};

const input = new Input(action);

// --- menu
function buildMenu() {
  const cards = $('cards'); cards.innerHTML = '';
  for (const a of AIRCRAFT) {
    const b = document.createElement('button'); b.className = 'card' + (a.id === S.ac ? ' sel' : '');
    const mtow = a.mtow >= 10000 ? (a.mtow / 1000).toFixed(a.mtow > 100000 ? 0 : 1) + ' t' : a.mtow.toLocaleString('fr') + ' kg';
    const vmax = a.mmo && a.mmo > 0.6 ? 'M' + a.mmo.toFixed(2) : a.vne + ' kt';
    b.innerHTML = `<div class="cat">${a.cat} · ${a.maker}</div><div class="nm">${a.name}</div><div class="en">${a.engineTxt}</div>
      <div class="sp"><span>MTOW ${mtow}</span><span>Env. ${a.b.toFixed(1)} m</span><span>V<sub>max</sub> ${vmax}</span><span>Plaf. ${(a.ceil / 1000).toFixed(0)}k ft</span></div>
      ${a.fbw ? '<span class="tag">FLY-BY-WIRE</span>' : ''}${a.caps ? '<span class="tag">PARACHUTE CAPS</span>' : ''}${a.gear.type === 'tail' ? '<span class="tag">TRAIN CLASSIQUE</span>' : ''}${a.gear.retract ? '' : '<span class="tag">TRAIN FIXE</span>'}`;
    b.onclick = () => { S.ac = a.id; save(); buildMenu(); };
    cards.appendChild(b);
  }
  $('spawn').value = S.spawn; $('windDir').value = S.windDir; $('windKt').value = S.windKt; $('turb').value = S.turb; $('quality').value = String(S.quality);
  $('aRudder').checked = S.aRudder; $('aStab').checked = S.aStab; $('tilt').checked = S.tilt; $('invert').checked = S.invert;
}
function readMenu() {
  S.spawn = $('spawn').value; S.windDir = +$('windDir').value || 0; S.windKt = clamp(+$('windKt').value || 0, 0, 60); S.turb = +$('turb').value;
  const q = +$('quality').value; if (q !== S.quality) { S.quality = q; save(); location.reload(); return false; }
  S.aRudder = $('aRudder').checked; S.aStab = $('aStab').checked; S.tilt = $('tilt').checked; S.invert = $('invert').checked; save();
  return true;
}
$('fly').onclick = () => { if (!readMenu()) return; startFlight(); };
$('resume').onclick = () => { readMenu(); closeMenu(); };
$('retry').onclick = () => { $('crash').classList.add('hidden'); startFlight(); };
$('toMenu').onclick = () => { $('crash').classList.add('hidden'); openMenu(); };

function openMenu() { running = false; $('menu').classList.remove('hidden'); $('resume').classList.toggle('hidden', !pl || !!pl.crashed); $('topbar').classList.add('hidden'); $('touch').classList.add('hidden'); document.body.classList.remove('flying'); buildMenu(); }
function closeMenu() {
  $('menu').classList.add('hidden'); $('topbar').classList.remove('hidden'); if (isTouch) $('touch').classList.remove('hidden');
  document.body.classList.add('flying'); running = true; paused = false;
  input.enableTilt(S.tilt); input.invert = S.invert; sound.init(def.engine.type);
  if (isTouch) { try { document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => { })).catch(() => { }); } catch { } }
}

function startFlight() {
  def = AIRCRAFT.find(a => a.id === S.ac) || AIRCRAFT[0];
  if (M) scene.remove(M.group);
  pl = new Plane(def); M = buildModel(def); scene.add(M.group);
  ap.off(); env.turb = S.turb;
  Object.assign(ctl, { flaps: 0, gearDown: true, spoiler: 0, rev: false, chute: false, brake: 0 });
  const sz = Math.max(def.L, def.b);
  shadow.scale.set(def.b, 1, def.L);
  $('capsBtn').style.display = def.caps ? '' : 'none';
  const A = AIRPORTS[S.spawn === 'rwyB' ? 1 : 0];
  const thr = new THREE.Vector3(A.x - A.dir[0] * A.len / 2, A.elev, A.z - A.dir[1] * A.len / 2);
  input.throttle = 0;
  if (S.spawn === 'rwyA' || S.spawn === 'rwyB') {
    const p = thr.clone().add(new THREE.Vector3(A.dir[0], 0, A.dir[1]).multiplyScalar(30 + def.L / 2));
    const g = def.gear; const pitch = g.type === 'tail' ? Math.atan((g.h + g.th) / (g.tz - g.mz)) : 0;
    pl.pos.set(p.x, A.elev + (g.type === 'tail' ? g.h * Math.cos(pitch) + g.mz * Math.sin(pitch) : g.h) + 0.05, p.z);
    pl.q.setFromEuler(new THREE.Euler(pitch, -A.hdg * D2R, 0, 'YXZ'));
    pl.eng.forEach(e => e.n = 0.05);
    ctl.flaps = def.airliner ? 1 : 0;
    pl.flapPos = ctl.flaps;
  } else if (S.spawn === 'final') {
    ctl.flaps = def.flaps.length - 1; pl.flapPos = ctl.flaps; pl.gearPos = 1;
    const dist = 5 * 1852, h = Math.tan(3 * D2R) * (dist + 300);
    const p = thr.clone().add(new THREE.Vector3(-A.dir[0] * dist, h, -A.dir[1] * dist));
    input.throttle = pl.setTrimmedFlight(p, A.hdg, def.vref + 5, -3);
  } else {
    pl.gearPos = def.gear.retract ? 0 : 1; ctl.gearDown = !def.gear.retract;
    const alt = def.cruise[0] * FT;
    input.throttle = pl.setTrimmedFlight(new THREE.Vector3(-3000, alt, 16000), 0, def.cruise[1]);
    if (def.airliner) { ap.engage(pl); }
  }
  ctl.throttle = input.throttle;
  callouts.clear(); lastRA = 1e9; camInit = true; flyby = null;
  hud.show(def.name + ' — ' + (S.spawn.startsWith('rwy') ? 'prêt au décollage, Vr ' + def.vr + ' kt' : S.spawn === 'final' ? 'finale 5 NM, Vref ' + def.vref + ' kt' : 'croisière FL' + Math.round(def.cruise[0] / 100)), 5000, '#ffffff');
  closeMenu();
}

// --- actions
function action(a) {
  if (a === 'menu') { if ($('menu').classList.contains('hidden')) openMenu(); else if (pl && !pl.crashed) closeMenu(); return; }
  if (a === 'mute') { S.muted = !S.muted; sound.setMuted(S.muted); $('muteBtn').textContent = S.muted ? '🔇' : '🔊'; save(); return; }
  if (!pl || !running) return;
  const fl = def.flaps;
  switch (a) {
    case 'flapsDn': ctl.flaps = Math.min(fl.length - 1, ctl.flaps + 1); hud.show('Volets ' + fl[ctl.flaps].lbl, 1500, '#fff'); break;
    case 'flapsUp': ctl.flaps = Math.max(0, ctl.flaps - 1); hud.show('Volets ' + fl[ctl.flaps].lbl, 1500, '#fff'); break;
    case 'gear':
      if (!def.gear.retract) { hud.show('Train fixe', 1200, '#ffb020'); break; }
      if (pl.onGround && ctl.gearDown) { hud.show('Train verrouillé au sol', 1500, '#ffb020'); break; }
      ctl.gearDown = !ctl.gearDown; hud.show(ctl.gearDown ? 'Train sorti' : 'Train rentré', 1500, '#fff'); break;
    case 'view': view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; input.look.yaw = 0; input.look.pitch = 0; camInit = true; hud.show('Vue ' + VIEW_FR[view], 1000, '#fff'); break;
    case 'pause': paused = !paused; break;
    case 'ap':
      if (ap.on) { ap.off(); hud.show('AP OFF', 1500, '#ffb020'); }
      else if (!pl.onGround && pl.agl > 100) { ap.engage(pl); hud.show('AP ON — HDG ' + ap.hdg + ' ALT ' + Math.round(ap.alt / FT) + ' SPD ' + ap.spd, 2500, '#5fd0ff'); }
      else hud.show('AP : au-dessus de 330 ft', 1500, '#ffb020');
      break;
    case 'spoiler': ctl.spoiler = ctl.spoiler ? 0 : 1; break;
    case 'rev': if (!def.engine.rev) { hud.show('Pas d\'inverseurs', 1200, '#ffb020'); break; } ctl.rev = !ctl.rev; hud.show(ctl.rev ? 'REVERSE armé' : 'REVERSE off', 1200, '#fff'); break;
    case 'caps': if (!def.caps) { hud.show('Pas de parachute sur cet avion', 1500, '#ffb020'); break; } if (pl.onGround) break; ctl.chute = true; break;
    case 'trimUp': pl.trim = clamp(pl.trim + 0.03, -0.6, 0.6); break;
    case 'trimDn': pl.trim = clamp(pl.trim - 0.03, -0.6, 0.6); break;
    case 'reset': startFlight(); break;
    case 'pfd': S.pfd = !S.pfd; save(); break;
  }
}

// --- caméra
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), camQ = new THREE.Quaternion();
let flyby = null;
function updateCamera(dt) {
  const sz = Math.max(def.L, def.b), shake = (pl.stall * 0.004 + (pl.onGround ? Math.min(0.0015, pl.tas * 0.00004) : 0)) * (pl.crashed ? 0 : 1);
  M.cockpit.visible = view === 'cockpit';
  for (const o of M.ext || []) o.visible = view !== 'cockpit';
  camera.fov = 65; camera.near = view === 'cockpit' ? 0.08 : 0.5;
  if (view === 'chase') {
    if (camInit) camQ.copy(pl.q); else camQ.slerp(pl.q, 1 - Math.exp(-dt * 2.5));
    _e.setFromQuaternion(camQ, 'YXZ'); _e.z = 0; _e.x *= 0.5; _q.setFromEuler(_e);
    const d = (sz * 1.05 + 7) * input.orbit.dist;
    _v.set(0, d * 0.22 + 1.5, d).applyQuaternion(_q).add(pl.pos);
    if (camInit) camera.position.copy(_v); else camera.position.lerp(_v, 1 - Math.exp(-dt * 10));
    const gh = height(camera.position.x, camera.position.z) + 1.5; if (camera.position.y < gh) camera.position.y = gh;
    camera.up.set(0, 1, 0); camera.lookAt(_v2.set(0, sz * 0.08, -sz * 0.4).applyQuaternion(pl.q).add(pl.pos));
  } else if (view === 'cockpit') {
    camera.position.copy(M.eye).applyQuaternion(pl.q).add(pl.pos);
    _q.setFromEuler(_e.set(input.look.pitch + (Math.random() - 0.5) * shake * 2, input.look.yaw + (Math.random() - 0.5) * shake, 0, 'YXZ'));
    camera.quaternion.copy(pl.q).multiply(_q); camera.fov = 70;
  } else if (view === 'orbit') {
    const d = sz * 1.7 * input.orbit.dist, o = input.orbit;
    camera.position.set(Math.sin(o.yaw) * Math.cos(o.pitch) * d, Math.sin(o.pitch) * d, Math.cos(o.yaw) * Math.cos(o.pitch) * d).add(pl.pos);
    const gh = height(camera.position.x, camera.position.z) + 1.5; if (camera.position.y < gh) camera.position.y = gh;
    camera.up.set(0, 1, 0); camera.lookAt(pl.pos);
  } else if (view === 'tower') {
    let best = AIRPORTS[0]; for (const a of AIRPORTS) if (pl.pos.distanceTo(a.tower) < pl.pos.distanceTo(best.tower)) best = a;
    camera.position.copy(best.tower); camera.up.set(0, 1, 0); camera.lookAt(pl.pos);
    camera.fov = clamp(Math.atan2(sz * 1.8, pl.pos.distanceTo(best.tower)) * 2 / D2R, 1.5, 65);
  } else if (view === 'flyby') {
    const spd = Math.max(pl.vel.length(), 10);
    if (camInit || !flyby || pl.pos.distanceTo(flyby) > Math.max(sz * 30, spd * 8)) {
      _v.copy(pl.vel).normalize(); if (_v.lengthSq() < 0.5) _v.set(0, 0, -1).applyQuaternion(pl.q);
      _v2.crossVectors(_v, new THREE.Vector3(0, 1, 0)).normalize();
      flyby = pl.pos.clone().addScaledVector(_v, spd * 3.5).addScaledVector(_v2, sz * 1.2 + 6); flyby.y += sz * 0.25 + 2;
      const gh = height(flyby.x, flyby.z) + 2; if (flyby.y < gh) flyby.y = gh;
    }
    camera.position.copy(flyby); camera.up.set(0, 1, 0); camera.lookAt(pl.pos);
  }
  camera.updateProjectionMatrix();
  camInit = false;
}

// --- événements de vol
function handleEvents() {
  for (const ev of pl.events) {
    if (ev.type === 'landing') {
      const f = Math.round(ev.fpm), q = f > -60 ? 'BUTTER ! 🧈' : f > -180 ? 'Doux' : f > -360 ? 'Correct' : f > -600 ? 'Ferme' : 'Dur !';
      hud.show(`Touché : ${f} ft/min · ${ev.g.toFixed(2)} G — ${q}${ev.surf !== 'rwy' ? ' (hors piste)' : ''}`, 6000, f > -360 ? '#7CFC9A' : '#ffb020');
      sound.thump(Math.min(1, -f / 500));
    } else if (ev.type === 'crash') {
      $('crashMsg').textContent = ev.reason; $('crash').classList.remove('hidden'); sound.thump(1); ap.off();
    } else if (ev.type === 'caps') { hud.show('CAPS — parachute déployé', 4000, '#fff'); }
    else if (ev.type === 'tailstrike') { hud.show('Tail strike !', 2000, '#ffb020'); }
  }
  pl.events.length = 0;
}

function hudState() {
  const e = pl.euler(), vs = pl.vel.y * 196.85, gs = Math.hypot(pl.vel.x, pl.vel.z) / KT;
  const ra = (pl.pos.y - height(pl.pos.x, pl.pos.z) - def.gear.h) / FT;
  const sp = Math.hypot(pl.vel.x, pl.vel.z) > 3;
  const track = sp ? Math.atan2(pl.vel.x, -pl.vel.z) / D2R : e.hdg;
  let drift = ((track - e.hdg + 540) % 360) - 180; if (!sp) drift = 0;
  const fpa = pl.tas > 3 ? Math.asin(clamp(pl.vel.y / Math.max(pl.vel.length(), 1), -1, 1)) / D2R : e.pitch / D2R;
  const eT = def.engine.type, n = pl.eng.map(x => x.n);
  const engLbl = eT === 'jet' ? 'N1' : eT === 'turboprop' ? 'TRQ' : 'RPM';
  const engDisp = n.map(v => eT === 'jet' ? (20 + v * 80).toFixed(1) + '%' : eT === 'turboprop' ? Math.round(v * 100) + '%' : String(Math.round((650 + v * 2050) / 10) * 10));
  const airborne = !pl.onGround && ra > 5;
  const landingCfg = ctl.gearDown && pl.flapPos > 0.5;
  const tti = vs < -300 ? (ra / -vs) * 60 : 99;
  const iasK = pl.ias / KT;
  const vneDisp = def.mmo ? Math.min(def.vne, iasK * def.mmo / Math.max(pl.mach, 0.01)) : def.vne;
  const il = ils(pl.pos.x, pl.pos.y, pl.pos.z);
  return {
    ias: iasK, alt: pl.pos.y / FT, vs, hdg: e.hdg, gs, mach: pl.mach, g: pl.nz, nmax: def.nmax,
    pitch: e.pitch / D2R, bank: e.bank / D2R, fpa, drift, alpha: pl.alpha / D2R, radAlt: Math.max(0, ra),
    vne: vneDisp, vs1: def.vs + (def.flaps.length > 1 ? -pl.flapPos / (def.flaps.length - 1) * def.vs * 0.15 : 0),
    engLbl, engVal: engDisp.join(' '), engN: n, engDisp, ff: pl.fuelFlow || 0, throttle: ctl.throttle, rev: pl.rev,
    flaps: def.flaps[Math.round(pl.flapPos)].lbl, gear: def.gear.retract ? (pl.gearPos > 0.99 ? 'DN' : pl.gearPos < 0.01 ? 'UP' : 'TRANSIT') : 'FIXE',
    gearCol: pl.gearPos > 0.99 ? '#3cff6a' : pl.gearPos < 0.01 ? null : '#ff3030',
    fuel: pl.fuel, fuelMax: def.fuelMax, trim: pl.trim + (def.fbw ? pl.fbwI : 0), brake: ctl.brake > 0, spoiler: pl.spoiler,
    ap: ap.on ? `AP HDG ${String(ap.hdg).padStart(3, '0')} ALT ${Math.round(ap.alt / FT)} SPD ${ap.spd}` : null,
    law: def.fbw ? (pl.onGround ? 'GROUND' : 'NORMAL LAW') : 'DIRECT',
    stall: airborne ? pl.stall : 0, stallWarn: airborne && pl.alpha > (pl.aStall || 0.25) - 2 * D2R,
    pullUp: airborne && tti < 12 && ra < 2000 && !(landingCfg && vs > -1600), sink: airborne && vs < -2200 && ra < 2500,
    bankWarn: airborne && Math.abs(e.bank / D2R) > (def.airliner ? 35 : 60), tailStrike: pl.tailStrike > 0,
    gearWarn: def.gear.retract && pl.gearPos < 1 && airborne && ra < 700 && vs < 0 && ctl.throttle < 0.35,
    chute: pl.chute, crashed: pl.crashed, paused, view, showPfd: S.pfd, ils: il && il.dist < 25000 ? il : null,
    wind: String(S.windDir).padStart(3, '0') + '/' + S.windKt,
  };
}

function callout(ra) {
  if (!def.airliner || pl.onGround) { if (pl.onGround) callouts.clear(); lastRA = ra; return; }
  for (const h of [1000, 500, 100, 50, 40, 30, 20, 10]) {
    if (lastRA > h && ra <= h && pl.vel.y < 0 && !callouts.has(h)) {
      callouts.add(h);
      sound.say(h === 1000 ? 'one thousand' : h === 500 ? 'five hundred' : h === 100 ? 'one hundred' : String(h));
      if (h === 20 && def.airbus && ctl.throttle > 0.1) setTimeout(() => sound.say('retard'), 500);
    }
  }
  if (ra > 1100) callouts.clear();
  lastRA = ra;
}

// --- boucle
const DT = 1 / 200;
let acc = 0, last = performance.now();
const pin = { pitch: 0, roll: 0, yaw: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  input.update(dt);
  if (pl && running && !paused && !pl.crashed) {
    ctl.brake = input.brake; ctl.throttle = input.throttle;
    acc += dt; let n = 0;
    while (acc >= DT && n < 15) {
      pin.pitch = input.pitch; pin.roll = input.roll; pin.yaw = input.yaw;
      cOut.throttle = undefined; cOut.alphaFloor = false;
      computeControls(pl, pin, ap, { rudder: S.aRudder, stab: S.aStab }, DT, cOut);
      ctl.de = cOut.de; ctl.da = cOut.da; ctl.dr = cOut.dr;
      if (ap.athr && cOut.throttle !== undefined) { ctl.throttle = cOut.throttle; input.throttle = cOut.throttle; }
      if (def.airbus && cOut.alphaFloor && !pl.onGround && pl.airTime > 2 && pl.ias > 60 * KT) { ctl.throttle = 1; input.throttle = 1; }
      pl.step(DT, ctl, env);
      acc -= DT; n++;
      if (pl.crashed) break;
    }
    if (acc > DT * 15) acc = 0;
    handleEvents();
    callout((pl.pos.y - height(pl.pos.x, pl.pos.z) - def.gear.h) / FT);
  }
  if (pl) {
    M.group.position.copy(pl.pos); M.group.quaternion.copy(pl.q);
    animateModel(M, pl, running && !paused ? dt : 0);
    const gh = height(pl.pos.x, pl.pos.z), agl = pl.pos.y - gh;
    shadow.position.set(pl.pos.x, Math.max(gh, 0.2) + 0.12, pl.pos.z);
    const e = pl.euler(); shadow.rotation.y = -e.hdg * D2R;
    shadow.material.opacity = clamp(0.35 - agl / (Math.max(def.b, def.L) * 6), 0, 0.35); shadow.visible = shadow.material.opacity > 0.01;
    updateCamera(dt);
    const hs = hudState();
    hud.draw(running || pl.crashed ? hs : null);
    sound.update({ type: def.engine.type, n: pl.eng[0].n, tas: pl.tas, stall: hs.stallWarn || hs.stall > 0.05, overspeed: hs.ias > hs.vne, crashed: pl.crashed, inside: view === 'cockpit', ground: pl.onGround }, dt);
    if (!running) sound.update({ type: def.engine.type, n: 0, tas: 0, crashed: true }, dt);
  } else {
    // écran d'accueil : survol lent de l'aéroport
    const t = now / 1000 * 0.03;
    camera.position.set(Math.sin(t) * 2600, AIRPORTS[0].elev + 420, Math.cos(t) * 2600 + 600);
    camera.lookAt(0, AIRPORTS[0].elev, 0); camera.updateProjectionMatrix();
    hud.draw(null);
  }
  world.update(camera);
  renderer.render(scene, camera);
}

$('muteBtn').textContent = S.muted ? '🔇' : '🔊';
buildMenu();
requestAnimationFrame(frame);
window.__sim = { get pl() { return pl; }, startFlight, action, S, setView: (v) => { view = v; camInit = true; } };
