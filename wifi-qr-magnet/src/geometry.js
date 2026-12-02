// Reine Geometrie-Funktionen: Umriss, QR-Module, Magnettaschen, Exporte.
import * as THREE from 'three';
import qrcode from 'qrcode-generator';
import { zipSync, strToU8 } from 'fflate';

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

/** Größte Modulgröße, bei der das QR inkl. Ruhezone mit Randabstand in den Umriss passt. */
export function fitModuleSize(p, n) {
  const poly = outline(p, p.margin);
  if (!poly.length) return 0.1;
  const fits = ms => {
    const hs = ((n + 2 * p.quiet) * ms) / 2;
    return [[hs, hs], [-hs, hs], [-hs, -hs], [hs, -hs]].every(c => pointInPoly(c, poly));
  };
  let lo = 0.05, hi = 5;
  if (!fits(lo)) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  return Math.floor(lo * 100) / 100;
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

export function build(p) {
  const warnings = [];
  const text = wifiString(p);
  const qr = makeQR(text, p.ecc);
  const auto = fitModuleSize(p, qr.n);
  const ms = p.autoSize ? auto : p.moduleSize;
  const total = (qr.n + 2 * p.quiet) * ms;

  // Passt das QR?
  const poly = outline(p, p.margin);
  const hs = total / 2;
  if (!poly.length || ![[hs, hs], [-hs, hs], [-hs, -hs], [hs, -hs]].every(c => pointInPoly(c, poly)))
    warnings.push('QR-Code ragt über den Rand – Modulgröße verkleinern, Form vergrößern oder Randabstand senken.');
  if (ms < 0.8) warnings.push(`Module sind nur ${ms.toFixed(2)} mm groß – mit 0,4-mm-Düse schwer druckbar/scanbar. Form größer oder weniger Text/ECC „L“ wählen.`);

  // Basis: unten Schicht mit Taschen, oben Vollschicht
  const baseT = p.baseThickness;
  const mags = magnetCenters(p);
  const pocketD = Math.min(p.magDepth, Math.max(baseT - 0.4, 0));
  if (p.magnet && p.magDepth > baseT - 0.4) warnings.push('Magnettasche zu tief für die Basisdicke – wurde begrenzt (min. 0,4 mm Deckschicht).');

  const shape = new THREE.Shape(outline(p, 0).map(([x, y]) => new THREE.Vector2(x, y)));
  const inner = outline(p, 0.8);
  const rad = (p.magDiameter + p.magTolerance) / 2;
  for (const [cx, cy] of mags) {
    const path = new THREE.Path();
    path.absarc(cx, cy, rad, 0, Math.PI * 2, true);
    shape.holes.push(path);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      if (!pointInPoly([cx + rad * Math.cos(a), cy + rad * Math.sin(a)], inner)) {
        warnings.push('Eine Magnettasche liegt zu nah am Rand oder außerhalb der Form.'); break;
      }
    }
  }

  const parts = [];
  if (mags.length && pocketD > 0) {
    const low = new THREE.ExtrudeGeometry(shape, { depth: pocketD, bevelEnabled: false, curveSegments: 24 });
    const high = new THREE.ExtrudeGeometry(new THREE.Shape(outline(p, 0).map(([x, y]) => new THREE.Vector2(x, y))),
      { depth: baseT - pocketD, bevelEnabled: false });
    parts.push(soupFromGeometry(low), soupFromGeometry(high, pocketD));
  } else {
    const g = new THREE.ExtrudeGeometry(shape, { depth: baseT, bevelEnabled: false });
    parts.push(soupFromGeometry(g));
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
    boxSoup(c0 * ms - off, off - (r1 + 1) * ms, baseT, (c1 + 1) * ms - off, off - r0 * ms, baseT + p.qrHeight));
  const qrSoup = concat(qrParts);

  return { base, qr: qrSoup, info: { n: qr.n, ms, auto, total, text, modules: boxes.length }, warnings };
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

export function to3MF(base, qrSoup, baseColor, qrColor) {
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
<basematerials id="1"><base name="Basis" displaycolor="${baseColor.toUpperCase()}FF"/><base name="QR" displaycolor="${qrColor.toUpperCase()}FF"/></basematerials>
${meshXml(base, 2, 'Basis', 0)}${meshXml(qrSoup, 3, 'QR-Code', 1)}
</resources><build><item objectid="2"/><item objectid="3"/></build></model>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  };
  return new Blob([zipSync(files)], { type: 'model/3mf' });
}
