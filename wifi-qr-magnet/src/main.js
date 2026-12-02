import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { build, shiftToEdge, toBinarySTL, to3MF } from './geometry.js';
import { FONTS, setCustomFont, customName } from './fonts.js';

const DEFAULTS = {
  ssid: 'Mein-WLAN', password: 'geheimes-passwort', enc: 'WPA', hidden: false, ecc: 'M',
  type: 'rrect', width: 60, height: 60, exponent: 4,
  radiusAll: 8, perCorner: false, rTR: 8, rTL: 8, rBL: 8, rBR: 8,
  baseThickness: 3, qrHeight: 0.8, margin: 3, quiet: 2, autoSize: true, moduleSize: 1.0, qrX: 0, qrY: 0,
  magnet: true, magCount: 1, magDiameter: 10, magTolerance: 0.2, magDepth: 2.2, magSpacingX: 30, magSpacingY: 30,
  nfc: false, nfcMode: 'back', nfcShape: 'round', nfcDiameter: 25, nfcWidth: 38, nfcHeight: 22, nfcRadius: 2, nfcRot: 0,
  nfcThickness: 0.6, nfcTolerance: 0.3, nfcFloor: 0.8, nfcX: 0, nfcY: 0, xray: false,
  frame: false, frameW: 1.2, frameGap: 0.5, frameR: 4, frameH: 0.8,
  textHeight: 0.8, textLayout: 'below', textGap: 3, textAuto: true, textMs: 1.0,
  t1Text: '', t1Size: 7, t1Font: 'interBold', t1X: 0, t1Y: -22,
  t2Text: '', t2Size: 5, t2Font: 'interReg', t2X: 0, t2Y: -30,
  t3Text: '', t3Size: 5, t3Font: 'interReg', t3X: 0, t3Y: -36,
  frameColor: '#111111', textColor: '#111111',
  baseColor: '#f4f4f4', qrColor: '#111111',
};
const PRESETS = {
  'Abgerundetes Quadrat': { type: 'rrect', width: 60, height: 60, radiusAll: 8, perCorner: false },
  'Eckig': { type: 'rrect', width: 60, height: 60, radiusAll: 0, perCorner: false },
  'Kreis': { type: 'circle', width: 70 },
  'Oval': { type: 'ellipse', width: 80, height: 60 },
  'Superellipse (Squircle)': { type: 'superellipse', width: 65, height: 65, exponent: 4 },
  'Visitenkarte': { type: 'rrect', width: 85, height: 55, radiusAll: 3, perCorner: false },
  'Blatt (2 Ecken rund)': { type: 'rrect', width: 60, height: 60, perCorner: true, rTR: 20, rTL: 0, rBL: 20, rBR: 0 },
};

let P = { ...DEFAULTS };
try { Object.assign(P, JSON.parse(localStorage.getItem('wqm') || '{}')); } catch {}

/* ---------- UI ---------- */
const $ = id => document.getElementById(id);
// Abschnitte: Titel, Farbpunkt, optionaler Ein/Aus-Schalter (toggle), Kurzinfo (sum), Zeilen.
// Zeilen: [key, kind, label, ...] oder ['-', 'sub', 'Zwischenüberschrift']
const FONT_NAMES = Object.fromEntries(Object.entries(FONTS).map(([k, v]) => [k, v.name]));
const SECTIONS = [
  { id: 'wifi', title: 'WLAN-Zugang', color: '#3b82f6', open: true,
    sum: p => `${p.ssid || '–'} · ${{ WPA: 'WPA', WEP: 'WEP', nopass: 'offen' }[p.enc]}`,
    rows: [
      ['ssid', 'text', 'Netzwerkname (SSID)'],
      ['password', 'text', 'Passwort', null, p => p.enc !== 'nopass'],
      ['enc', ['WPA', 'WEP', 'nopass'], 'Verschlüsselung', { WPA: 'WPA/WPA2/WPA3', WEP: 'WEP', nopass: 'Offen (kein Passwort)' }],
      ['hidden', 'bool', 'Verstecktes Netzwerk'],
    ] },
  { id: 'shape', title: 'Form & Größe', color: '#f59e0b', open: true,
    sum: p => `${{ rrect: 'Rechteck', ellipse: 'Oval', circle: 'Kreis', superellipse: 'Superellipse' }[p.type]} · ${p.width}${p.type === 'circle' ? '' : '×' + p.height} mm · ${p.baseThickness} mm dick`,
    rows: [
      ['type', ['rrect', 'ellipse', 'circle', 'superellipse'], 'Grundform', { rrect: 'Rechteck (Ecken einstellbar)', ellipse: 'Oval', circle: 'Kreis', superellipse: 'Superellipse' }],
      ['width', 'num', 'Breite / Durchmesser (mm)', 20, 150, 1],
      ['height', 'num', 'Höhe (mm)', 20, 150, 1, p => p.type !== 'circle'],
      ['baseThickness', 'num', 'Dicke der Platte (mm)', 1, 10, 0.1],
      ['exponent', 'num', 'Exponent (2 = Oval, hoch = eckig)', 2, 12, 0.1, p => p.type === 'superellipse'],
      ['-', 'sub', 'Ecken', p => p.type === 'rrect'],
      ['radiusAll', 'num', 'Eckenradius (mm, 0 = eckig)', 0, 40, 0.5, p => p.type === 'rrect' && !p.perCorner],
      ['perCorner', 'bool', 'Ecken einzeln einstellen', p => p.type === 'rrect'],
      ['rTL', 'num', 'oben links', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
      ['rTR', 'num', 'oben rechts', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
      ['rBL', 'num', 'unten links', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
      ['rBR', 'num', 'unten rechts', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
    ] },
  { id: 'qr', title: 'QR-Code', color: '#111827', open: false,
    sum: p => `${p.qrX || p.qrY ? `versetzt ${p.qrX}/${p.qrY} mm · ` : 'mittig · '}Korrektur ${p.ecc} · ${p.autoSize ? 'automatisch groß' : p.moduleSize + ' mm Module'} · ${p.qrHeight} mm hoch`,
    rows: [
      ['-', 'sub', 'Position auf der Platte', p => !qrAuto(p)],
      ['qrAutoNote', 'note', 'Position und Größe ergeben sich automatisch aus dem Text-Layout (Karte „Text“). Dort „Frei positionieren“ wählen, um selbst zu schieben.', null, p => qrAuto(p)],
      ['qrX', 'num', 'Verschieben links ◂ ▸ rechts (mm)', -75, 75, 0.5, p => !qrAuto(p)],
      ['qrY', 'num', 'Verschieben unten ▾ ▴ oben (mm)', -75, 75, 0.5, p => !qrAuto(p)],
      ['qrCenter', 'btns', '', [['◂ Links (max. Größe)', p => { p.qrX = shiftToEdge(qOf(p), -1); }], ['Mitte', p => { p.qrX = 0; p.qrY = 0; }], ['Rechts (max. Größe) ▸', p => { p.qrX = shiftToEdge(qOf(p), 1); }]], p => !qrAuto(p)],
      ['qrCenterY', 'btns', '', [['▴ Oben (max. Größe)', p => { p.qrY = shiftToEdge(qOf(p), 1, 'y'); }], ['▾ Unten (max. Größe)', p => { p.qrY = shiftToEdge(qOf(p), -1, 'y'); }]], p => !qrAuto(p)],
      ['-', 'sub', 'Größe & Aufbau'],
      ['qrHeight', 'num', 'Höhe der Module (mm)', 0.2, 3, 0.1],
      ['margin', 'num', 'Abstand zum Rand (mm)', 0, 15, 0.5],
      ['quiet', 'num', 'Ruhezone (Module)', 1, 6, 1],
      ['autoSize', 'bool', 'QR automatisch maximal groß'],
      ['moduleSize', 'num', 'Modulgröße manuell (mm)', 0.4, 3, 0.05, p => !p.autoSize],
      ['ecc', ['L', 'M', 'Q', 'H'], 'Fehlerkorrektur', { L: 'L – kleinstes QR', M: 'M – Standard', Q: 'Q', H: 'H – robust, größer' }],
    ] },
  { id: 'frame', title: 'Rahmen um den QR-Code', color: '#6366f1', toggle: 'frame', open: false,
    sum: p => p.frame ? `${p.frameW} mm breit · ${p.frameH} mm hoch · Radius ${p.frameR} mm` : 'aus',
    rows: [
      ['frameW', 'num', 'Linienstärke (mm)', 0.4, 5, 0.1],
      ['frameGap', 'num', 'Abstand zur Ruhezone (mm)', 0, 6, 0.1],
      ['frameR', 'num', 'Eckenradius außen (mm)', 0, 20, 0.5],
      ['frameH', 'num', 'Höhe des Rahmens (mm)', 0.2, 3, 0.1],
    ] },
  { id: 'text', title: 'Text', color: '#a855f7', open: false,
    sum: p => [p.t1Text, p.t2Text, p.t3Text].filter(Boolean).join(' · ') || 'kein Text',
    rows: [
      ['textLayout', ['below', 'above', 'right', 'left', 'manual'], 'Anordnung zum QR-Code (QR bleibt maximal groß)', { below: 'Text unter dem QR-Code', above: 'Text über dem QR-Code', right: 'Text rechts vom QR-Code', left: 'Text links vom QR-Code', manual: 'Frei positionieren' }],
      ['textGap', 'num', 'Abstand QR-Code ↔ Text (mm)', 0, 15, 0.5, p => p.textLayout !== 'manual'],
      ['textAuto', 'bool', 'Schrift automatisch verkleinern, damit der QR-Code groß genug bleibt', p => p.textLayout !== 'manual'],
      ['textMs', 'num', 'Mindest-Modulgröße des QR-Codes (mm)', 0.6, 2, 0.05, p => p.textLayout !== 'manual' && p.textAuto && p.autoSize],
      ['textHeight', 'num', 'Texthöhe über der Platte (mm)', 0.2, 3, 0.1],
      ['-', 'sub', 'Text 1'],
      ['t1Text', 'text', 'Inhalt (leer = kein Text)'],
      ['t1Font', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => !!p.t1Text],
      ['t1Size', 'num', 'Schriftgröße (mm)', 2, 30, 0.5, p => !!p.t1Text],
      ['t1X', 'num', 'Position X (mm)', -75, 75, 0.5, p => !!p.t1Text && p.textLayout === 'manual'],
      ['t1Y', 'num', 'Position Y (mm)', -75, 75, 0.5, p => !!p.t1Text && p.textLayout === 'manual'],
      ['-', 'sub', 'Text 2'],
      ['t2Text', 'text', 'Inhalt (leer = kein Text)'],
      ['t2Font', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => !!p.t2Text],
      ['t2Size', 'num', 'Schriftgröße (mm)', 2, 30, 0.5, p => !!p.t2Text],
      ['t2X', 'num', 'Position X (mm)', -75, 75, 0.5, p => !!p.t2Text && p.textLayout === 'manual'],
      ['t2Y', 'num', 'Position Y (mm)', -75, 75, 0.5, p => !!p.t2Text && p.textLayout === 'manual'],
      ['-', 'sub', 'Text 3'],
      ['t3Text', 'text', 'Inhalt (leer = kein Text)'],
      ['t3Font', Object.keys(FONTS), 'Schriftart', FONT_NAMES, p => !!p.t3Text],
      ['t3Size', 'num', 'Schriftgröße (mm)', 2, 30, 0.5, p => !!p.t3Text],
      ['t3X', 'num', 'Position X (mm)', -75, 75, 0.5, p => !!p.t3Text && p.textLayout === 'manual'],
      ['t3Y', 'num', 'Position Y (mm)', -75, 75, 0.5, p => !!p.t3Text && p.textLayout === 'manual'],
      ['-', 'sub', 'Eigene Schrift'],
      ['customFont', 'file', 'Schriftdatei laden (.ttf / .otf / .woff)'],
    ] },
  { id: 'magnet', title: 'Magnet', color: '#ef4444', toggle: 'magnet', open: false,
    sum: p => p.magnet ? `${p.magCount}× Ø${p.magDiameter} mm, ${p.magDepth} mm tief` : 'aus',
    rows: [
      ['magCount', ['1', '2', '4'], 'Anzahl', { 1: '1 (Mitte)', 2: '2 (nebeneinander)', 4: '4 (Ecken)' }],
      ['magDiameter', 'num', 'Durchmesser (mm)', 3, 30, 0.5],
      ['magDepth', 'num', 'Tiefe der Tasche (mm)', 0.5, 8, 0.1],
      ['magTolerance', 'num', 'Spiel (mm)', 0, 1, 0.05],
      ['magSpacingX', 'num', 'Abstand horizontal (mm)', 5, 120, 1, p => +p.magCount > 1],
      ['magSpacingY', 'num', 'Abstand vertikal (mm)', 5, 120, 1, p => +p.magCount === 4],
    ] },
  { id: 'nfc', title: 'NFC-Tag', color: '#14b8a6', toggle: 'nfc', open: false,
    sum: p => p.nfc ? `${p.nfcMode === 'back' ? 'Mulde hinten' : 'eingedruckt'} · ${p.nfcShape === 'round' ? 'Ø' + p.nfcDiameter : p.nfcWidth + '×' + p.nfcHeight} mm` : 'aus',
    rows: [
      ['nfcMode', ['back', 'embedded'], 'Einbau', { back: 'Mulde auf der Rückseite (aufkleben)', embedded: 'Eingedruckt (Druckpause, Tag einlegen)' }],
      ['-', 'sub', 'Größe des Tags'],
      ['nfcShape', ['round', 'rect'], 'Form', { round: 'Rund', rect: 'Rechteckig' }],
      ['nfcDiameter', 'num', 'Durchmesser (mm)', 10, 60, 0.5, p => p.nfcShape === 'round'],
      ['nfcWidth', 'num', 'Breite (mm)', 10, 90, 0.5, p => p.nfcShape === 'rect'],
      ['nfcHeight', 'num', 'Höhe (mm)', 10, 60, 0.5, p => p.nfcShape === 'rect'],
      ['nfcRadius', 'num', 'Eckenradius (mm)', 0, 10, 0.5, p => p.nfcShape === 'rect'],
      ['nfcRot', ['0', '90'], 'Drehung', { 0: '0°', 90: '90°' }, p => p.nfcShape === 'rect'],
      ['nfcThickness', 'num', 'Dicke inkl. Kleber (mm)', 0.2, 3, 0.05],
      ['nfcTolerance', 'num', 'Spiel (mm)', 0, 1, 0.05],
      ['nfcFloor', 'num', 'Bodenschicht unter dem Tag (mm)', 0.4, 4, 0.1, p => p.nfcMode === 'embedded'],
      ['-', 'sub', 'Position auf der Platte'],
      ['nfcX', 'num', 'X – links/rechts (mm)', -75, 75, 0.5],
      ['nfcY', 'num', 'Y – unten/oben (mm)', -75, 75, 0.5],
      ['xray', 'bool', 'Innenansicht (Platte transparent)'],
    ] },
  { id: 'colors', title: 'Farben', color: 'conic-gradient(#f4f4f4 0 50%, #111 0)', open: false,
    sum: () => 'für Vorschau und 3MF',
    rows: [
      ['baseColor', 'color', 'Platte'],
      ['qrColor', 'color', 'QR-Module'],
      ['frameColor', 'color', 'Rahmen'],
      ['textColor', 'color', 'Text'],
    ] },
];

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (e.className = v) : e.setAttribute(k, v);
  kids.forEach(k => e.append(k));
  return e;
}

const rows = [];
const cards = [];
const form = $('form');
const afterChange = () => { update(); syncUI(); };

// Schnellstart
const presetBar = el('div', { class: 'presets' });
for (const name of Object.keys(PRESETS)) {
  const b = el('button', { type: 'button' }, name);
  b.onclick = () => {
    const pr = PRESETS[name];
    Object.assign(P, pr);
    if (pr.radiusAll !== undefined) P.rTL = P.rTR = P.rBL = P.rBR = pr.radiusAll;
    afterChange();
  };
  presetBar.append(b);
}
form.append(el('div', { class: 'card quick' }, el('div', { class: 'head static' }, el('span', { class: 't' }, 'Schnellstart – Form wählen')), el('div', { class: 'body' }, presetBar)));

for (const s of SECTIONS) {
  const card = el('section', { class: 'card' + (s.open ? ' open' : '') });
  card.style.setProperty('--c', s.color);
  const head = el('div', { class: 'head', role: 'button', tabindex: '0', 'aria-expanded': String(!!s.open) });
  const dot = el('span', { class: 'dot' });
  const t = el('span', { class: 't' }, s.title);
  const sum = el('span', { class: 'sum' });
  const chev = el('span', { class: 'chev', 'aria-hidden': 'true' }, '›');
  head.append(dot, el('span', { class: 'tt' }, t, sum));
  let sw = null;
  if (s.toggle) {
    sw = el('input', { type: 'checkbox', class: 'switch', 'aria-label': s.title + ' aktivieren' });
    sw.onclick = e => e.stopPropagation();
    sw.onchange = () => { P[s.toggle] = sw.checked; if (sw.checked) card.classList.add('open'); afterChange(); };
    head.append(sw);
  }
  head.append(chev);
  const toggleOpen = () => { const o = card.classList.toggle('open'); head.setAttribute('aria-expanded', String(o)); };
  head.onclick = toggleOpen;
  head.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === head) { e.preventDefault(); toggleOpen(); } };
  const body = el('div', { class: 'body' });
  if (s.toggle) body.append(el('div', { class: 'offnote' }, `${s.title} ist ausgeschaltet – oben rechts aktivieren.`));
  const inner = el('div', { class: 'fields' });
  body.append(inner);

  for (const f of s.rows) {
    const [key, kind, label] = f;
    if (kind === 'note') {
      const r = el('div', { class: 'offnote', style: 'display:block;margin:10px 0' }, label);
      rows.push({ key, kind, input: null, row: r, showFn: f[4] });
      inner.append(r); continue;
    }
    if (kind === 'btns') {
      const bar = el('div', { class: 'presets', style: 'margin:6px 0' });
      f[3].forEach(([name, fn]) => { const b = el('button', { type: 'button' }, name); b.onclick = () => { fn(P); afterChange(); }; bar.append(b); });
      rows.push({ key, kind, input: null, row: bar, showFn: f[4] });
      inner.append(bar); continue;
    }
    if (kind === 'file') {
      const inp = el('input', { type: 'file', accept: '.ttf,.otf,.woff' });
      const note = el('div', { class: 'offnote', style: 'display:block' }, 'Hinweis: nur lokal, wird nicht gespeichert.');
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        try {
          setCustomFont(await f.arrayBuffer(), f.name);
          FONT_NAMES.custom = 'Eigene: ' + f.name;
          document.querySelectorAll('select').forEach(sel => { if (sel.dataset.fontSel && !sel.querySelector('option[value=custom]')) sel.append(el('option', { value: 'custom' }, FONT_NAMES.custom)); });
          for (const i of [1, 2, 3]) if (P[`t${i}Text`]) P[`t${i}Font`] = 'custom';
          afterChange();
        } catch (e) { note.textContent = 'Schrift konnte nicht gelesen werden: ' + e.message; }
      };
      const r = el('div', { class: 'row' }, el('span', {}, label), inp, note);
      rows.push({ key, kind, input: null, row: r, showFn: null });
      inner.append(r); continue;
    }
    if (kind === 'sub') {
      const r = el('h3', {}, label);
      rows.push({ key, kind, input: null, row: r, showFn: f[3] });
      inner.append(r); continue;
    }
    const row = el('label', { class: 'row' });
    let input, showFn = null;
    if (kind === 'text') {
      showFn = f[4];
      input = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false' });
      input.oninput = () => { P[key] = input.value; updateSummaries(); update(); };
      row.append(el('span', {}, label), input);
    } else if (kind === 'bool') {
      showFn = f[3];
      input = el('input', { type: 'checkbox' });
      input.onchange = () => { P[key] = input.checked; if (key === 'perCorner' && !input.checked) P.rTL = P.rTR = P.rBL = P.rBR = P.radiusAll; afterChange(); };
      row.classList.add('check'); row.append(input, el('span', {}, label));
    } else if (kind === 'color') {
      input = el('input', { type: 'color' });
      input.oninput = () => { P[key] = input.value; update(); };
      row.classList.add('check'); row.append(input, el('span', {}, label));
    } else if (kind === 'num') {
      const [, , , min, max, step, sf] = f; showFn = sf;
      const num = el('input', { type: 'number', min, max, step });
      const rng = el('input', { type: 'range', min, max, step });
      const set = v => { P[key] = +v; if (key === 'radiusAll') P.rTL = P.rTR = P.rBL = P.rBR = +v; update(); syncUI(); };
      num.oninput = () => { if (num.value !== '') set(num.value); };
      rng.oninput = () => set(rng.value);
      input = { num, rng };
      row.append(el('span', {}, label), el('div', { class: 'pair' }, rng, num));
    } else {
      const names = f[3]; showFn = f[4];
      input = el('select');
      if (key.endsWith('Font')) input.dataset.fontSel = '1';
      kind.forEach(o => input.append(el('option', { value: o }, names ? names[o] : o)));
      input.onchange = () => { P[key] = key === 'magCount' || key === 'nfcRot' ? +input.value : input.value; afterChange(); };
      row.append(el('span', {}, label), input);
    }
    rows.push({ key, kind, input, row, showFn });
    inner.append(row);
  }
  card.append(head, body);
  cards.push({ s, card, sum, sw });
  form.append(card);
}

function updateSummaries() { for (const { s, sum } of cards) sum.textContent = s.sum(P); }
function syncUI() {
  for (const { key, kind, input, row, showFn } of rows) {
    if (kind === 'num') { input.num.value = P[key]; input.rng.value = P[key]; }
    else if (kind === 'bool') input.checked = !!P[key];
    else if (kind !== 'sub' && kind !== 'btns' && kind !== 'file' && kind !== 'note') input.value = P[key];
    row.style.display = !showFn || showFn(P) ? '' : 'none';
  }
  for (const { s, card, sum, sw } of cards) {
    sum.textContent = s.sum(P);
    if (sw) { sw.checked = !!P[s.toggle]; card.classList.toggle('off', !P[s.toggle]); }
  }
}

/* ---------- 3D-Vorschau ---------- */
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2000);
camera.up.set(0, 0, 1);
camera.position.set(0, -90, 110);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.1));
const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(40, -60, 120); scene.add(dl);
const dl2 = new THREE.DirectionalLight(0xffffff, 0.6); dl2.position.set(-60, 40, -80); scene.add(dl2);
const grid = new THREE.GridHelper(300, 30, 0x888888, 0xcccccc); grid.rotation.x = Math.PI / 2; grid.position.z = -0.01;
grid.material.opacity = 0.25; grid.material.transparent = true; scene.add(grid);

let meshes = [];
function makeMesh(soup, color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(soup, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 }));
}

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
(function loop() { controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();

/* ---------- Update ---------- */
let model = null, timer = null, firstFit = true, lastDim = '', lastD = 0;
function update() {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 60);
}
const qrAuto = p => p.textLayout !== 'manual' && [p.t1Text, p.t2Text, p.t3Text].some(t => (t || '').trim());
function qOf(p) {
  const q = { ...p, radii: [p.rTR, p.rTL, p.rBL, p.rBR], magCount: +p.magCount };
  if (!p.perCorner) q.radii = [p.radiusAll, p.radiusAll, p.radiusAll, p.radiusAll];
  return q;
}
function rebuild() {
  try { localStorage.setItem('wqm', JSON.stringify(P)); } catch {}
  const q = qOf(P);
  const warn = $('warn'), info = $('info');
  try {
    model = build(q);
  } catch (e) {
    warn.textContent = 'Fehler: ' + e.message; warn.style.display = 'block';
    return;
  }
  meshes.forEach(m => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
  meshes = [makeMesh(model.base, P.baseColor), makeMesh(model.qr, P.qrColor)];
  if (model.frameSoup.length) meshes.push(makeMesh(model.frameSoup, P.frameColor));
  if (model.textSoup.length) meshes.push(makeMesh(model.textSoup, P.textColor));
  if (P.nfc && P.xray) {
    meshes[0].material.transparent = true; meshes[0].material.opacity = 0.35; meshes[0].material.depthWrite = false;
    meshes.push(makeMesh(model.nfcSoup, '#18c5d8'));
  } else if (P.nfc && P.nfcMode === 'back') meshes.push(makeMesh(model.nfcSoup, '#18c5d8'));
  meshes.forEach(m => scene.add(m));
  const i = model.info;
  info.innerHTML = `QR: ${i.n}×${i.n} Module · Modulgröße <b>${i.ms.toFixed(2)} mm</b> · QR-Fläche ${i.total.toFixed(1)} mm · ${i.modules} Quader`;
  if (model.nfc && model.nfc.mode === 'embedded') info.innerHTML += `<br>NFC: Druck <b>bei Z = ${model.nfc.z1.toFixed(2)} mm pausieren</b> (Hohlraum ${model.nfc.z0.toFixed(2)}–${model.nfc.z1.toFixed(2)} mm), Tag einlegen, fortsetzen.`;
  warn.style.display = model.warnings.length ? 'block' : 'none';
  warn.innerHTML = model.warnings.map(w => '⚠ ' + w).join('<br>');
  const dim = P.width + 'x' + (P.type === 'circle' ? P.width : P.height);
  const dmax = Math.max(P.width, P.type === 'circle' ? P.width : P.height);
  if (firstFit) { frame(); firstFit = false; }
  else if (dim !== lastDim && lastD) camera.position.sub(controls.target).multiplyScalar(dmax / lastD).add(controls.target);
  lastD = dmax;
  lastDim = dim;
}
function frame() {
  const d = Math.max(P.width, P.height || P.width);
  controls.target.set(0, 0, 0);
  camera.position.set(0, -d * 1.5, d * 1.9);
}
$('btnFront').onclick = frame;
$('btnBack').onclick = () => { const d = Math.max(P.width, P.height || P.width); controls.target.set(0, 0, 0); camera.position.set(0, d * 0.5, -d * 2.2); };

/* ---------- Downloads ---------- */
function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const slug = () => (P.ssid || 'wlan').replace(/[^a-z0-9]+/gi, '_').slice(0, 24);
$('dl3mf').onclick = () => model && download(to3MF([{ name: 'Platte', soup: model.base, color: P.baseColor }, { name: 'QR-Code', soup: model.qr, color: P.qrColor }, { name: 'Rahmen', soup: model.frameSoup, color: P.frameColor }, { name: 'Text', soup: model.textSoup, color: P.textColor }]), `wifi-qr-${slug()}.3mf`);
$('dlBase').onclick = () => model && download(toBinarySTL(model.base), `wifi-qr-${slug()}-basis.stl`);
$('dlTxt').onclick = () => model && download(toBinarySTL(model.frameSoup, model.textSoup), `wifi-qr-${slug()}-rahmen-text.stl`);
$('dlQr').onclick = () => model && download(toBinarySTL(model.qr), `wifi-qr-${slug()}-qr.stl`);
$('dlAll').onclick = () => model && download(toBinarySTL(model.base, model.qr, model.frameSoup, model.textSoup), `wifi-qr-${slug()}.stl`);
$('reset').onclick = () => { P = { ...DEFAULTS }; syncUI(); update(); };

resize(); syncUI(); rebuild();
