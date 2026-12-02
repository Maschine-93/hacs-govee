import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { build, toBinarySTL, to3MF } from './geometry.js';

const DEFAULTS = {
  ssid: 'Mein-WLAN', password: 'geheimes-passwort', enc: 'WPA', hidden: false, ecc: 'M',
  type: 'rrect', width: 60, height: 60, exponent: 4,
  radiusAll: 8, perCorner: false, rTR: 8, rTL: 8, rBL: 8, rBR: 8,
  baseThickness: 3, qrHeight: 0.8, margin: 3, quiet: 2, autoSize: true, moduleSize: 1.0,
  magnet: true, magCount: 1, magDiameter: 10, magTolerance: 0.2, magDepth: 2.2, magSpacingX: 30, magSpacingY: 30,
  nfc: false, nfcMode: 'back', nfcShape: 'round', nfcDiameter: 25, nfcWidth: 38, nfcHeight: 22, nfcRadius: 2, nfcRot: 0,
  nfcThickness: 0.6, nfcTolerance: 0.3, nfcFloor: 0.8, nfcX: 0, nfcY: 0, xray: false,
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
const fields = [
  ['Zugangsdaten', [
    ['ssid', 'text', 'Netzwerkname (SSID)'],
    ['password', 'text', 'Passwort'],
    ['enc', ['WPA', 'WEP', 'nopass'], 'Verschlüsselung', { WPA: 'WPA/WPA2/WPA3', WEP: 'WEP', nopass: 'Offen' }],
    ['hidden', 'bool', 'Verstecktes Netzwerk'],
    ['ecc', ['L', 'M', 'Q', 'H'], 'Fehlerkorrektur', { L: 'L – kleinstes QR', M: 'M – Standard', Q: 'Q', H: 'H – robust, größer' }],
  ]],
  ['Form', [
    ['type', ['rrect', 'ellipse', 'circle', 'superellipse'], 'Grundform', { rrect: 'Rechteck (Ecken einstellbar)', ellipse: 'Oval', circle: 'Kreis', superellipse: 'Superellipse' }],
    ['width', 'num', 'Breite / Durchmesser (mm)', 20, 150, 1],
    ['height', 'num', 'Höhe (mm)', 20, 150, 1, p => p.type === 'rrect' || p.type === 'ellipse' || p.type === 'superellipse'],
    ['exponent', 'num', 'Exponent (2 = Oval, hoch = eckig)', 2, 12, 0.1, p => p.type === 'superellipse'],
    ['radiusAll', 'num', 'Eckenradius (mm, 0 = eckig)', 0, 40, 0.5, p => p.type === 'rrect' && !p.perCorner],
    ['perCorner', 'bool', 'Ecken einzeln einstellen', p => p.type === 'rrect'],
    ['rTL', 'num', 'Radius oben links', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
    ['rTR', 'num', 'Radius oben rechts', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
    ['rBL', 'num', 'Radius unten links', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
    ['rBR', 'num', 'Radius unten rechts', 0, 40, 0.5, p => p.type === 'rrect' && p.perCorner],
  ]],
  ['Dicke & QR', [
    ['baseThickness', 'num', 'Basisdicke (mm)', 1, 10, 0.1],
    ['qrHeight', 'num', 'QR-Höhe (mm)', 0.2, 3, 0.1],
    ['margin', 'num', 'Randabstand QR (mm)', 0, 15, 0.5],
    ['quiet', 'num', 'Ruhezone (Module)', 1, 6, 1],
    ['autoSize', 'bool', 'QR automatisch maximal groß'],
    ['moduleSize', 'num', 'Modulgröße manuell (mm)', 0.4, 3, 0.05, p => !p.autoSize],
  ]],
  ['Magnet', [
    ['magnet', 'bool', 'Magnettasche auf der Rückseite'],
    ['magCount', ['1', '2', '4'], 'Anzahl', { 1: '1 (Mitte)', 2: '2 (nebeneinander)', 4: '4 (Ecken)' }, p => p.magnet],
    ['magDiameter', 'num', 'Magnet-Durchmesser (mm)', 3, 30, 0.5, p => p.magnet],
    ['magTolerance', 'num', 'Spiel (mm)', 0, 1, 0.05, p => p.magnet],
    ['magDepth', 'num', 'Taschentiefe (mm)', 0.5, 8, 0.1, p => p.magnet],
    ['magSpacingX', 'num', 'Abstand horizontal (mm)', 5, 120, 1, p => p.magnet && +p.magCount > 1],
    ['magSpacingY', 'num', 'Abstand vertikal (mm)', 5, 120, 1, p => p.magnet && +p.magCount === 4],
  ]],
  ['NFC-Tag', [
    ['nfc', 'bool', 'NFC-Tag vorsehen'],
    ['nfcMode', ['back', 'embedded'], 'Einbau', { back: 'Mulde auf der Rückseite (aufkleben)', embedded: 'Eingedruckt (Druckpause, Tag einlegen)' }, p => p.nfc],
    ['nfcShape', ['round', 'rect'], 'Tag-Form', { round: 'Rund', rect: 'Rechteckig' }, p => p.nfc],
    ['nfcDiameter', 'num', 'Durchmesser (mm)', 10, 60, 0.5, p => p.nfc && p.nfcShape === 'round'],
    ['nfcWidth', 'num', 'Breite (mm)', 10, 90, 0.5, p => p.nfc && p.nfcShape === 'rect'],
    ['nfcHeight', 'num', 'Höhe (mm)', 10, 60, 0.5, p => p.nfc && p.nfcShape === 'rect'],
    ['nfcRadius', 'num', 'Eckenradius Tag (mm)', 0, 10, 0.5, p => p.nfc && p.nfcShape === 'rect'],
    ['nfcRot', ['0', '90'], 'Drehung', { 0: '0°', 90: '90°' }, p => p.nfc && p.nfcShape === 'rect'],
    ['nfcThickness', 'num', 'Tag-Dicke inkl. Kleber (mm)', 0.2, 3, 0.05, p => p.nfc],
    ['nfcTolerance', 'num', 'Spiel (mm)', 0, 1, 0.05, p => p.nfc],
    ['nfcFloor', 'num', 'Bodenschicht unter Tag (mm)', 0.4, 4, 0.1, p => p.nfc && p.nfcMode === 'embedded'],
    ['nfcX', 'num', 'Position X (mm)', -75, 75, 0.5, p => p.nfc],
    ['nfcY', 'num', 'Position Y (mm)', -75, 75, 0.5, p => p.nfc],
    ['xray', 'bool', 'Innenansicht (Basis transparent)', p => p.nfc],
  ]],
  ['Farben (Vorschau & 3MF)', [
    ['baseColor', 'color', 'Basis'],
    ['qrColor', 'color', 'QR-Module'],
  ]],
];

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (e.className = v) : e.setAttribute(k, v);
  kids.forEach(k => e.append(k));
  return e;
}

const rows = [];
const form = $('form');

// Voreinstellungen
const presetBar = el('div', { class: 'presets' });
for (const name of Object.keys(PRESETS)) {
  const b = el('button', { type: 'button' }, name);
  b.onclick = () => {
    const pr = PRESETS[name];
    Object.assign(P, pr);
    if (pr.radiusAll !== undefined) { P.rTL = P.rTR = P.rBL = P.rBR = pr.radiusAll; }
    syncUI(); update();
  };
  presetBar.append(b);
}
form.append(el('h2', {}, 'Voreinstellungen'), presetBar);

for (const [title, list] of fields) {
  const sec = el('section', {}, el('h2', {}, title));
  for (const f of list) {
    const [key, kind, label] = f;
    const row = el('label', { class: 'row' });
    let input;
    let showFn = null;
    if (kind === 'text') {
      input = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false' });
      input.oninput = () => { P[key] = input.value; update(); };
      row.append(el('span', {}, label), input);
    } else if (kind === 'bool') {
      showFn = f[3];
      input = el('input', { type: 'checkbox' });
      input.onchange = () => { P[key] = input.checked; if (key === 'perCorner' && !input.checked) P.rTL = P.rTR = P.rBL = P.rBR = P.radiusAll; update(); syncUI(); };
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
    } else { // select
      const opts = kind; const names = f[3]; showFn = f[4];
      input = el('select');
      opts.forEach(o => input.append(el('option', { value: o }, names ? names[o] : o)));
      input.onchange = () => { P[key] = key === 'magCount' || key === 'nfcRot' ? +input.value : input.value; update(); syncUI(); };
      row.append(el('span', {}, label), input);
    }
    rows.push({ key, kind, input, row, showFn });
    sec.append(row);
  }
  form.append(sec);
}

function syncUI() {
  for (const { key, kind, input, row, showFn } of rows) {
    if (kind === 'num') { input.num.value = P[key]; input.rng.value = P[key]; }
    else if (kind === 'bool') input.checked = !!P[key];
    else input.value = P[key];
    row.style.display = !showFn || showFn(P) ? '' : 'none';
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
let model = null, timer = null, firstFit = true;
function update() {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 60);
}
function rebuild() {
  try { localStorage.setItem('wqm', JSON.stringify(P)); } catch {}
  const q = { ...P, radii: [P.rTR, P.rTL, P.rBL, P.rBR], magCount: +P.magCount };
  if (!P.perCorner) q.radii = [P.radiusAll, P.radiusAll, P.radiusAll, P.radiusAll];
  const warn = $('warn'), info = $('info');
  try {
    model = build(q);
  } catch (e) {
    warn.textContent = 'Fehler: ' + e.message; warn.style.display = 'block';
    return;
  }
  meshes.forEach(m => { scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
  meshes = [makeMesh(model.base, P.baseColor), makeMesh(model.qr, P.qrColor)];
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
  if (firstFit) { frame(); firstFit = false; }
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
$('dl3mf').onclick = () => model && download(to3MF(model.base, model.qr, P.baseColor, P.qrColor), `wifi-qr-${slug()}.3mf`);
$('dlBase').onclick = () => model && download(toBinarySTL(model.base), `wifi-qr-${slug()}-basis.stl`);
$('dlQr').onclick = () => model && download(toBinarySTL(model.qr), `wifi-qr-${slug()}-qr.stl`);
$('dlAll').onclick = () => model && download(toBinarySTL(model.base, model.qr), `wifi-qr-${slug()}.stl`);
$('reset').onclick = () => { P = { ...DEFAULTS }; syncUI(); update(); };

resize(); syncUI(); rebuild();
