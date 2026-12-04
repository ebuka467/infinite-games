#!/usr/bin/env node
/**
 * tools/import-omnimod.mjs — imports CC0 vehicle artwork from the OmniMod 3D Library
 * (https://github.com/Mcamento8/omnimod-3d-library: Kenney car kit, toy car kit, racing kit and
 * watercraft kit, all CC0 1.0) into Lifeverse's vehicle GLBs.
 *
 *   node tools/import-omnimod.mjs <path-to-omnimod-3d-library> [--only id,id,…]
 *
 * Per model: parse OBJ + MTL (+ the pack's palette PNG) → bake the palette into vertex colours →
 * classify faces (paint / glass / head lights / tail lights / beacons / body) → re-orient into
 * Lifeverse model space (Y up, forward −Z, origin on the ground at the rear axle; boats: at the
 * stern) → scale to metres → write public/assets/vehicles/<id>.glb with the wheels as named pivot
 * nodes (`wheel-*-steer-pivot` → `wheel-*-spin`) → record the measured dimensions in
 * public/assets/vehicles/manifest.json and src/vehicles/ModelDims.ts (consumed by Fleet.ts).
 *
 * The GLBs carry no textures: Kenney's colormaps are gradient swatches, which vertex colours
 * reproduce exactly, and the engine renders everything flat-shaded + vertex-coloured anyway.
 * Paint faces store their shading as a grey factor so the per-instance paint colour keeps the
 * original light-to-dark gradient.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const OUT_DIR = path.join(ROOT, 'public', 'assets', 'vehicles');
const DIMS_TS = path.join(ROOT, 'src', 'vehicles', 'ModelDims.ts');

/* ───────────────────────────── the import table ─────────────────────────────
 * family: car (Kenney car kit, forward +Z), toy (toy car kit, forward −Z), race (racing kit,
 * forward −Z, flat materials), boat / ship (watercraft kit, bow +Z).
 * scale: OBJ units → metres. seat: optional driver seat override in metres (model space).
 */
const CAR = { family: 'car', forward: '+z', scale: [1.35, 1.35, 1.6] };   // Kenney cars are toy-proportioned: stretched a little lengthwise, wheels stay round
const TOY = { family: 'toy', forward: '-z', scale: [3.6, 3.6, 4.2] };
const RACE = { family: 'race', forward: '-z', scale: 3.0 };
const BOAT = { family: 'boat', forward: '+z', scale: 1.7 };
const SHIP = { family: 'ship', forward: '+z', scale: 2.6 };

export const MODELS = [
  // ── cars & light trucks (Kenney car kit) — ids that other systems reference keep their names ──
  { id: 'meridian-sedan', src: 'kenney/car-kit/sedan', ...CAR },
  { id: 'sport-sedan', src: 'kenney/car-kit/sedan-sports', ...CAR },
  { id: 'hot-hatch', src: 'kenney/car-kit/hatchback-sports', ...CAR },
  { id: 'trail-suv', src: 'kenney/car-kit/suv', ...CAR },
  { id: 'luxury-suv', src: 'kenney/car-kit/suv-luxury', ...CAR },
  { id: 'delivery-van', src: 'kenney/car-kit/van', ...CAR },
  { id: 'harbor-pickup', src: 'kenney/car-kit/truck', ...CAR },
  { id: 'flatbed-truck', src: 'kenney/car-kit/truck-flat', ...CAR },
  { id: 'box-truck', src: 'kenney/car-kit/delivery', ...CAR },
  { id: 'flatbed-lorry', src: 'kenney/car-kit/delivery-flat', ...CAR },
  { id: 'track-racer', src: 'kenney/car-kit/race', ...CAR },
  { id: 'nightfall-gt', src: 'kenney/car-kit/race-future', ...CAR },
  { id: 'fun-kart', src: 'kenney/car-kit/kart-oobi', ...CAR, scale: [1.3, 1.3, 1.4], drop: ['character'] },
  { id: 'sunny-cab', src: 'kenney/car-kit/taxi', ...CAR },
  { id: 'patrol-cruiser', src: 'kenney/car-kit/police', ...CAR, emergency: true },
  { id: 'medic-van', src: 'kenney/car-kit/ambulance', ...CAR, emergency: true },
  { id: 'fire-engine', src: 'kenney/car-kit/firetruck', ...CAR, emergency: true },
  { id: 'refuse-truck', src: 'kenney/car-kit/garbage-truck', ...CAR },
  { id: 'field-tractor', src: 'kenney/car-kit/tractor', ...CAR, scale: [1.55, 1.55, 1.65] },
  { id: 'loader-tractor', src: 'kenney/car-kit/tractor-shovel', ...CAR, scale: [1.55, 1.55, 1.65] },
  // ── toy car kit: the fun ones the car kit has no equivalent of ──
  { id: 'monster-truck', src: 'kenney/toy-car-kit/vehicle-monster-truck', ...TOY },
  { id: 'speedster', src: 'kenney/toy-car-kit/vehicle-speedster', ...TOY },
  { id: 'vintage-racer', src: 'kenney/toy-car-kit/vehicle-vintage-racer', ...TOY },
  { id: 'drag-racer', src: 'kenney/toy-car-kit/vehicle-drag-racer', ...TOY, scale: [3.4, 3.4, 3.6] },
  // ── racing kit (open-wheel single-seater) ──
  { id: 'formula-racer', src: 'kenney/racing-kit/raceCarRed', ...RACE, paintMaterial: 'red' },
  // ── boats (watercraft kit) ──
  { id: 'canal-skiff', src: 'kenney/watercraft-kit/boat-speed-d', ...BOAT, scale: 1.5 },
  { id: 'jojo-speedboat', src: 'kenney/watercraft-kit/boat-speed-h', ...BOAT, scale: 1.9 },
  { id: 'coast-patrol', src: 'kenney/watercraft-kit/boat-speed-a', ...BOAT, scale: 2.0 },
  { id: 'bay-runabout', src: 'kenney/watercraft-kit/boat-speed-b', ...BOAT },
  { id: 'reef-cruiser', src: 'kenney/watercraft-kit/boat-speed-c', ...BOAT },
  { id: 'sunset-speedster', src: 'kenney/watercraft-kit/boat-speed-e', ...BOAT },
  { id: 'lagoon-sprint', src: 'kenney/watercraft-kit/boat-speed-f', ...BOAT },
  { id: 'harbour-dart', src: 'kenney/watercraft-kit/boat-speed-g', ...BOAT },
  { id: 'blue-marlin', src: 'kenney/watercraft-kit/boat-speed-i', ...BOAT },
  { id: 'offshore-racer', src: 'kenney/watercraft-kit/boat-speed-j', ...BOAT, scale: 1.9 },
  { id: 'fishing-boat', src: 'kenney/watercraft-kit/boat-fishing-small', ...BOAT, scale: 1.8 },
  { id: 'day-sailer', src: 'kenney/watercraft-kit/boat-sail-a', ...BOAT, scale: 1.8 },
  { id: 'coastal-cutter', src: 'kenney/watercraft-kit/boat-sail-b', ...BOAT, scale: 1.9 },
  { id: 'swamp-fan-boat', src: 'kenney/watercraft-kit/boat-fan', ...BOAT, scale: 1.6 },
  { id: 'row-boat', src: 'kenney/watercraft-kit/boat-row-small', ...BOAT, scale: 1.5 },
  { id: 'harbour-tug', src: 'kenney/watercraft-kit/boat-tug-a', ...BOAT, scale: 2.2 },
  { id: 'port-tug', src: 'kenney/watercraft-kit/boat-tug-b', ...BOAT, scale: 2.2 },
  { id: 'work-launch', src: 'kenney/watercraft-kit/boat-tug-c', ...BOAT, scale: 2.0 },
  { id: 'landing-barge', src: 'kenney/watercraft-kit/boat-tow-a', ...BOAT, scale: 2.4 },
  { id: 'houseboat', src: 'kenney/watercraft-kit/boat-house-a', ...BOAT, scale: 2.2 },
  { id: 'houseboat-cabin', src: 'kenney/watercraft-kit/boat-house-c', ...BOAT, scale: 2.2 },
  // ── ships ──
  { id: 'coastal-freighter', src: 'kenney/watercraft-kit/ship-cargo-a', ...SHIP },
  { id: 'container-feeder', src: 'kenney/watercraft-kit/ship-cargo-b', ...SHIP },
  { id: 'bulk-carrier', src: 'kenney/watercraft-kit/ship-cargo-c', ...SHIP },
  { id: 'island-liner', src: 'kenney/watercraft-kit/ship-ocean-liner-small', ...SHIP, scale: 2.8 }
];

/* ───────────────────────────── OBJ / MTL / PNG ───────────────────────────── */
function parseMtl(file) {
  const mats = {}; let cur = null; if (!fs.existsSync(file)) return mats;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/); if (!t[0] || t[0].startsWith('#')) continue;
    if (t[0] === 'newmtl') { cur = { name: t[1], kd: [1, 1, 1], map: null }; mats[t[1]] = cur; }
    else if (!cur) continue;
    else if (t[0] === 'Kd') cur.kd = [+t[1], +t[2], +t[3]];
    else if (t[0] === 'map_Kd') cur.map = t.slice(1).join(' ');
  }
  return mats;
}
function parseObj(file) {
  const V = [], VT = [], faces = []; let group = 'default', material = null, mtllib = null;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/); if (!t[0] || t[0].startsWith('#')) continue;
    switch (t[0]) {
      case 'v': V.push([+t[1], +t[2], +t[3]]); break;
      case 'vt': VT.push([+t[1], +t[2]]); break;
      case 'g': case 'o': group = t.slice(1).join(' ') || 'default'; break;
      case 'usemtl': material = t[1]; break;
      case 'mtllib': mtllib = t.slice(1).join(' '); break;
      case 'f': {
        const idx = t.slice(1).map((w) => { const a = w.split('/'); const vi = +a[0]; const ti = a[1] ? +a[1] : 0; return [vi > 0 ? vi - 1 : V.length + vi, ti > 0 ? ti - 1 : ti < 0 ? VT.length + ti : -1]; });
        for (let i = 1; i + 1 < idx.length; i++) faces.push({ group, material, v: [idx[0][0], idx[i][0], idx[i + 1][0]], t: [idx[0][1], idx[i][1], idx[i + 1][1]] }); // fan triangulation
        break;
      }
    }
  }
  return { V, VT, faces, mtllib };
}
const pngCache = new Map();
function loadPng(file) {
  if (pngCache.has(file)) return pngCache.get(file);
  const png = PNG.sync.read(fs.readFileSync(file)); pngCache.set(file, png); return png;
}
function samplePng(png, u, v) {
  const x = Math.min(png.width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * png.width)));
  const y = Math.min(png.height - 1, Math.max(0, Math.floor((1 - (v - Math.floor(v))) * png.height)));
  const i = (y * png.width + x) * 4; return [png.data[i] / 255, png.data[i + 1] / 255, png.data[i + 2] / 255];
}

/* ───────────────────────────── colour helpers ───────────────────────────── */
function hsl([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b); const l = (max + min) / 2; const d = max - min;
  if (d < 1e-6) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
  return { h, s, l };
}
const hex = ([r, g, b]) => '#' + [r, g, b].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const isGlass = (c) => { const { h, s, l } = hsl(c); return h >= 195 && h <= 228 && s >= 0.35 && l >= 0.66; };
const isYellow = (c) => { const { h, s, l } = hsl(c); return h >= 38 && h <= 62 && s >= 0.7 && l >= 0.5; };
const isRed = (c) => { const { h, s, l } = hsl(c); return (h <= 14 || h >= 348) && s >= 0.55 && l >= 0.3; };
const isBlue = (c) => { const { h, s, l } = hsl(c); return h >= 212 && h <= 245 && s >= 0.45 && l >= 0.35 && l <= 0.62; };

/* ───────────────────────────── conversion ───────────────────────────── */
function convert(m, libRoot) {
  const objFile = path.join(libRoot, 'models', m.src + '.obj');
  const { V, VT, faces, mtllib } = parseObj(objFile);
  const mats = parseMtl(path.join(path.dirname(objFile), mtllib ?? path.basename(objFile, '.obj') + '.mtl'));
  const texFor = (mat) => { const mm = mats[mat]; if (!mm || !mm.map) return null; return loadPng(path.join(path.dirname(objFile), mm.map)); };
  const kdFor = (mat) => mats[mat]?.kd ?? [0.8, 0.8, 0.8];

  // 1. transform: forward fix → scale (shift comes after the wheels are known)
  const flip = m.forward === '+z' ? -1 : 1; const [SX, SY, SZ] = Array.isArray(m.scale) ? m.scale : [m.scale, m.scale, m.scale];
  const P = V.map(([x, y, z]) => [x * flip * SX, y * SY, z * flip * SZ]);
  const kept = faces.filter((f) => !(m.drop ?? []).includes(f.group));

  // 2. per-vertex colours + per-face swatch key
  const faceColour = kept.map((f) => {
    const png = texFor(f.material); const kd = kdFor(f.material);
    const cols = f.t.map((ti) => (png && ti >= 0 ? samplePng(png, VT[ti][0], VT[ti][1]).map((c, k) => c * kd[k]) : kd.slice()));
    let key;
    if (png && f.t[0] >= 0) { const cu = (VT[f.t[0]][0] + VT[f.t[1]][0] + VT[f.t[2]][0]) / 3, cv = (VT[f.t[0]][1] + VT[f.t[1]][1] + VT[f.t[2]][1]) / 3; key = `cell:${Math.floor(cu * 8)},${Math.floor((1 - cv) * 4)}`; }
    else key = `mat:${f.material}`;
    const mean = [0, 1, 2].map((k) => (cols[0][k] + cols[1][k] + cols[2][k]) / 3);
    return { cols, mean, key };
  });
  // swatch mean colours (over the whole model) for the shade factor of paint faces
  const swatch = new Map();
  kept.forEach((f, i) => { const s = swatch.get(faceColour[i].key) ?? { sum: [0, 0, 0], n: 0 }; for (let k = 0; k < 3; k++) s.sum[k] += faceColour[i].mean[k]; s.n++; swatch.set(faceColour[i].key, s); });
  const swatchMean = (key) => { const s = swatch.get(key); return s.sum.map((v) => v / s.n); };

  // 3. wheels: groups named *wheel* that touch the ground and are roughly round
  const groups = new Map(); for (const f of kept) { if (!groups.has(f.group)) groups.set(f.group, []); groups.get(f.group).push(f); }
  const bboxOf = (fs_) => { const b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; for (const f of fs_) for (const vi of f.v) for (let k = 0; k < 3; k++) { b.min[k] = Math.min(b.min[k], P[vi][k]); b.max[k] = Math.max(b.max[k], P[vi][k]); } return b; };
  const all = bboxOf(kept); const H = all.max[1] - all.min[1];
  const wheels = [];
  for (const [g, fs_] of groups) {
    if (!/wheel/i.test(g) || m.family === 'boat' || m.family === 'ship') continue;
    const b = bboxOf(fs_); const dy = b.max[1] - b.min[1], dz = b.max[2] - b.min[2];
    if (b.min[1] - all.min[1] > 0.08 * H) continue; // spare wheel on a tailgate, not a road wheel
    if (Math.abs(dy - dz) > 0.25 * Math.max(dy, dz)) continue; // not round in the rolling plane
    wheels.push({ group: g, faces: fs_, centre: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2], radius: dy / 2, width: (b.max[0] - b.min[0]) * (SY / SX) });
  }
  const wheelGroups = new Set(wheels.map((w) => w.group));
  // 4. origin: ground (keel) at y = 0; rear axle (or the stern) at z = 0
  const rearZ = wheels.length ? Math.max(...wheels.map((w) => w.centre[2])) : all.max[2];
  const shift = [0, -all.min[1], -rearZ];
  for (const p of P) { p[1] += shift[1]; p[2] += shift[2]; }
  for (const w of wheels) { w.centre[1] += shift[1]; w.centre[2] += shift[2]; }
  const bb = bboxOf(kept); const L = bb.max[2] - bb.min[2], W = bb.max[0] - bb.min[0];
  const zFront = bb.min[2];
  if (wheels.length) { const front = Math.min(...wheels.map((w) => w.centre[2])); for (const w of wheels) { w.steer = w.centre[2] < front + 0.3; w.drive = !w.steer || wheels.length <= 2; } }

  // 5. face classification. Lights and beacons are decided per palette swatch (a swatch is a light
  // only when nearly all of it sits where lights live and it is small); glass and paint per face.
  const buckets = { body: [], paint: [], glass: [], 'light.head': [], 'light.tail': [], 'light.beaconA': [], 'light.beaconB': [] };
  const areaOf = (f) => { const [a, b, c] = f.v.map((i) => P[i]); const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; return 0.5 * Math.hypot(n[0], n[1], n[2]); };
  const cls = new Array(kept.length).fill('body'); const faceArea = kept.map(areaOf); let bodyArea = 0;
  const stat = new Map(); // swatch key → { area, front, rear, roof }
  kept.forEach((f, i) => {
    if (wheelGroups.has(f.group)) { cls[i] = 'wheel'; return; }
    const a = faceArea[i]; bodyArea += a;
    const cz = (P[f.v[0]][2] + P[f.v[1]][2] + P[f.v[2]][2]) / 3, cy = (P[f.v[0]][1] + P[f.v[1]][1] + P[f.v[2]][1]) / 3;
    const st = stat.get(faceColour[i].key) ?? { area: 0, front: 0, rear: 0, roof: 0 }; st.area += a;
    if (cz < zFront + 0.3 * L) st.front += a; if (cz > bb.max[2] - 0.3 * L) st.rear += a; if (cy > bb.min[1] + 0.78 * H) st.roof += a;
    stat.set(faceColour[i].key, st);
  });
  const vehicleLights = m.family !== 'boat' && m.family !== 'ship';
  // small saturated swatches are lamp colours; where each face sits decides what it is
  const lampSwatch = new Map();
  for (const [key, st] of stat) {
    const c = swatchMean(key); const share = st.area / Math.max(1e-6, bodyArea); if (!vehicleLights || share > 0.06) continue;
    if (isYellow(c)) lampSwatch.set(key, 'yellow'); else if (isRed(c)) lampSwatch.set(key, 'red'); else if (isBlue(c) && m.emergency) lampSwatch.set(key, 'blue');
  }
  const faceAt = (f) => { const cz = (P[f.v[0]][2] + P[f.v[1]][2] + P[f.v[2]][2]) / 3, cy = (P[f.v[0]][1] + P[f.v[1]][1] + P[f.v[2]][1]) / 3; return { front: cz < zFront + 0.3 * L, rear: cz > bb.max[2] - 0.3 * L, roof: cy > bb.min[1] + 0.78 * H }; };
  const swatchClass = new Map(); // debug only: dominant class per swatch
  if (process.env.OMNI_DEBUG === m.id) for (const [key, st] of stat) console.log(`  ${key.padEnd(12)} ${hex(swatchMean(key))} share=${(st.area / bodyArea).toFixed(3)} front=${(st.front / st.area).toFixed(2)} rear=${(st.rear / st.area).toFixed(2)} roof=${(st.roof / st.area).toFixed(2)} lamp=${lampSwatch.get(key) ?? '-'} glass=${isGlass(swatchMean(key))}`);
  const areaByKey = new Map();
  kept.forEach((f, i) => {
    if (cls[i] === 'wheel') return;
    const lamp = lampSwatch.get(faceColour[i].key);
    if (lamp) {
      const at = faceAt(f);
      if (m.emergency && at.roof && lamp === 'red') cls[i] = 'light.beaconA';
      else if (m.emergency && lamp === 'blue') cls[i] = 'light.beaconB'; // lightbar plus the grille/rear flashers
      else if (lamp === 'yellow' && at.front) cls[i] = 'light.head';
      else if (lamp === 'red' && at.rear && !at.roof) cls[i] = 'light.tail';
    } else if (isGlass(faceColour[i].mean)) cls[i] = 'glass';
    if (cls[i] === 'body') areaByKey.set(faceColour[i].key, (areaByKey.get(faceColour[i].key) ?? 0) + faceArea[i]);
  });
  void swatchClass;
  // paint swatch: the largest saturated swatch (≥ 7 % of the body), else a light neutral one (≥ 15 %), else none
  let paintKey = null;
  if (m.paintMaterial) paintKey = `mat:${m.paintMaterial}`;
  else if (m.paintCell) paintKey = `cell:${m.paintCell[0]},${m.paintCell[1]}`;
  else {
    const ranked = [...areaByKey.entries()].sort((a, b) => b[1] - a[1]);
    const sat = ranked.find(([k, a]) => { const { s, l } = hsl(swatchMean(k)); return s >= 0.3 && l >= 0.25 && l <= 0.8 && a >= 0.07 * bodyArea; });
    const light = ranked.find(([k, a]) => { const { s, l } = hsl(swatchMean(k)); return s < 0.3 && l >= 0.78 && a >= 0.15 * bodyArea; });
    paintKey = sat?.[0] ?? light?.[0] ?? null;
  }
  const paintHex = paintKey ? hex(swatchMean(paintKey)) : null;
  kept.forEach((f, i) => { if (cls[i] === 'body' && paintKey && faceColour[i].key === paintKey) cls[i] = 'paint'; });

  // 6. geometry buckets (deduplicated vertices per primitive)
  const prim = () => ({ pos: [], col: [], idx: [], map: new Map() });
  const push = (pr, p, c) => { const key = `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)},${c.map((x) => Math.round(x * 255)).join(',')}`; let i = pr.map.get(key); if (i === undefined) { i = pr.pos.length / 3; pr.map.set(key, i); pr.pos.push(...p); pr.col.push(...c); } pr.idx.push(i); };
  const prims = {}; for (const k of Object.keys(buckets)) prims[k] = prim();
  const paintMean = paintKey ? swatchMean(paintKey) : null; const paintLum = paintMean ? Math.max(0.05, lum(paintMean)) : 1;
  let triangles = 0;
  kept.forEach((f, i) => {
    if (cls[i] === 'wheel') return; triangles++;
    const pr = prims[cls[i]];
    for (let k = 0; k < 3; k++) {
      let c = faceColour[i].cols[k];
      if (cls[i] === 'paint') { const sh = Math.min(1, Math.max(0.55, lum(c) / paintLum)); c = [sh, sh, sh]; } // shading only; the material supplies the colour
      else if (cls[i] === 'light.head') c = [0.93, 0.97, 1];
      else if (cls[i] === 'light.tail') c = [1, 0.23, 0.23];
      else if (cls[i] === 'light.beaconA') c = [1, 0.16, 0.16];
      else if (cls[i] === 'light.beaconB') c = [0.16, 0.42, 1];
      push(pr, P[f.v[k]], c);
    }
  });
  const faceIndex = new Map(kept.map((f, i) => [f, i]));
  const wheelPrims = wheels.map((w) => { const pr = prim(); for (const f of w.faces) { const fi = faceIndex.get(f); for (let k = 0; k < 3; k++) { const p = P[f.v[k]]; push(pr, [(p[0] - w.centre[0]) * (SY / SX), p[1] - w.centre[1], (p[2] - w.centre[2]) * (SY / SZ)], faceColour[fi].cols[k]); } triangles++; } return pr; }); // wheels stay round: uniform SY about their centre

  // 7. seat (model space): closed cars sit inside; open vehicles / boats at the helm
  let seat = m.seat;
  if (!seat) {
    if (m.family === 'boat' || m.family === 'ship') seat = [0.18 * W, 0.5 * H, -0.45 * L];
    else { const wb = wheels.length ? Math.max(...wheels.map((w) => w.centre[2])) - Math.min(...wheels.map((w) => w.centre[2])) : L * 0.55; seat = [-0.2 * W, Math.max(0.45, 0.3 * H), -(wb * 0.5 + 0.12)]; }
  }
  seat = seat.map((v) => Math.round(v * 100) / 100);

  const wheelbase = wheels.length ? Math.max(...wheels.map((w) => w.centre[2])) - Math.min(...wheels.map((w) => w.centre[2])) : 0;
  const track = wheels.length ? 2 * wheels.reduce((s, w) => s + Math.abs(w.centre[0]), 0) / wheels.length : 0;
  const wheelRadius = wheels.length ? wheels.reduce((s, w) => s + w.radius, 0) / wheels.length : 0;
  const dims = {
    id: m.id, source: m.src, family: m.family, scale: Array.isArray(m.scale) ? m.scale : [m.scale, m.scale, m.scale],
    length: r2(L), width: r2(W), height: r2(H), wheelbase: r2(wheelbase), track: r2(track), wheelRadius: r2(wheelRadius),
    bounds: { min: bb.min.map(r3), max: bb.max.map(r3) }, seat, paint: paintHex, wheels: wheels.length, triangles,
    shares: Object.fromEntries(Object.keys(buckets).map((k) => [k, r3(kept.reduce((s, _f, i) => s + (cls[i] === k ? faceArea[i] : 0), 0) / Math.max(1e-6, bodyArea))]))
  };
  return { dims, prims, wheels, wheelPrims };
}
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;

/* ───────────────────────────── GLB writer ───────────────────────────── */
function writeGlb(file, { prims, wheels, wheelPrims }, id) {
  const bufs = []; let byteLength = 0; const bufferViews = [], accessors = [];
  const addView = (ab, target) => { const pad = (4 - (byteLength % 4)) % 4; if (pad) { bufs.push(new Uint8Array(pad)); byteLength += pad; } bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: ab.byteLength, ...(target ? { target } : {}) }); bufs.push(new Uint8Array(ab)); byteLength += ab.byteLength; return bufferViews.length - 1; };
  const materials = []; const matIndex = new Map();
  const material = (name) => { if (matIndex.has(name)) return matIndex.get(name); materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 }, doubleSided: false }); matIndex.set(name, materials.length - 1); return materials.length - 1; };
  const meshes = [], nodes = [];
  const primitive = (pr, matName) => {
    const n = pr.pos.length / 3; if (!n) return null;
    const pos = new Float32Array(pr.pos); let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i * 3 + k]); max[k] = Math.max(max[k], pos[i * 3 + k]); }
    const col = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) col[i * 4 + k] = Math.round(Math.min(1, Math.max(0, pr.col[i * 3 + k])) * 255); col[i * 4 + 3] = 255; }
    const big = n > 65535; const idx = big ? new Uint32Array(pr.idx) : new Uint16Array(pr.idx);
    const pv = addView(pos.buffer, 34962), cv = addView(col.buffer, 34962), iv = addView(idx.buffer, 34963);
    accessors.push({ bufferView: pv, componentType: 5126, count: n, type: 'VEC3', min, max }); const pa = accessors.length - 1;
    accessors.push({ bufferView: cv, componentType: 5121, normalized: true, count: n, type: 'VEC4' }); const ca = accessors.length - 1;
    accessors.push({ bufferView: iv, componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' }); const ia = accessors.length - 1;
    return { attributes: { POSITION: pa, COLOR_0: ca }, indices: ia, material: material(matName), mode: 4 };
  };
  const bodyPrims = Object.entries(prims).map(([k, pr]) => primitive(pr, k)).filter(Boolean);
  meshes.push({ name: 'body', primitives: bodyPrims }); nodes.push({ name: 'body', mesh: 0 });
  const rootChildren = [0];
  wheels.forEach((w, i) => {
    const p = primitive(wheelPrims[i], 'wheel'); if (!p) return;
    meshes.push({ name: `${w.group}-mesh`, primitives: [p] });
    nodes.push({ name: `${w.group}-spin`, mesh: meshes.length - 1 }); const spin = nodes.length - 1;
    nodes.push({ name: `${w.group}-steer-pivot`, translation: w.centre.map(r3), children: [spin] }); rootChildren.push(nodes.length - 1);
  });
  nodes.push({ name: `vehicle:${id}`, children: rootChildren });
  const json = {
    asset: { version: '2.0', generator: 'lifeverse tools/import-omnimod.mjs', copyright: 'Kenney (kenney.nl) — CC0 1.0 via the OmniMod 3D Library' },
    scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength }]
  };
  const bin = Buffer.concat(bufs.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength))); const binPad = (4 - (bin.length % 4)) % 4;
  let jsonBuf = Buffer.from(JSON.stringify(json)); const jsonPad = (4 - (jsonBuf.length % 4)) % 4; if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binChunk = Buffer.concat([bin, Buffer.alloc(binPad)]);
  const header = Buffer.alloc(12); header.write('glTF', 0, 'ascii'); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binChunk.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonBuf.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(binChunk.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(file, Buffer.concat([header, jh, jsonBuf, bh, binChunk]));
  return fs.statSync(file).size;
}

/* ───────────────────────────── main ───────────────────────────── */
function main() {
  const args = process.argv.slice(2); const libRoot = args.find((a) => !a.startsWith('--'));
  if (!libRoot) { console.error('usage: node tools/import-omnimod.mjs <omnimod-3d-library dir> [--only id,id]'); process.exit(2); }
  const only = (args.find((a) => a.startsWith('--only='))?.slice(7) ?? '').split(',').filter(Boolean);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifestFile = path.join(OUT_DIR, 'manifest.json');
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { models: [] };
  const out = [];
  for (const m of MODELS) {
    if (only.length && !only.includes(m.id)) { const prev = manifest.models?.find((x) => x.id === m.id); if (prev) out.push(prev); continue; }
    const res = convert(m, libRoot);
    const bytes = writeGlb(path.join(OUT_DIR, `${m.id}.glb`), res, m.id);
    const rec = { ...res.dims, path: `assets/vehicles/${m.id}.glb`, bytes };
    out.push(rec);
    console.log(`${m.id.padEnd(18)} ${m.src.padEnd(44)} L=${rec.length} W=${rec.width} H=${rec.height} wb=${rec.wheelbase} tr=${rec.track} r=${rec.wheelRadius} wheels=${rec.wheels} tris=${rec.triangles} paint=${rec.paint ?? '-'} glass=${rec.shares.glass} head=${rec.shares['light.head']} tail=${rec.shares['light.tail']} ${Math.round(bytes / 1024)}KB`);
  }
  fs.writeFileSync(manifestFile, JSON.stringify({
    format: 'glTF 2.0 binary', coordinateSystem: 'Y-up, forward -Z, origin on the ground at the rear axle (boats: at the stern, keel at y=0)',
    source: 'OmniMod 3D Library (Mcamento8/omnimod-3d-library) — Kenney car kit, toy car kit, racing kit, watercraft kit; CC0 1.0',
    notes: 'Generated by tools/import-omnimod.mjs. Palette textures are baked into vertex colours; paint faces carry a grey shading factor multiplied by the per-instance paint colour. Wheels are `<group>-steer-pivot` → `<group>-spin` nodes.',
    models: out
  }, null, 2) + '\n');
  const ts = [
    '/** GENERATED by tools/import-omnimod.mjs — measured dimensions of the imported vehicle GLBs (metres, model space). Do not edit. */',
    'export interface ModelDims { length: number; width: number; height: number; wheelbase: number; track: number; wheelRadius: number; seat: [number, number, number]; paint: string | null; bounds: { min: [number, number, number]; max: [number, number, number] } }',
    'export const MODEL_DIMS: Record<string, ModelDims> = {',
    ...out.map((d) => `  '${d.id}': { length: ${d.length}, width: ${d.width}, height: ${d.height}, wheelbase: ${d.wheelbase}, track: ${d.track}, wheelRadius: ${d.wheelRadius}, seat: [${d.seat.join(', ')}], paint: ${d.paint ? `'${d.paint}'` : 'null'}, bounds: { min: [${d.bounds.min.join(', ')}], max: [${d.bounds.max.join(', ')}] } },`),
    '};',
    ''
  ].join('\n');
  fs.writeFileSync(DIMS_TS, ts);
  console.log(`\n${out.length} models → ${path.relative(ROOT, OUT_DIR)} (manifest.json, ${path.relative(ROOT, DIMS_TS)})`);
}
main();
