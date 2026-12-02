// Reine Geometrie-Funktionen: Umriss, QR-Module, Magnettaschen, Exporte.
import * as THREE from 'three';
import qrcode from 'qrcode-generator';
import { zipSync, strToU8 } from 'fflate';
import { getFont, textShapes } from './fonts.js';

qrcode.stringToBytes = s => Array.from(new TextEncoder().encode(s));

/* ---------- Umriss ---------- */

const ARC_STEPS = 28;

/** Gibt einen gegen den Uhrzeigersinn orientierten Umriss (Array [x,y]) zurück. inset verkleinert den Umriss. */
export function outline(p, inset = 0) {
  const w = (p.type === 'circle' ? p.width : p.width) - 2 * inset;
  const h = (p.type === 'circle' ? p.width : p.height) - 2 * inset;
  const pts = [];
  if (w <= 0 || h <= 0) return pts;

  if (p.type === 'ellipse' || p.type === 'circle') {
    const a = w / 2, b = h / 2;
    const n = 160;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      pts.push([a * Math.cos(t), b * Math.sin(t)]);
    }
    return pts;
  }

  if (p.type === 'superellipse') {
    const a = w / 2, b = h / 2, e = 2 / p.exponent;
    const n = 240;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t);
      pts.push([a * Math.sign(c) * Math.pow(Math.abs(c), e), b * Math.sign(s) * Math.pow(Math.abs(s), e)]);
    }
    return pts;
  }

  // abgerundetes Rechteck mit Einzelradien: [oben-rechts, oben-links, unten-links, unten-rechts]
  let r = p.radii.slice();
  // Radien so begrenzen, dass sie auf die Seiten passen (am unverkleinerten Umriss)
  const W = p.width, H = p.height;
  const [tr, tl, bl, br] = r;
  const f = Math.min(1, W / (tl + tr || 1e-9), W / (bl + br || 1e-9), H / (tl + bl || 1e-9), H / (tr + br || 1e-9));
  r = r.map(v => Math.max(0, v * f - inset));
  const [rtr, rtl, rbl, rbr] = r;
  const corner = (cx, cy, rad, a0) => {
    if (rad < 1e-6) { pts.push([cx, cy]); return; }
    for (let i = 0; i <= ARC_STEPS; i++) {
      const a = a0 + (i / ARC_STEPS) * (Math.PI / 2);
      pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
    }
  };
  corner(w / 2 - rtr, h / 2 - rtr, rtr, 0);
  corner(-w / 2 + rtl, h / 2 - rtl, rtl, Math.PI / 2);
  corner(-w / 2 + rbl, -h / 2 + rbl, rbl, Math.PI);
  corner(w / 2 - rbr, -h / 2 + rbr, rbr, Math.PI * 1.5);
  // bei Radius 0 liegen die "Ecken" exakt auf dem Rechteck – Reihenfolge stimmt bereits
  // Korrektur: eckige Ecken müssen an der echten Ecke liegen, nicht am Mittelpunkt
  return pts.map(([x, y]) => [x, y]);
}

export function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------- QR ---------- */

const esc = s => s.replace(/([\\;,:"])/g, '\\$1');

export function wifiString(p) {
  const t = p.enc === 'nopass' ? 'nopass' : p.enc;
  let s = `WIFI:T:${t};S:${esc(p.ssid)};`;
  if (p.enc !== 'nopass') s += `P:${esc(p.password)};`;
  if (p.hidden) s += 'H:true;';
  return s + ';';
}

export function makeQR(text, ecc) {
  const qr = qrcode(0, ecc);
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const grid = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    grid.push(row);
  }
  return { n, grid };
}

const frameExtra = p => (p.frame ? p.frameGap + p.frameW : 0);
const corners = (p, hs) => { const x = p.qrX || 0, y = p.qrY || 0; return [[x + hs, y + hs], [x - hs, y + hs], [x - hs, y - hs], [x + hs, y - hs]]; };

/** Größte Modulgröße, bei der das QR inkl. Ruhezone mit Randabstand in den Umriss passt. */
export function fitModuleSize(p, n) {
  const poly = outline(p, p.margin);
  if (!poly.length) return 0.1;
  const fits = ms => {
    const hs = ((n + 2 * p.quiet) * ms) / 2 + frameExtra(p);
    return corners(p, hs).every(c => pointInPoly(c, poly));
  };
  let lo = 0.05, hi = 5;
  if (!fits(lo)) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  return Math.floor(lo * 100) / 100;
}

/** Schiebt das QR bei gleichbleibender (maximaler) Größe so weit wie möglich nach links (-1) oder rechts (+1). */
export function shiftToEdge(p, dir, axis = 'x') {
  const n = makeQR(wifiString(p), p.ecc).n;
  const ms = p.autoSize ? fitModuleSize({ ...p, qrX: 0, qrY: 0, ...(axis === 'x' ? { qrY: p.qrY || 0 } : { qrX: p.qrX || 0 }) }, n) : p.moduleSize;
  const poly = outline(p, p.margin);
  const hs = ((n + 2 * p.quiet) * ms) / 2 + frameExtra(p);
  const fits = x => corners(axis === 'x' ? { qrX: x, qrY: p.qrY || 0 } : { qrX: p.qrX || 0, qrY: x }, hs).every(c => pointInPoly(c, poly));
  if (!poly.length || !fits(0)) return 0;
  let lo = 0, hi = Math.max(p.width, p.height || p.width);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  return dir * Math.floor(lo * 100) / 100;
}

/* ---------- Dreiecks-Suppen (Float32Array, 9 Werte pro Dreieck) ---------- */

function soupFromGeometry(g, dz = 0) {
  const pos = g.attributes.position;
  const idx = g.index;
  const count = idx ? idx.count : pos.count;
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = idx ? idx.getX(i) : i;
    out[i * 3] = pos.getX(k);
    out[i * 3 + 1] = pos.getY(k);
    out[i * 3 + 2] = pos.getZ(k) + dz;
  }
  return out;
}

function concat(arrs) {
  const len = arrs.reduce((a, b) => a + b.length, 0);
  const out = new Float32Array(len);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

function boxSoup(x0, y0, z0, x1, y1, z1) {
  const v = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  // Flächen mit Außennormalen (gegen den Uhrzeigersinn von außen gesehen)
  const f = [
    [0, 3, 2], [0, 2, 1], // unten
    [4, 5, 6], [4, 6, 7], // oben
    [0, 1, 5], [0, 5, 4], // y0
    [2, 3, 7], [2, 7, 6], // y1
    [1, 2, 6], [1, 6, 5], // x1
    [3, 0, 4], [3, 4, 7], // x0
  ];
  const out = new Float32Array(f.length * 9);
  f.forEach((t, i) => t.forEach((vi, j) => out.set(v[vi], i * 9 + j * 3)));
  return out;
}

/* ---------- Gesamtmodell ---------- */

export function magnetCenters(p) {
  if (!p.magnet) return [];
  const dx = p.magSpacingX / 2, dy = p.magSpacingY / 2;
  if (p.magCount === 1) return [[0, 0]];
  if (p.magCount === 2) return [[-dx, 0], [dx, 0]];
  return [[-dx, -dy], [dx, -dy], [dx, dy], [-dx, dy]];
}

/* ---------- Text & automatische Anordnung ---------- */

function prepareTexts(p, warnings, f = 1) {
  const lines = [];
  for (let i = 1; i <= 3; i++) {
    const txt = (p[`t${i}Text`] || '').trim();
    if (!txt) continue;
    let shapes;
    try { shapes = textShapes(getFont(p[`t${i}Font`]), txt, p[`t${i}Size`] * f); } catch (e) { warnings.push(`Text ${i}: Schrift konnte nicht verarbeitet werden (${e.message}).`); continue; }
    if (!shapes.length) { warnings.push(`Text ${i}: enthält keine druckbaren Zeichen in dieser Schrift.`); continue; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const sh of shapes) for (const v of sh.getPoints(4)) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    lines.push({ i, shapes, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
  }
  return lines;
}

/** Ordnet QR-Code (+Rahmen) und Textblock gemeinsam an. Gibt null zurück, wenn nichts passt. */
function solveLayout(p, n, lines, msFixed, f = 1) {
  const poly = outline(p, p.margin);
  if (!poly.length) return null;
  const gapL = 0.4 * (lines.reduce((a, l) => a + p[`t${l.i}Size`] * f, 0) / lines.length);
  const Hb = lines.reduce((a, l) => a + l.h, 0) + gapL * (lines.length - 1);
  const Wb = Math.max(...lines.map(l => l.w));
  const gap = p.textGap;
  const mode = p.textLayout; // below | above | right | left
  const vertical = mode === 'below' || mode === 'above';
  const xs = poly.map(q => q[0]), ys = poly.map(q => q[1]);
  const lo0 = vertical ? Math.min(...ys) : Math.min(...xs);
  const hi0 = vertical ? Math.max(...ys) : Math.max(...xs);
  const extra = frameExtra(p);
  const inside = (cx, cy, w, h) => [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]].every(c => pointInPoly(c, poly));
  const place = (ms, t) => {
    const hs = ((n + 2 * p.quiet) * ms) / 2 + extra;
    let qx = 0, qy = 0, bx = 0, by = 0;
    if (mode === 'below') { qy = t + Hb + gap + hs; by = t + Hb / 2; }
    else if (mode === 'above') { qy = t + hs; by = t + 2 * hs + gap + Hb / 2; }
    else if (mode === 'right') { qx = t + hs; bx = t + 2 * hs + gap + Wb / 2; }
    else { bx = t + Wb / 2; qx = t + Wb + gap + hs; }
    const ok = inside(qx, qy, 2 * hs, 2 * hs) && inside(bx, by, Wb, Hb);
    return { ok, hs, qx, qy, bx, by, G: 2 * hs + gap + (vertical ? Hb : Wb) };
  };
  const find = ms => {
    const G = place(ms, 0).G;
    const span = hi0 - lo0 - G;
    if (span < 0) return null;
    const centerT = -G / 2; // Gruppe mittig auf der Platte
    const cands = [];
    for (let d = 0; d <= span + 1e-9; d += 0.5) cands.push(lo0 + d);
    cands.sort((a, b) => Math.abs(a - centerT) - Math.abs(b - centerT));
    for (const t of cands) { const r = place(ms, t); if (r.ok) return r; }
    return null;
  };
  let ms = msFixed;
  if (!ms) {
    let lo = 0.05, hi = Math.min(5, fitModuleSize({ ...p, qrX: 0, qrY: 0 }, n));
    if (!find(lo)) return null;
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (find(mid)) lo = mid; else hi = mid; }
    ms = Math.floor(lo * 100) / 100;
  }
  const r = find(ms);
  if (!r) return null;
  const pos = {};
  let yTop = r.by + Hb / 2;
  for (const l of lines) { pos[l.i] = [r.bx, yTop - l.h / 2]; yTop -= l.h + gapL; }
  return { ms, qx: r.qx, qy: r.qy, pos };
}

export function build(p) {
  const warnings = [];
  const text = wifiString(p);
  const qr = makeQR(text, p.ecc);
  let lines = prepareTexts(p, warnings);
  let auto = fitModuleSize(p, qr.n);
  let ms = p.autoSize ? auto : p.moduleSize;
  let qx = p.qrX || 0, qy = p.qrY || 0;
  const textPos = {};
  for (const l of lines) textPos[l.i] = [p[`t${l.i}X`], p[`t${l.i}Y`]];
  let autoLayout = false;
  if (lines.length && p.textLayout !== 'manual') {
    let lay = solveLayout(p, qr.n, lines, p.autoSize ? 0 : p.moduleSize);
    if (p.textAuto) {
      // Schrift so groß wie möglich, solange die QR-Module mindestens die Zielgröße behalten
      const target = p.autoSize ? p.textMs : p.moduleSize;
      const ok = f => { const L = prepareTexts(p, [], f); const r = solveLayout(p, qr.n, L, p.autoSize ? 0 : p.moduleSize, f); return r && r.ms >= target - 1e-9 ? { L, r, f } : null; };
      let best = ok(1);
      if (!best) {
        let a = 0.3, b = 1; // a = klein (ok?), b = groß (nicht ok)
        let fa = ok(a);
        if (fa) { best = fa; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; const r = ok(m); if (r) { best = r; a = m; } else b = m; } }
        else { const L = prepareTexts(p, [], a); best = { L, r: solveLayout(p, qr.n, L, p.autoSize ? 0 : p.moduleSize, a), f: a }; }
      }
      if (best && best.r) { lines = best.L; lay = best.r; if (best.f < 0.999) warnings.push(`Text wurde automatisch auf ${Math.round(best.f * 100)} % verkleinert, damit der QR-Code groß genug bleibt.`); }
    }
    if (lay) { ms = lay.ms; auto = lay.ms; qx = lay.qx; qy = lay.qy; Object.assign(textPos, lay.pos); autoLayout = true; }
    else warnings.push('QR-Code und Text passen nicht gemeinsam auf die Platte – Platte vergrößern, Text verkleinern oder „Frei positionieren“ wählen.');
  }
  const total = (qr.n + 2 * p.quiet) * ms;

  // Passt das QR?
  const poly = outline(p, p.margin);
  const hs = total / 2 + frameExtra(p);
  if (!poly.length || !corners({ qrX: qx, qrY: qy }, hs).every(c => pointInPoly(c, poly)))
    warnings.push('QR-Code ragt über den Rand – Modulgröße verkleinern, Form vergrößern oder Randabstand senken.');
  if (ms < 0.8) warnings.push(`Module sind nur ${ms.toFixed(2)} mm groß – mit 0,4-mm-Düse schwer druckbar/scanbar. Form größer oder weniger Text/ECC „L“ wählen.`);

  // Basis: in Scheiben (Slabs) zerlegt, jede Scheibe hat die Löcher, die in ihrem Z-Bereich aktiv sind
  const baseT = p.baseThickness;
  const holes = []; // {z0, z1, pts:[[x,y]], kind}
  const inner = outline(p, 0.8);
  const insideAll = pts => pts.every(pt => pointInPoly(pt, inner));
  const circlePts = (cx, cy, r, n = 48) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)]);

  // Magnettaschen (offen auf der Rückseite)
  const mags = magnetCenters(p);
  const pocketD = Math.min(p.magDepth, Math.max(baseT - 0.4, 0));
  if (p.magnet && p.magDepth > baseT - 0.4) warnings.push('Magnettasche zu tief für die Basisdicke – wurde begrenzt (min. 0,4 mm Deckschicht).');
  const magRad = (p.magDiameter + p.magTolerance) / 2;
  let magOk = true;
  for (const [cx, cy] of mags) {
    const pts = circlePts(cx, cy, magRad);
    holes.push({ z0: 0, z1: pocketD, pts });
    if (!insideAll(pts)) magOk = false;
  }
  if (!magOk) warnings.push('Eine Magnettasche liegt zu nah am Rand oder außerhalb der Form.');

  // NFC-Tag: Mulde hinten (offen) oder eingebetteter Hohlraum mit Druckpause
  let nfc = null, nfcSoup = new Float32Array(0);
  if (p.nfc) {
    const tol = p.nfcTolerance;
    let local;
    if (p.nfcShape === 'round') local = circlePts(0, 0, (p.nfcDiameter + tol) / 2, 64);
    else {
      const w = p.nfcWidth + tol, h = p.nfcHeight + tol;
      const r = Math.min(p.nfcRadius, Math.min(w, h) / 2);
      local = outline({ type: 'rrect', width: w, height: h, radii: [r, r, r, r] }, 0);
    }
    const ang = (+p.nfcRot * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang);
    const pts = local.map(([x, y]) => [x * ca - y * sa + p.nfcX, x * sa + y * ca + p.nfcY]);
    const t = p.nfcThickness + 0.2; // etwas Luft in der Dicke
    let z0, z1;
    if (p.nfcMode === 'back') {
      z0 = 0; z1 = Math.min(t, Math.max(baseT - 0.4, 0));
      if (t > baseT - 0.4) warnings.push('NFC-Mulde zu tief für die Basisdicke – begrenzt (min. 0,4 mm Rest). Basis dicker machen.');
    } else {
      z0 = p.nfcFloor; z1 = z0 + t;
      if (baseT - z1 < 0.4) warnings.push(`Über dem NFC-Hohlraum bleiben nur ${(baseT - z1).toFixed(2)} mm. Basisdicke erhöhen (mind. Boden + Tag + 0,4 mm = ${(z1 + 0.4).toFixed(1)} mm).`);
    }
    if (z1 > z0) holes.push({ z0, z1, pts });
    if (!insideAll(pts)) warnings.push('Der NFC-Tag liegt zu nah am Rand oder außerhalb der Form.');
    if (mags.some(([cx, cy]) => pts.some(([x, y]) => Math.hypot(x - cx, y - cy) < magRad + 2)))
      warnings.push('NFC-Tag und Magnet liegen übereinander/direkt daneben. Metall stört NFC – Position verschieben oder Ferrit-Tag verwenden.');
    nfc = { z0, z1, mode: p.nfcMode };
    // Geisterkörper für die Vorschau
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: Math.max(z1 - z0, 0.1), bevelEnabled: false });
    nfcSoup = soupFromGeometry(g, z0);
    void xs; void ys;
  }

  const zs = [...new Set([0, baseT, ...holes.flatMap(h => [h.z0, h.z1]).filter(z => z > 0 && z < baseT)])].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i], b = zs[i + 1];
    if (b - a < 1e-6) continue;
    const shape = new THREE.Shape(outline(p, 0).map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) {
      if (h.z0 <= a + 1e-6 && h.z1 >= b - 1e-6) {
        const path = new THREE.Path();
        h.pts.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
        path.closePath();
        shape.holes.push(path);
      }
    }
    parts.push(soupFromGeometry(new THREE.ExtrudeGeometry(shape, { depth: b - a, bevelEnabled: false }), a));
  }
  const base = concat(parts);

  // QR-Module: pro Zeile Läufe bilden, gleiche Läufe vertikal zu Rechtecken verschmelzen
  const boxes = [];
  const open = new Map(); // key "c0-c1" -> {r0, c0, c1}
  for (let r = 0; r <= qr.n; r++) {
    const runs = [];
    if (r < qr.n) {
      let c = 0;
      while (c < qr.n) {
        if (qr.grid[r][c]) { let e = c; while (e + 1 < qr.n && qr.grid[r][e + 1]) e++; runs.push([c, e]); c = e + 1; } else c++;
      }
    }
    const keys = new Set(runs.map(([a, b]) => `${a}-${b}`));
    for (const [k, v] of open) if (!keys.has(k)) { boxes.push([v.r0, r - 1, v.c0, v.c1]); open.delete(k); }
    for (const [a, b] of runs) { const k = `${a}-${b}`; if (!open.has(k)) open.set(k, { r0: r, c0: a, c1: b }); }
  }
  const off = (qr.n * ms) / 2;
  const qrParts = boxes.map(([r0, r1, c0, c1]) =>
    boxSoup(c0 * ms - off + qx, off - (r1 + 1) * ms + qy, baseT, (c1 + 1) * ms - off + qx, off - r0 * ms + qy, baseT + p.qrHeight));
  const qrSoup = concat(qrParts);

  // Rahmen um den QR-Code
  let frameSoup = new Float32Array(0);
  if (p.frame) {
    const inW = total + 2 * p.frameGap, outW = inW + 2 * p.frameW;
    const R = Math.min(p.frameR, outW / 2), r = Math.max(R - p.frameW, 0);
    const outer = outline({ type: 'rrect', width: outW, height: outW, radii: [R, R, R, R] }, 0);
    const inner = outline({ type: 'rrect', width: inW, height: inW, radii: [r, r, r, r] }, 0);
    const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
    const hole = new THREE.Path();
    inner.forEach(([x, y], k) => (k ? hole.lineTo(x, y) : hole.moveTo(x, y)));
    hole.closePath();
    sh.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(sh, { depth: p.frameH, bevelEnabled: false });
    g.translate(qx, qy, baseT);
    frameSoup = soupFromGeometry(g);
  }

  // Texte
  const textParts = [];
  const qrBox = [qx - hs, qy - hs, qx + hs, qy + hs];
  const outer05 = outline(p, 0.5);
  for (const l of lines) {
    const [tx, ty] = textPos[l.i];
    const bx0 = tx - l.w / 2, bx1 = tx + l.w / 2, by0 = ty - l.h / 2, by1 = ty + l.h / 2;
    if (!outer05.length || ![[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]].every(c => pointInPoly(c, outer05)))
      warnings.push(`Text ${l.i} ragt über den Rand der Platte.`);
    if (!autoLayout && bx0 < qrBox[2] && bx1 > qrBox[0] && by0 < qrBox[3] && by1 > qrBox[1])
      warnings.push(`Text ${l.i} überlappt den QR-Code${p.frame ? ' bzw. den Rahmen' : ''}.`);
    const g = new THREE.ExtrudeGeometry(l.shapes, { depth: p.textHeight, bevelEnabled: false, curveSegments: 6 });
    g.translate(tx - l.cx, ty - l.cy, baseT);
    textParts.push(soupFromGeometry(g));
  }
  const textSoup = concat(textParts);

  return { base, qr: qrSoup, frameSoup, textSoup, nfcSoup, nfc, info: { n: qr.n, ms, auto, total, text, modules: boxes.length, autoLayout }, warnings };
}

/* ---------- Export ---------- */

export function toBinarySTL(...soups) {
  const s = concat(soups);
  const tris = s.length / 9;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris, true);
  let o = 84;
  for (let i = 0; i < tris; i++) {
    const a = s.subarray(i * 9, i * 9 + 9);
    const ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2];
    const vx = a[6] - a[0], vy = a[7] - a[1], vz = a[8] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, a[k], true);
    o += 50;
  }
  return new Blob([buf], { type: 'model/stl' });
}

function meshXml(soup, id, name, pindex) {
  const map = new Map(); const verts = []; const tris = [];
  const key = (x, y, z) => `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
  for (let i = 0; i < soup.length; i += 9) {
    const t = [];
    for (let k = 0; k < 3; k++) {
      const x = soup[i + k * 3], y = soup[i + k * 3 + 1], z = soup[i + k * 3 + 2];
      const kk = key(x, y, z);
      let idx = map.get(kk);
      if (idx === undefined) { idx = verts.length; map.set(kk, idx); verts.push(`<vertex x="${x.toFixed(4)}" y="${y.toFixed(4)}" z="${z.toFixed(4)}"/>`); }
      t.push(idx);
    }
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(`<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`);
  }
  return `<object id="${id}" name="${name}" type="model" pid="1" pindex="${pindex}"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`;
}

/** parts: [{name, soup, color}] – leere Teile werden ausgelassen. */
export function to3MF(parts) {
  const ps = parts.filter(q => q.soup.length);
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
<basematerials id="1">${ps.map(q => `<base name="${q.name}" displaycolor="${q.color.toUpperCase()}FF"/>`).join('')}</basematerials>
${ps.map((q, i) => meshXml(q.soup, i + 2, q.name, i)).join('')}
</resources><build>${ps.map((q, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  };
  return new Blob([zipSync(files)], { type: 'model/3mf' });
}
