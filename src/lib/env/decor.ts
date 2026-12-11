// Decorazioni del caffè vintage: lavagna, quadri (arte procedurale originale), insegna a bandiera,
// lampade a mosaico, ventilatore a soffitto, piante. Tutta la geometria statica è fusa per materiale.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CEILING_Y, FLOOR_Y, PILLAR, ROOM, type EnvPart } from './layout';

// ───────────────────────── utilità ─────────────────────────

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HAND = "'Bradley Hand', 'Chalkboard SE', 'Noteworthy', 'Segoe Print', 'Comic Sans MS', cursive";
const SERIF = "Georgia, 'Times New Roman', serif";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function mat(px: number, py: number, pz: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, order: THREE.EulerOrder = 'XYZ') {
  return _m.compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(rx, ry, rz, order)), _s.set(sx, sy, sz));
}

/** raccoglie geometrie da fondere in un'unica mesh */
class Bucket {
  geos: THREE.BufferGeometry[] = [];
  constructor(readonly colored: boolean) {}
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color?: THREE.ColorRepresentation) {
    const geo = g.index ? g : g; // tutte le primitive usate sono indicizzate
    if (this.colored) {
      const c = new THREE.Color(color ?? 0xffffff);
      const n = geo.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    geo.applyMatrix4(m);
    this.geos.push(geo);
  }
  mesh(material: THREE.Material, name: string) {
    const merged = mergeGeometries(this.geos, false)!;
    for (const g of this.geos) g.dispose();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }
}

function canvasTex(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ───────────────────────── atlante dei quadri ─────────────────────────

type Ctx = CanvasRenderingContext2D;
interface Region { x: number; y: number; w: number; h: number }
type Painter = (c: Ctx, w: number, h: number, r: () => number) => void;

function paperNoise(c: Ctx, w: number, h: number, r: () => number, alpha = 0.06, n = 900) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() < 0.5 ? `rgba(60,40,20,${alpha * r()})` : `rgba(255,250,235,${alpha * r()})`;
    const s = 1 + r() * 3;
    c.fillRect(r() * w, r() * h, s, s);
  }
}

function brush(c: Ctx, x: number, y: number, len: number, ang: number, width: number, color: string, alpha: number, bend = 0) {
  const dx = Math.cos(ang) * len, dy = Math.sin(ang) * len;
  const nx = -Math.sin(ang), ny = Math.cos(ang);
  c.lineCap = 'round';
  c.strokeStyle = color;
  for (let k = -1; k <= 1; k++) {
    c.globalAlpha = alpha * (k === 0 ? 1 : 0.45);
    c.lineWidth = width * (k === 0 ? 1 : 0.35);
    const ox = nx * k * width * 0.35, oy = ny * k * width * 0.35;
    c.beginPath();
    c.moveTo(x + ox, y + oy);
    c.quadraticCurveTo(x + dx / 2 + nx * bend + ox, y + dy / 2 + ny * bend + oy, x + dx + ox, y + dy + oy);
    c.stroke();
  }
  c.globalAlpha = 1;
}

/** il quadro grande: la "fioritura" del caffè vista dall'alto, a pennellate calde */
const paintBloom: Painter = (c, w, h, r) => {
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#3a2012'); g.addColorStop(0.5, '#4a2a18'); g.addColorStop(1, '#2e180c');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  const cx = w * 0.5, cy = h * 0.54, R = Math.min(w, h) * 0.46;
  // toni smorzati (~30% meno luminosi e contrastati): il quadro sta dietro al dripper nell'inquadratura dell'app
  const pal = ['#b38a3e', '#a8642a', '#8e3e1e', '#c2a066', '#6e2e14', '#7d4a22', '#9a5a26'];
  for (let i = 0; i < 520; i++) {
    const a = r() * Math.PI * 2;
    const d = R * (0.3 + r() * 1.15);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 1.05;
    const tang = a + Math.PI / 2 + (r() - 0.5) * 0.9;
    const near = 1 - Math.min(1, Math.abs(d - R * 0.62) / (R * 0.8));
    brush(c, x, y, 18 + r() * 60, tang, 4 + r() * 12, pal[Math.floor(r() * pal.length)], 0.18 + near * 0.42, (r() - 0.5) * 30);
  }
  // corpo del caffè al centro
  const cg = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.5);
  cg.addColorStop(0, '#2a1206'); cg.addColorStop(0.7, '#5a2a0c'); cg.addColorStop(1, 'rgba(120,60,20,0)');
  c.fillStyle = cg; c.beginPath(); c.arc(cx, cy, R * 0.5, 0, Math.PI * 2); c.fill();
  // bollicine di crema
  for (let i = 0; i < 120; i++) {
    const a = r() * Math.PI * 2, d = R * (0.15 + r() * 0.38);
    c.globalAlpha = 0.2 + r() * 0.3;
    c.strokeStyle = r() < 0.3 ? '#c9a06a' : '#9a6232';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.5 + r() * 5, 0, Math.PI * 2); c.stroke();
  }
  c.globalAlpha = 1;
  // spirale della versata
  c.strokeStyle = 'rgba(200,160,105,0.4)'; c.lineWidth = 4; c.beginPath();
  for (let t = 0; t < 1; t += 0.01) {
    const a = t * Math.PI * 7, d = R * 0.08 + t * R * 0.4;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    if (t === 0) c.moveTo(x, y); else c.lineTo(x, y);
  }
  c.stroke();
  // pennellate scure di contorno
  for (let i = 0; i < 60; i++) brush(c, r() * w, r() < 0.5 ? r() * h * 0.15 : h - r() * h * 0.12, 40 + r() * 80, (r() - 0.5) * 0.6, 8 + r() * 10, '#1e0a04', 0.5);
  paperNoise(c, w, h, r, 0.12, 1400);
  // desaturato (~35%) e scurito: resta un accento caldo, non compete con il V60
  c.save();
  c.globalCompositeOperation = 'saturation';
  c.globalAlpha = 0.35; c.fillStyle = '#808080'; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 0.25; c.fillStyle = '#2a1a10'; c.fillRect(0, 0, w, h);
  c.restore();
};

/** geometrico in stile scuola d'arte: cerchi e mezze lune */
const paintGeo: Painter = (c, w, h, r) => {
  c.fillStyle = '#d9cfb8'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#d9a23a'; c.beginPath(); c.arc(w * 0.38, h * 0.45, h * 0.3, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#2f7a74'; c.beginPath(); c.arc(w * 0.68, h * 0.62, h * 0.26, Math.PI, 0); c.fill();
  c.fillStyle = '#c23b22'; c.beginPath(); c.moveTo(w * 0.12, h * 0.9); c.arc(w * 0.12, h * 0.9, h * 0.3, -Math.PI / 2, 0); c.closePath(); c.fill();
  c.strokeStyle = '#1c1a18'; c.lineWidth = 5;
  c.beginPath(); c.moveTo(w * 0.08, h * 0.2); c.lineTo(w * 0.92, h * 0.2); c.stroke();
  c.beginPath(); c.moveTo(w * 0.8, h * 0.1); c.lineTo(w * 0.8, h * 0.92); c.stroke();
  c.fillStyle = '#1c1a18';
  for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(w * (0.5 + i * 0.06), h * 0.85, 5, 0, Math.PI * 2); c.fill(); }
  paperNoise(c, w, h, r, 0.08);
};

/** tavola botanica: ramo di caffè con drupe rosse */
const paintBotanic: Painter = (c, w, h, r) => {
  c.fillStyle = '#d9cfb8'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) {
    const g = c.createRadialGradient(r() * w, r() * h, 0, r() * w, r() * h, 60);
    g.addColorStop(0, 'rgba(170,120,60,0.12)'); g.addColorStop(1, 'rgba(170,120,60,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  }
  c.strokeStyle = '#6b4a2a'; c.lineWidth = 4; c.beginPath();
  c.moveTo(w * 0.5, h * 0.86); c.bezierCurveTo(w * 0.42, h * 0.6, w * 0.6, h * 0.35, w * 0.48, h * 0.1); c.stroke();
  for (let i = 0; i < 6; i++) {
    const t = 0.15 + i * 0.13;
    const y = h * (0.86 - t * 0.78), x = w * (0.5 + Math.sin(t * 5) * 0.05);
    for (const side of [-1, 1]) {
      c.save(); c.translate(x, y); c.rotate(side * (0.9 + r() * 0.3) - 0.2);
      const L = w * (0.2 + r() * 0.08);
      c.fillStyle = side < 0 ? '#2f5a33' : '#3d6e3c';
      c.beginPath(); c.ellipse(0, -L / 2, L * 0.22, L / 2, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#a8c49a'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -L * 0.95); c.stroke();
      c.restore();
    }
    if (i % 2 === 0) {
      for (let k = 0; k < 5; k++) {
        const bx = x + (r() - 0.5) * 22, by = y + (r() - 0.3) * 16;
        c.fillStyle = r() < 0.7 ? '#b3261e' : '#d66a2a';
        c.beginPath(); c.arc(bx, by, 6 + r() * 2, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.45)'; c.beginPath(); c.arc(bx - 2, by - 2, 2, 0, Math.PI * 2); c.fill();
      }
    }
  }
  c.fillStyle = '#4a3420'; c.font = `italic ${Math.round(h * 0.06)}px ${SERIF}`; c.textAlign = 'center';
  c.fillText('Coffea arabica', w / 2, h * 0.95);
  c.strokeStyle = '#6b4a2a'; c.lineWidth = 1.5; c.strokeRect(10, 10, w - 20, h - 20);
  paperNoise(c, w, h, r, 0.06);
};

/** disegno a china di un cono da filtro sopra la caraffa */
const paintDripper: Painter = (c, w, h, r) => {
  c.fillStyle = '#cdb994'; c.fillRect(0, 0, w, h);
  paperNoise(c, w, h, r, 0.1);
  c.strokeStyle = '#2b1d14'; c.lineWidth = 3; c.lineJoin = 'round';
  const cx = w / 2, top = h * 0.16, cone = h * 0.3;
  c.beginPath(); c.moveTo(cx - w * 0.32, top); c.lineTo(cx + w * 0.32, top); c.lineTo(cx + w * 0.07, top + cone); c.lineTo(cx - w * 0.07, top + cone); c.closePath(); c.stroke();
  c.lineWidth = 1.5;
  for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(cx + i * w * 0.08, top + 4); c.quadraticCurveTo(cx + i * w * 0.05, top + cone * 0.5, cx + i * w * 0.015, top + cone - 4); c.stroke(); }
  c.lineWidth = 3;
  c.beginPath(); c.ellipse(cx, top + cone + 6, w * 0.17, 6, 0, 0, Math.PI * 2); c.stroke();
  // caraffa
  const cy = top + cone + 14;
  c.beginPath(); c.moveTo(cx - w * 0.13, cy); c.bezierCurveTo(cx - w * 0.32, cy + h * 0.1, cx - w * 0.3, cy + h * 0.32, cx - w * 0.16, cy + h * 0.36);
  c.lineTo(cx + w * 0.16, cy + h * 0.36); c.bezierCurveTo(cx + w * 0.3, cy + h * 0.32, cx + w * 0.32, cy + h * 0.1, cx + w * 0.13, cy); c.stroke();
  c.fillStyle = 'rgba(90,45,15,0.75)';
  c.beginPath(); c.moveTo(cx - w * 0.26, cy + h * 0.2); c.bezierCurveTo(cx - w * 0.28, cy + h * 0.3, cx - w * 0.22, cy + h * 0.35, cx - w * 0.16, cy + h * 0.355);
  c.lineTo(cx + w * 0.16, cy + h * 0.355); c.bezierCurveTo(cx + w * 0.22, cy + h * 0.35, cx + w * 0.28, cy + h * 0.3, cx + w * 0.26, cy + h * 0.2); c.closePath(); c.fill();
  c.fillStyle = '#2b1d14';
  for (let i = 0; i < 3; i++) { c.beginPath(); c.ellipse(cx, cy + 10 + i * 14, 2.5, 4, 0, 0, Math.PI * 2); c.fill(); }
  c.font = `${Math.round(h * 0.075)}px ${HAND}`; c.textAlign = 'center';
  c.fillText('versata lenta', cx, h * 0.94);
};

/** natura morta di tazze in toni polverosi */
const paintStill: Painter = (c, w, h, r) => {
  c.fillStyle = '#cdbda2'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#9c8466'; c.fillRect(0, h * 0.64, w, h * 0.36);
  for (let i = 0; i < 160; i++) brush(c, r() * w, r() * h, 10 + r() * 20, r() * Math.PI, 6, r() < 0.5 ? '#d9cbb0' : '#b8a586', 0.25);
  const vs: [number, number, number, number, string][] = [
    [0.28, 0.66, 0.17, 0.36, '#8fa3a0'], [0.56, 0.68, 0.2, 0.2, '#e3d4b4'], [0.76, 0.69, 0.12, 0.27, '#b5715a'],
  ];
  for (const [x, y, ww, hh, col] of vs) {
    c.fillStyle = 'rgba(60,40,25,0.25)'; c.beginPath(); c.ellipse(w * (x + 0.04), h * y, w * ww * 0.6, 6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = col; c.fillRect(w * (x - ww / 2), h * (y - hh), w * ww, h * hh);
    c.beginPath(); c.ellipse(w * x, h * (y - hh), w * ww / 2, 5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(w * (x - ww / 2) + 4, h * (y - hh) + 6, 5, h * hh - 10);
  }
  paperNoise(c, w, h, r, 0.08);
};

/** astratto blu e giallo a spatola */
const paintBlue: Painter = (c, w, h, r) => {
  c.fillStyle = '#1f3e6e'; c.fillRect(0, 0, w, h);
  const pal = ['#2c5a96', '#f0c33c', '#e8e0c4', '#14284a', '#6aa0c8', '#e07a2a'];
  for (let i = 0; i < 240; i++) {
    c.fillStyle = pal[Math.floor(r() * pal.length)]; c.globalAlpha = 0.35 + r() * 0.5;
    c.save(); c.translate(r() * w, r() * h); c.rotate((r() - 0.5) * 1.2); c.fillRect(-12, -3, 14 + r() * 26, 5 + r() * 8); c.restore();
  }
  c.globalAlpha = 1;
  c.strokeStyle = '#f6d46a'; c.lineWidth = 6; c.beginPath(); c.arc(w * 0.55, h * 0.4, w * 0.22, 0.3, 4.6); c.stroke();
};

/** colline di una piantagione al tramonto */
const paintHills: Painter = (c, w, h, r) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#f2b56b'); g.addColorStop(0.5, '#e98a5a'); g.addColorStop(1, '#7a4a3a');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = '#fbe3a6'; c.beginPath(); c.arc(w * 0.7, h * 0.32, h * 0.12, 0, Math.PI * 2); c.fill();
  const cols = ['#6f7b4a', '#4f6338', '#36492a', '#24321e'];
  cols.forEach((col, i) => {
    const base = h * (0.45 + i * 0.15);
    c.fillStyle = col; c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w; x += 6) c.lineTo(x, base + Math.sin(x * 0.02 + i * 2) * 14 + Math.sin(x * 0.05 + i) * 5);
    c.lineTo(w, h); c.closePath(); c.fill();
    c.fillStyle = 'rgba(20,30,15,0.55)';
    for (let x = 4; x < w; x += 14) c.fillRect(x, base + Math.sin(x * 0.02 + i * 2) * 14 + 10 + r() * 3, 6, 4);
  });
};

/** archi concentrici verde acqua e arancio */
const paintArcs: Painter = (c, w, h) => {
  c.fillStyle = '#d4c8ae'; c.fillRect(0, 0, w, h);
  const cols = ['#2f7a74', '#e07a2a', '#c23b22', '#d9a23a', '#1c4d4a'];
  for (let i = 0; i < 7; i++) {
    c.strokeStyle = cols[i % cols.length]; c.lineWidth = 9;
    c.beginPath(); c.arc(w * 0.5, h * 0.95, w * (0.1 + i * 0.09), Math.PI, 0); c.stroke();
  }
  c.fillStyle = '#c23b22'; c.beginPath(); c.arc(w * 0.75, h * 0.2, w * 0.08, 0, Math.PI * 2); c.fill();
};

/** manifesto da torrefazione (testo originale) */
const paintPoster: Painter = (c, w, h, r) => {
  c.fillStyle = '#b3321f'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#f0e2c2'; c.save(); c.translate(w / 2, h * 0.52); c.rotate(-0.35);
  c.beginPath(); c.ellipse(0, 0, w * 0.28, h * 0.26, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#b3321f'; c.lineWidth = 9; c.beginPath(); c.moveTo(0, -h * 0.24); c.bezierCurveTo(-w * 0.1, -h * 0.08, w * 0.1, h * 0.08, 0, h * 0.24); c.stroke();
  c.restore();
  c.fillStyle = '#f0e2c2'; c.textAlign = 'center';
  c.font = `bold ${Math.round(h * 0.075)}px ${SERIF}`; c.fillText('TOSTATURA', w / 2, h * 0.13);
  c.font = `italic ${Math.round(h * 0.06)}px ${SERIF}`; c.fillText('lenta, a legna', w / 2, h * 0.2);
  c.font = `bold ${Math.round(h * 0.055)}px ${SERIF}`; c.fillText('CAFFÈ DEL MATTINO', w / 2, h * 0.9);
  c.strokeStyle = '#f0e2c2'; c.lineWidth = 3; c.strokeRect(12, 12, w - 24, h - 24);
  paperNoise(c, w, h, r, 0.14, 1600);
};

/** chicchi di caffè in fila, stampa a due colori */
const paintBeans: Painter = (c, w, h, r) => {
  c.fillStyle = '#cfc2a4'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#2f5d58'; c.fillRect(w * 0.1, h * 0.08, w * 0.8, h * 0.84);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
    const x = w * (0.28 + i * 0.22), y = h * (0.2 + j * 0.2);
    c.save(); c.translate(x, y); c.rotate(0.5 + (i + j) * 0.4 + (r() - 0.5) * 0.3);
    c.fillStyle = (i + j) % 3 ? '#7a4424' : '#b5713a';
    c.beginPath(); c.ellipse(0, 0, w * 0.075, h * 0.06, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#2a160a'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-w * 0.06, 0); c.bezierCurveTo(-w * 0.02, -h * 0.02, w * 0.02, h * 0.02, w * 0.06, 0); c.stroke();
    c.restore();
  }
  paperNoise(c, w, h, r, 0.1);
};

/** foglie larghe stilizzate su fondo ocra */
const paintLeaves: Painter = (c, w, h, r) => {
  c.fillStyle = '#c99a4a'; c.fillRect(0, 0, w, h);
  const cols = ['#3d5a34', '#56703e', '#2a4128', '#7a8a4a'];
  for (let i = 0; i < 7; i++) {
    c.save(); c.translate(w * (0.2 + r() * 0.6), h * (0.95 - r() * 0.2)); c.rotate((r() - 0.5) * 1.4);
    const L = h * (0.45 + r() * 0.35);
    c.fillStyle = cols[i % cols.length];
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-w * 0.28, -L * 0.4, -w * 0.12, -L * 0.9, 0, -L); c.bezierCurveTo(w * 0.12, -L * 0.9, w * 0.28, -L * 0.4, 0, 0); c.fill();
    c.strokeStyle = 'rgba(230,220,180,0.45)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -L * 0.95); c.stroke();
    c.restore();
  }
  paperNoise(c, w, h, r, 0.1);
};

/** schizzo a china di una caffettiera da fornello e una tazzina */
const paintMoka: Painter = (c, w, h, r) => {
  c.fillStyle = '#d6c9ab'; c.fillRect(0, 0, w, h);
  paperNoise(c, w, h, r, 0.1);
  c.strokeStyle = '#2b1d14'; c.lineWidth = 2.5; c.lineJoin = 'round';
  const cx = w * 0.42, base = h * 0.78;
  // base ottagonale, vita stretta, parte superiore e coperchio
  c.beginPath(); c.moveTo(cx - w * 0.2, base); c.lineTo(cx - w * 0.15, base - h * 0.22); c.lineTo(cx - w * 0.09, base - h * 0.26);
  c.lineTo(cx - w * 0.15, base - h * 0.48); c.lineTo(cx - w * 0.11, base - h * 0.54); c.lineTo(cx + w * 0.11, base - h * 0.54);
  c.lineTo(cx + w * 0.15, base - h * 0.48); c.lineTo(cx + w * 0.09, base - h * 0.26); c.lineTo(cx + w * 0.15, base - h * 0.22); c.lineTo(cx + w * 0.2, base); c.closePath(); c.stroke();
  c.beginPath(); c.moveTo(cx + w * 0.14, base - h * 0.47); c.quadraticCurveTo(cx + w * 0.3, base - h * 0.45, cx + w * 0.25, base - h * 0.3); c.stroke();
  c.beginPath(); c.moveTo(cx - w * 0.15, base - h * 0.48); c.lineTo(cx - w * 0.22, base - h * 0.52); c.stroke();
  for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(cx - w * 0.05 + i * w * 0.05, base - h * 0.6); c.bezierCurveTo(cx - w * 0.09 + i * w * 0.05, base - h * 0.66, cx + i * w * 0.05, base - h * 0.72, cx - w * 0.05 + i * w * 0.05, base - h * 0.8); c.stroke(); }
  c.beginPath(); c.ellipse(w * 0.8, base, w * 0.1, h * 0.012, 0, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.moveTo(w * 0.72, base - h * 0.08); c.lineTo(w * 0.74, base - h * 0.01); c.lineTo(w * 0.86, base - h * 0.01); c.lineTo(w * 0.88, base - h * 0.08); c.closePath(); c.stroke();
  c.fillStyle = '#2b1d14'; c.font = `${Math.round(h * 0.07)}px ${HAND}`; c.textAlign = 'center';
  c.fillText('sul fuoco', w / 2, h * 0.93);
};

function signBoard(text: string, ink: string): Painter {
  return (c, w, h, r) => {
    c.fillStyle = '#cfae74'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      c.strokeStyle = `rgba(110,70,30,${0.1 + r() * 0.2})`; c.lineWidth = 1 + r() * 2;
      const y = r() * h; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 8, w * 0.6, y + (r() - 0.5) * 8, w, y + (r() - 0.5) * 6); c.stroke();
    }
    c.strokeStyle = 'rgba(70,40,15,0.6)'; c.lineWidth = 4; c.strokeRect(2, 2, w - 4, h - 4);
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `bold ${Math.round(h * 0.56)}px ${HAND}`;
    c.fillText(text, w / 2, h * 0.54, w * 0.88);
  };
}

interface ArtItem { key: string; pw: number; ph: number; paint: Painter }

function buildAtlas(items: ArtItem[], size = 1024) {
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#806040'; c.fillRect(0, 0, size, size);
  const sorted = [...items].sort((a, b) => b.ph - a.ph);
  const regions: Record<string, Region> = {};
  // impaccamento a "skyline": per ogni colonna da 4 px l'altezza già occupata
  const pad = 4, step = 4;
  const sky = new Int32Array(size / step);
  for (const it of sorted) {
    const cols = Math.ceil((it.pw + pad) / step);
    let bestX = -1, bestY = Infinity;
    for (let cx = 0; cx + Math.ceil(it.pw / step) <= sky.length; cx++) {
      let top = 0;
      for (let k = cx; k < Math.min(sky.length, cx + cols); k++) top = Math.max(top, sky[k]);
      if (top + it.ph <= size && top < bestY) { bestY = top; bestX = cx; }
    }
    if (bestX < 0) throw new Error('decor: atlante pieno');
    for (let k = bestX; k < Math.min(sky.length, bestX + cols); k++) sky[k] = bestY + it.ph + pad;
    const x = bestX * step, y = bestY;
    regions[it.key] = { x, y, w: it.pw, h: it.ph };
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, it.pw, it.ph); c.clip();
    it.paint(c, it.pw, it.ph, rng(it.key.length * 7919 + it.pw));
    c.restore();
  }
  return { canvas: cv, regions, size };
}

/** piano w×h con UV rimappate nella regione dell'atlante */
function atlasPlane(w: number, h: number, reg: Region, size: number) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, (reg.x + u * reg.w) / size, 1 - (reg.y + reg.h) / size + v * (reg.h / size));
  }
  return g;
}

// ───────────────────────── lavagna ─────────────────────────

function chalkLine(c: Ctx, text: string, x: number, y: number, px: number, color: string, r: () => number, align: CanvasTextAlign = 'left', rot = 0) {
  const tmp = document.createElement('canvas');
  const tw = Math.ceil(px * text.length * 0.75 + px * 2), th = Math.ceil(px * 1.8);
  tmp.width = tw; tmp.height = th;
  const t = tmp.getContext('2d')!;
  t.font = `${px}px ${HAND}`; t.fillStyle = color; t.textBaseline = 'middle';
  const ax = align === 'center' ? tw / 2 : align === 'right' ? tw - px * 0.5 : px * 0.5;
  t.textAlign = align;
  t.globalAlpha = 0.5; t.fillText(text, ax + 1, th / 2 + 1);
  t.globalAlpha = 0.9; t.fillText(text, ax, th / 2);
  // granulosità del gesso
  t.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < tw * th * 0.05; i++) {
    t.fillStyle = `rgba(0,0,0,${0.3 + r() * 0.7})`;
    t.fillRect(r() * tw, r() * th, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  c.save(); c.translate(x, y); c.rotate(rot);
  c.drawImage(tmp, align === 'center' ? -tw / 2 : align === 'right' ? -tw + px * 0.5 : -px * 0.5, -th / 2);
  c.restore();
}

function buildChalkboard() {
  const W = 1024, H = 560;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  const r = rng(4646);
  c.fillStyle = '#1d2320'; c.fillRect(0, 0, W, H);
  // aloni di gesso cancellato
  for (let i = 0; i < 26; i++) {
    const x = r() * W, y = r() * H, rad = 60 + r() * 180;
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(220,225,215,${0.03 + r() * 0.04})`); g.addColorStop(1, 'rgba(220,225,215,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  for (let i = 0; i < 30; i++) {
    c.strokeStyle = `rgba(230,230,220,${0.03 + r() * 0.04})`; c.lineWidth = 10 + r() * 25;
    const y = r() * H; c.beginPath(); c.moveTo(r() * W * 0.3, y); c.lineTo(W * (0.6 + r() * 0.4), y + (r() - 0.5) * 60); c.stroke();
  }
  chalkLine(c, 'Filtro del giorno', W * 0.5, 62, 66, '#f4e7a8', r, 'center', -0.015);
  c.strokeStyle = 'rgba(244,231,168,0.6)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(W * 0.24, 108); c.quadraticCurveTo(W * 0.5, 118, W * 0.76, 104); c.stroke();
  const rows: [string, string, string][] = [
    ['V60 · Kasuya 4:6', '4,5', '#f2f2ea'],
    ['Etiopia Guji, lavato', '', '#bfe0d8'],
    ['Cold brew', '4', '#f2f2ea'],
    ['Espresso', '1,5', '#f2f2ea'],
    ['Cappuccino', '2', '#f2f2ea'],
    ['Torta di nocciole', '3', '#f6b9a8'],
  ];
  rows.forEach(([name, price, col], i) => {
    const y = 168 + i * 64;
    const sub = name.startsWith('Etiopia');
    chalkLine(c, name, sub ? 90 : 60, y, sub ? 36 : 46, col, r, 'left', (r() - 0.5) * 0.02);
    if (price) {
      chalkLine(c, price, 720, y, 46, '#f4e7a8', r, 'right');
      c.fillStyle = 'rgba(240,240,230,0.35)';
      for (let x = 60 + name.length * 24; x < 650; x += 14) c.fillRect(x, y + 12, 4, 3);
    }
  });
  // scarabocchio: cono, tazza e vapore
  c.strokeStyle = 'rgba(245,240,225,0.85)'; c.lineWidth = 4; c.lineCap = 'round';
  const dx = 860, dy = 230;
  c.beginPath(); c.moveTo(dx - 60, dy - 70); c.lineTo(dx + 60, dy - 70); c.lineTo(dx + 16, dy); c.lineTo(dx - 16, dy); c.closePath(); c.stroke();
  c.beginPath(); c.moveTo(dx - 55, dy + 20); c.lineTo(dx - 45, dy + 110); c.lineTo(dx + 45, dy + 110); c.lineTo(dx + 55, dy + 20); c.stroke();
  c.beginPath(); c.arc(dx + 66, dy + 55, 20, -1.3, 1.3); c.stroke();
  c.strokeStyle = 'rgba(240,170,120,0.8)';
  for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(dx - 30 + i * 30, dy + 8); c.lineTo(dx - 30 + i * 30, dy + 14); c.stroke(); }
  c.strokeStyle = 'rgba(190,225,215,0.7)';
  for (let i = 0; i < 2; i++) { c.beginPath(); c.moveTo(dx + 90 + i * 18, dy + 10); c.bezierCurveTo(dx + 75 + i * 18, dy - 10, dx + 105 + i * 18, dy - 30, dx + 90 + i * 18, dy - 50); c.stroke(); }
  chalkLine(c, 'buona giornata!', 860, 400, 38, '#f6b9a8', r, 'center', -0.06);
  chalkLine(c, 'chiedi il macinato del giorno', W * 0.5, 520, 30, 'rgba(235,235,225,0.75)', r, 'center');
  return canvasTex(cv);
}

// ───────────────────────── vetro a mosaico ─────────────────────────

function buildMosaic() {
  const W = 512, S = 256; // tre strisce, una per lampada
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = S * 3;
  const c = cv.getContext('2d')!;
  const r = rng(1913);
  const CAME = '#1a120c'; // piombo scuro tra le tessere
  c.fillStyle = CAME; c.fillRect(0, 0, W, S * 3);
  c.strokeStyle = CAME; c.lineWidth = 2; c.lineJoin = 'round';
  const palettes = [
    ['#e8341c', '#f7a11a', '#ffd54a', '#c21d3c', '#2bb3a3', '#ff7a1a'],
    ['#ff8a1c', '#ffcf3a', '#d62a1a', '#7a2bc2', '#35c0b0', '#fff0a0'],
    ['#2bb3a3', '#e8341c', '#ffd54a', '#1d6fd1', '#ff7a1a', '#f04a7a'],
  ];
  const gap = 1.6;
  for (let s = 0; s < 3; s++) {
    const pal = palettes[s];
    const y0 = s * S;
    let y = 0;
    let band = 0;
    while (y < S) {
      const bh = 16 + Math.floor(r() * 3) * 8;
      const type = (band + s) % 4;
      const cols = Math.round(W / (bh * (type === 2 ? 0.7 : 1.1)));
      const cw = W / cols;
      const ca = pal[Math.floor(r() * pal.length)], cb = pal[Math.floor(r() * pal.length)];
      for (let i = 0; i < cols; i++) {
        const x = i * cw;
        const jitter = 0.8 + r() * 0.35;
        const col = i % 2 ? ca : cb;
        c.fillStyle = col; c.globalAlpha = Math.min(1, jitter);
        c.beginPath();
        if (type === 0) { // rombi
          c.moveTo(x + cw / 2, y0 + y + gap); c.lineTo(x + cw - gap, y0 + y + bh / 2); c.lineTo(x + cw / 2, y0 + y + bh - gap); c.lineTo(x + gap, y0 + y + bh / 2);
        } else if (type === 1) { // triangoli alternati
          if (i % 2) { c.moveTo(x + gap, y0 + y + gap); c.lineTo(x + cw - gap, y0 + y + gap); c.lineTo(x + cw / 2, y0 + y + bh - gap); }
          else { c.moveTo(x + cw / 2, y0 + y + gap); c.lineTo(x + cw - gap, y0 + y + bh - gap); c.lineTo(x + gap, y0 + y + bh - gap); }
        } else if (type === 2) { // gocce/petali
          c.ellipse(x + cw / 2, y0 + y + bh / 2, cw / 2 - gap, bh / 2 - gap, 0, 0, Math.PI * 2);
        } else { // tessere quadrate
          c.rect(x + gap, y0 + y + gap, cw - gap * 2, bh - gap * 2);
        }
        c.fill();
        c.globalAlpha = 1; c.stroke();
        // tessere piccole negli interstizi
        if (type === 0 || type === 2) {
          c.fillStyle = pal[Math.floor(r() * pal.length)];
          c.beginPath(); c.arc(x, y0 + y + bh / 2, Math.max(1.5, bh * 0.14), 0, Math.PI * 2); c.fill();
        }
        // riflesso
        c.globalAlpha = 0.25; c.fillStyle = '#fff6d0';
        c.fillRect(x + cw * 0.3, y0 + y + bh * 0.25, cw * 0.15, bh * 0.2);
      }
      c.globalAlpha = 1;
      // filo di piombo tra le fasce
      c.fillStyle = CAME; c.fillRect(0, y0 + y + bh - 1, W, 3);
      y += bh + 2; band++;
    }
  }
  return canvasTex(cv);
}

/** alone scuro sfumato per le ombre di contatto (alpha nel canale A) */
function softShadowTex() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = (x0: number, y0: number, x1: number, y1: number) => {
    const gr = c.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.28, 'rgba(0,0,0,1)'); gr.addColorStop(0.72, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    return gr;
  };
  c.fillStyle = g(0, 0, 64, 0); c.fillRect(0, 0, 64, 64);
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = g(0, 0, 0, 64); c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

// ───────────────────────── foglie ─────────────────────────

function heartLeaf() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(-0.55, 0.05, -0.6, 0.55, 0, 1);
  s.bezierCurveTo(0.6, 0.55, 0.55, 0.05, 0, 0);
  return new THREE.ShapeGeometry(s, 4);
}
function longLeaf() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(-0.45, 0.25, -0.4, 0.75, 0, 1);
  s.bezierCurveTo(0.4, 0.75, 0.45, 0.25, 0, 0);
  return new THREE.ShapeGeometry(s, 4);
}

// ───────────────────────── fabbrica ─────────────────────────

export function createDecor(): EnvPart {
  const group = new THREE.Group();
  group.name = 'decor';
  const r = rng(20261212);

  const solid = new Bucket(true);  // cornici, mensola, vasi, assi
  const metal = new Bucket(true);  // ferro battuto, cavi, staffe
  const leaves = new Bucket(true);
  const art = new Bucket(false);
  const glass = new Bucket(false);

  // ── atlante dei quadri e delle assi dell'insegna
  const items: ArtItem[] = [
    { key: 'bloom', pw: 440, ph: 512, paint: paintBloom },
    { key: 'poster', pw: 264, ph: 352, paint: paintPoster },
    { key: 'botanic', pw: 208, ph: 272, paint: paintBotanic },
    { key: 'dripper', pw: 208, ph: 272, paint: paintDripper },
    { key: 'geo', pw: 264, ph: 212, paint: paintGeo },
    { key: 'still', pw: 192, ph: 240, paint: paintStill },
    { key: 'blue', pw: 224, ph: 190, paint: paintBlue },
    { key: 'hills', pw: 168, ph: 232, paint: paintHills },
    { key: 'arcs', pw: 168, ph: 232, paint: paintArcs },
    { key: 'beans', pw: 144, ph: 192, paint: paintBeans },
    { key: 'leaves', pw: 160, ph: 208, paint: paintLeaves },
    { key: 'moka', pw: 160, ph: 192, paint: paintMoka },
    { key: 'sign1', pw: 232, ph: 64, paint: signBoard('Filtro', '#8b1e14') },
    { key: 'sign2', pw: 232, ph: 64, paint: signBoard('Cold brew', '#2d1a10') },
    { key: 'sign3', pw: 232, ph: 64, paint: signBoard('Espresso', '#8b1e14') },
  ];
  const atlas = buildAtlas(items);

  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  const shadowB = new Bucket(false); // ombre di contatto morbide dietro le cornici
  const _place = new THREE.Matrix4();
  const _local = new THREE.Matrix4();
  const STANDOFF = 1.2; // le cornici stanno 1,2 cm davanti alla parete

  /**
   * quadro appeso a una parete. wall: 'back' (guarda +z, zWall = superficie) o 'left' (guarda +x, coordinata = x della parete).
   * cx è la coordinata lungo la parete (x per 'back', z per 'left').
   */
  function frame(key: string, cx: number, cy: number, wallAt: number, w: number, h: number, border: number, color: number, tilt = 0, wall: 'back' | 'left' = 'back') {
    const depth = 2.6;
    const pos = wall === 'back' ? _p.set(cx, cy, wallAt) : _p.set(wallAt, cy, cx);
    const ry = wall === 'back' ? 0 : Math.PI / 2;
    _place.compose(pos, _q.setFromEuler(_e.set(0, ry, tilt, 'YXZ')), _s.set(1, 1, 1));
    const put = (lx: number, ly: number, lz: number) => _local.copy(_place).multiply(new THREE.Matrix4().makeTranslation(lx, ly, lz));
    const rails: [number, number, number, number][] = [
      [0, h / 2 + border / 2, w + border * 2, border], [0, -h / 2 - border / 2, w + border * 2, border],
      [-w / 2 - border / 2, 0, border, h], [w / 2 + border / 2, 0, border, h],
    ];
    for (const [x, y, rw, rh] of rails) solid.add(box(rw, rh, depth), put(x, y, STANDOFF + depth / 2), color);
    // fondo (evita fessure viste di sbieco) e distanziale verso il muro
    solid.add(box(w, h, 0.4), put(0, 0, STANDOFF + 0.2), 0x2a1d14);
    solid.add(box(w * 0.8, h * 0.8, STANDOFF), put(0, 0, STANDOFF / 2), 0x1e1610);
    art.add(atlasPlane(w, h, atlas.regions[key], atlas.size), put(0, 0, STANDOFF + 0.9));
    // ombra di contatto: leggermente più grande e spostata in basso
    shadowB.add(new THREE.PlaneGeometry(w + border * 2 + 7, h + border * 2 + 8), put(0.6, -2, 0.25));
  }

  const zBack = ROOM.zBack;
  const zPil = PILLAR.zFront;
  const xLeft = ROOM.xMin;

  // ── sul pilastro: il quadro grande e una tavola botanica
  const WOOD = 0x3a2416, GOLD = 0x9c7a3c, BLACK = 0x1b1714;
  // il quadro grande sta sopra la sagoma del dripper nell'inquadratura dell'app (non dietro)
  frame('bloom', -61, 70, zPil, 44, 52, 3.4, WOOD);
  frame('botanic', -80, 118, zPil, 22, 29, 2.2, GOLD, 0.026);

  // ── insegna a bandiera con tre assi
  {
    const ax = -28, ay = 130, az = zPil + 1;
    // braccio in ferro parallelo alla parete, piastra al muro e ricciolo
    metal.add(box(3, 8, 1), mat(ax - 17, ay, az + 0.5), 0x1c1714);
    metal.add(box(36, 1.2, 1.2), mat(ax, ay, az + 6), 0x1c1714);
    metal.add(box(1.2, 1.2, 6), mat(ax - 17, ay, az + 3), 0x1c1714);
    metal.add(new THREE.TorusGeometry(3.2, 0.5, 4, 14, Math.PI * 1.5), mat(ax - 12, ay - 4.2, az + 6), 0x1c1714);
    metal.add(new THREE.TorusGeometry(2.2, 0.45, 4, 12, Math.PI * 1.5), mat(ax - 6, ay + 2.6, az + 6, 0, 0, Math.PI), 0x1c1714);
    const boards: [string, number, number][] = [['sign1', 0, 0.04], ['sign2', -12, -0.03], ['sign3', -24, 0.05]];
    for (const [key, dy, tilt] of boards) {
      const bx = ax + 4, by = ay - 10 + dy;
      for (const s of [-1, 1]) metal.add(new THREE.CylinderGeometry(0.18, 0.18, 4.5, 4), mat(bx + s * 10, by + 6.3, az + 6), 0x2a2522);
      solid.add(box(28, 7.6, 1.4), mat(bx, by, az + 6, 0, 0, tilt), 0x8a6440);
      art.add(atlasPlane(27.4, 7.2, atlas.regions[key], atlas.size), mat(bx, by, az + 6.75, 0, 0, tilt));
    }
  }

  // ── muro di fondo a destra del pilastro
  frame('dripper', 40, 22, zBack, 22, 29, 2.4, WOOD); // fuori dai tralci del pothos
  frame('geo', 56, 100, zBack, 30, 24, 2.4, GOLD);
  frame('still', 58, 62, zBack, 22, 28, 2.6, WOOD);
  frame('blue', 92, 24, zBack, 25, 21, 2.2, BLACK);
  frame('hills', 120, 26, zBack, 18, 25, 2.2, GOLD, -0.03);
  frame('arcs', 145, 26, zBack, 18, 25, 2.2, WOOD);
  // a sinistra del pilastro
  frame('poster', -150, 52, zBack, 33, 44, 2.6, WOOD, 0.02);
  // parete sinistra: piccolo gruppo di tre
  frame('beans', -52, 74, xLeft, 18, 24, 2.2, WOOD, 0, 'left');
  frame('leaves', -80, 62, xLeft, 20, 26, 2.4, GOLD, 0, 'left');
  frame('moka', -106, 78, xLeft, 20, 24, 2.2, BLACK, 0, 'left');

  // ── lavagna
  const chalkTex = buildChalkboard();
  {
    const cx = 122, cy = 74, w = 86, h = 47, b = 3.2, d = 2.4;
    for (const [x, y, rw, rh] of [[0, h / 2 + b / 2, w + b * 2, b], [0, -h / 2 - b / 2, w + b * 2, b], [-w / 2 - b / 2, 0, b, h], [w / 2 + b / 2, 0, b, h]] as const) {
      solid.add(box(rw, rh, d), mat(cx + x, cy + y, zBack + STANDOFF + d / 2), 0x4a3020);
    }
    solid.add(box(w, h, STANDOFF + 0.2), mat(cx, cy, zBack + (STANDOFF + 0.2) / 2), 0x14100c);
    shadowB.add(new THREE.PlaneGeometry(w + 14, h + 15), mat(cx + 0.6, cy - 2.4, zBack + 0.25));
    // vaschetta per i gessetti
    solid.add(box(w * 0.7, 1.2, 4), mat(cx, cy - h / 2 - b - 0.6, zBack + STANDOFF + 2), 0x4a3020);
    solid.add(box(5, 0.9, 0.9), mat(cx + 10, cy - h / 2 - b + 0.4, zBack + STANDOFF + 3), 0xf2efe6);
    const chalk = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.95, metalness: 0 }));
    chalk.position.set(cx, cy, zBack + STANDOFF + 0.9);
    chalk.name = 'decor-chalkboard';
    chalk.matrixAutoUpdate = false; chalk.updateMatrix();
    group.add(chalk);
  }

  // ── mensola con pothos ricadente (vicina all'inquadratura dell'app)
  {
    const sx = 22, sy = 60, sz = zBack + 1.2;
    solid.add(box(36, 2.2, 13), mat(sx, sy, sz + 6.5), 0x7a5232);
    for (const s of [-1, 1]) {
      metal.add(box(1, 9, 1), mat(sx + s * 13, sy - 5.5, sz + 0.6), 0x1c1714);
      metal.add(box(1, 1, 10), mat(sx + s * 13, sy - 1.6, sz + 5.5), 0x1c1714);
      metal.add(box(1, 1, 12), mat(sx + s * 13, sy - 5.5, sz + 4.5, Math.PI / 4.6), 0x1c1714);
    }
    const px = sx - 4, py = sy + 1.1, pz = sz + 6.5;
    solid.add(new THREE.CylinderGeometry(6.2, 4.8, 11, 14), mat(px, py + 5.5, pz), 0xb8643a);
    solid.add(new THREE.CylinderGeometry(6.6, 6.6, 1.6, 14), mat(px, py + 10.4, pz), 0xa8582f);
    solid.add(new THREE.CylinderGeometry(5.8, 5.8, 0.4, 12), mat(px, py + 10.2, pz), 0x2e1f14);
    // un barattolo di chicchi accanto
    solid.add(new THREE.CylinderGeometry(3.4, 3.4, 9, 12), mat(sx + 10, py + 4.5, pz), 0x4a2a16);
    solid.add(new THREE.CylinderGeometry(3.6, 3.6, 1.4, 12), mat(sx + 10, py + 9.6, pz), 0x8a6a40);
    const leaf = heartLeaf();
    const greens = [0x3f7a3a, 0x4f8c3f, 0x5f9a48, 0x2f6430, 0x77a84f];
    // ciuffo in alto
    for (let i = 0; i < 12; i++) {
      const a = r() * Math.PI * 2, s = 4 + r() * 2.5;
      leaves.add(leaf.clone(), mat(px + Math.cos(a) * 3, py + 11, pz + Math.sin(a) * 3, Math.PI / 2 - (0.4 + r() * 0.7), -a + Math.PI / 2, (r() - 0.5) * 0.6, s, s, s, 'YXZ'), greens[i % greens.length]);
    }
    // tralci che scendono
    const vines: [number, number, number][] = [[-4, 2, 42], [1, 4, 58], [5, 3, 30], [-1, -1, 50]];
    for (const [ox, oz, len] of vines) {
      let x = px + ox, y = py + 10, z = pz + 4 + oz;
      const steps = Math.round(len / 5.5);
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        x += (r() - 0.5) * 2.2; z += k < 2 ? 1.6 : 0.2 * (r() - 0.3);
        y -= k === 0 ? 2 : 5.5;
        if (y < 35) break; // la foglia più bassa resta sopra y = 35 (fuori dalla zona del set)
        if (y < sy + 1 && z < sz + 14) z = Math.max(z, sz + 14); // scavalca il bordo della mensola
        metal.add(new THREE.CylinderGeometry(0.25, 0.25, 5.8, 3), mat(x, y + 2.7, z, (r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3), 0x4f6a34);
        const s = 3.4 + (1 - t) * 1.6 + r();
        const side = k % 2 ? 1 : -1;
        leaves.add(leaf.clone(), mat(x + side * 1.2, y, z + 0.6, -(0.5 + r() * 0.6) - Math.PI / 2 + Math.PI, side * 0.8 + (r() - 0.5) * 0.6, Math.PI + side * 0.5, s, s, s, 'YXZ'), greens[(k + ox + 8) % greens.length]);
      }
    }
    leaf.dispose();
  }

  // ── pianta grande in vaso vicino alla vetrata
  {
    const px = 182, pz = -150, py = FLOOR_Y;
    solid.add(new THREE.CylinderGeometry(17, 13, 34, 18), mat(px, py + 17, pz), 0xb5603a);
    solid.add(new THREE.CylinderGeometry(18.5, 18.5, 4, 18), mat(px, py + 33, pz), 0xa4532f);
    solid.add(new THREE.CylinderGeometry(16, 16, 0.6, 14), mat(px, py + 33.5, pz), 0x2b1c12);
    const leaf = longLeaf();
    const greens = [0x2f5a2c, 0x3b6c34, 0x4a7d3c, 0x26502a];
    const stems: [number, number, number][] = [[0, 0, 105], [-5, 4, 80], [6, -3, 92], [3, 6, 66]];
    stems.forEach(([ox, oz, hgt], si) => {
      const lean = 0.08 + si * 0.04, dir = si * 2.1;
      const bx = px + ox, bz = pz + oz, by = py + 34;
      const topX = bx + Math.cos(dir) * hgt * lean, topZ = bz + Math.sin(dir) * hgt * lean;
      const midX = (bx + topX) / 2, midZ = (bz + topZ) / 2;
      const len = Math.hypot(topX - bx, hgt, topZ - bz);
      const sg = new THREE.CylinderGeometry(0.7, 1.1, len, 5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(topX - bx, hgt, topZ - bz).normalize());
      solid.add(sg, _m.compose(_p.set(midX, by + hgt / 2, midZ), q, _s.set(1, 1, 1)), 0x5a4030);
      const n = 10 + si * 2;
      for (let k = 0; k < n; k++) {
        const t = 0.12 + (k / n) * 0.9;
        const x = bx + (topX - bx) * t, y = by + hgt * t, z = bz + (topZ - bz) * t;
        const a = dir + k * 2.4 + r() * 0.6;
        const s = 17 + r() * 8 - t * 6;
        leaves.add(leaf.clone(), mat(x, y, z, Math.PI / 2 - (0.25 + r() * 0.6), -a + Math.PI / 2, (r() - 0.5) * 0.5, s * 0.75, s, s, 'YXZ'), greens[(k + si) % greens.length]);
      }
    });
    leaf.dispose();
  }

  // ── lampade a mosaico
  const pendants: [number, number, number, number][] = [
    [24, 98, -140, 9], [92, 128, -92, 12.5], [150, 148, -34, 11],
  ];
  pendants.forEach(([x, y, z, rad], i) => {
    const sph = new THREE.SphereGeometry(rad, 24, 16);
    const uv = sph.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (2 - i + uv.getY(k)) / 3);
    glass.add(sph, mat(x, y, z, 0, i * 1.3, 0, 1, 0.92, 1));
    const top = y + rad * 0.92;
    metal.add(new THREE.CylinderGeometry(rad * 0.22, rad * 0.42, 4, 12), mat(x, top + 0.6, z), 0x6a4a26);
    metal.add(new THREE.CylinderGeometry(rad * 0.12, rad * 0.12, 3, 8), mat(x, top + 3.8, z), 0x6a4a26);
    metal.add(new THREE.SphereGeometry(1.6, 8, 6), mat(x, y - rad * 0.92 - 0.6, z), 0x6a4a26);
    const cordLen = CEILING_Y - (top + 5);
    metal.add(new THREE.CylinderGeometry(0.35, 0.35, cordLen, 5), mat(x, top + 5 + cordLen / 2, z), 0x1a1614);
    metal.add(new THREE.CylinderGeometry(4, 4, 2, 10), mat(x, CEILING_Y - 1, z), 0x1a1614);
  });

  // ── ventilatore a soffitto
  const fan = { x: 130, y: 216, z: 80 };
  metal.add(new THREE.CylinderGeometry(7, 8, 4, 16), mat(fan.x, CEILING_Y - 2, fan.z), 0x4a4540);
  const rodLen = CEILING_Y - 4 - (fan.y + 6);
  metal.add(new THREE.CylinderGeometry(1.1, 1.1, rodLen, 8), mat(fan.x, fan.y + 6 + rodLen / 2, fan.z), 0x4a4540);
  const rotorB = new Bucket(true);
  rotorB.add(new THREE.CylinderGeometry(8, 10, 7, 18), mat(0, 2, 0), 0x55504a);
  rotorB.add(new THREE.CylinderGeometry(4, 6, 3, 14), mat(0, -2.8, 0), 0x3d3935);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    rotorB.add(box(16, 0.8, 3), mat(c * 14, 0.5, -s * 14, 0, a, 0), 0x3d3935);
    rotorB.add(box(50, 0.7, 12.5), mat(c * 44, 0.8, -s * 44, 0.16, a, 0, 1, 1, 1, 'YXZ'), 0x8a7f70);
  }
  const rotor = rotorB.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 }), 'decor-fan-rotor');
  rotor.matrixAutoUpdate = true;
  rotor.position.set(fan.x, fan.y, fan.z);
  group.add(rotor);

  // ── mesh fuse
  const artTex = canvasTex(atlas.canvas);
  group.add(art.mesh(new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.8, metalness: 0 }), 'decor-art'));
  group.add(solid.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }), 'decor-solid'));
  group.add(metal.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }), 'decor-metal'));
  group.add(leaves.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide }), 'decor-leaves'));
  group.add(shadowB.mesh(new THREE.MeshBasicMaterial({ map: softShadowTex(), color: 0x000000, transparent: true, opacity: 0.1, depthWrite: false }), 'decor-contact-shadows'));
  const mosaic = buildMosaic();
  group.add(glass.mesh(new THREE.MeshStandardMaterial({ map: mosaic, emissiveMap: mosaic, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.3, metalness: 0 }), 'decor-pendants'));

  return {
    group,
    update(_dt: number, t: number) {
      rotor.rotation.y = -t * 1.4;
    },
  };
}
