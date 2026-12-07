// AVIONISIM — HUD, PFD et panneau moteurs (canvas 2D)
import { KT, FT } from './physics.js';
const D2R = Math.PI / 180;

export class HUD {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d'); this.toast = null; this.resize(); }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr; this.w = window.innerWidth; this.h = window.innerHeight;
    this.cv.width = this.w * dpr; this.cv.height = this.h * dpr;
  }
  show(msg, ms = 3500, color = '#7CFC9A') { this.toast = { msg, until: performance.now() + ms, color }; }

  draw(s) {
    const g = this.g, W = this.w, H = this.h;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!s) return;
    const mobile = W < 900 || H < 500;
    // bandeau supérieur
    const items = [
      ['IAS', Math.round(s.ias) + ' kt', s.ias > s.vne ? '#ff4040' : null], ['ALT', Math.round(s.alt).toLocaleString('fr') + ' ft'], ['V/S', (s.vs > 0 ? '+' : '') + Math.round(s.vs / 10) * 10],
      ['HDG', String(Math.round(s.hdg) % 360).padStart(3, '0') + '°'], ['GS', Math.round(s.gs)], ['M', s.mach.toFixed(2)], ['G', s.g.toFixed(1), Math.abs(s.g) > s.nmax ? '#ff4040' : null],
      [s.engLbl, s.engVal], ['THR', Math.round(s.throttle * 100) + '%' + (s.rev ? ' REV' : '')], ['FLAPS', s.flaps], ['GEAR', s.gear, s.gearCol], ['FUEL', Math.round(s.fuel) + ' kg', s.fuel < s.fuelMax * 0.1 ? '#ffb020' : null],
    ];
    if (s.ap) items.push(['AP', s.ap, '#5fd0ff']);
    if (s.brake) items.push(['', 'BRK', '#ffb020']);
    if (s.spoiler > 0.05) items.push(['', 'SPLR', '#ffb020']);
    g.font = `600 ${mobile ? 10 : 12}px system-ui, sans-serif`; g.textBaseline = 'middle';
    let x = 8, y = 8, bh = mobile ? 30 : 36;
    for (const [k, v, col] of items) {
      const tw = Math.max(g.measureText(v).width, g.measureText(k).width) + 12;
      if (x + tw > W - (W > 600 ? 330 : 8)) { x = 8; y += bh + 4; }
      g.fillStyle = 'rgba(8,12,20,0.55)'; rr(g, x, y, tw, bh, 6); g.fill();
      g.fillStyle = '#8fa3bf'; g.font = `600 ${mobile ? 8 : 9}px system-ui`; g.fillText(k, x + 6, y + bh * 0.3);
      g.fillStyle = col || '#ffffff'; g.font = `700 ${mobile ? 11 : 13}px ui-monospace, monospace`; g.fillText(v, x + 6, y + bh * 0.68);
      x += tw + 4;
    }
    // alertes
    const warn = [];
    if (s.crashed) warn.push(['CRASH', '#ff3030']);
    else {
      if (s.stall > 0.05 || s.stallWarn) warn.push(['STALL', '#ff3030']);
      if (s.ias > s.vne) warn.push(['OVERSPEED', '#ff3030']);
      if (s.pullUp) warn.push(['PULL UP', '#ff3030']); else if (s.sink) warn.push(['SINK RATE', '#ffb020']);
      if (s.bankWarn) warn.push(['BANK ANGLE', '#ffb020']);
      if (s.gearWarn) warn.push(['TOO LOW — GEAR', '#ff3030']);
      if (s.tailStrike) warn.push(['TAIL STRIKE', '#ffb020']);
      if (s.chute) warn.push(['CAPS DÉPLOYÉ', '#ffffff']);
      if (s.fuel <= 0) warn.push(['PANNE SÈCHE', '#ff3030']);
      if (s.paused) warn.push(['PAUSE', '#ffffff']);
    }
    const blink = (performance.now() % 700) < 450;
    let wy = y + bh + 26;
    g.textAlign = 'center';
    for (const [t, col] of warn) {
      if (!blink && col === '#ff3030' && t !== 'CRASH') { wy += 34; continue; }
      g.font = `800 ${mobile ? 18 : 24}px system-ui`; const tw = g.measureText(t).width + 24;
      g.fillStyle = 'rgba(0,0,0,0.55)'; rr(g, W / 2 - tw / 2, wy - 15, tw, 30, 6); g.fill();
      g.fillStyle = col; g.fillText(t, W / 2, wy); wy += 34;
    }
    if (this.toast && performance.now() < this.toast.until) {
      g.font = `700 ${mobile ? 14 : 17}px system-ui`; const tw = g.measureText(this.toast.msg).width + 30;
      g.fillStyle = 'rgba(0,0,0,0.65)'; rr(g, W / 2 - tw / 2, H * 0.3 - 18, tw, 36, 8); g.fill();
      g.fillStyle = this.toast.color; g.fillText(this.toast.msg, W / 2, H * 0.3);
    }
    g.textAlign = 'left';
    // navigation (route active)
    if (s.nav) {
      const n = s.nav, ph = { CRZ: 'CROISIÈRE', APP: 'APPROCHE', FIN: 'FINALE', FLARE: 'ARRONDI', ROLL: 'ROULAGE', DONE: 'ARRIVÉ', NAV: 'NAV' }[n.phase] || n.phase;
      const txt = `→ ${n.dest} ${n.rwy} · ${n.distNm < 10 ? n.distNm.toFixed(1) : Math.round(n.distNm)} NM · CAP ${String(Math.round(n.brg)).padStart(3, '0')}° · ETA ${Math.floor(n.eta)}:${String(Math.round((n.eta % 1) * 60)).padStart(2, '0')} · ${ph}${s.tacc > 1 ? ' · ⏩×' + s.tacc : ''}`;
      g.font = `700 ${mobile ? 11 : 13}px system-ui`; const tw = g.measureText(txt).width + 18, ny = y + bh + 6;
      g.fillStyle = 'rgba(40,10,60,0.6)'; rr(g, W / 2 - tw / 2, ny, tw, mobile ? 20 : 24, 7); g.fill();
      g.fillStyle = '#ff7cff'; g.textAlign = 'center'; g.fillText(txt, W / 2, ny + (mobile ? 10 : 12)); g.textAlign = 'left';
    } else if (s.tacc > 1) { g.font = '800 14px system-ui'; g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.fillText('⏩ ×' + s.tacc, W / 2, y + bh + 16); g.textAlign = 'left'; }
    // multijoueur : liste des pilotes + chat
    if (s.mp) {
      g.font = `700 ${mobile ? 10 : 12}px system-ui`;
      const lines = [`🌐 ${s.mp.n} autre${s.mp.n > 1 ? 's' : ''} pilote${s.mp.n > 1 ? 's' : ''} · ${s.mp.room}`, ...s.mp.list.slice(0, 6)];
      const lw = Math.max(...lines.map(l => g.measureText(l).width)) + 16, lh = mobile ? 15 : 17, lx = W - lw - 8, ly = (mobile ? 50 : 56);
      g.fillStyle = 'rgba(8,12,20,0.55)'; rr(g, lx, ly, lw, lines.length * lh + 8, 8); g.fill();
      lines.forEach((l, i) => { g.fillStyle = i ? '#ffffff' : '#5fd0ff'; g.font = `${i ? 600 : 700} ${mobile ? 10 : 12}px system-ui`; g.fillText(l, lx + 8, ly + 4 + lh * (i + 0.5)); });
    }
    if (s.chat && s.chat.length) {
      g.font = `600 ${mobile ? 11 : 13}px system-ui`;
      const lh = mobile ? 16 : 19, cy = H * (mobile ? 0.42 : 0.55);
      s.chat.forEach((c, i) => { const tw = g.measureText(c).width + 14; g.fillStyle = 'rgba(8,12,20,0.6)'; rr(g, W / 2 - tw / 2, cy + i * (lh + 3) - lh / 2, tw, lh, 6); g.fill(); g.fillStyle = '#e8f6ff'; g.textAlign = 'center'; g.fillText(c, W / 2, cy + i * (lh + 3)); g.textAlign = 'left'; });
    }
    // PFD
    if (s.view === 'cockpit' && mobile) {
      const top = y + bh + 6, ph = Math.max(110, Math.min(H - top - 165, W * 0.3 * 0.78)), pw = ph / 0.78;
      this.pfd(8, top, pw, ph, s);
    } else if (s.view === 'cockpit') {
      const pw = Math.min(mobile ? W * 0.36 : 440, W * 0.5), ph = Math.min(pw * 0.78, H * 0.42);
      const px = W / 2 - pw / 2 - (mobile ? 0 : pw * 0.35), py = H - ph - (mobile ? 6 : 12);
      g.fillStyle = 'rgba(14,16,20,0.92)'; rr(g, px - 6, py - 6, pw + 12 + (mobile ? 0 : pw * 0.62), ph + 12, 10); g.fill();
      this.pfd(px, py, pw, ph, s);
      if (!mobile) this.engines(px + pw + 10, py, pw * 0.58, ph, s);
    } else if (s.showPfd) {
      const pw = mobile ? 170 : 240, ph = pw * 0.78;
      const py = mobile ? H - ph - 150 : H - ph - 14;
      this.pfd(mobile ? 8 : 14, Math.max(y + bh + 8, py), pw, ph, s);
    }
  }

  pfd(x, y, w, h, s) {
    const g = this.g, cx = x + w / 2, cy = y + h * 0.47, ar = Math.min(w * 0.3, h * 0.38);
    g.save(); rr(g, x, y, w, h, 6); g.clip();
    g.fillStyle = '#0b0d10'; g.fillRect(x, y, w, h);
    // horizon artificiel
    g.save(); g.beginPath(); g.rect(cx - ar * 1.15, cy - ar, ar * 2.3, ar * 2); g.clip();
    const ppd = ar / 22;
    g.translate(cx, cy); g.rotate(-s.bank * D2R); g.translate(0, s.pitch * ppd);
    g.fillStyle = '#2f7fd8'; g.fillRect(-ar * 4, -ar * 8, ar * 8, ar * 8);
    g.fillStyle = '#8a5a2b'; g.fillRect(-ar * 4, 0, ar * 8, ar * 8);
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-ar * 4, 0); g.lineTo(ar * 4, 0); g.stroke();
    g.fillStyle = '#fff'; g.font = `600 ${Math.max(8, ar * 0.11)}px system-ui`; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let p = -30; p <= 30; p += 2.5) {
      if (p === 0) continue; const yy = -p * ppd, len = p % 10 === 0 ? ar * 0.5 : p % 5 === 0 ? ar * 0.3 : ar * 0.12;
      g.beginPath(); g.moveTo(-len / 2, yy); g.lineTo(len / 2, yy); g.stroke();
      if (p % 10 === 0) g.fillText(Math.abs(p), -len / 2 - 3, yy);
    }
    g.restore();
    // échelle d'inclinaison
    g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = (-90 + b) * D2R, r1 = ar * 0.92, r2 = ar * (b % 30 === 0 ? 1.04 : 0.98);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); g.stroke();
    }
    g.save(); g.translate(cx, cy); g.rotate(-s.bank * D2R); g.fillStyle = '#ffd400';
    g.beginPath(); g.moveTo(0, -ar * 0.9); g.lineTo(-6, -ar * 0.8); g.lineTo(6, -ar * 0.8); g.fill(); g.restore();
    // maquette avion
    g.strokeStyle = '#ffd400'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx - ar * 0.55, cy); g.lineTo(cx - ar * 0.18, cy); g.lineTo(cx - ar * 0.1, cy + 6); g.moveTo(cx + ar * 0.55, cy); g.lineTo(cx + ar * 0.18, cy); g.lineTo(cx + ar * 0.1, cy + 6); g.stroke();
    g.fillStyle = '#ffd400'; g.fillRect(cx - 2, cy - 2, 4, 4);
    // vecteur vitesse (FPV)
    const fx = cx + s.drift * ppd, fy = cy + (s.pitch - s.fpa) * ppd;
    g.strokeStyle = '#3cff6a'; g.lineWidth = 1.5; g.beginPath(); g.arc(fx, fy, 5, 0, 7); g.moveTo(fx - 12, fy); g.lineTo(fx - 5, fy); g.moveTo(fx + 5, fy); g.lineTo(fx + 12, fy); g.moveTo(fx, fy - 5); g.lineTo(fx, fy - 10); g.stroke();
    // ILS
    if (s.ils) {
      g.fillStyle = '#ff40ff'; const dl = Math.max(-1, Math.min(1, s.ils.loc / 2.5)), dg = Math.max(-1, Math.min(1, s.ils.gs / 0.7));
      g.beginPath(); g.arc(cx + dl * ar * 0.8, cy + ar * 1.02, 4, 0, 7); g.fill();
      g.beginPath(); g.arc(cx + ar * 1.1, cy + dg * ar * 0.8, 4, 0, 7); g.fill();
      g.font = `600 ${Math.max(7, w * 0.032)}px system-ui`; g.textAlign = 'right'; g.fillText(s.ils.rwy + ' ' + Math.max(0, s.ils.dist / 1852).toFixed(1) + 'NM', x + w - w * 0.16 - 18, y + 9);
    }
    // bande vitesse
    const tw = w * 0.16, tx = x + 2, th = h * 0.8, ty = y + h * 0.07, kpp = th / 80;
    g.fillStyle = 'rgba(60,64,72,0.9)'; g.fillRect(tx, ty, tw, th);
    g.save(); g.beginPath(); g.rect(tx, ty, tw, th); g.clip();
    g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1; g.font = `600 ${Math.max(8, w * 0.035)}px ui-monospace`; g.textAlign = 'right';
    const midY = ty + th / 2;
    for (let v = Math.floor((s.ias - 45) / 10) * 10; v < s.ias + 45; v += 10) {
      if (v < 0) continue; const yy = midY - (v - s.ias) * kpp;
      g.beginPath(); g.moveTo(tx + tw - 6, yy); g.lineTo(tx + tw, yy); g.stroke(); if (v % 20 === 0) g.fillText(v, tx + tw - 8, yy);
    }
    g.fillStyle = '#ff3030'; g.fillRect(tx + tw - 3, midY - (s.vne - s.ias) * kpp - 400, 3, 400);
    g.fillStyle = '#ffb020'; g.fillRect(tx + tw - 3, midY - (s.vs1 - s.ias) * kpp, 3, 400);
    g.restore();
    box(g, tx, midY, tw, Math.round(s.ias), w);
    // bande altitude
    const ax = x + w - tw - 14, fpp = th / 900;
    g.fillStyle = 'rgba(60,64,72,0.9)'; g.fillRect(ax, ty, tw, th);
    g.save(); g.beginPath(); g.rect(ax, ty, tw, th); g.clip(); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'left';
    for (let a = Math.floor((s.alt - 500) / 100) * 100; a < s.alt + 500; a += 100) {
      const yy = midY - (a - s.alt) * fpp; g.beginPath(); g.moveTo(ax, yy); g.lineTo(ax + 6, yy); g.stroke(); if (a % 200 === 0) g.fillText(a, ax + 8, yy);
    }
    if (s.radAlt < 2500) { g.fillStyle = '#8a5a2b'; const gy = midY + s.radAlt * fpp; g.fillRect(ax, gy, tw, th); }
    g.restore();
    box(g, ax, midY, tw, Math.round(s.alt), w);
    if (s.radAlt < 2500) { g.fillStyle = '#3cff6a'; g.font = `700 ${Math.max(9, w * 0.04)}px ui-monospace`; g.textAlign = 'center'; g.fillText(Math.round(s.radAlt), cx, cy + ar * 0.75); }
    // V/S
    const vx = x + w - 13, vy = midY;
    g.fillStyle = '#333'; g.fillRect(vx, ty + th * 0.15, 10, th * 0.7);
    const vv = Math.max(-1, Math.min(1, s.vs / 4000)) * th * 0.35;
    g.strokeStyle = '#3cff6a'; g.lineWidth = 2; g.beginPath(); g.moveTo(vx, vy); g.lineTo(vx + 10, vy - vv); g.stroke();
    // cap
    const hy = y + h - h * 0.1, hw = w * 0.5;
    g.save(); g.beginPath(); g.rect(cx - hw / 2, hy - 2, hw, h * 0.1); g.clip();
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.font = `600 ${Math.max(8, w * 0.032)}px ui-monospace`;
    for (let d = Math.floor((s.hdg - 40) / 5) * 5; d < s.hdg + 40; d += 5) {
      const xx = cx + (d - s.hdg) * hw / 60; g.beginPath(); g.moveTo(xx, hy); g.lineTo(xx, hy + (d % 10 === 0 ? 6 : 3)); g.stroke();
      if (d % 30 === 0) { const dd = ((d % 360) + 360) % 360; g.fillText(dd === 0 ? 'N' : dd === 90 ? 'E' : dd === 180 ? 'S' : dd === 270 ? 'W' : dd / 10, xx, hy + 13); }
    }
    g.restore();
    g.fillStyle = '#ffd400'; g.beginPath(); g.moveTo(cx, hy + 2); g.lineTo(cx - 5, hy - 5); g.lineTo(cx + 5, hy - 5); g.fill();
    if (s.nav) { const db = ((s.nav.brg - s.hdg + 540) % 360) - 180, bx = cx + Math.max(-1, Math.min(1, db / 30)) * hw / 2; g.fillStyle = '#ff5cff'; g.fillRect(bx - 4, hy + 1, 8, 5); }
    // modes
    g.font = `700 ${Math.max(7, w * 0.032)}px system-ui`; g.textAlign = 'left'; g.fillStyle = s.ap ? '#5fd0ff' : '#777';
    g.fillText(s.ap ? 'AP' : (s.law || 'MANUEL'), x + w * 0.16 + 6, y + 9);
    g.restore();
  }

  engines(x, y, w, h, s) {
    const g = this.g; g.save();
    g.fillStyle = '#0b0d10'; rr(g, x, y, w, h, 6); g.fill();
    const n = s.engN.length, r = Math.min(w / (n > 2 ? 4.6 : 2.6), h * 0.2);
    g.font = '600 10px system-ui'; g.textAlign = 'center';
    s.engN.forEach((v, i) => {
      const cx = x + w * (i + 0.5) / n, cy = y + r + 14;
      g.strokeStyle = '#444'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
      g.strokeStyle = v > 0.97 ? '#ffb020' : '#3cff6a'; g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * Math.min(1, v))); g.stroke();
      g.fillStyle = '#fff'; g.fillText(s.engDisp[i], cx, cy + 4);
    });
    g.fillStyle = '#8fa3bf'; g.fillText(s.engLbl, x + w / 2, y + 2 * r + 26);
    const rows = [['FF', (s.ff * 3600).toFixed(0) + ' kg/h'], ['FUEL', Math.round(s.fuel) + ' kg'], ['FLAPS', s.flaps], ['TRIM', (s.trim * 100).toFixed(0)], ['AoA', s.alpha.toFixed(1) + '°'], ['VENT', s.wind]];
    g.textAlign = 'left'; g.font = '600 11px ui-monospace';
    rows.forEach(([k, v], i) => { const yy = y + 2 * r + 44 + i * 15; if (yy > y + h - 26) return; g.fillStyle = '#8fa3bf'; g.fillText(k, x + 8, yy); g.fillStyle = '#fff'; g.textAlign = 'right'; g.fillText(v, x + w - 8, yy); g.textAlign = 'left'; });
    // feux de train
    const gy = y + h - 14;
    for (let i = 0; i < 3; i++) { g.fillStyle = s.gear === 'DN' || s.gear === 'FIXE' ? '#3cff6a' : s.gear === 'UP' ? '#333' : '#ff3030'; g.beginPath(); g.arc(x + w / 2 + (i - 1) * 18, gy, 5, 0, 7); g.fill(); }
    g.restore();
  }
}

function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function box(g, x, y, w, v, W) {
  g.fillStyle = '#000'; g.strokeStyle = '#ffd400'; g.lineWidth = 1.5;
  const bh = Math.max(14, W * 0.07); g.fillRect(x, y - bh / 2, w, bh); g.strokeRect(x, y - bh / 2, w, bh);
  g.fillStyle = '#3cff6a'; g.font = `700 ${Math.max(9, W * 0.04)}px ui-monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(v, x + w / 2, y);
}
