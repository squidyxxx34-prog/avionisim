// AVIONISIM — boucle principale
import * as THREE from 'three';
import { AIRCRAFT } from './aircraft.js';
import { Plane, KT, FT, G } from './physics.js';
import { computeControls, Autopilot } from './controls.js';
import { height, surface, ils, buildArea, commitArea, T, threshold, toLatLon, gcDist, ATTRIB, FT as TFT } from './terrain.js';
import { Route, routesFrom, fmtTime, destPoint } from './nav.js';
import { AIRPORTS_DB } from './airports.js';
import { fetchOSM } from './osm.js';
import { Multi } from './multiplayer.js';
import { buildWorld } from './world.js';
import { buildModel, animateModel } from './models.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { Sound } from './audio.js';

const D2R = Math.PI / 180, $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// --- réglages persistants
const DEF = { ac: 'c172', apt: 'LFMT', rwy: '0:0', spawn: 'rwy', windDir: 340, windKt: 6, turb: 1, quality: isTouch ? 0.6 : 1, aRudder: true, aStab: true, tilt: false, invert: false, muted: false, pfd: true, pname: '', mp: false, room: '', dest: '', imagery: 'esri' };
let S = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('avionisim') || '{}') }; } catch { }
if (!['rwy', 'final', 'cruise'].includes(S.spawn)) S.spawn = 'rwy';
const save = () => { try { localStorage.setItem('avionisim', JSON.stringify(S)); } catch { } };

// --- rendu
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !isTouch, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, S.quality < 1 ? 1 : S.quality > 1 ? 2 : 1.5));
renderer.setSize(innerWidth, innerHeight); renderer.setClearColor('#c4d8ec');
renderer.shadowMap.enabled = S.quality >= 1; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 150000);
const world = buildWorld(scene, S.quality, { imagery: S.imagery, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
// reflets du ciel pour les matériaux PBR des avions
{
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
  const sg = new THREE.SphereGeometry(10, 32, 16), col = [], a = sg.attributes.position, c = new THREE.Color();
  for (let i = 0; i < a.count; i++) { const y = a.getY(i) / 10; if (y > 0) c.set('#cfe0f2').lerp(new THREE.Color('#3a78c8'), Math.pow(y, 0.6)); else c.set('#9aa48a').lerp(new THREE.Color('#4d5a3a'), -y); col.push(c.r, c.g, c.b); }
  sg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  es.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  scene.environment = pm.fromScene(es, 0.02).texture;
}
const sun = world.sun;
if (renderer.shadowMap.enabled) {
  sun.castShadow = true; const sz = S.quality > 1 ? 2048 : 1024; sun.shadow.mapSize.set(sz, sz);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
}
const SUN_DIR = new THREE.Vector3(0.45, 1, 0.3).normalize();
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
let lastRA = 1e9, callouts = new Set(), route = null, tacc = 1, arrivedShown = false, navInfo = null;
const TACC = [1, 2, 4, 8, 16];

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
const mpLocal = new URLSearchParams(location.search).get('mp') === 'local';
const chatLog = [];
const multi = new Multi(scene, AIRCRAFT, (ev) => {
  if (ev.type === 'chat') { chatLog.push({ t: performance.now(), txt: `${ev.name} : ${ev.text}` }); if (chatLog.length > 6) chatLog.shift(); }
  else if (ev.type === 'joinedPeer') hud.show(`🌐 ${ev.name} a rejoint`, 2500, '#5fd0ff');
  else if (ev.type === 'left') hud.show(`🌐 ${ev.name} est parti`, 2500, '#8fa3bf');
  else if (ev.type === 'joined') hud.show(`🌐 Salon ${ev.room} — en attente d'autres pilotes…`, 3500, '#5fd0ff');
  else if (ev.type === 'error') hud.show(ev.msg, 3500, '#ffb020');
});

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
  fillAirports(); fillDest();
  $('spawn').value = S.spawn; $('windDir').value = S.windDir; $('windKt').value = S.windKt; $('turb').value = S.turb; $('quality').value = String(S.quality); $('imagery').value = S.imagery;
  $('pname').value = S.pname; $('mp').checked = S.mp; $('room').value = S.room;
  $('aRudder').checked = S.aRudder; $('aStab').checked = S.aStab; $('tilt').checked = S.tilt; $('invert').checked = S.invert;
}
const CC = { FR: 'France', GB: 'Royaume-Uni', NL: 'Pays-Bas', DE: 'Allemagne', ES: 'Espagne', IT: 'Italie', CH: 'Suisse', AT: 'Autriche', PT: 'Portugal', GI: 'Gibraltar', SX: 'Caraïbes', US: 'États-Unis', JP: 'Japon', HK: 'Hong Kong', SG: 'Singapour', AE: 'Émirats', AU: 'Australie', BT: 'Bhoutan', CA: 'Canada', BR: 'Brésil', ZA: 'Afrique du Sud', GR: 'Grèce', TR: 'Turquie', NZ: 'Nouvelle-Zélande', DK: 'Danemark', NO: 'Norvège', IS: 'Islande' };
function fillAirports() {
  const sel = $('apt'); if (!sel.options.length) {
    const groups = {};
    for (const a of AIRPORTS_DB) (groups[a.cc] = groups[a.cc] || []).push(a);
    for (const cc of Object.keys(groups)) {
      const og = document.createElement('optgroup'); og.label = CC[cc] || cc;
      for (const a of groups[cc]) { const o = document.createElement('option'); o.value = a.icao; o.textContent = `${a.icao} — ${a.name}`; og.appendChild(o); }
      sel.appendChild(og);
    }
    sel.onchange = () => { S.apt = sel.value; S.rwy = '0:0'; fillRunways(); fillDest(); };
  }
  sel.value = S.apt; if (!sel.value) { S.apt = AIRPORTS_DB[0].icao; sel.value = S.apt; }
  fillRunways();
}
function fillRunways() {
  const a = AIRPORTS_DB.find(x => x.icao === S.apt), sel = $('rwy'); sel.innerHTML = '';
  a.rw.forEach((r, i) => {
    const len = Math.round(Math.hypot((r.p[2] - r.p[0]) * 111132, (r.p[3] - r.p[1]) * 111320 * Math.cos(r.p[0] * Math.PI / 180)));
    for (const end of [0, 1]) { const o = document.createElement('option'); o.value = i + ':' + end; o.textContent = `${end ? r.h : r.l}  (${len} m × ${Math.round(r.w)} m)`; sel.appendChild(o); }
  });
  sel.value = S.rwy; if (!sel.value) { S.rwy = '0:0'; sel.value = S.rwy; }
}
function fillDest() {
  const sel = $('dest'), d = AIRCRAFT.find(a => a.id === S.ac) || AIRCRAFT[0];
  sel.innerHTML = '<option value="">— Vol local (pas de destination) —</option>';
  const list = routesFrom(S.apt, d), ok = document.createElement('optgroup'), ko = document.createElement('optgroup');
  ok.label = `✔ Trajets possibles en ${d.name.split(' ').slice(-2).join(' ')}`; ko.label = '✗ Impossibles (autonomie / piste trop courte)';
  for (const r of list) {
    const o = document.createElement('option'); o.value = r.a.icao;
    o.textContent = `${r.a.icao} — ${r.a.name} · ${Math.round(r.nm)} NM · ${fmtTime(r.time)}${r.ok ? '' : ' (' + r.why + ')'}`;
    if (!r.ok) o.disabled = true;
    (r.ok ? ok : ko).appendChild(o);
  }
  sel.appendChild(ok); sel.appendChild(ko);
  sel.value = S.dest; if (sel.value !== S.dest || (sel.selectedOptions[0] && sel.selectedOptions[0].disabled)) { S.dest = ''; sel.value = ''; }
  sel.onchange = () => { S.dest = sel.value; routeInfo(); };
  routeInfo();
}
function routeInfo() {
  const el = $('routeInfo'); if (!S.dest) { el.textContent = 'Vol local autour de l\'aéroport de départ.'; return; }
  const d = AIRCRAFT.find(a => a.id === S.ac), r = new Route(S.apt, S.dest, d, S.windDir);
  el.textContent = `${S.apt} → ${S.dest} · ${Math.round(r.totalNm)} NM · croisière FL${String(r.cruiseFt / 100).padStart(3, '0')} · arrivée piste ${r.land.id} · carburant ${Math.round(r.fuelPlan()).toLocaleString('fr')} kg · AP + NAV = vol et atterrissage automatiques`;
}
function readMenu() {
  S.dest = $('dest').value;
  S.apt = $('apt').value; S.rwy = $('rwy').value;
  S.spawn = $('spawn').value; S.windDir = +$('windDir').value || 0; S.windKt = clamp(+$('windKt').value || 0, 0, 60); S.turb = +$('turb').value;
  const q = +$('quality').value, im = $('imagery').value; if (q !== S.quality || im !== S.imagery) { S.quality = q; S.imagery = im; save(); location.reload(); return false; }
  S.pname = $('pname').value.trim(); S.mp = $('mp').checked; S.room = $('room').value.trim().replace(/[^\w-]/g, '').slice(0, 20);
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

// --- monde continu : zones rechargées autour de l'avion (origine flottante)
let areaJob = null, areaIcao = null;
const osmCache = new Map();
function applyCachedOSM() { for (const ap of T.airports) { const d = osmCache.get(ap.icao); if (d && d !== 'pending') world.applyOSM(ap, d); } }
function onCommit(off) {
  world.rebuild(); applyCachedOSM();
  if (off[0] || off[1]) {
    if (pl) { pl.pos.x += off[0]; pl.pos.z += off[1]; }
    camera.position.x += off[0]; camera.position.z += off[1];
    if (flyby) { flyby.x += off[0]; flyby.z += off[1]; }
    world.shift(off[0], off[1]); multi.shift(off[0], off[1]);
  }
}
async function loadAreaUI(lat, lon, icao) {
  $('loading').classList.remove('hidden');
  try {
    const A = await buildArea(lat, lon, { quality: S.quality, imagery: false, onStatus: (m) => { $('loadMsg').textContent = m; } });
    $('loadMsg').textContent = 'Construction de l\'aéroport…';
    await new Promise(r => setTimeout(r, 20));
    onCommit(commitArea(A)); areaIcao = icao; T.main = A.nearest;
  } finally { $('loading').classList.add('hidden'); }
  if (!T.real) hud.show('Relief réel indisponible (hors ligne) — terrain procédural', 4000, '#ffb020');

}
async function ensureArea(icao) {
  while (areaJob) await areaJob.catch(() => { });
  if (T.ready && areaIcao === icao) return;
  const a = AIRPORTS_DB.find(x => x.icao === icao);
  areaJob = loadAreaUI(a.lat, a.lon, icao);
  try { await areaJob; } finally { areaJob = null; }
}
// recentrage en vol, en arrière-plan
function streamArea() {
  if (areaJob || !pl || !T.ready) return;
  if (Math.hypot(pl.pos.x, pl.pos.z) < 14000) return;
  const [la, lo] = toLatLon(pl.pos.x, pl.pos.z), high = pl.agl > 4000;
  areaJob = buildArea(la, lo, { quality: high ? Math.min(S.quality, 0.6) : S.quality, patches: !high, imagery: false }).then(A => {
    const off = commitArea(A); T.main = A.nearest; areaIcao = null; onCommit(off);
  }).catch(() => { }).finally(() => { areaJob = null; });
}
// bâtiments / taxiways réels des aéroports proches (une seule requête par aéroport)
let osmTimer = 0;
function streamOSM(dt) {
  osmTimer -= dt; if (osmTimer > 0 || !pl) return; osmTimer = 2;
  if (pl.agl > 3500) return;
  for (const ap of T.airports) {
    if (osmCache.has(ap.icao) || !ap._s) continue;
    if (Math.hypot(pl.pos.x - ap._s.cx, pl.pos.z - ap._s.cz) > 16000) continue;
    osmCache.set(ap.icao, 'pending');
    fetchOSM(ap).then(d => { osmCache.set(ap.icao, d); if (d && T.airports.includes(ap)) { const n = world.applyOSM(ap, d); if (n > 5) hud.show(`${ap.icao} : ${n} éléments réels chargés`, 3000, '#5fd0ff'); } });
  }
}

async function startFlight() {
  def = AIRCRAFT.find(a => a.id === S.ac) || AIRCRAFT[0];
  await ensureArea(S.apt);
  if (M) scene.remove(M.group);
  pl = new Plane(def); M = buildModel(def); scene.add(M.group);
  route = S.dest ? new Route(S.apt, S.dest, def, S.windDir) : null; tacc = 1; arrivedShown = false;
  if (route) { pl.fuel = route.fuelPlan(); pl.updateInertia(); }
  ap.off(); env.turb = S.turb;
  Object.assign(ctl, { flaps: 0, gearDown: true, spoiler: 0, rev: false, chute: false, brake: 0 });
  shadow.scale.set(def.b, 1, def.L);
  $('capsBtn').style.display = def.caps ? '' : 'none';
  const [ri, re] = S.rwy.split(':').map(Number);
  const depAp = AIRPORTS_DB.find(a => a.icao === S.apt), rws = T.runways.filter(r => r.ap === depAp), rw = rws[ri] || rws[0], th = threshold(rw, re || 0);
  input.throttle = 0;
  if (S.spawn === 'rwy') {
    const d0 = 25 + def.L / 2 + (S.mp ? Math.random() * 250 : 0), px = th.x + th.dir[0] * d0, pz = th.z + th.dir[1] * d0;
    const g = def.gear, pitch = g.type === 'tail' ? Math.atan((g.h + g.th) / (g.tz - g.mz)) : 0;
    const gy = height(px, pz), slope = Math.atan((height(px + th.dir[0] * 15, pz + th.dir[1] * 15) - height(px - th.dir[0] * 15, pz - th.dir[1] * 15)) / 30);
    pl.pos.set(px, gy + (g.type === 'tail' ? g.h * Math.cos(pitch) + g.mz * Math.sin(pitch) : g.h) / Math.cos(slope) + 0.05, pz);
    pl.q.setFromEuler(new THREE.Euler(pitch + slope, -th.hdg * D2R, 0, 'YXZ'));
    pl.eng.forEach(e => e.n = 0.05);
    ctl.flaps = def.airliner ? 1 : 0; pl.flapPos = ctl.flaps;
  } else if (S.spawn === 'final') {
    ctl.flaps = def.flaps.length - 1; pl.flapPos = ctl.flaps; pl.gearPos = 1;
    const dist = 5 * 1852, h = th.e + Math.tan(3 * D2R) * (dist + 300);
    input.throttle = pl.setTrimmedFlight(new THREE.Vector3(th.x - th.dir[0] * dist, Math.max(h, height(th.x - th.dir[0] * dist, th.z - th.dir[1] * dist) + 150), th.z - th.dir[1] * dist), th.hdg, def.vref + 5, -3);
  } else {
    pl.gearPos = def.gear.retract ? 0 : 1; ctl.gearDown = !def.gear.retract;
    const alt = Math.max((route ? route.cruiseFt : def.cruise[0]) * FT, th.e + 1500);
    let hdg = th.hdg, px = th.x - th.dir[0] * 15000, pz = th.z - th.dir[1] * 15000;
    if (route) { hdg = Math.round(route.update(pl, null, ctl, 0).brgDest); px = Math.sin(hdg * D2R) * 12000; pz = -Math.cos(hdg * D2R) * 12000; }
    input.throttle = pl.setTrimmedFlight(new THREE.Vector3(px, alt, pz), hdg, def.cruise[1]);
    if (def.airliner || route) { ap.engage(pl); ap.nav = !!route; }
  }
  ctl.throttle = input.throttle;
  if (S.mp) { const rid = `world-${S.room || 'public'}`; if (multi.room !== rid || !multi.active) multi.join(rid, S.pname || 'Pilote', mpLocal); else multi.name = S.pname || 'Pilote'; }
  else if (multi.active) { multi.leave(); multi.room = null; }
  callouts.clear(); lastRA = 1e9; camInit = true; flyby = null;
  hud.show(`${def.name} — ${S.apt} ${th.id}${route ? ' → ' + route.dest.icao + ' (' + Math.round(route.totalNm) + ' NM)' : ''} · ` + (S.spawn === 'rwy' ? 'Vr ' + def.vr + ' kt' : S.spawn === 'final' ? 'finale 5 NM, Vref ' + def.vref + ' kt' : 'croisière FL' + Math.round(def.cruise[0] / 100)), 5000, '#ffffff');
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
      else if (!pl.onGround && pl.agl > 100) { ap.engage(pl); ap.nav = !!route && route.phase !== 'DONE'; hud.show(ap.nav ? `AP NAV → ${route.dest.icao} piste ${route.land.id} (atterrissage auto)` : 'AP ON — HDG ' + ap.hdg + ' ALT ' + Math.round(ap.alt / FT) + ' SPD ' + ap.spd, 2500, '#5fd0ff'); }
      else hud.show('AP : au-dessus de 330 ft', 1500, '#ffb020');
      break;
    case 'spoiler': ctl.spoiler = ctl.spoiler ? 0 : 1; break;
    case 'rev': if (!def.engine.rev) { hud.show('Pas d\'inverseurs', 1200, '#ffb020'); break; } ctl.rev = !ctl.rev; hud.show(ctl.rev ? 'REVERSE armé' : 'REVERSE off', 1200, '#fff'); break;
    case 'caps': if (!def.caps) { hud.show('Pas de parachute sur cet avion', 1500, '#ffb020'); break; } if (pl.onGround) break; ctl.chute = true; break;
    case 'trimUp': pl.trim = clamp(pl.trim + 0.03, -0.6, 0.6); break;
    case 'trimDn': pl.trim = clamp(pl.trim - 0.03, -0.6, 0.6); break;
    case 'reset': startFlight(); break;
    case 'pfd': S.pfd = !S.pfd; save(); break;
    case 'tacc': {
      const nxt = TACC[(TACC.indexOf(tacc) + 1) % TACC.length];
      const mx = !ap.on || pl.onGround || pl.agl < 120 ? 2 : pl.agl < 900 ? 4 : 16;
      if (nxt > mx) { tacc = 1; hud.show(mx === 2 ? 'Accélération ×4+ : pilote auto en vol' : 'Max ×4 sous 3 000 ft', 2000, '#ffb020'); break; }
      tacc = nxt; hud.show('Temps ×' + tacc, 1000, '#fff'); break;
    }
    case 'chat': {
      if (!multi.active) { hud.show('Active le multijoueur dans le menu', 2000, '#ffb020'); break; }
      input.keys.clear(); const t = prompt('Message aux autres pilotes :'); if (t && t.trim()) multi.chat(t.trim()); break;
    }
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
    let best = T.airports[0]; for (const a of T.airports) if (a.tower && pl.pos.distanceTo(a.tower) < pl.pos.distanceTo(best.tower)) best = a;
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
      const f = Math.round(ev.fpm), big = def.airliner, T1 = big ? [-100, -300, -500, -700] : [-60, -180, -360, -600];
      const q = f > T1[0] ? 'BUTTER ! 🧈' : f > T1[1] ? 'Doux' : f > T1[2] ? 'Correct' : f > T1[3] ? 'Ferme' : 'Dur !';
      hud.show(`Touché : ${f} ft/min · ${ev.g.toFixed(2)} G — ${q}${ev.surf !== 'rwy' ? ' (hors piste)' : ''}`, 6000, f > T1[2] ? '#7CFC9A' : '#ffb020');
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
  const il = route && navInfo && navInfo.distNm < 20 ? ils(pl.pos.x, pl.pos.y, pl.pos.z, e.hdg, { icao: route.dest.icao, id: route.land.id }) || ils(pl.pos.x, pl.pos.y, pl.pos.z, e.hdg) : ils(pl.pos.x, pl.pos.y, pl.pos.z, e.hdg);
  return {
    ias: iasK, alt: pl.pos.y / FT, vs, hdg: e.hdg, gs, mach: pl.mach, g: pl.nz, nmax: def.nmax,
    pitch: e.pitch / D2R, bank: e.bank / D2R, fpa, drift, alpha: pl.tas > 10 ? pl.alpha / D2R : 0, radAlt: Math.max(0, ra),
    vne: vneDisp, vs1: def.vs + (def.flaps.length > 1 ? -pl.flapPos / (def.flaps.length - 1) * def.vs * 0.15 : 0),
    engLbl, engVal: engDisp.join(' '), engN: n, engDisp, ff: pl.fuelFlow || 0, throttle: ctl.throttle, rev: pl.rev,
    flaps: def.flaps[Math.round(pl.flapPos)].lbl, gear: def.gear.retract ? (pl.gearPos > 0.99 ? 'DN' : pl.gearPos < 0.01 ? 'UP' : 'TRANSIT') : 'FIXE',
    gearCol: pl.gearPos > 0.99 ? '#3cff6a' : pl.gearPos < 0.01 ? null : '#ff3030',
    fuel: pl.fuel, fuelMax: def.fuelMax, trim: pl.trim + (def.fbw ? pl.fbwI : 0), brake: ctl.brake > 0, spoiler: pl.spoiler,
    ap: ap.on ? (ap.nav && navInfo ? `AP ${navInfo.phase === 'CRZ' ? 'LNAV/VNAV' : navInfo.phase === 'APP' ? 'LOC' : navInfo.phase === 'FIN' ? 'LOC/GS' : navInfo.phase} ${String(ap.hdg).padStart(3, '0')} ${Math.round(ap.alt / FT)} ${ap.spd}kt` : `AP HDG ${String(ap.hdg).padStart(3, '0')} ALT ${Math.round(ap.alt / FT)} SPD ${ap.spd}`) : null,
    law: def.fbw ? (pl.onGround ? 'GROUND' : 'NORMAL LAW') : 'DIRECT',
    stall: airborne ? pl.stall : 0, stallWarn: airborne && pl.alpha > (pl.aStall || 0.25) - 2 * D2R,
    pullUp: airborne && tti < 12 && ra < 2000 && !(landingCfg && vs > -1600), sink: airborne && vs < -2200 && ra < 2500,
    bankWarn: airborne && Math.abs(e.bank / D2R) > (def.airliner ? 35 : 60), tailStrike: pl.tailStrike > 0,
    gearWarn: def.gear.retract && pl.gearPos < 1 && airborne && ra < 700 && vs < 0 && ctl.throttle < 0.35,
    mp: multi.active ? { n: multi.count, list: multi.listText(pl.pos), room: multi.room } : null, chat: chatLog.filter(c => performance.now() - c.t < 15000).map(c => c.txt),
    chute: pl.chute, crashed: pl.crashed, paused, view, showPfd: S.pfd, ils: il && il.dist < 25000 ? il : null,
    wind: String(S.windDir).padStart(3, '0') + '/' + S.windKt, nav: navInfo, tacc, attrib: ATTRIB,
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
function physicsTick(dt) {
  const taccMax = !ap.on || pl.onGround || pl.agl < 120 ? 2 : pl.agl < 900 ? 4 : 16;
  if (route && (route.phase === 'FLARE' || route.phase === 'ROLL')) tacc = 1;
  if (tacc > taccMax) { tacc = taccMax; hud.show('Temps ×' + tacc, 1200, '#fff'); }
  if (route) {
    navInfo = route.update(pl, ap, ctl, dt);
    if (navInfo.msg) hud.show(navInfo.msg, 4000, '#ffb020');
    if (navInfo.arrived && !arrivedShown) { arrivedShown = true; hud.show(`✈ Arrivé à ${route.dest.name} — bravo !`, 7000, '#7CFC9A'); }
  } else navInfo = null;
  const rolling = route && (route.phase === 'ROLL' || route.phase === 'DONE');
  if (!rolling) { ctl.brake = input.brake; } else ctl.brake = Math.max(ctl.brake, input.brake);
  if (!ap.athr && !rolling) ctl.throttle = input.throttle;
  const STEP = tacc > 2 ? 1 / 100 : DT;
  acc += dt * tacc; let n = 0;
  while (acc >= STEP && n < 60) {
    pin.pitch = input.pitch; pin.roll = input.roll; pin.yaw = rolling && navInfo && navInfo.yaw !== undefined && Math.abs(input.yaw) < 0.1 ? navInfo.yaw : input.yaw;
    cOut.throttle = undefined; cOut.alphaFloor = false;
    computeControls(pl, pin, ap, { rudder: S.aRudder, stab: S.aStab }, STEP, cOut);
    ctl.de = cOut.de; ctl.da = cOut.da; ctl.dr = cOut.dr;
    if (ap.athr && cOut.throttle !== undefined) { ctl.throttle = cOut.throttle; input.throttle = cOut.throttle; }
    if (def.airbus && cOut.alphaFloor && !pl.onGround && pl.airTime > 2 && pl.ias > 60 * KT) { ctl.throttle = 1; input.throttle = 1; }
    pl.step(STEP, ctl, env);
    acc -= STEP; n++;
    if (pl.crashed) break;
  }
  if (acc > STEP * 60) acc = 0;
  handleEvents();
  callout((pl.pos.y - height(pl.pos.x, pl.pos.z) - def.gear.h) / FT);
  streamArea(); streamOSM(dt);
}

const DT = 1 / 200;
let acc = 0, last = performance.now();
const pin = { pitch: 0, roll: 0, yaw: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  input.update(dt);
  if (pl && running && !paused && !pl.crashed) physicsTick(dt);
  if (pl) {
    M.group.position.copy(pl.pos); M.group.quaternion.copy(pl.q);
    animateModel(M, pl, running && !paused ? dt : 0);
    const gh = height(pl.pos.x, pl.pos.z), agl = pl.pos.y - gh;
    shadow.position.set(pl.pos.x, Math.max(gh, 0.2) + 0.12, pl.pos.z);
    const e = pl.euler(); shadow.rotation.y = -e.hdg * D2R;
    shadow.material.opacity = clamp(0.35 - agl / (Math.max(def.b, def.L) * 6), 0, 0.35); shadow.visible = !renderer.shadowMap.enabled && shadow.material.opacity > 0.01;
    if (renderer.shadowMap.enabled) {
      const sz = Math.max(def.b, def.L) * 0.75 + 4, cam = sun.shadow.camera;
      sun.target.position.copy(pl.pos); sun.position.copy(pl.pos).addScaledVector(SUN_DIR, 400);
      cam.left = -sz; cam.right = sz; cam.top = sz; cam.bottom = -sz; cam.near = 1; cam.far = 400 + Math.min(agl * 2, 1200) + 50; cam.updateProjectionMatrix();
      sun.castShadow = agl < 600;
    }
    updateCamera(dt);
    if (multi.active) { multi.send(pl, now); multi.update(dt, camera, pl.pos); }
    const hs = hudState();
    hud.draw(running || pl.crashed ? hs : null);
    sound.update({ type: def.engine.type, n: pl.eng[0].n, tas: pl.tas, stall: hs.stallWarn || hs.stall > 0.05, overspeed: hs.ias > hs.vne, crashed: pl.crashed, inside: view === 'cockpit', ground: pl.onGround }, dt);
    if (!running) sound.update({ type: def.engine.type, n: 0, tas: 0, crashed: true }, dt);
  } else {
    // écran d'accueil : survol lent de l'aéroport
    const t = now / 1000 * 0.03, el = T.ready ? height(0, 0) : 0;
    camera.position.set(Math.sin(t) * 3200, el + 520, Math.cos(t) * 3200);
    camera.lookAt(0, el, 0); camera.updateProjectionMatrix();
    hud.draw(null);
  }
  world.update(camera);
  renderer.render(scene, camera);
}

$('muteBtn').textContent = S.muted ? '🔇' : '🔊';
buildMenu();
requestAnimationFrame(frame);
ensureArea(S.apt).catch(() => { });
window.__sim = { surface, advance: async (sec, step = 0.05) => { const t0 = pl.t; while (pl.t - t0 < sec && !pl.crashed) { for (let i = 0; i < 40; i++) physicsTick(step); await new Promise(r => setTimeout(r, 0)); } return { t: pl.t, phase: route && route.phase, crashed: pl.crashed }; }, get pl() { return pl; }, get route() { return route; }, get ap() { return ap; }, T, get M() { return M; }, scene, camera, THREE, input, startFlight, action, S, setView: (v) => { view = v; camInit = true; } };
