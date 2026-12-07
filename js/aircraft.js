// AVIONISIM — base de données avions (specs réelles constructeurs / POH, arrondies)
// Unités SI (m, m², kg, W, N). Vitesses en kt, altitudes en ft.
const F = (lbl, cl, clmax, cd, cm = 0) => ({ lbl, cl, clmax, cd, cm });
const AIRBUS_FLAPS = [F('0', 0, 0, 0), F('1+F', 0.3, 0.4, 0.01), F('2', 0.55, 0.65, 0.022, -0.02), F('3', 0.75, 0.95, 0.04, -0.04), F('FULL', 0.95, 1.25, 0.07, -0.06)];
const AIRLINER_AERO = { Cma: -1.3, Cmq: -22, Cmde: 0.4, Clda: 0.04, Cndr: 0.03, Clp: -0.5, Cnr: -0.16 };

export const AIRCRAFT = [
  {
    id: 'c172', range: 640, tas: 124, minRwy: 450, name: 'Cessna 172S Skyhawk', maker: 'Cessna', cat: 'Piston', engineTxt: 'Lycoming IO-360 · 180 ch',
    engine: { type: 'piston', n: 1, power: 134e3, blades: 2 },
    mass: 1040, mtow: 1157, fuel: 110, fuelMax: 145, S: 16.2, b: 11.0, L: 8.28, sweep: 0,
    CL0: 0.31, CLmax: 1.55, CD0: 0.029, e: 0.74,
    flaps: [F('0', 0, 0, 0), F('10', 0.22, 0.22, 0.008, -0.02), F('20', 0.42, 0.38, 0.022, -0.04), F('30', 0.58, 0.5, 0.042, -0.06)],
    gear: { type: 'tri', retract: false, h: 1.15, track: 2.55, nz: -1.45, mz: 0.25, cd: 0 },
    vne: 163, vs: 48, vr: 55, vref: 65, cruise: [4500, 110], ceil: 14000, nmax: 3.8, mcrit: 0.6,
    aero: { Cmde: 0.55 },
    m: { r: 0.6, nose: 1.7, tail: 3.6, up: 0.35, wing: 'high', cr: 1.63, ct: 1.13, dih: 1.7, hs: 3.45, hc: 1.05, vh: 1.45, vc: 1.3, vsw: 38, strut: true, eng: [{ k: 'nose' }], body: '#f4f4f2', stripe: '#1f3f8a', acc: '#c0392b', eye: [-0.3, 0.42, -1.0] }
  },
  {
    id: 'da40', range: 790, tas: 150, minRwy: 450, name: 'Diamond DA40 NG', maker: 'Diamond', cat: 'Piston', engineTxt: 'Austro AE300 · 168 ch',
    engine: { type: 'piston', n: 1, power: 125e3, blades: 3, turbo: true },
    mass: 1180, mtow: 1310, fuel: 90, fuelMax: 112, S: 13.54, b: 11.63, L: 8.06, sweep: 1,
    CL0: 0.28, CLmax: 1.5, CD0: 0.024, e: 0.8,
    flaps: [F('UP', 0, 0, 0), F('T/O', 0.25, 0.25, 0.01, -0.02), F('LDG', 0.5, 0.45, 0.035, -0.05)],
    gear: { type: 'tri', retract: false, h: 1.0, track: 2.97, nz: -1.6, mz: 0.3, cd: 0 },
    vne: 178, vs: 52, vr: 59, vref: 73, cruise: [6000, 130], ceil: 16400, nmax: 3.8, mcrit: 0.6,
    m: { r: 0.58, nose: 1.6, tail: 3.8, up: 0.3, wing: 'low', cr: 1.5, ct: 0.85, dih: 5, hs: 3.0, hc: 0.8, vh: 1.4, vc: 1.2, vsw: 30, tt: true, eng: [{ k: 'nose' }], body: '#f5f5f5', stripe: '#2a7fd4', acc: '#2a7fd4', eye: [-0.3, 0.45, -0.6] }
  },
  {
    id: 'sr22', range: 1020, tas: 213, minRwy: 550, name: 'Cirrus SR22T G7', maker: 'Cirrus', cat: 'Piston', engineTxt: 'Continental TSIO-550 · 315 ch', caps: true,
    engine: { type: 'piston', n: 1, power: 235e3, blades: 3, turbo: true },
    mass: 1500, mtow: 1633, fuel: 200, fuelMax: 250, S: 13.5, b: 11.68, L: 7.92, sweep: 1,
    CL0: 0.3, CLmax: 1.55, CD0: 0.022, e: 0.78,
    flaps: [F('UP', 0, 0, 0), F('50%', 0.25, 0.25, 0.01, -0.02), F('100%', 0.5, 0.45, 0.035, -0.05)],
    gear: { type: 'tri', retract: false, h: 1.05, track: 3.3, nz: -1.7, mz: 0.3, cd: 0 },
    vne: 205, vs: 62, vr: 72, vref: 80, cruise: [10000, 155], ceil: 25000, nmax: 3.8, mcrit: 0.6,
    m: { r: 0.62, nose: 1.8, tail: 3.6, up: 0.3, wing: 'low', cr: 1.6, ct: 0.8, dih: 4.5, hs: 3.9, hc: 0.9, vh: 1.5, vc: 1.3, vsw: 40, eng: [{ k: 'nose' }], body: '#ffffff', stripe: '#8a8f99', acc: '#d4202c', eye: [-0.3, 0.45, -0.7] }
  },
  {
    id: 'extra', range: 320, tas: 180, minRwy: 350, name: 'Extra 330LX', maker: 'Extra Aircraft', cat: 'Voltige', engineTxt: 'Lycoming AEIO-580 · 315 ch',
    engine: { type: 'piston', n: 1, power: 235e3, blades: 3 },
    mass: 820, mtow: 950, fuel: 60, fuelMax: 120, S: 10.7, b: 7.5, L: 6.95, sweep: 0,
    CL0: 0.0, CLmax: 1.35, CD0: 0.03, e: 0.75, sym: true,
    flaps: [F('—', 0, 0, 0)],
    gear: { type: 'tail', retract: false, h: 1.15, track: 2.0, mz: -0.35, tz: 4.6, th: -0.1, cd: 0 },
    vne: 219, vs: 57, vr: 60, vref: 75, cruise: [3000, 160], ceil: 16000, nmax: 10, mcrit: 0.6,
    aero: { Clda: 0.16, Cmde: 0.8, Cma: -0.7, Cmq: -10, Cndr: 0.05, Clb: -0.03 },
    m: { r: 0.55, nose: 1.4, tail: 3.4, up: 0.15, wing: 'mid', cr: 1.9, ct: 0.95, dih: 0, hs: 3.2, hc: 0.9, vh: 1.3, vc: 1.2, vsw: 30, eng: [{ k: 'nose' }], body: '#ffffff', stripe: '#e01e37', acc: '#1a1a1a', eye: [0, 0.45, 0.2] }
  },
  {
    id: 'pc12', range: 1800, tas: 290, minRwy: 750, name: 'Pilatus PC-12 NGX', maker: 'Pilatus', cat: 'Turboprop', engineTxt: 'P&WC PT6E-67XP · 1 200 shp',
    engine: { type: 'turboprop', n: 1, power: 895e3, blades: 5, rev: true },
    mass: 4200, mtow: 4740, fuel: 900, fuelMax: 1230, S: 25.81, b: 16.28, L: 14.4, sweep: 1,
    CL0: 0.3, CLmax: 1.55, CD0: 0.024, e: 0.8,
    flaps: [F('0', 0, 0, 0), F('15', 0.3, 0.3, 0.012, -0.02), F('30', 0.55, 0.5, 0.03, -0.04), F('40', 0.7, 0.6, 0.05, -0.06)],
    gear: { type: 'tri', retract: true, h: 1.6, track: 4.5, nz: -4.0, mz: 0.5, cd: 0.015 },
    vne: 236, mmo: 0.48, vs: 67, vr: 80, vref: 85, cruise: [25000, 190], ceil: 30000, nmax: 3.3, mcrit: 0.6,
    m: { r: 0.85, nose: 2.6, tail: 5.5, up: 0.5, wing: 'low', cr: 2.1, ct: 1.1, dih: 5, hs: 5.2, hc: 1.3, vh: 2.2, vc: 2.0, vsw: 35, tt: true, eng: [{ k: 'nose' }], body: '#ffffff', stripe: '#b8122e', acc: '#333333', eye: [-0.4, 0.55, -3.2] }
  },
  {
    id: 'b350', range: 1800, tas: 312, minRwy: 950, name: 'Beechcraft King Air 350i', maker: 'Beechcraft', cat: 'Turboprop', engineTxt: '2× PT6A-60A · 1 050 shp',
    engine: { type: 'turboprop', n: 2, power: 783e3, blades: 4, rev: true },
    mass: 6000, mtow: 6804, fuel: 1400, fuelMax: 1630, S: 28.8, b: 17.65, L: 14.22, sweep: 1,
    CL0: 0.3, CLmax: 1.5, CD0: 0.024, e: 0.8,
    flaps: [F('UP', 0, 0, 0), F('APPR', 0.3, 0.3, 0.015, -0.02), F('DN', 0.6, 0.55, 0.045, -0.05)],
    gear: { type: 'tri', retract: true, h: 1.7, track: 5.2, nz: -4.6, mz: 0.6, cd: 0.018 },
    vne: 263, mmo: 0.58, vs: 81, vr: 95, vref: 105, cruise: [25000, 210], ceil: 35000, nmax: 3.1, mcrit: 0.62,
    m: { r: 0.8, nose: 2.6, tail: 5.0, up: 0.45, wing: 'low', cr: 2.4, ct: 1.0, dih: 6, hs: 5.6, hc: 1.4, vh: 2.2, vc: 2.2, vsw: 40, tt: true, eng: [{ k: 'wprop', x: 2.6 }], body: '#ffffff', stripe: '#0d3b66', acc: '#c9a227', eye: [-0.4, 0.5, -3.8] }
  },
  {
    id: 'sf50', range: 1275, tas: 311, minRwy: 950, name: 'Cirrus SF50 Vision Jet G2+', maker: 'Cirrus', cat: 'Jet léger', engineTxt: 'Williams FJ33-5A · 1 846 lbf', caps: true,
    engine: { type: 'jet', n: 1, thrust: 8210 },
    mass: 2500, mtow: 2722, fuel: 600, fuelMax: 900, S: 18.2, b: 11.79, L: 9.42, sweep: 5,
    CL0: 0.28, CLmax: 1.45, CD0: 0.024, e: 0.8,
    flaps: [F('UP', 0, 0, 0), F('50%', 0.3, 0.3, 0.015, -0.02), F('100%', 0.55, 0.5, 0.04, -0.05)],
    gear: { type: 'tri', retract: true, h: 1.2, track: 3.1, nz: -2.5, mz: 0.35, cd: 0.016 },
    vne: 250, mmo: 0.53, vs: 67, vr: 85, vref: 88, cruise: [28000, 195], ceil: 31000, nmax: 3.4, mcrit: 0.62,
    m: { r: 0.75, nose: 2.2, tail: 3.8, up: 0.25, wing: 'low', cr: 1.95, ct: 1.0, dih: 5, hs: 2.0, hc: 1.0, vh: 1.6, vc: 1.2, vsw: 30, vee: true, eng: [{ k: 'top' }], body: '#ffffff', stripe: '#c41e3a', acc: '#222222', eye: [-0.35, 0.45, -2.0] }
  },
  {
    id: 'cj4', range: 2165, tas: 451, minRwy: 1100, name: 'Cessna Citation CJ4', maker: 'Cessna', cat: 'Jet d\'affaires', engineTxt: '2× Williams FJ44-4A · 3 621 lbf',
    engine: { type: 'jet', n: 2, thrust: 16100 },
    mass: 7000, mtow: 7761, fuel: 1800, fuelMax: 2640, S: 30.66, b: 15.49, L: 16.26, sweep: 12.5,
    CL0: 0.25, CLmax: 1.4, CD0: 0.021, e: 0.8,
    flaps: [F('0', 0, 0, 0), F('15', 0.3, 0.3, 0.015, -0.02), F('35', 0.6, 0.55, 0.05, -0.05)],
    gear: { type: 'tri', retract: true, h: 1.5, track: 3.6, nz: -5.5, mz: 0.6, cd: 0.018 },
    vne: 305, mmo: 0.77, vs: 85, vr: 110, vref: 115, cruise: [37000, 240], ceil: 45000, nmax: 3.0, mcrit: 0.74,
    aero: { Cma: -1.1, Cmq: -18, Clda: 0.05 },
    m: { r: 0.85, nose: 3.0, tail: 5.5, up: 0.5, wing: 'low', cr: 2.8, ct: 1.1, dih: 4, hs: 6.6, hc: 1.3, vh: 2.6, vc: 2.4, vsw: 40, tt: true, eng: [{ k: 'rear', x: 1.6, z: 5.0 }], body: '#ffffff', stripe: '#3a3f47', acc: '#b59a5b', eye: [-0.4, 0.5, -5.0] }
  },
  {
    id: 'a220', range: 3450, tas: 470, minRwy: 1600, name: 'Airbus A220-300', maker: 'Airbus', cat: 'Airliner', engineTxt: '2× P&W PW1500G · 23 300 lbf', fbw: true, airbus: true, airliner: true,
    engine: { type: 'jet', n: 2, thrust: 103.6e3, rev: true },
    mass: 55000, mtow: 70900, fuel: 12000, fuelMax: 17000, S: 112.3, b: 35.1, L: 38.7, sweep: 25,
    CL0: 0.2, CLmax: 1.35, CD0: 0.019, e: 0.8, flaps: AIRBUS_FLAPS,
    gear: { type: 'tri', retract: true, h: 3.3, track: 6.7, nz: -13.5, mz: 1.0, cd: 0.02 },
    vne: 330, mmo: 0.82, vs: 105, vr: 135, vref: 130, cruise: [35000, 255], ceil: 41000, nmax: 2.5, mcrit: 0.78,
    aero: AIRLINER_AERO,
    m: { r: 1.85, nose: 4.5, tail: 9, up: 0.9, wing: 'low', cr: 7.0, ct: 1.6, dih: 5, hs: 11.5, hc: 3.3, vh: 6.0, vc: 4.8, vsw: 38, eng: [{ k: 'wing', x: 5.6, r: 1.0, len: 4.2 }], winglet: 'blend', windows: true, body: '#ffffff', stripe: '#1e6fd9', acc: '#0b2e6b', eye: [-0.55, 0.75, -16.5] }
  },
  {
    id: 'a320', range: 3500, tas: 450, minRwy: 1750, name: 'Airbus A320neo', maker: 'Airbus', cat: 'Airliner', engineTxt: '2× CFM LEAP-1A26 · 27 120 lbf', fbw: true, airbus: true, airliner: true,
    engine: { type: 'jet', n: 2, thrust: 120.6e3, rev: true },
    mass: 65000, mtow: 79000, fuel: 14000, fuelMax: 18700, S: 122.6, b: 35.8, L: 37.57, sweep: 25,
    CL0: 0.2, CLmax: 1.35, CD0: 0.019, e: 0.8, flaps: AIRBUS_FLAPS,
    gear: { type: 'tri', retract: true, h: 3.6, track: 7.6, nz: -11.5, mz: 1.0, cd: 0.02 },
    vne: 350, mmo: 0.82, vs: 110, vr: 145, vref: 135, cruise: [36000, 260], ceil: 39800, nmax: 2.5, mcrit: 0.78,
    aero: AIRLINER_AERO,
    m: { r: 2.0, nose: 4.5, tail: 9, up: 1.0, wing: 'low', cr: 6.1, ct: 1.5, dih: 5.1, hs: 12.45, hc: 3.4, vh: 5.9, vc: 4.5, vsw: 38, eng: [{ k: 'wing', x: 5.75, r: 1.1, len: 4.4 }], winglet: 'shark', windows: true, body: '#ffffff', stripe: '#d71920', acc: '#1a2b5c', eye: [-0.55, 0.8, -15.0] }
  },
  {
    id: 'b738', range: 2935, tas: 453, minRwy: 1850, name: 'Boeing 737-800', maker: 'Boeing', cat: 'Airliner', engineTxt: '2× CFM56-7B26 · 26 300 lbf', airliner: true,
    engine: { type: 'jet', n: 2, thrust: 117e3, rev: true },
    mass: 65000, mtow: 79010, fuel: 14000, fuelMax: 20800, S: 124.6, b: 35.79, L: 39.5, sweep: 25,
    CL0: 0.2, CLmax: 1.35, CD0: 0.0195, e: 0.8,
    flaps: [F('UP', 0, 0, 0), F('1', 0.2, 0.3, 0.006), F('5', 0.4, 0.5, 0.015), F('15', 0.6, 0.75, 0.03, -0.02), F('30', 0.85, 1.05, 0.055, -0.04), F('40', 1.0, 1.25, 0.08, -0.06)],
    gear: { type: 'tri', retract: true, h: 3.0, track: 5.7, nz: -14.5, mz: 1.0, cd: 0.02 },
    vne: 340, mmo: 0.82, vs: 110, vr: 145, vref: 140, cruise: [35000, 265], ceil: 41000, nmax: 2.5, mcrit: 0.78,
    aero: AIRLINER_AERO,
    m: { r: 1.88, nose: 4.8, tail: 9.5, up: 0.9, wing: 'low', cr: 7.3, ct: 1.25, dih: 6, hs: 14.35, hc: 3.4, vh: 7.0, vc: 5.0, vsw: 40, eng: [{ k: 'wing', x: 4.9, r: 1.0, len: 4.0 }], winglet: 'blend', windows: true, body: '#ffffff', stripe: '#0c2340', acc: '#f2a900', eye: [-0.55, 0.75, -17.0] }
  },
  {
    id: 'a359', range: 8100, tas: 488, minRwy: 2100, name: 'Airbus A350-900', maker: 'Airbus', cat: 'Long-courrier', engineTxt: '2× RR Trent XWB-84 · 84 200 lbf', fbw: true, airbus: true, airliner: true,
    engine: { type: 'jet', n: 2, thrust: 374e3, rev: true },
    mass: 220000, mtow: 283000, fuel: 70000, fuelMax: 110000, S: 442, b: 64.75, L: 66.8, sweep: 31,
    CL0: 0.22, CLmax: 1.4, CD0: 0.017, e: 0.82, flaps: AIRBUS_FLAPS,
    gear: { type: 'tri', retract: true, h: 5.2, track: 10.6, nz: -26, mz: 1.4, cd: 0.02 },
    vne: 340, mmo: 0.89, vs: 115, vr: 150, vref: 140, cruise: [39000, 265], ceil: 43100, nmax: 2.5, mcrit: 0.85,
    aero: { ...AIRLINER_AERO, Cma: -1.4, Cmq: -25, Clda: 0.035 },
    m: { r: 3.0, nose: 7, tail: 16, up: 1.5, wing: 'low', cr: 12.5, ct: 2.5, dih: 5.5, hs: 19, hc: 5.8, vh: 9.5, vc: 8.5, vsw: 40, eng: [{ k: 'wing', x: 9.6, r: 1.6, len: 6.5 }], winglet: 'shark', windows: true, mask: true, body: '#ffffff', stripe: '#6b2d8f', acc: '#141414', eye: [-0.6, 1.2, -29.5] }
  },
  {
    id: 'a388', range: 8000, tas: 488, minRwy: 2700, name: 'Airbus A380-800', maker: 'Airbus', cat: 'Long-courrier', engineTxt: '4× RR Trent 970 · 70 000 lbf', fbw: true, airbus: true, airliner: true,
    engine: { type: 'jet', n: 4, thrust: 311e3, rev: true },
    mass: 450000, mtow: 575000, fuel: 150000, fuelMax: 254000, S: 845, b: 79.75, L: 72.72, sweep: 33.5,
    CL0: 0.22, CLmax: 1.4, CD0: 0.018, e: 0.8, flaps: AIRBUS_FLAPS,
    gear: { type: 'tri', retract: true, h: 6.5, track: 12.5, nz: -27, mz: 2.0, cd: 0.02 },
    vne: 340, mmo: 0.89, vs: 110, vr: 150, vref: 138, cruise: [37000, 272], ceil: 43000, nmax: 2.5, mcrit: 0.85,
    aero: { ...AIRLINER_AERO, Cma: -1.4, Cmq: -26, Clda: 0.033 },
    m: { r: 3.6, rh: 1.3, nose: 8, tail: 17, up: 1.8, wing: 'low', cr: 17.5, ct: 4.0, dih: 5.5, hs: 30.4, hc: 8, vh: 14, vc: 11, vsw: 40, eng: [{ k: 'wing', x: 15.0, r: 1.5, len: 6.5 }, { k: 'wing', x: 25.5, r: 1.5, len: 6.0 }], winglet: 'fence', windows: true, body: '#ffffff', stripe: '#1e3c72', acc: '#c8102e', eye: [-0.6, 0.6, -32] }
  }
];
