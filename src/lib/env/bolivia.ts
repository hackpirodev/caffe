// Tocco boliviano nel caffè: aguayo andino (drappeggiato sulla panca salvia, arazzo sul muro di fondo,
// un aguayo piegato sul tavolo teal) e amaca chiquitana in cotone con pizzo e frange, appesa nell'angolo
// fondo-sinistra tra il muro sinistro e il fianco del pilastro.
// Texture procedurali originali su canvas (motivi tradizionali: rombos, zigzag, chakana, llamas).
// 4 draw call: aguayo (1), amaca tela+pizzo (1), corde dell'amaca (1), ferramenta/bacchetta (1).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BREW_TABLE, KEEP_CLEAR, PILLAR, ROOM, type EnvPart } from './layout';
import { weaveOverlay } from './canvas-noise';

// ───────────────────────── utilità ─────────────────────────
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
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** accumula geometrie (non indicizzate) con colore per vertice e le fonde in una mesh */
class Batch {
  geos: THREE.BufferGeometry[] = [];
  add(src: THREE.BufferGeometry, m?: THREE.Matrix4, color: THREE.ColorRepresentation = 0xffffff) {
    const g = src.index ? src.toNonIndexed() : src.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (m) g.applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geos.push(g);
    if (g !== src) src.dispose();
    return this;
  }
  mesh(mat: THREE.Material, name: string) {
    const m = new THREE.Mesh(mergeGeometries(this.geos, false)!, mat);
    for (const g of this.geos) g.dispose();
    this.geos = [];
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  }
}

/** superficie a griglia (nu × nv celle) con posizione e uv parametriche, normali lisce */
function surface(nu: number, nv: number, P: (u: number, v: number) => THREE.Vector3, UV: (u: number, v: number) => [number, number]) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    const p = P(u, v);
    pos.push(p.x, p.y, p.z);
    uv.push(...UV(u, v));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** cilindro sottile tra due punti */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, radial = 4, r2 = r) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r2, r, len, radial, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
  return g;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, x: c.getContext('2d')! };
}
function tex(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** grana di tessitura: trama/ordito, irregolarità di riga e "abrash" (variazione lenta di tinta) */
function weave(x: CanvasRenderingContext2D, X: number, Y: number, w: number, h: number, seed: number, strength = 1, period = 2) {
  // trama a tessera ripetuta in overlay: stesso effetto del vecchio loop per pixel, molto più veloce
  weaveOverlay(x, X, Y, w, h, strength, period, seed);
}

// ───────────────────────── aguayo ─────────────────────────
const AG = {
  fuchsia: '#d0145e', magenta: '#b0105a', scarlet: '#cf1420', red: '#a30f1a', orange: '#ec6012',
  yellow: '#f3c10e', green: '#128a3e', lime: '#6cb52a', turq: '#0f9fb0', purple: '#4f2380',
  black: '#17121a', white: '#efe6d2', pink: '#ee5c95', navy: '#1d2a6a',
};

const LLAMA = [
  '..X.......',
  '.XX.......',
  'XXX.......',
  '.XX.......',
  '.XX.......',
  '.XXXXXXX..',
  '.XXXXXXXXX',
  '.XXXXXXX..',
  '.X.X..X.X.',
  '.X.X..X.X.',
];
const CHAKANA = [
  '...XXX...',
  '...X.X...',
  '.XXX.XXX.',
  'XX.....XX',
  'X...X...X',
  'XX.....XX',
  '.XXX.XXX.',
  '...X.X...',
  '...XXX...',
];
const STAR = [
  '....X....',
  'X..XXX..X',
  '.XXX.XXX.',
  '.XX...XX.',
  'XX..X..XX',
  '.XX...XX.',
  '.XXX.XXX.',
  'X..XXX..X',
  '....X....',
];

function aguayoTexture(seed: number) {
  const S = 1024;
  const { c, x } = canvas(S, S);
  const r = rng(seed);
  const C = 4; // una "cella" di tessitura: 4 px

  const fill = (y: number, h: number, col: string) => { x.fillStyle = col; x.fillRect(0, y, S, h); };
  const cell = (i: number, j: number, y0: number, col: string, n = 1) => { x.fillStyle = col; x.fillRect(i * C, y0 + j * C, C * n, C); };
  const bitmap = (bm: string[], ci: number, y0: number, cj: number, col: string) => {
    for (let j = 0; j < bm.length; j++) for (let i = 0; i < bm[j].length; i++) if (bm[j][i] === 'X') cell(ci + i, cj + j, y0, col);
  };

  // gruppo di righine strette (separatori tra le fasce)
  const stripes = (y: number, seq: [string, number][]) => {
    for (const [col, h] of seq) { fill(y, h, col); y += h; }
    return y;
  };
  // riga "a scacchetti" (due colori alterni a ogni cella)
  const pebble = (y: number, a: string, b: string, rows = 2) => {
    for (let j = 0; j < rows; j++) for (let i = 0; i < S / C; i++) cell(i, j, y, (i + j) % 2 ? a : b);
    return y + rows * C;
  };
  // fascia larga (pampa) con lievi righine interne
  const pampa = (y: number, h: number, col: string, pin: string) => {
    fill(y, h, col);
    x.globalAlpha = 0.55;
    fill(y + Math.round(h * 0.28), 2, pin);
    fill(y + Math.round(h * 0.72), 2, pin);
    x.globalAlpha = 1;
    return y + h;
  };
  // zigzag su una fascia di "rows" celle
  const zigzag = (y: number, rows: number, bg: string, cols: string[]) => {
    fill(y, rows * C, bg);
    const P = (rows - 1) * 2;
    for (let i = 0; i < S / C; i++) {
      const k = i % P, j = k < rows ? k : P - k;
      cell(i, j, y, cols[Math.floor(i / P) % cols.length]);
      if (j + 1 < rows) cell(i, Math.min(rows - 1, j + 1), y, cols[Math.floor(i / P) % cols.length]);
    }
    return y + rows * C;
  };
  // pallay: rombi concentrici alternati a chakana / stelle, bordi a denti
  const pallayDiamonds = (y: number, rows: number, bg: string, palette: string[]) => {
    fill(y, rows * C, bg);
    const W = rows + 1; // passo del motivo (celle)
    const mid = (rows - 1) / 2;
    for (let i = 0; i < S / C; i++) {
      const t = Math.floor(i / W), ti = (i % W) - mid;
      for (let j = 0; j < rows; j++) {
        const dd = Math.abs(ti) + Math.abs(j - mid);
        if (dd > mid) continue;
        const ring = Math.floor(dd) % 3;
        if (ring === 0) cell(i, j, y, palette[(t + Math.floor(dd / 3)) % palette.length]);
        else if (ring === 1 && dd < 2) cell(i, j, y, AG.white);
      }
    }
    return y + rows * C;
  };
  const pallayFigures = (y: number, rows: number, bg: string, figCols: string[]) => {
    fill(y, rows * C, bg);
    // denti a gradino in alto e in basso
    for (let i = 0; i < S / C; i++) {
      if (i % 4 < 2) { cell(i, 0, y, figCols[0]); cell(i, rows - 1, y, figCols[0]); }
    }
    const step = 15;
    const n = Math.floor(S / C / step);
    for (let k = 0; k < n; k++) {
      const ci = k * step + 2;
      const top = Math.floor((rows - 10) / 2);
      const col = figCols[1 + (k % (figCols.length - 1))];
      if (k % 3 === 1) bitmap(CHAKANA, ci, y, top, col);
      else if (k % 3 === 2) bitmap(STAR, ci, y, top, col);
      else bitmap(LLAMA, ci, y, top, col);
    }
    return y + rows * C;
  };

  // metà superiore (0..512), poi specchiata
  let y = 0;
  y = stripes(y, [[AG.black, 8], [AG.red, 4], [AG.yellow, 4], [AG.green, 4], [AG.black, 4]]);
  y = pampa(y, 58, AG.fuchsia, AG.magenta);
  y = stripes(y, [[AG.black, 3], [AG.yellow, 5], [AG.green, 5], [AG.black, 3]]);
  y = pebble(y, AG.white, AG.purple);
  y = stripes(y, [[AG.black, 3], [AG.turq, 5], [AG.black, 3]]);
  y = pallayDiamonds(y, 13, AG.black, [AG.fuchsia, AG.yellow, AG.lime, AG.orange, AG.turq]);
  y = stripes(y, [[AG.black, 3], [AG.turq, 5], [AG.black, 3]]);
  y = pebble(y, AG.yellow, AG.red);
  y = stripes(y, [[AG.green, 5], [AG.black, 3]]);
  y = pampa(y, 46, AG.scarlet, AG.red);
  y = stripes(y, [[AG.black, 3], [AG.purple, 5], [AG.white, 3], [AG.purple, 5], [AG.black, 3]]);
  y = zigzag(y, 5, AG.green, [AG.yellow, AG.white, AG.pink, AG.orange]);
  y = stripes(y, [[AG.black, 3], [AG.yellow, 4], [AG.black, 3]]);
  y = pallayFigures(y, 14, AG.black, [AG.yellow, AG.white, AG.lime, AG.pink, AG.turq, AG.orange]);
  y = stripes(y, [[AG.black, 3], [AG.yellow, 4], [AG.black, 3]]);
  y = zigzag(y, 5, AG.purple, [AG.yellow, AG.lime, AG.pink, AG.white]);
  y = stripes(y, [[AG.black, 3], [AG.green, 5], [AG.black, 3]]);
  y = pampa(y, 40, AG.orange, '#c94a0c');
  y = stripes(y, [[AG.black, 3], [AG.pink, 4], [AG.black, 3]]);
  // fascia centrale (si completa specchiando)
  const centerStart = y;
  const centerRows = Math.ceil((512 - centerStart) / C);
  pallayDiamonds(centerStart, centerRows * 2, AG.red, [AG.yellow, AG.white, AG.lime, AG.turq]);
  // specchia la metà superiore sotto (centro escluso, già disegnato intero)
  x.save();
  x.translate(0, S);
  x.scale(1, -1);
  x.drawImage(c, 0, 0, S, centerStart, 0, 0, S, centerStart);
  x.restore();

  // le due metà del telaio cucite al centro: la destra è un filo sfalsata
  const tmp = canvas(S / 2, S);
  tmp.x.drawImage(c, S / 2, 0, S / 2, S, 0, 0, S / 2, S);
  x.drawImage(tmp.c, 0, 0, S / 2, S, S / 2, 3, S / 2, S);
  x.drawImage(tmp.c, 0, S - 3, S / 2, 3, S / 2, 0, S / 2, 3);
  // cucitura a zigzag
  x.fillStyle = AG.black;
  x.fillRect(S / 2 - 1, 0, 3, S);
  x.strokeStyle = AG.yellow; x.lineWidth = 1.5;
  x.beginPath();
  for (let j = 0; j <= S; j += 6) x.lineTo(S / 2 + (j % 12 ? -3 : 4), j);
  x.stroke();
  // bordo tubolare (k'ipa) sui lati
  x.fillStyle = AG.black; x.fillRect(0, 0, 6, S); x.fillRect(S - 6, 0, 6, S);
  x.fillStyle = AG.red; x.fillRect(2, 0, 2, S); x.fillRect(S - 4, 0, 2, S);

  weave(x, 0, 0, S, S, seed + 7, 1, 2);
  // qualche filo di trama più chiaro/scuro (irregolarità a mano)
  for (let k = 0; k < 40; k++) {
    x.globalAlpha = 0.08 + r() * 0.08;
    x.fillStyle = r() < 0.5 ? '#ffffff' : '#000000';
    x.fillRect(0, Math.floor(r() * S), S, 1);
  }
  x.globalAlpha = 1;
  return tex(c);
}

// ───────────────────────── amaca chiquitana ─────────────────────────
const HAM_BODY_H = 768; // righe 0..767: tela (larghezza dell'amaca); 768..1023: pizzo con frange (alpha)

function hammockTexture(seed: number) {
  const S = 1024;
  const { c, x } = canvas(S, S);
  const r = rng(seed);
  const CREAM = '#eadcbf';
  x.fillStyle = CREAM;
  x.fillRect(0, 0, S, HAM_BODY_H);
  // righe colorate lungo la lunghezza (parallele all'asse x della texture)
  const band = (y0: number, seq: [string, number][]) => {
    let y = y0;
    for (const [col, h] of seq) { if (col) { x.fillStyle = col; x.fillRect(0, y, S, h); } y += h; }
    return y;
  };
  const side: [string, number][] = [
    ['#b8121e', 10], ['', 6], ['#f0b80f', 7], ['', 4], ['#1d8a3c', 10], ['', 4], ['#1f4fa0', 7], ['', 6], ['#e8641a', 12], ['', 5], ['#b8121e', 5],
  ];
  const sideH = side.reduce((a, [, h]) => a + h, 0);
  band(70, side);
  // stessa sequenza specchiata sull'altro lato
  band(HAM_BODY_H - 70 - sideH, [...side].reverse());
  // fascia centrale con piccolo motivo a rombi
  const cy = HAM_BODY_H / 2;
  band(cy - 46, [['#1f4fa0', 6], ['', 5], ['#f0b80f', 4], ['', 5]]);
  band(cy + 26, [['', 5], ['#f0b80f', 4], ['', 5], ['#1f4fa0', 6]]);
  x.fillStyle = '#b8121e'; x.fillRect(0, cy - 26, S, 52);
  const cols = ['#f0b80f', '#efe4cc', '#1d8a3c', '#efe4cc'];
  for (let i = 0; i < S / 52; i++) {
    const cx = i * 52 + 26;
    x.fillStyle = cols[i % cols.length];
    x.beginPath(); x.moveTo(cx, cy - 20); x.lineTo(cx + 20, cy); x.lineTo(cx, cy + 20); x.lineTo(cx - 20, cy); x.closePath(); x.fill();
    x.fillStyle = '#b8121e';
    x.beginPath(); x.moveTo(cx, cy - 9); x.lineTo(cx + 9, cy); x.lineTo(cx, cy + 9); x.lineTo(cx - 9, cy); x.closePath(); x.fill();
  }
  // cimose
  x.fillStyle = '#d9cbb0'; x.fillRect(0, 0, S, 8); x.fillRect(0, HAM_BODY_H - 8, S, 8);
  weave(x, 0, 0, S, HAM_BODY_H, seed + 3, 1.15, 3);

  // pizzo all'uncinetto + frange (riga 768 = attaccatura al bordo della tela)
  const L0 = HAM_BODY_H;
  x.clearRect(0, L0, S, S - L0);
  // banda a filet (rete a quadretti con rombi pieni), poi smerlature e frange
  const MESH = 64, Q = 8;
  x.fillStyle = CREAM;
  x.fillRect(0, L0, S, MESH);
  x.globalCompositeOperation = 'destination-out';
  for (let j = 1; j < MESH / Q - 1; j++) for (let i = 0; i < S / Q; i++) {
    const di = Math.abs((i % 12) - 6), dj = Math.abs(j - 3.5);
    if (di + dj < 4.2 && di + dj > 1.8) continue; // rombo pieno del filet
    x.fillRect(i * Q + 2, L0 + j * Q + 2, Q - 4, Q - 4);
  }
  x.globalCompositeOperation = 'source-over';
  const P = 32;
  const tasselCols = ['#b8121e', '#f0b80f', '#1d8a3c', '#1f4fa0', '#e8641a'];
  for (let k = 0; k * P < S; k++) {
    const cx = k * P + P / 2, sy = L0 + MESH - 2;
    x.fillStyle = CREAM;
    x.beginPath(); x.arc(cx, sy, P / 2, 0, Math.PI); x.fill();
    x.globalCompositeOperation = 'destination-out';
    for (let a = 0; a < 4; a++) {
      const ang = ((a + 0.5) / 4) * Math.PI;
      x.beginPath(); x.arc(cx + Math.cos(ang) * 9, sy + Math.sin(ang) * 8, 3, 0, Math.PI * 2); x.fill();
    }
    x.globalCompositeOperation = 'source-over';
    for (let a = 0; a <= 6; a++) {
      const ang = (a / 6) * Math.PI;
      x.beginPath(); x.arc(cx + Math.cos(ang) * P / 2, sy + Math.sin(ang) * P / 2, 2.6, 0, Math.PI * 2); x.fill();
    }
    // frangia: ciuffo di fili che si apre un poco, una su tre colorata
    const ty = sy + P / 2;
    const len = 95 + r() * 30;
    const col = k % 3 === 1 ? tasselCols[Math.floor(k / 3) % tasselCols.length] : CREAM;
    x.strokeStyle = col; x.lineWidth = 2.4; x.lineCap = 'round';
    for (let f = -3; f <= 3; f++) {
      x.beginPath(); x.moveTo(cx + f * 0.8, ty + 8); x.quadraticCurveTo(cx + f * 1.2, ty + len * 0.5, cx + f * 2.2 + (r() - 0.5) * 2, ty + len - Math.abs(f) * 3); x.stroke();
    }
    x.fillStyle = col;
    x.beginPath(); x.ellipse(cx, ty + 6, 5, 7, 0, 0, Math.PI * 2); x.fill(); // testa della nappa
    x.fillStyle = col === CREAM ? '#b8121e' : CREAM; x.fillRect(cx - 5, ty + 11, 10, 3); // legatura
  }
  // grana anche sul pizzo
  weave(x, 0, L0, S, S - L0, seed + 11, 0.6, 2);
  return tex(c);
}

// ───────────────────────── factory ─────────────────────────
export function createBolivia(): EnvPart {
  const group = new THREE.Group();
  group.name = 'bolivia';
  const r = rng(591);

  const agTex = aguayoTexture(1234);
  const agMat = new THREE.MeshPhysicalMaterial({
    map: agTex, color: 0xd6d0cc, roughness: 0.9, metalness: 0, side: THREE.DoubleSide,
    sheen: 0.3, sheenRoughness: 0.75, sheenColor: new THREE.Color(0xffd6e4),
  });
  const aguayo = new Batch();

  // ── 1a) aguayo drappeggiato sulla panca salvia (centro x 82, z -153.5; schienale z ≈ -170, seduta y -31)
  {
    // profilo (z, y): sopra il traverso alto, giù davanti allo schienale, poi sulla seduta
    const prof: [number, number][] = [
      [-170.2, 16.9], [-169.2, 17.9], [-167.7, 17.2], [-167.0, 13.5], [-166.6, -4], [-166.4, -20],
      [-165.6, -27.8], [-163.2, -30.1], [-156, -30.4], [-147, -30.4], [-141.5, -30.2], [-139.8, -29.0],
    ];
    const cum = [0];
    for (let i = 1; i < prof.length; i++) cum.push(cum[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
    const total = cum[cum.length - 1];
    const at = (t: number) => {
      const s = t * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1]);
      const a = prof[i - 1], b = prof[i];
      const tz = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tz, ty);
      // normale verso l'esterno (davanti allo schienale: +z, sulla seduta: +y)
      return { z: a[0] + tz * f, y: a[1] + ty * f, nz: -ty / tl, ny: tz / tl };
    };
    const X0 = 92, X1 = 146;
    const ph1 = r() * 6, ph2 = r() * 6;
    const g = surface(26, 64, (u, v) => {
      const p = at(v);
      const xx = X0 + (X1 - X0) * u;
      const vertical = Math.abs(p.nz); // 1 sulle parti che pendono
      const edge = Math.min(u, 1 - u);
      // pieghe morbide: solo verso l'esterno (nessuna compenetrazione con il legno)
      const fold = (0.5 + 0.5 * Math.sin(u * 9.5 + ph1 + v * 2.2)) * (0.4 + 1.3 * vertical) + (0.5 + 0.5 * Math.sin(u * 23 + ph2)) * 0.35;
      const lift = 0.45 + fold + (edge < 0.08 ? (0.08 - edge) * 8 * (1 - vertical) : 0);
      const sag = vertical > 0.5 ? -(0.5 - 0.5 * Math.cos(u * Math.PI * 2)) * 0.6 * v : 0;
      return V(xx + (u - 0.5) * vertical * 1.5, p.y + p.ny * lift + sag, p.z + p.nz * lift);
    }, (u, v) => [0.03 + u * 0.44, 0.97 - v * 0.62]);
    aguayo.add(g);
  }

  // ── 1b) arazzo sul muro di fondo, sopra la lavagna (x 87..163, y 113..193)
  const TAP = { cx: 125, top: 193, w: 76, h: 80, z: ROOM.zBack };
  {
    const ph = r() * 6;
    const g = surface(28, 26, (u, v) => {
      const xx = TAP.cx + (u - 0.5) * TAP.w;
      const topness = 1 - v;
      // onde verticali dall'appoggio sulla bacchetta, più ampie in alto
      const wave = (0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 6 + ph)) * (0.5 + 0.9 * topness);
      const hem = (0.5 + 0.5 * Math.sin(u * 17 + ph)) * 0.9 * v * v;
      const yy = TAP.top - v * TAP.h + hem * 0.6 - (v > 0.98 ? 0 : 0);
      const z = TAP.z + 0.7 + wave * 1.1 + topness * 1.0;
      return V(xx, yy, z);
    }, (u, v) => [u, 1 - v]);
    aguayo.add(g);
    // risvolto sopra la bacchetta (tasca dell'arazzo)
    const g2 = surface(28, 3, (u, v) => {
      const a = v * Math.PI;
      return V(TAP.cx + (u - 0.5) * TAP.w, TAP.top + 1.8 + Math.sin(a) * 1.9, TAP.z + 3.2 - Math.cos(a) * 1.4);
    }, (u, v) => [u, 0.02 + v * 0.01]);
    aguayo.add(g2);
  }

  // ── 1c) aguayo piegato sul tavolo teal (centro 92, -102), lontano dal portatovaglioli (104, -118)
  {
    const fold = (w: number, h: number, d: number, m: THREE.Matrix4, uv0: [number, number]) => {
      const b = new THREE.BoxGeometry(w, h, d, 6, 2, 5);
      const p = b.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
        // bordi arrotondati e gonfi (stoffa ripiegata)
        const ex = Math.abs(px) / (w / 2), ez = Math.abs(pz) / (d / 2);
        const round = Math.max(ex, ez) ** 4;
        p.setY(i, py * (1 - 0.35 * round) + (py > 0 ? 0.4 * (1 - round) : 0));
      }
      const uv = b.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv0[0] + uv.getX(i) * 0.3, uv0[1] + uv.getY(i) * 0.22);
      b.computeVertexNormals();
      b.applyMatrix4(m);
      aguayo.add(b);
    };
    const base = new THREE.Matrix4().compose(V(111, 0, -90), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.38, 0)), V(1, 1, 1));
    fold(25, 2.6, 18, base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.3, 0)), [0.05, 0.62]);
    fold(23.5, 2.4, 17, base.clone().multiply(new THREE.Matrix4().compose(V(0.5, 3.8, -0.3), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.06, 0)), V(1, 1, 1))), [0.55, 0.3]);
  }

  // ── 1d) runner di aguayo lungo il bordo posteriore del tavolo del set (dietro il set, fuori da KEEP_CLEAR)
  const fringe: THREE.BufferGeometry[] = [];
  {
    const back = BREW_TABLE.cz - BREW_TABLE.d / 2; // z -43
    const front = Math.min(-25, KEEP_CLEAR.zMin - 3);
    const X0 = -36, X1 = 53;
    // profilo (z, y): piatto sulle cementine, sopra il bordo in legno (+0.25), poi giù oltre lo spigolo
    const prof: [number, number][] = [
      [front, 0.2], [back + 8, 0.2], [back + 4.3, 0.24], [back + 3.8, 0.45], [back + 0.8, 0.48], [back - 0.2, 0.2],
      [back - 0.55, -0.8], [back - 0.7, -4], [back - 0.65, -9],
    ];
    const cum = [0];
    for (let i = 1; i < prof.length; i++) cum.push(cum[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
    const total = cum[cum.length - 1];
    const at = (t: number) => {
      const sl = t * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < sl) i++;
      const f = (sl - cum[i - 1]) / (cum[i] - cum[i - 1]);
      const a = prof[i - 1], b = prof[i];
      const tz = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tz, ty);
      // il profilo va dal fronte verso il retro (-z): la normale esterna è a destra della tangente
      return { z: a[0] + tz * f, y: a[1] + ty * f, nz: ty / tl, ny: -tz / tl };
    };
    const ph = r() * 6;
    const g = surface(36, 14, (u, v) => {
      const p = at(v);
      const xx = X0 + (X1 - X0) * u;
      const hang = Math.abs(p.nz);
      // piccole grinze sul piano, pieghe morbide nel tratto che pende
      const wr = (0.5 + 0.5 * Math.sin(u * 31 + ph + v * 4)) * 0.1 * (1 - hang) + (0.5 + 0.5 * Math.sin(u * 13 + ph * 2)) * 0.9 * hang * Math.min(1, (0.2 - p.y) / 3 + 0.2);
      const edgeWave = v < 0.02 ? Math.sin(u * 19 + ph) * 0.3 : 0; // orlo anteriore appena irregolare
      return V(xx, p.y + p.ny * wr, p.z + p.nz * wr - edgeWave);
    }, (u, v) => [0.06 + v * 0.3, 0.2 + u * 0.6]);
    aguayo.add(g);
    // frange annodate ai lati corti, appoggiate sul piano
    const fr = rng(42);
    for (const [ex, sgn] of [[X0, -1], [X1, 1]] as const) {
      for (let k = 0; k < 7; k++) {
        const z = front - 1 - k * ((front - back - 6) / 6.6);
        const a = V(ex, 0.3, z), b = V(ex + sgn * 1.2, 0.32, z);
        fringe.push(rod(a, b, 0.32, 3));
        const knot = new THREE.SphereGeometry(0.5, 4, 2);
        knot.translate(b.x, b.y + 0.15, b.z);
        fringe.push(knot);
        for (const dz of [-0.3, 0.3]) {
          const tip = V(b.x + sgn * (2.6 + fr() * 0.8), 0.24, z + dz * 2 + (fr() - 0.5) * 0.6);
          fringe.push(rod(b.clone().add(V(0, 0, dz * 0.5)), tip, 0.14, 3));
        }
      }
    }
  }
  group.add(aguayo.mesh(agMat, 'bolivia-aguayo'));

  // ── ferramenta statica: bacchetta dell'arazzo, staffe, ganci dell'amaca
  const props = new Batch();
  fringe.forEach((g, i) => { props.add(g, undefined, i % 4 === 1 ? 0x8f1020 : 0xb81a3c); });
  const IRON = 0x1d1916, WOOD = 0x6a4326;
  {
    const ry = TAP.top + 1.8, rz = TAP.z + 3.2;
    props.add(rod(V(TAP.cx - TAP.w / 2 - 7, ry, rz), V(TAP.cx + TAP.w / 2 + 7, ry, rz), 1.05, 8), undefined, WOOD);
    for (const s of [-1, 1]) {
      const ex = TAP.cx + s * (TAP.w / 2 + 7);
      props.add(new THREE.SphereGeometry(1.8, 8, 6), new THREE.Matrix4().makeTranslation(ex + s * 1.2, ry, rz), 0x4a2c18);
      const bx = TAP.cx + s * (TAP.w / 2 + 3);
      props.add(new THREE.BoxGeometry(1.2, 1.2, 3.4), new THREE.Matrix4().makeTranslation(bx, ry - 1.4, TAP.z + 1.7), IRON);
      props.add(new THREE.BoxGeometry(3, 5, 0.6), new THREE.Matrix4().makeTranslation(bx, ry - 1.4, TAP.z + 0.3), IRON);
    }
  }

  // ── 2) amaca chiquitana tra il muro sinistro e il fianco sinistro del pilastro
  const A = V(ROOM.xMin + 4.5, 128, 40); // gancio sul muro sinistro
  const B = V(PILLAR.xMin - 2 - 4.5, 128, -165); // gancio sul fianco del pilastro (doghe a x -97)
  for (const [hook, nrm] of [[A, V(1, 0, 0)], [B, V(-1, 0, 0)]] as const) {
    const wallP = hook.clone().addScaledVector(nrm, -4.2);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), nrm);
    props.add(new THREE.BoxGeometry(7, 9, 0.8), new THREE.Matrix4().compose(wallP, q, V(1, 1, 1)), IRON);
    props.add(rod(wallP, hook.clone().addScaledVector(nrm, -1.6), 0.7, 6), undefined, IRON);
    const ring = new THREE.TorusGeometry(2.2, 0.45, 6, 14);
    ring.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2 - Math.atan2(nrm.z, nrm.x)));
    ring.applyMatrix4(new THREE.Matrix4().makeTranslation(hook.x, hook.y - 1.4, hook.z));
    props.add(ring, undefined, IRON);
  }
  group.add(props.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 }), 'bolivia-props'));

  // geometria dell'amaca nello spazio locale con origine nel gancio A (il dondolio ruota attorno all'asse A→B)
  const hammock = new THREE.Group();
  hammock.name = 'bolivia-hammock';
  hammock.position.copy(A);
  const span = B.clone().sub(A);
  const dir = span.clone().setY(0).normalize();
  const lat = V(dir.z, 0, -dir.x); // orizzontale, perpendicolare all'asse
  if (lat.x < 0) lat.multiplyScalar(-1); // verso la stanza (+x)
  const onAxis = (s: number) => span.clone().multiplyScalar(s); // locale (A = origine)
  const S0 = 0.25, S1 = 0.79; // estremi del telo lungo l'asse
  const Y_END = -30, Y_MID = -70; // quota del telo rispetto ai ganci (y 128): fondo ≈ y 58
  const HALF = 40; // semilarghezza laterale al centro
  const sec = (u: number, v: number) => {
    // u: lungo il telo 0..1, v: attraverso -1..1
    const s = S0 + (S1 - S0) * u;
    const c = onAxis(s);
    const yc = Y_END + (Y_MID - Y_END) * (1 - (2 * u - 1) ** 2) * (1 - 0.12 * (2 * u - 1) ** 2);
    const open = 0.5 + 0.5 * Math.sin(Math.PI * u) ** 0.7; // il telo si raccoglie verso le estremità
    const th = 1.15 * (0.75 + 0.25 * open);
    const R = (HALF * open) / Math.sin(th);
    const phi = v * th;
    const sideways = R * Math.sin(phi);
    const up = R * (1 - Math.cos(phi)) * (0.85 + 0.15 * open);
    return c.addScaledVector(lat, sideways).add(V(0, yc + up, 0));
  };
  const NU = 48;
  const hamBatch: THREE.BufferGeometry[] = [];
  const body = surface(NU, 22, (u, v) => sec(u, v * 2 - 1), (u, v) => [u, 1 - v * (HAM_BODY_H / 1024) * 0.999]);
  hamBatch.push(body);
  // pizzo con frange: nastri che pendono dai due bordi lunghi
  for (const side of [-1, 1]) {
    const FR = 19;
    const lace = surface(NU, 1, (u, v) => {
      const e = sec(u, side);
      const out = lat.clone().multiplyScalar(side);
      const k = 0.4 + 0.6 * Math.sin(Math.PI * u);
      return e.addScaledVector(out, 0.6 + v * 2.2).add(V(0, -v * FR * k, 0));
    }, (u, v) => [u, (1 - HAM_BODY_H / 1024) * (1 - v) + 0.002]);
    hamBatch.push(lace);
  }
  const hamTex = hammockTexture(77);
  const hamMat = new THREE.MeshPhysicalMaterial({
    map: hamTex, alphaTest: 0.5, roughness: 0.92, metalness: 0, side: THREE.DoubleSide,
    sheen: 0.5, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xfff4dc),
  });
  const hamMesh = new THREE.Mesh(mergeGeometries(hamBatch.map((g) => g.toNonIndexed()), false)!, hamMat);
  for (const g of hamBatch) g.dispose();
  hamMesh.name = 'bolivia-hammock-cloth';
  hammock.add(hamMesh);

  // brazos: cordini a ventaglio dal bordo del telo al nodo, poi la corda al gancio
  const cords = new Batch();
  const CORD = 0xe9dfc8;
  for (const end of [0, 1]) {
    const knot = onAxis(end === 0 ? 0.1 : 0.9).add(V(0, -7, 0));
    const hookL = (end === 0 ? A : B).clone().sub(A).add(V(0, -3.4, 0));
    const N = 15;
    for (let i = 0; i < N; i++) {
      const v = -1 + (2 * i) / (N - 1);
      const p = sec(end, v * 0.98);
      cords.add(rod(p, knot, 0.28, 3), undefined, CORD);
    }
    // legatura del nodo a fasce colorate
    const axis = hookL.clone().sub(knot).normalize();
    const cols = [0xb8121e, 0xf0b80f, 0x1d8a3c, 0xb8121e];
    for (let k = 0; k < cols.length; k++) {
      const a = knot.clone().addScaledVector(axis, -2 + k * 1.6), b = a.clone().addScaledVector(axis, 1.6);
      cords.add(rod(a, b, 1.7, 8, 1.7), undefined, cols[k]);
    }
    cords.add(new THREE.SphereGeometry(1.9, 8, 6), new THREE.Matrix4().makeTranslation(knot.x - axis.x * 2.4, knot.y - axis.y * 2.4, knot.z - axis.z * 2.4), CORD);
    // corda principale (due capi leggermente divaricati)
    for (const o of [-0.5, 0.5]) cords.add(rod(knot.clone().addScaledVector(axis, 4.4).addScaledVector(lat, o), hookL.clone().addScaledVector(lat, o * 0.4), 0.55, 5), undefined, CORD);
  }
  hammock.add(cords.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }), 'bolivia-hammock-cords'));
  group.add(hammock);

  const axisN = span.clone().normalize();
  return {
    group,
    update(_dt: number, t: number) {
      // dondolio lento attorno alla retta dei due ganci
      hammock.quaternion.setFromAxisAngle(axisN, Math.sin(t * 0.55) * 0.035 + Math.sin(t * 0.21) * 0.015);
    },
  };
}
