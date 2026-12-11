// Arredi del caffè vintage: tavolo del set in cementine con gambe in ghisa da macchina da cucire,
// tavolo con scacchiera, secondo tavolo in cementine, sedie pieghevoli a doghe, panca verde salvia
// a X contro il muro, panca a cavalletto e portatovaglioli in legno.
// Tutto procedurale; geometria statica fusa per materiale (5 draw call).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BREW_TABLE, FLOOR_Y, ROOM, type EnvPart } from './layout';

// ---------------------------------------------------------------- utilità
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(4646);

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function M(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(s, s, s));
}

/** raccoglie geometrie (non indicizzate, con colore per vertice) da fondere in un'unica mesh */
class Batch {
  private geos: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation = 0xffffff) {
    let geo = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    geo.applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.clearGroups();
    this.geos.push(geo);
    return this;
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh {
    const m = new THREE.Mesh(mergeGeometries(this.geos, false)!, mat);
    m.name = name;
    m.matrixAutoUpdate = false;
    for (const g of this.geos) g.dispose();
    return m;
  }
}

/** box con UV "planari" in cm, venatura lungo l'asse più lungo del pezzo */
function woodBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const dims = [w, h, d];
  const ou = rand() * 4, ov = rand() * 4;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const axes = nx > 0.5 ? [2, 1] : ny > 0.5 ? [0, 2] : [0, 1];
    if (dims[axes[1]] > dims[axes[0]]) axes.reverse();
    const c = [p.getX(i), p.getY(i), p.getZ(i)];
    uv.setXY(i, c[axes[0]] / 90 + ou, c[axes[1]] / 90 + ov);
  }
  return g;
}

/** asta a sezione rettangolare tra due punti */
function seg(b: Batch, parent: THREE.Matrix4, a: THREE.Vector3, c: THREE.Vector3, sx: number, sz: number, color: THREE.ColorRepresentation) {
  const dir = c.clone().sub(a);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(a.clone().add(c).multiplyScalar(0.5), q, V(1, 1, 1));
  b.add(woodBox(sx, len, sz), parent.clone().multiply(m), color);
}

// ---------------------------------------------------------------- texture
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, x: c.getContext('2d')! };
}

function woodGrainTexture(): THREE.CanvasTexture {
  const { c, x } = canvas(512, 512);
  const r = rng(77);
  x.fillStyle = '#eeeae4';
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const y0 = r() * 512;
    const a = 0.03 + r() * 0.11;
    x.strokeStyle = r() < 0.7 ? `rgba(60,35,20,${a})` : `rgba(255,250,240,${a * 0.8})`;
    x.lineWidth = 0.6 + r() * 2.4;
    x.beginPath();
    const amp = 1 + r() * 5, f = 1 + Math.floor(r() * 3), ph = r() * 6.28;
    for (let px = -4; px <= 516; px += 8) {
      const py = y0 + Math.sin((px / 512) * Math.PI * 2 * f + ph) * amp;
      if (px < 0) x.moveTo(px, py); else x.lineTo(px, py);
    }
    x.stroke();
  }
  // nodi
  for (let k = 0; k < 5; k++) {
    const cx = r() * 512, cy = r() * 512;
    for (let j = 0; j < 7; j++) {
      x.strokeStyle = `rgba(55,30,15,${0.12 + j * 0.02})`;
      x.lineWidth = 1.2;
      x.beginPath();
      x.ellipse(cx, cy, 16 - j * 2, 5 - j * 0.6, 0, 0, Math.PI * 2);
      x.stroke();
    }
  }
  // usura chiara a macchie
  for (let i = 0; i < 1400; i++) {
    x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,20,10,0.08)';
    x.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const PAL = {
  // toni invecchiati e polverosi: meno saturi, un filo più scuri, così il set resta il soggetto
  red: '#a8443a', redDk: '#7a3c33', mustard: '#c99a3c', ochre: '#a8803e', teal: '#4f726b', tealDk: '#3a5550',
  cream: '#e6dcc4', creamDk: '#cfc2a6', ink: '#2c2522', grout: '#6a6058',
};

type Ctx = CanvasRenderingContext2D;
function rot4(x: Ctx, s: number, fn: () => void) {
  for (let i = 0; i < 4; i++) { x.save(); x.rotate((i * Math.PI) / 2); fn(); x.restore(); }
  void s;
}
function petal(x: Ctx, len: number, wid: number) {
  x.beginPath();
  x.moveTo(0, 0);
  x.quadraticCurveTo(wid, len * 0.5, 0, len);
  x.quadraticCurveTo(-wid, len * 0.5, 0, 0);
  x.fill();
}
function star(x: Ctx, n: number, ro: number, ri: number) {
  x.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const r = i % 2 ? ri : ro;
    x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
  x.fill();
}
function disc(x: Ctx, cx: number, cy: number, r: number, col: string) {
  x.fillStyle = col;
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
}

/** quattro motivi di cementina; il disegno si chiude sui bordi per formare cerchi tra piastrelle */
function drawMotif(x: Ctx, s: number, motif: number) {
  const h = s / 2;
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
  const mids = [[0, -h], [h, 0], [0, h], [-h, 0]];
  const line = (col: string, w: number) => { x.strokeStyle = col; x.lineWidth = s * w; };
  const ring = (cx: number, cy: number, r: number) => { x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke(); };
  x.save();
  x.beginPath(); x.rect(-h, -h, s, s); x.clip();
  if (motif === 0) {
    // rosso: rosone a 8 petali, quarti di cerchio teal agli angoli
    x.fillStyle = PAL.red; x.fillRect(-h, -h, s, s);
    for (const [cx, cy] of corners) {
      disc(x, cx, cy, s * 0.31, PAL.cream); disc(x, cx, cy, s * 0.27, PAL.teal);
      x.fillStyle = PAL.cream; x.globalAlpha = 0.7;
      for (let i = 0; i < 12; i++) { x.save(); x.translate(cx, cy); x.rotate((i * Math.PI) / 6); petal(x, s * 0.2, s * 0.045); x.restore(); }
      x.globalAlpha = 1;
      disc(x, cx, cy, s * 0.08, PAL.mustard); disc(x, cx, cy, s * 0.035, PAL.redDk);
    }
    for (const [cx, cy] of mids) {
      x.fillStyle = PAL.mustard;
      x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4); x.fillRect(-s * 0.075, -s * 0.075, s * 0.15, s * 0.15);
      x.fillStyle = PAL.redDk; x.fillRect(-s * 0.035, -s * 0.035, s * 0.07, s * 0.07); x.restore();
    }
    line(PAL.cream, 0.012); ring(0, 0, s * 0.385);
    line(PAL.mustard, 0.008); ring(0, 0, s * 0.355);
    x.fillStyle = PAL.cream; x.globalAlpha = 0.7;
    for (let i = 0; i < 8; i++) { x.save(); x.rotate((i * Math.PI) / 4); petal(x, s * 0.32, s * 0.1); x.restore(); }
    x.globalAlpha = 1;
    line(PAL.redDk, 0.006);
    for (let i = 0; i < 8; i++) { x.save(); x.rotate((i * Math.PI) / 4); x.beginPath(); x.moveTo(0, s * 0.08); x.lineTo(0, s * 0.27); x.stroke(); x.restore(); }
    x.fillStyle = PAL.teal;
    for (let i = 0; i < 8; i++) { x.save(); x.rotate((i * Math.PI) / 4 + Math.PI / 8); petal(x, s * 0.2, s * 0.04); x.restore(); }
    x.fillStyle = PAL.mustard;
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 + Math.PI / 8; disc(x, Math.cos(a) * s * 0.3, Math.sin(a) * s * 0.3, s * 0.018, PAL.mustard); }
    disc(x, 0, 0, s * 0.1, PAL.mustard); disc(x, 0, 0, s * 0.06, PAL.redDk); disc(x, 0, 0, s * 0.025, PAL.cream);
  } else if (motif === 1) {
    // senape: stella a 4 punte rossa, mezzi cerchi sui lati
    x.fillStyle = PAL.mustard; x.fillRect(-h, -h, s, s);
    for (const [cx, cy] of mids) { disc(x, cx, cy, s * 0.15, PAL.red); disc(x, cx, cy, s * 0.1, PAL.cream); disc(x, cx, cy, s * 0.05, PAL.teal); }
    for (const [cx, cy] of corners) { disc(x, cx, cy, s * 0.16, PAL.teal); line(PAL.cream, 0.01); ring(cx, cy, s * 0.12); disc(x, cx, cy, s * 0.05, PAL.mustard); }
    line(PAL.redDk, 0.014);
    x.strokeRect(-h + s * 0.04, -h + s * 0.04, s * 0.92, s * 0.92);
    x.fillStyle = PAL.redDk;
    x.save(); x.rotate(Math.PI / 4); star(x, 4, s * 0.46, s * 0.15); x.restore();
    x.fillStyle = PAL.red;
    x.save(); x.rotate(Math.PI / 4); star(x, 4, s * 0.42, s * 0.12); x.restore();
    x.fillStyle = PAL.cream; x.globalAlpha = 0.7; star(x, 4, s * 0.3, s * 0.09); x.globalAlpha = 1;
    x.fillStyle = PAL.red; star(x, 4, s * 0.22, s * 0.07);
    x.fillStyle = PAL.cream;
    rot4(x, s, () => { x.save(); x.rotate(Math.PI / 4); x.beginPath(); x.ellipse(0, -s * 0.22, s * 0.03, s * 0.06, 0, 0, Math.PI * 2); x.fill(); x.restore(); });
    x.save(); x.rotate(Math.PI / 4); x.fillStyle = PAL.teal; x.fillRect(-s * 0.06, -s * 0.06, s * 0.12, s * 0.12); x.restore();
    disc(x, 0, 0, s * 0.03, PAL.mustard);
    rot4(x, s, () => { disc(x, s * 0.3, s * 0.3, s * 0.02, PAL.red); });
  } else if (motif === 2) {
    // crema: reticolo di archi teal, fiore senape al centro
    x.fillStyle = PAL.cream; x.fillRect(-h, -h, s, s);
    line(PAL.teal, 0.075);
    for (const [cx, cy] of corners) ring(cx, cy, h);
    line(PAL.red, 0.014);
    for (const [cx, cy] of corners) { ring(cx, cy, h - s * 0.065); ring(cx, cy, h + s * 0.065); }
    x.fillStyle = PAL.mustard;
    for (let i = 0; i < 4; i++) { x.save(); x.rotate((i * Math.PI) / 2 + Math.PI / 4); petal(x, s * 0.21, s * 0.085); x.restore(); }
    x.fillStyle = PAL.teal;
    for (let i = 0; i < 4; i++) { x.save(); x.rotate((i * Math.PI) / 2); petal(x, s * 0.13, s * 0.035); x.restore(); }
    disc(x, 0, 0, s * 0.06, PAL.red); disc(x, 0, 0, s * 0.025, PAL.cream);
    for (const [cx, cy] of mids) { disc(x, cx, cy, s * 0.075, PAL.red); disc(x, cx, cy, s * 0.03, PAL.mustard); }
    for (const [cx, cy] of corners) { disc(x, cx, cy, s * 0.11, PAL.mustard); disc(x, cx, cy, s * 0.06, PAL.red); }
  } else {
    // teal: stella a 8 punte crema, angoli senape
    x.fillStyle = PAL.teal; x.fillRect(-h, -h, s, s);
    for (const [cx, cy] of corners) { disc(x, cx, cy, s * 0.21, PAL.cream); disc(x, cx, cy, s * 0.18, PAL.mustard); disc(x, cx, cy, s * 0.1, PAL.red); }
    x.fillStyle = PAL.cream;
    x.fillRect(-s * 0.26, -s * 0.26, s * 0.52, s * 0.52);
    x.save(); x.rotate(Math.PI / 4); x.fillRect(-s * 0.26, -s * 0.26, s * 0.52, s * 0.52); x.restore();
    x.fillStyle = PAL.tealDk; star(x, 8, s * 0.23, s * 0.13);
    x.fillStyle = PAL.cream; star(x, 8, s * 0.15, s * 0.09);
    disc(x, 0, 0, s * 0.08, PAL.red); disc(x, 0, 0, s * 0.035, PAL.mustard);
    line(PAL.cream, 0.01); x.strokeRect(-h + s * 0.035, -h + s * 0.035, s * 0.93, s * 0.93);
    for (const [cx, cy] of mids) { x.fillStyle = PAL.cream; x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4); x.fillRect(-s * 0.05, -s * 0.05, s * 0.1, s * 0.1); x.restore(); }
  }
  x.restore();
}

/** grana del cemento: rumore fine + macchie a bassa frequenza su tutta la regione */
function cementNoise(x: Ctx, R: { x: number; y: number; w: number; h: number }, r: () => number) {
  const img = x.getImageData(R.x, R.y, R.w, R.h);
  const d = img.data;
  const blobs = Array.from({ length: 18 }, () => [r() * R.w, r() * R.h, 30 + r() * 120, (r() - 0.5) * 22]);
  for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) {
    let v = (r() - 0.5) * 14;
    for (const [bx, by, br, bv] of blobs) { const dx = i - bx, dy = j - by; const q = 1 - (dx * dx + dy * dy) / (br * br); if (q > 0) v += bv * q; }
    const k = (j * R.w + i) * 4;
    d[k] += v; d[k + 1] += v * 0.95; d[k + 2] += v * 0.85;
  }
  x.putImageData(img, R.x, R.y);
}

/** usura: velature, puntinatura, graffi, sbeccature */
function wear(x: Ctx, X: number, Y: number, w: number, h: number, r: () => number, amount = 1) {
  x.save();
  x.beginPath(); x.rect(X, Y, w, h); x.clip();
  for (let i = 0; i < 3; i++) {
    const g = x.createRadialGradient(X + r() * w, Y + r() * h, 0, X + r() * w, Y + r() * h, w * (0.3 + r() * 0.6));
    g.addColorStop(0, `rgba(240,228,205,${(0.05 + r() * 0.12) * amount})`);
    g.addColorStop(1, 'rgba(240,228,205,0)');
    x.fillStyle = g; x.fillRect(X, Y, w, h);
  }
  const n = Math.floor(w * h * 0.012 * amount);
  for (let i = 0; i < n; i++) {
    x.fillStyle = r() < 0.55 ? `rgba(255,245,225,${0.1 + r() * 0.25})` : `rgba(30,20,15,${0.08 + r() * 0.2})`;
    const sz = 0.6 + r() * 1.6;
    x.fillRect(X + r() * w, Y + r() * h, sz, sz);
  }
  x.lineWidth = 0.7;
  for (let i = 0; i < 3 * amount; i++) {
    x.strokeStyle = `rgba(250,240,220,${0.12 + r() * 0.18})`;
    const sx = X + r() * w, sy = Y + r() * h, a = r() * Math.PI;
    const l = 8 + r() * 30;
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke();
  }
  x.restore();
}

// atlante 1024²: tavolo del set (7×5 cementine) in alto; tavolo teal (5×4) e scacchiera in basso
const ATLAS = 1024;
const BREW_TILE = 14; // cm
const BREW_COLS = 7, BREW_ROWS = 5;
const R_BREW = { x: 0, y: 0, w: 980, h: 700 };
const R_TEAL = { x: 0, y: 720, w: 350, h: 280 };
const R_CHESS = { x: 372, y: 712, w: 350, h: 300 };

function tileGrid(x: Ctx, b: Ctx, R: { x: number; y: number; w: number; h: number }, cols: number, rows: number, pick: (i: number, j: number) => number, r: () => number) {
  const s = R.w / cols;
  x.fillStyle = PAL.grout; x.fillRect(R.x, R.y, R.w, R.h);
  b.fillStyle = '#000'; b.fillRect(R.x, R.y, R.w, R.h);
  const g = Math.max(1.5, s * 0.022);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const X = R.x + i * s, Y = R.y + j * s;
    x.save();
    x.beginPath(); x.rect(X + g, Y + g, s - 2 * g, s - 2 * g); x.clip();
    x.translate(X + s / 2, Y + s / 2);
    // orientamento casuale a 90° per rompere la ripetizione
    x.rotate(Math.floor(r() * 4) * (Math.PI / 2));
    drawMotif(x, s, pick(i, j));
    x.restore();
    // leggera variazione di tono per piastrella
    x.fillStyle = r() < 0.5 ? `rgba(255,240,215,${r() * 0.09})` : `rgba(40,20,10,${r() * 0.09})`;
    x.fillRect(X + g, Y + g, s - 2 * g, s - 2 * g);
    // velo di polvere: abbassa il contrasto interno del disegno
    x.fillStyle = `rgba(214,200,178,${0.14 + r() * 0.05})`;
    x.fillRect(X + g, Y + g, s - 2 * g, s - 2 * g);
    wear(x, X + g, Y + g, s - 2 * g, s - 2 * g, r);
    // sbeccature sugli spigoli
    if (r() < 0.35) {
      const cx = X + g + (r() < 0.5 ? 0 : s - 2 * g), cy = Y + g + r() * (s - 2 * g);
      x.fillStyle = PAL.grout; x.beginPath();
      x.moveTo(cx, cy - 3); x.lineTo(cx + (cx > X + s / 2 ? -3 : 3), cy); x.lineTo(cx, cy + 4); x.fill();
    }
    b.fillStyle = '#fff'; b.fillRect(X + g + 0.5, Y + g + 0.5, s - 2 * g - 1, s - 2 * g - 1);
  }
}

function topsAtlas(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const { c, x } = canvas(ATLAS, ATLAS);
  const bc = canvas(ATLAS, ATLAS);
  const b = bc.x;
  const r = rng(1902);
  x.fillStyle = '#5a3a24'; x.fillRect(0, 0, ATLAS, ATLAS);
  b.fillStyle = '#fff'; b.fillRect(0, 0, ATLAS, ATLAS);
  tileGrid(x, b, R_BREW, BREW_COLS, BREW_ROWS, (i, j) => ((i + j) % 2 ? 1 : 0), r);
  tileGrid(x, b, R_TEAL, 5, 4, (i, j) => ((i + j) % 2 ? 2 : 3), r);
  cementNoise(x, R_BREW, r);
  cementNoise(x, R_TEAL, r);
  // tavolo in legno con scacchiera intarsiata
  const C = R_CHESS;
  x.save();
  x.beginPath(); x.rect(C.x, C.y, C.w, C.h); x.clip();
  x.fillStyle = '#7a4a2a'; x.fillRect(C.x, C.y, C.w, C.h);
  for (let i = 0; i < 140; i++) {
    const y0 = C.y + r() * C.h;
    x.strokeStyle = r() < 0.7 ? `rgba(50,25,12,${0.08 + r() * 0.15})` : `rgba(210,150,100,${0.06 + r() * 0.1})`;
    x.lineWidth = 0.5 + r() * 2;
    x.beginPath(); x.moveTo(C.x, y0);
    x.bezierCurveTo(C.x + C.w * 0.3, y0 + (r() - 0.5) * 8, C.x + C.w * 0.7, y0 + (r() - 0.5) * 8, C.x + C.w, y0 + (r() - 0.5) * 6);
    x.stroke();
  }
  // macchie e aloni di tazze
  for (let i = 0; i < 4; i++) {
    x.strokeStyle = `rgba(40,20,8,${0.1 + r() * 0.12})`; x.lineWidth = 1.5;
    x.beginPath(); x.arc(C.x + 30 + r() * (C.w - 60), C.y + 30 + r() * (C.h - 60), 18 + r() * 6, r() * 6, 4 + r() * 2.2); x.stroke();
  }
  const bs = 160, sq = bs / 8;
  const bx = C.x + C.w * 0.38 - bs / 2, by = C.y + C.h / 2 - bs / 2;
  x.fillStyle = '#2a1a10'; x.fillRect(bx - 6, by - 6, bs + 12, bs + 12);
  x.fillStyle = '#d9b98c'; x.fillRect(bx - 3, by - 3, bs + 6, bs + 6);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    x.fillStyle = (i + j) % 2 ? '#1d1a17' : '#ece4d2';
    x.fillRect(bx + i * sq, by + j * sq, sq, sq);
  }
  wear(x, bx - 6, by - 6, bs + 12, bs + 12, r, 0.6);
  b.fillStyle = '#9a9a9a'; b.strokeStyle = '#7a7a7a'; b.lineWidth = 2;
  b.strokeRect(bx - 4, by - 4, bs + 8, bs + 8);
  x.restore();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(bc.c);
  bump.anisotropy = 4;
  return { map, bump };
}

/** piano orizzontale a y=0 che mappa una regione dell'atlante */
function topPlane(w: number, d: number, R: { x: number; y: number; w: number; h: number }): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, (R.x + u * R.w) / ATLAS, 1 - (R.y + (1 - v) * R.h) / ATLAS);
  }
  return g;
}

// ---------------------------------------------------------------- ghisa
/** fianco traforato da macchina da cucire, nel piano XY (x = larghezza, y da 0 al colmo), estruso in z */
function sewingFrame(width: number, height: number, curveSegments = 8): THREE.ExtrudeGeometry {
  const sx = width / 58, sy = height / 72;
  const P = (x: number, y: number) => new THREE.Vector2(x * sx, y * sy);
  const outer = new THREE.Shape();
  const mv = (s: THREE.Path, x: number, y: number) => s.moveTo(x * sx, y * sy);
  const ln = (s: THREE.Path, x: number, y: number) => s.lineTo(x * sx, y * sy);
  const bz = (s: THREE.Path, a: number, b: number, c: number, d: number, e: number, f: number) => s.bezierCurveTo(a * sx, b * sy, c * sx, d * sy, e * sx, f * sy);
  mv(outer, -29, 0); ln(outer, -21, 0);
  outer.quadraticCurveTo(0, 8 * sy, 21 * sx, 0);
  ln(outer, 29, 0); ln(outer, 28, 5);
  bz(outer, 28, 18, 13, 24, 13, 34); ln(outer, 13, 44);
  bz(outer, 13, 54, 29, 58, 29, 66); ln(outer, 29, 72); ln(outer, -29, 72); ln(outer, -29, 66);
  bz(outer, -29, 58, -13, 54, -13, 44); ln(outer, -13, 34);
  bz(outer, -13, 24, -28, 18, -28, 5); outer.closePath();

  for (const k of [-1, 1]) {
    const lo = new THREE.Path();
    mv(lo, -2 * k, 9.5); ln(lo, -20 * k, 9.5); bz(lo, -20 * k, 18, -13 * k, 24, -9.5 * k, 28); ln(lo, -2 * k, 28); lo.closePath();
    outer.holes.push(lo);
    const up = new THREE.Path();
    mv(up, -2 * k, 48); ln(up, -2 * k, 68.5); ln(up, -24 * k, 68.5); bz(up, -24 * k, 62, -11 * k, 56, -6 * k, 48); up.closePath();
    outer.holes.push(up);
  }
  const waist = new THREE.Path();
  waist.absarc(0, 39 * sy, 3.4 * Math.min(sx, sy), 0, Math.PI * 2, false);
  outer.holes.push(waist);

  const shapes: THREE.Shape[] = [outer];
  // anelli e riccioli dentro i trafori, agganciati al montante centrale
  const ring = (cx: number, cy: number, r0: number, r1: number) => {
    const s = new THREE.Shape();
    s.absarc(cx * sx, cy * sy, r0 * Math.min(sx, sy), 0, Math.PI * 2, false);
    const h = new THREE.Path();
    h.absarc(cx * sx, cy * sy, r1 * Math.min(sx, sy), 0, Math.PI * 2, true);
    s.holes.push(h);
    shapes.push(s);
  };
  const bar = (x0: number, y0: number, x1: number, y1: number) => {
    const s = new THREE.Shape([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]);
    shapes.push(s);
  };
  for (const k of [-1, 1]) {
    ring(-11 * k, 61, 4.2, 2.7); bar(Math.min(-6.9 * k, -2 * k), 60.2, Math.max(-6.9 * k, -2 * k), 61.8);
    ring(-9.5 * k, 17, 3.6, 2.2); bar(Math.min(-5.9 * k, -2 * k), 16.2, Math.max(-5.9 * k, -2 * k), 17.8);
    ring(-17 * k, 66, 1.6, 0.8);
  }
  const g = new THREE.ExtrudeGeometry(shapes, {
    depth: 2.2, curveSegments, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.3, bevelSegments: 1,
  });
  g.translate(0, 0, -1.1);
  return g;
}

/** pedale a griglia della macchina da cucire, piano XZ, centrato */
function treadle(w: number, d: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const r = 2;
  s.moveTo(-w / 2 + r, -d / 2); s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  s.lineTo(w / 2, d / 2 - r); s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  s.lineTo(-w / 2 + r, d / 2); s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  s.lineTo(-w / 2, -d / 2 + r); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const cols = 6, rows = 3, gx = (w - 6) / cols, gy = (d - 6) / rows;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = -w / 2 + 3 + i * gx + 0.8, y0 = -d / 2 + 3 + j * gy + 0.8;
    const hw = gx - 1.6, hh = gy - 1.6;
    const h = new THREE.Path();
    h.moveTo(x0 + hw / 2, y0); h.quadraticCurveTo(x0 + hw, y0, x0 + hw, y0 + hh / 2);
    h.quadraticCurveTo(x0 + hw, y0 + hh, x0 + hw / 2, y0 + hh); h.quadraticCurveTo(x0, y0 + hh, x0, y0 + hh / 2);
    h.quadraticCurveTo(x0, y0, x0 + hw / 2, y0);
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 1.1, curveSegments: 3, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------- colori
const IRON = 0x1d2a24;
const IRON_RED = 0x7a241b;
const WOOD_DARK = 0x4a2c1a;
const WOOD_RIM = 0x3a2215;
const WOOD_CHAIR = 0xa8713f;
const WOOD_TRESTLE = 0x744a2b;
const WOOD_CADDY = 0x7a4b2a;
const SAGE = 0x8c9c7c;
const SAGE_DK = 0x77876a;

// ---------------------------------------------------------------- pezzi
interface TableOpts {
  cx: number; cz: number; w: number; d: number; rim: number; region: { x: number; y: number; w: number; h: number };
  innerW: number; innerD: number; flywheel?: boolean; rimColor?: number;
  /** grembiule: altezza e rientro dal bordo (cm) */
  apronH?: number; apronInset?: number; bodyColor?: number;
}

/** tavolo con piano (piastrelle/intarsio dall'atlante), cornice in legno, fianchi in ghisa */
function table(o: TableOpts, tops: Batch, wood: Batch, iron: Batch, frameGeo: THREE.BufferGeometry) {
  const { cx, cz, w, d } = o;
  const T = BREW_TABLE.thickness;
  const rimC = o.rimColor ?? WOOD_RIM;
  tops.add(topPlane(o.innerW, o.innerD, o.region), M(cx, 0, cz));
  // cornice: leggermente in rilievo, angoli a 45° simulati con sovrapposizione
  const rimX = (w - o.innerW) / 2, rimZ = (d - o.innerD) / 2;
  wood.add(woodBox(w, T + 0.25, rimZ), M(cx, -T / 2 + 0.125, cz - d / 2 + rimZ / 2), rimC);
  wood.add(woodBox(w, T + 0.25, rimZ), M(cx, -T / 2 + 0.125, cz + d / 2 - rimZ / 2), rimC);
  wood.add(woodBox(rimX, T + 0.25, d - 2 * rimZ), M(cx - w / 2 + rimX / 2, -T / 2 + 0.125, cz), rimC);
  wood.add(woodBox(rimX, T + 0.25, d - 2 * rimZ), M(cx + w / 2 - rimX / 2, -T / 2 + 0.125, cz), rimC);
  // fondo del piano e modanatura
  const bodyC = o.bodyColor ?? WOOD_DARK;
  wood.add(woodBox(w - 1, T - 0.6, d - 1), M(cx, -T / 2 - 0.3, cz), bodyC);
  wood.add(woodBox(w - 3, 1.2, d - 3), M(cx, -T - 0.6, cz), rimC);
  // grembiule
  const ah = o.apronH ?? 7, inset = o.apronInset ?? 7, ay = -T - 1.2 - ah / 2;
  wood.add(woodBox(w - 2 * inset, ah, 2), M(cx, ay, cz - d / 2 + inset), bodyC);
  wood.add(woodBox(w - 2 * inset, ah, 2), M(cx, ay, cz + d / 2 - inset), bodyC);
  wood.add(woodBox(2, ah, d - 2 * inset), M(cx - w / 2 + inset, ay, cz), bodyC);
  wood.add(woodBox(2, ah, d - 2 * inset), M(cx + w / 2 - inset, ay, cz), bodyC);
  // fianchi in ghisa
  const frameTop = ay - ah / 2;
  const fx = w / 2 - Math.min(12, w * 0.14);
  for (const k of [-1, 1]) iron.add(frameGeo, M(cx + k * fx, FLOOR_Y, cz, 0, Math.PI / 2, 0), IRON);
  // piastre di attacco sotto il grembiule
  for (const k of [-1, 1]) iron.add(woodBox(5, 1, d - 2 * inset - 4), M(cx + k * fx, frameTop - 0.5, cz), IRON);
  const span = 2 * fx;
  const fh = frameTop - FLOOR_Y;
  // tirante e asse del pedale
  iron.add(new THREE.CylinderGeometry(1.1, 1.1, span, 10, 1, true), M(cx, FLOOR_Y + fh * 0.392, cz, 0, 0, Math.PI / 2), IRON);
  iron.add(new THREE.CylinderGeometry(0.9, 0.9, span, 8, 1, true), M(cx, FLOOR_Y + 8, cz - 2, 0, 0, Math.PI / 2), IRON);
  iron.add(treadle(Math.min(48, span - 16), 26), M(cx, FLOOR_Y + 7.5, cz + 4, 0.14, 0, 0), IRON);
  if (o.flywheel) {
    const wx = cx + fx - 5;
    const wy = FLOOR_Y + fh * 0.52;
    const R = 15;
    const wm = M(wx, wy, cz + 3, 0, Math.PI / 2, 0);
    iron.add(new THREE.TorusGeometry(R, 1.3, 6, 40), wm, IRON);
    iron.add(new THREE.CylinderGeometry(2.6, 2.6, 4, 14), wm.clone().multiply(M(0, 0, 0, Math.PI / 2, 0, 0)), IRON);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      seg(iron, wm, V(Math.cos(a) * 2, Math.sin(a) * 2, 0), V(Math.cos(a) * (R - 0.8), Math.sin(a) * (R - 0.8), 0), 1.1, 0.9, IRON);
    }
    // biella dal pedale alla ruota
    seg(iron, new THREE.Matrix4(), V(wx, FLOOR_Y + 8, cz + 12), V(wx, wy - 2, cz + 3 + 4), 0.9, 0.9, IRON);
  }
}

/** sedia pieghevole a doghe; origine a terra, seduta verso +z locale */
function chair(wood: Batch, iron: Batch, m: THREE.Matrix4, frame: number, slat: number) {
  const th = Math.atan2(26, 88);
  for (const k of [-1, 1]) {
    // montanti anteriori che diventano schienale
    seg(iron, m, V(19 * k, 0, 10), V(19 * k, 88, -16), 2, 2.4, frame);
    // gambe posteriori che reggono il fronte della seduta
    seg(iron, m, V(16.8 * k, 0, -20), V(16.8 * k, 44, 29), 1.8, 2.2, frame);
    // longheroni della seduta
    seg(iron, m, V(18 * k, 43.2, -4), V(18 * k, 43.2, 31), 1.6, 2.4, frame);
    // piedini
    wood.add(woodBox(2.6, 1, 3.4), m.clone().multiply(M(19 * k, 0.5, 10)), 0x1a1512);
    wood.add(woodBox(2.4, 1, 3.4), m.clone().multiply(M(16.8 * k, 0.5, -20)), 0x1a1512);
  }
  seg(iron, m, V(-17, 9, -15.5), V(17, 9, -15.5), 1.6, 1.6, frame);
  seg(iron, m, V(-19, 30, 1.1), V(19, 30, 1.1), 1.4, 1.4, frame);
  for (let i = 0; i < 5; i++) {
    wood.add(woodBox(37, 1.8, 5.8), m.clone().multiply(M(0, 45.2, -1 + i * 7, 0, 0, 0)), slat);
  }
  for (const y of [63, 71.5, 80]) {
    const z = 10 - (26 * y) / 88 - 1.6;
    wood.add(woodBox(40, 6.4, 1.6), m.clone().multiply(M(0, y, z, -th, 0, 0)), slat);
  }
}

/** panca verde salvia con schienale a X; origine a terra al centro, fronte verso +z */
function sageBench(wood: Batch, m: THREE.Matrix4, L: number) {
  const A = (g: THREE.BufferGeometry, mm: THREE.Matrix4, c: number = SAGE) => wood.add(g, m.clone().multiply(mm), c);
  const hx = L / 2 - 4;
  for (const z of [-11, 1, 13]) A(woodBox(L, 3, 11), M(0, 43.5, z + 0.5), z === 1 ? SAGE_DK : SAGE);
  for (const k of [-1, 1]) {
    A(woodBox(5, 42, 5), M(k * hx, 21, 16));
    A(woodBox(5, 92, 5), M(k * hx, 46, -17));
    // bracciolo con montantino tornito (squadrato)
    A(woodBox(6, 3, 42), M(k * (hx + 1), 64, 0));
    A(woodBox(3.5, 20, 3.5), M(k * hx, 53, 17));
    A(woodBox(4, 4, 34), M(k * hx, 12, 0), SAGE_DK);
  }
  // posti centrali
  for (const x of [-L / 6, L / 6]) { A(woodBox(4, 92, 4), M(x, 46, -17)); A(woodBox(4, 42, 4), M(x, 21, 15)); }
  A(woodBox(L, 6, 3), M(0, 38.5, 17));
  A(woodBox(L, 6, 3), M(0, 38.5, -16));
  A(woodBox(L - 8, 4, 4), M(0, 12, 0), SAGE_DK);
  // schienale: traversi e croci
  A(woodBox(L + 2, 5, 4), M(0, 90, -17));
  A(woodBox(L - 6, 4, 3), M(0, 80, -17.5));
  A(woodBox(L - 6, 4, 3), M(0, 52, -17.5));
  const xs = [-hx, -L / 6, L / 6, hx];
  for (let i = 0; i < 3; i++) {
    const x0 = xs[i] + 3, x1 = xs[i + 1] - 3;
    seg(wood, m, V(x0, 54, -17.5), V(x1, 78, -17.5), 3, 2.4, SAGE);
    seg(wood, m, V(x0, 78, -17.5), V(x1, 54, -17.5), 3, 2.4, SAGE);
  }
}

/** panca a cavalletto in legno, lungo x locale */
function trestleBench(wood: Batch, m: THREE.Matrix4, L: number) {
  wood.add(woodBox(L, 4, 28), m.clone().multiply(M(0, 44, 0)), WOOD_TRESTLE);
  wood.add(woodBox(L - 6, 1.2, 26), m.clone().multiply(M(0, 41.4, 0)), 0x5a3820);
  for (const k of [-1, 1]) {
    const x = k * (L / 2 - 12);
    seg(wood, m, V(x, 0, -17), V(x, 42, 11), 4, 5, WOOD_TRESTLE);
    seg(wood, m, V(x, 0, 17), V(x, 42, -11), 4, 5, WOOD_TRESTLE);
    wood.add(woodBox(5, 5, 24), m.clone().multiply(M(x, 39.5, 0)), WOOD_TRESTLE);
  }
  wood.add(woodBox(L - 22, 4, 4), m.clone().multiply(M(0, 21, 0)), WOOD_TRESTLE);
}

/** portatovaglioli in legno con maniglia, tovaglioli piegati */
function caddy(wood: Batch, paper: Batch, iron: Batch, m: THREE.Matrix4) {
  const A = (g: THREE.BufferGeometry, mm: THREE.Matrix4, c: number = WOOD_CADDY) => wood.add(g, m.clone().multiply(mm), c);
  A(woodBox(17, 1, 11), M(0, 0.5, 0));
  for (const k of [-1, 1]) { A(woodBox(17, 7, 0.9), M(0, 3.5, k * 5.05)); A(woodBox(0.9, 7, 9.2), M(k * 8.05, 3.5, 0)); }
  // tavola centrale con maniglia (due spalle e traverso)
  for (const k of [-1, 1]) A(woodBox(4, 15, 0.9), M(k * 6.5, 7.5, 0));
  A(woodBox(17, 3, 0.9), M(0, 14.5, 0));
  A(woodBox(9, 1.6, 0.9), M(0, 9.2, 0), 0x6a3f22);
  // tovaglioli
  const r = rng(Math.floor(m.elements[12] * 13));
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) {
    paper.add(new THREE.BoxGeometry(6.8, 9.5, 0.9), m.clone().multiply(M(-3.6 + i * 0.4, 5.6, k * (2.6 + i * 0.9 - 0.9), (r() - 0.5) * 0.15 + k * 0.1, 0, (r() - 0.5) * 0.12)));
  }
  // posate (stecche metalliche)
  for (let i = 0; i < 4; i++) iron.add(new THREE.BoxGeometry(0.5, 13, 0.25), m.clone().multiply(M(3 + i * 0.9, 7.5, -2.6 + (i % 2) * 0.5, -0.12 + i * 0.04, 0, (i - 1.5) * 0.08)), 0xb8b2a8);
  // vasetto (spezie) accanto
  paper.add(new THREE.CylinderGeometry(1.8, 1.8, 5, 12), m.clone().multiply(M(4.2, 3.6, 2.6)), 0x9a3020);
}

// ---------------------------------------------------------------- factory
export function createFurniture(): EnvPart {
  const group = new THREE.Group();
  group.name = 'furniture';

  const brewTop = new Batch(), tops = new Batch(), wood = new Batch(), iron = new Batch(), paper = new Batch();
  const frameH = -BREW_TABLE.thickness - 1.2 - 7 - FLOOR_Y; // dal pavimento al fondo del grembiule (tavoli di sfondo)
  const BREW_APRON = 6;
  const brewFrameH = -BREW_TABLE.thickness - 1.2 - BREW_APRON - FLOOR_Y;

  // 1) tavolo del set
  const B = BREW_TABLE;
  const innerW = BREW_COLS * BREW_TILE, innerD = BREW_ROWS * BREW_TILE;
  table({ cx: B.cx, cz: B.cz, w: B.w, d: B.d, rim: 3, region: R_BREW, innerW, innerD, flywheel: true,
    rimColor: 0x5a3a26, bodyColor: 0x5a3a26, apronH: BREW_APRON, apronInset: 10 }, brewTop, wood, iron,
    sewingFrame(58, brewFrameH, 10));

  const bgFrame = sewingFrame(48, frameH, 6);
  // 2) tavolo in cementine teal davanti alla panca
  table({ cx: 92, cz: -102, w: 80, d: 65, rim: 2.5, region: R_TEAL, innerW: 75, innerD: 60 }, tops, wood, iron, bgFrame);
  // 3) tavolo in legno con scacchiera, a sinistra del pilastro
  table({ cx: -168, cz: -92, w: 75, d: 65, rim: 2.5, region: R_CHESS, innerW: 70, innerD: 60, rimColor: 0x4a2c18, flywheel: true }, tops, wood, iron, bgFrame);

  // panca verde contro il muro di fondo
  // schienale (z locale -19.5) a 2 cm dal muro di fondo
  sageBench(wood, M(82, FLOOR_Y, ROOM.zBack + 2 + 19.5), 150);
  // panca a cavalletto vicino alla vetrata
  trestleBench(wood, M(170, FLOOR_Y, -20, 0, Math.PI / 2, 0), 112);

  // sedie pieghevoli
  const chairs: [number, number, number, number, number][] = [
    [140, -90, -Math.PI / 2 - (20 * Math.PI) / 180, IRON, WOOD_CHAIR],
    [52, -124, Math.PI / 2 - 0.45, IRON, 0x9c6638],
    [-165, -42, Math.PI + 0.15, IRON_RED, WOOD_CHAIR],
    [-222, -96, Math.PI / 2 + 0.1, IRON, 0x8e5c33],
    [-86, 10, Math.PI / 2 + 0.2, IRON_RED, WOOD_CHAIR],
  ];
  for (const [x, z, ry, fc, sc] of chairs) chair(wood, iron, M(x, FLOOR_Y, z, 0, ry, 0), fc, sc);

  // portatovaglioli
  caddy(wood, paper, iron, M(104, 0, -118, 0, 0.25, 0));
  caddy(wood, paper, iron, M(-140, 0, -110, 0, -0.4, 0));

  // ---------------------------------------------------------------- materiali e mesh
  const atlas = topsAtlas();
  const topMat = new THREE.MeshPhysicalMaterial({
    map: atlas.map, color: 0xe8ddd0, bumpMap: atlas.bump, bumpScale: 1.2, roughness: 0.48, metalness: 0,
    clearcoat: 0.35, clearcoatRoughness: 0.42,
  });
  // piani dei tavoli di sfondo: piu' opachi del piano del set (niente clearcoat)
  const bgTopMat = new THREE.MeshStandardMaterial({
    map: atlas.map, color: 0xd8cbbd, bumpMap: atlas.bump, bumpScale: 1.2, roughness: 0.6, metalness: 0,
  });
  const woodMat = new THREE.MeshStandardMaterial({ map: woodGrainTexture(), vertexColors: true, roughness: 0.72, metalness: 0 });
  const ironMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.55 });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xf3efe6, vertexColors: true, roughness: 0.92 });

  const brew = brewTop.mesh(topMat, 'brew-table-top');
  brew.receiveShadow = true;
  group.add(brew, tops.mesh(bgTopMat, 'table-tops'), wood.mesh(woodMat, 'wood'), iron.mesh(ironMat, 'cast-iron'), paper.mesh(paperMat, 'napkins'));
  for (const c of group.children) c.updateMatrix();

  return { group };
}
