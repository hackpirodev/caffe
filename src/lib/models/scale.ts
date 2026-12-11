// Bilancia da caffè professionale (procedurale, nessun asset esterno).
// Origine: centro della base (piedini a y=0), y in alto, unità cm, display rivolto verso +Z.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const SCALE_TOP = 1.2; // y del piano di pesata (sommità del tappetino)

export interface ScaleModel {
  group: THREE.Group;
  setDisplay(grams: number, time?: string, label?: string): void;
  setActive(on: boolean): void;
  press(button: 'tare' | 'timer'): void;
  update?(dt: number, t: number): void;
}

// ---------------------------------------------------------------- dimensioni
const W = 15; // x
const D = 14; // z
const FOOT_H = 0.12;
const PLATE_Y0 = 0.1;
const PLATE_Y1 = 0.26;
const SHELL_Y0 = 0.2;
const BODY_TOP = 0.95;
const PAD_H = SCALE_TOP - BODY_TOP; // 0.25
const PAD_W = 13.8;
const PAD_D = 9.9;
const PAD_Z = -1.55;
const GLASS_W = 13.4;
const GLASS_D = 2.6;
const GLASS_Z = 5.35;
const GLASS_TOP = BODY_TOP + 0.012;
const DISP_W = 8.4;
const DISP_H = 2.1;
const BTN_X = 5.55;

// ---------------------------------------------------------------- geometria
function roundedRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function roundedRectArc(w: number, h: number, r: number): THREE.Shape {
  // angoli circolari veri (absarc) per un raccordo più pulito
  const s = new THREE.Shape();
  const x0 = -w / 2 + r;
  const x1 = w / 2 - r;
  const y0 = -h / 2 + r;
  const y1 = h / 2 - r;
  s.moveTo(x0, -h / 2);
  s.lineTo(x1, -h / 2);
  s.absarc(x1, y0, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, y1);
  s.absarc(x1, y1, r, 0, Math.PI / 2, false);
  s.lineTo(x0, h / 2);
  s.absarc(x0, y1, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, y0);
  s.absarc(x0, y0, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Lastra orizzontale con bordi smussati: ingombro w×d, altezza h, base a y0. */
function slab(
  w: number,
  d: number,
  h: number,
  r: number,
  bevel: number,
  bevelSegments: number,
  curveSegments: number,
  y0: number,
): THREE.BufferGeometry {
  const shape = roundedRectArc(w - 2 * bevel, d - 2 * bevel, Math.max(0.05, r - bevel));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  // UV planari in cm (x, z) per tutte le facce: texture coerenti anche sui fianchi
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i);
    uv[i * 2 + 1] = -p.getZ(i);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const creased = toCreasedNormals(g, 0.55);
  g.dispose();
  return creased;
}

/** Riordina i triangoli (geometria non indicizzata) in gruppi materiale secondo la normale. */
function groupByNormal(g: THREE.BufferGeometry, classify: (n: THREE.Vector3) => number, nGroups: number) {
  const pos = g.getAttribute('position');
  const names = Object.keys(g.attributes);
  const buckets: number[][] = Array.from({ length: nGroups }, () => []);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < pos.count / 3; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    buckets[classify(n)].push(t);
  }
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const src = g.getAttribute(name) as THREE.BufferAttribute;
    const isz = src.itemSize;
    const arr = new Float32Array(src.count * isz);
    let o = 0;
    for (const bucket of buckets)
      for (const t of bucket)
        for (let k = 0; k < 3; k++)
          for (let j = 0; j < isz; j++) arr[o++] = src.array[(t * 3 + k) * isz + j];
    out.setAttribute(name, new THREE.BufferAttribute(arr, isz));
  }
  let start = 0;
  buckets.forEach((bucket, i) => {
    out.addGroup(start, bucket.length * 3, i);
    start += bucket.length * 3;
  });
  g.dispose();
  return out;
}

// ---------------------------------------------------------------- texture
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Rumore fine (sabbiatura dell'anodizzato). */
function grainTexture(size: number, base: number, amp: number, seed: number) {
  const { c, ctx } = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const r = rand(seed);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, base + (r() - 0.5) * amp));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Tappetino in silicone: micro-puntinatura a nido d'ape + rumore. Una mattonella = 2 cm. */
function padTextures() {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#6e6e6e';
  ctx.fillRect(0, 0, S, S);
  const r = rand(7);
  // rumore morbido
  for (let i = 0; i < 9000; i++) {
    const v = 90 + r() * 40;
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(r() * S, r() * S, 2, 2);
  }
  // puntini rilevati (passo 0.8 mm)
  const pitch = S / 25;
  for (let row = 0; row < 26 * 1.16; row++) {
    const y = row * pitch * 0.866;
    for (let col = -1; col < 27; col++) {
      const x = col * pitch + (row % 2 ? pitch / 2 : 0);
      const g = ctx.createRadialGradient(x, y, 0, x, y, pitch * 0.42);
      g.addColorStop(0, 'rgba(235,235,235,0.95)');
      g.addColorStop(0.6, 'rgba(200,200,200,0.5)');
      g.addColorStop(1, 'rgba(110,110,110,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, pitch * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(0.5, 0.5);
  bump.colorSpace = THREE.NoColorSpace;
  bump.anisotropy = 8;

  // roughness: sommità dei puntini leggermente lucidata dall'uso
  const { c: c2, ctx: x2 } = canvas(S, S);
  x2.drawImage(c, 0, 0);
  x2.globalCompositeOperation = 'difference';
  x2.fillStyle = '#ffffff';
  x2.fillRect(0, 0, S, S);
  x2.globalCompositeOperation = 'source-over';
  x2.fillStyle = 'rgba(205,205,205,0.72)';
  x2.fillRect(0, 0, S, S);
  const rough = new THREE.CanvasTexture(c2);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.copy(bump.repeat);
  rough.colorSpace = THREE.NoColorSpace;
  rough.anisotropy = 8;
  return { bump, rough };
}

// ---------------------------------------------------------------- display a 7 segmenti
const SEG: Record<string, number> = {
  '0': 0x3f, '1': 0x06, '2': 0x5b, '3': 0x4f, '4': 0x66, '5': 0x6d, '6': 0x7d, '7': 0x07, '8': 0x7f, '9': 0x6f,
  '-': 0x40, ' ': 0, _: 0x08,
  A: 0x77, B: 0x7c, C: 0x39, D: 0x5e, E: 0x79, F: 0x71, G: 0x3d, H: 0x76, I: 0x06, J: 0x1e, L: 0x38,
  N: 0x54, O: 0x3f, P: 0x73, R: 0x50, S: 0x6d, T: 0x78, U: 0x3e, Y: 0x6e,
};

const SKEW = 0.1;

function segPolys(w: number, h: number, t: number): [number, number][][] {
  const g = t * 0.14; // fessura tra i segmenti
  const ht = t / 2;
  const hor = (x1: number, x2: number, y: number): [number, number][] => [
    [x1, y], [x1 + ht, y - ht], [x2 - ht, y - ht], [x2, y], [x2 - ht, y + ht], [x1 + ht, y + ht],
  ];
  const ver = (x: number, y1: number, y2: number): [number, number][] => [
    [x, y1], [x + ht, y1 + ht], [x + ht, y2 - ht], [x, y2], [x - ht, y2 - ht], [x - ht, y1 + ht],
  ];
  const L = ht;
  const R = w - ht;
  const T = ht;
  const B = h - ht;
  const M = h / 2;
  return [
    hor(L + g, R - g, T), // a
    ver(R, T + g, M - g), // b
    ver(R, M + g, B - g), // c
    hor(L + g, R - g, B), // d
    ver(L, M + g, B - g), // e
    ver(L, T + g, M - g), // f
    hor(L + g, R - g, M), // g
  ];
}

function fillPoly(ctx: CanvasRenderingContext2D, pts: [number, number][], ox: number, oy: number, h: number) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const sx = ox + x + (h - y) * SKEW;
    if (i === 0) ctx.moveTo(sx, oy + y);
    else ctx.lineTo(sx, oy + y);
  });
  ctx.closePath();
  ctx.fill();
}

interface Style {
  lit: boolean;
}

const LIT_CORE = '#f2f9ff';
const LIT_GLOW = 'rgba(150,205,255,0.85)';
const GHOST = 'rgba(190,210,230,0.05)';
const GHOST_OFF = 'rgba(190,210,230,0.035)';

function drawDigit(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, mask: number, ghostCol: string, lit: boolean) {
  const t = w * 0.2;
  const polys = segPolys(w, h, t);
  ctx.shadowBlur = 0;
  ctx.fillStyle = ghostCol;
  for (let i = 0; i < 7; i++) if (!(lit && mask & (1 << i))) fillPoly(ctx, polys[i], x, y, h);
  if (!lit || !mask) return;
  for (const pass of [0, 1]) {
    ctx.shadowColor = LIT_GLOW;
    ctx.shadowBlur = pass === 0 ? w * 0.32 : w * 0.08;
    ctx.fillStyle = LIT_CORE;
    for (let i = 0; i < 7; i++) if (mask & (1 << i)) fillPoly(ctx, polys[i], x, y, h);
  }
  ctx.shadowBlur = 0;
}

function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ghostCol: string, lit: boolean) {
  ctx.shadowBlur = lit ? r * 2.2 : 0;
  ctx.shadowColor = LIT_GLOW;
  ctx.fillStyle = lit ? LIT_CORE : ghostCol;
  ctx.beginPath();
  ctx.rect(x - r, y - r, r * 2, r * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function formatGrams(g: number): string {
  if (!Number.isFinite(g)) g = 0;
  g = Math.max(-999.9, Math.min(9999.9, g));
  let s = g.toFixed(1);
  if (s === '-0.0') s = '0.0';
  return s;
}

// ---------------------------------------------------------------- icone touch
function iconTexture(kind: 'tare' | 'timer') {
  const S = 128;
  const { c, ctx } = canvas(S, S);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineCap = 'round';
  // anello sottile
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 7;
  if (kind === 'tare') {
    ctx.beginPath();
    ctx.arc(64, 68, 26, -Math.PI / 2 + 0.75, -Math.PI / 2 - 0.75 + Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 30);
    ctx.lineTo(64, 64);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(64, 70, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 70);
    ctx.lineTo(64, 54);
    ctx.moveTo(64, 70);
    ctx.lineTo(75, 77);
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(55, 33);
    ctx.lineTo(73, 33);
    ctx.moveTo(64, 34);
    ctx.lineTo(64, 43);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- modello
export function createScale(): ScaleModel {
  const group = new THREE.Group();
  group.name = 'scale';

  // --- materiali
  const grain = grainTexture(256, 150, 70, 3);
  grain.repeat.set(1.5, 1.5);
  const aluminium = new THREE.MeshPhysicalMaterial({
    color: 0x1d1e21,
    metalness: 0.72,
    roughness: 0.46,
    roughnessMap: grain,
    clearcoat: 0.18,
    clearcoatRoughness: 0.35,
    specularIntensity: 0.6,
  });
  const machinedEdge = new THREE.MeshPhysicalMaterial({
    color: 0x5e6065,
    metalness: 1,
    roughness: 0.3,
    envMapIntensity: 0.7,
    anisotropy: 0.6,
  });
  const basePlastic = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.7, metalness: 0.1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x101011, roughness: 0.92, metalness: 0 });
  const { bump, rough } = padTextures();
  const silicone = new THREE.MeshPhysicalMaterial({
    color: 0x1a1a1b,
    roughness: 1,
    roughnessMap: rough,
    bumpMap: bump,
    bumpScale: 0.6,
    metalness: 0,
    sheen: 0.35,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(0x5a5a60),
    specularIntensity: 0.35,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x040506,
    metalness: 0,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    specularIntensity: 0.8,
    envMapIntensity: 0.4,
    ior: 1.52,
  });
  const gapMat = new THREE.MeshBasicMaterial({ color: 0x000000 });

  // --- piedini in gomma
  const footGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.58, 0),
      new THREE.Vector2(0.66, 0.02),
      new THREE.Vector2(0.7, 0.07),
      new THREE.Vector2(0.7, FOOT_H + 0.06),
      new THREE.Vector2(0, FOOT_H + 0.06),
    ],
    28,
  );
  for (const [x, z] of [[-5.7, -5.2], [5.7, -5.2], [-5.7, 5.2], [5.7, 5.2]] as const) {
    const f = new THREE.Mesh(footGeo, rubber);
    f.position.set(x, 0, z);
    group.add(f);
  }

  // --- piastra di fondo (leggermente rientrata: crea la linea d'ombra di separazione)
  const plate = new THREE.Mesh(slab(W - 0.55, D - 0.55, PLATE_Y1 - PLATE_Y0, 1.35, 0.03, 1, 10, PLATE_Y0), basePlastic);
  group.add(plate);

  // --- scocca unibody in alluminio con smussi lucidati diamantati
  const shellRaw = slab(W, D, BODY_TOP - SHELL_Y0, 1.6, 0.075, 1, 12, SHELL_Y0);
  const shellGeo = groupByNormal(shellRaw, (n) => (Math.abs(n.y) > 0.92 || Math.abs(n.y) < 0.3 ? 0 : n.y > 0 ? 1 : 2), 3);
  const lowerChamfer = aluminium; // lo smusso inferiore resta anodizzato
  const shell = new THREE.Mesh(shellGeo, [aluminium, machinedEdge, lowerChamfer]);
  group.add(shell);

  // porta USB-C sul retro
  const usb = new THREE.Mesh(new THREE.ShapeGeometry(roundedRectArc(0.95, 0.32, 0.15), 6), gapMat);
  usb.position.set(2.2, (SHELL_Y0 + BODY_TOP) / 2 - 0.02, -D / 2 - 0.004);
  usb.rotation.y = Math.PI;
  group.add(usb);
  const usbTongue = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.07),
    new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5 }),
  );
  usbTongue.position.set(2.2, usb.position.y, -D / 2 - 0.006);
  usbTongue.rotation.y = Math.PI;
  group.add(usbTongue);

  // --- tappetino in silicone removibile
  const padGeo = slab(PAD_W, PAD_D, PAD_H, 1.15, 0.085, 3, 12, BODY_TOP);
  const pad = new THREE.Mesh(padGeo, silicone);
  pad.position.z = PAD_Z;
  group.add(pad);
  // ombra di contatto sotto il bordo del tappetino
  const padGap = new THREE.Mesh(new THREE.ShapeGeometry(roundedRectArc(PAD_W + 0.06, PAD_D + 0.06, 1.18), 8), gapMat);
  padGap.rotation.x = -Math.PI / 2;
  padGap.position.set(0, BODY_TOP + 0.0015, PAD_Z);
  group.add(padGap);

  // --- vetro del display, incassato
  const gap = new THREE.Mesh(new THREE.ShapeGeometry(roundedRectArc(GLASS_W + 0.12, GLASS_D + 0.12, 0.56), 8), gapMat);
  gap.rotation.x = -Math.PI / 2;
  gap.position.set(0, BODY_TOP + 0.0015, GLASS_Z);
  group.add(gap);
  const glassGeo = slab(GLASS_W, GLASS_D, 0.07, 0.5, 0.025, 2, 10, GLASS_TOP - 0.07);
  const glassMesh = new THREE.Mesh(glassGeo, glass);
  glassMesh.position.z = GLASS_Z;
  group.add(glassMesh);

  // --- display (CanvasTexture, additivo sopra il vetro nero)
  const CW = 1024;
  const CH = 256;
  const { c: dc, ctx: dctx } = canvas(CW, CH);
  const dispTex = new THREE.CanvasTexture(dc);
  dispTex.colorSpace = THREE.SRGBColorSpace;
  dispTex.anisotropy = 8;
  dispTex.generateMipmaps = true;
  const dispMat = new THREE.MeshBasicMaterial({
    map: dispTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(DISP_W, DISP_H), dispMat);
  disp.rotation.x = -Math.PI / 2;
  disp.position.set(0, GLASS_TOP + 0.002, GLASS_Z);
  disp.renderOrder = 2;
  disp.castShadow = false;
  group.add(disp);

  // --- pulsanti touch
  const mkButton = (kind: 'tare' | 'timer', x: number) => {
    const mat = new THREE.MeshBasicMaterial({
      map: iconTexture(kind),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      color: new THREE.Color(0.5, 0.5, 0.5),
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, GLASS_TOP + 0.002, GLASS_Z);
    m.renderOrder = 2;
    group.add(m);
    return { mesh: m, mat, t: 1 };
  };
  const buttons = { tare: mkButton('tare', -BTN_X), timer: mkButton('timer', BTN_X) };

  // --- stato del display
  let active = true;
  let glow = 1;
  let lastKey = '';
  let grams = 0;
  let time = '';
  let label = 'g';

  const redraw = () => {
    const gStr = formatGrams(grams);
    const key = `${active ? 1 : 0}|${gStr}|${time}|${label}`;
    if (key === lastKey) return;
    lastKey = key;
    const ctx = dctx;
    ctx.clearRect(0, 0, CW, CH);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, CW, CH);
    const ghost = active ? GHOST : GHOST_OFF;
    const lit = active;

    // --- peso: 5 cifre (4 intere + 1 decimale), allineate a destra
    const BH = 168;
    const BW = 84;
    const BP = 104;
    const DP = 30;
    const by = 50;
    const bx0 = 372;
    const [ip, fp] = gStr.split('.');
    const neg = ip.startsWith('-');
    const digits = ip.replace('-', '');
    const slots: string[] = [' ', ' ', ' ', ' '];
    for (let i = 0; i < digits.length && i < 4; i++) slots[4 - digits.length + i] = digits[i];
    if (neg) slots[Math.max(0, 3 - digits.length)] = '-';
    slots.push(fp ?? '0');
    for (let i = 0; i < 5; i++) {
      const x = bx0 + i * BP + (i === 4 ? DP : 0);
      drawDigit(ctx, x, by, BW, BH, SEG[slots[i]] ?? 0, ghost, lit);
    }
    drawDot(ctx, bx0 + 3 * BP + BW + 14, by + BH - 9, 9, ghost, lit);
    // unità
    ctx.font = '600 66px "Helvetica Neue", Arial, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = lit ? LIT_CORE : ghost;
    ctx.shadowColor = LIT_GLOW;
    ctx.shadowBlur = lit ? 14 : 0;
    ctx.fillText(label, bx0 + 4 * BP + DP + BW + 22, by + BH);
    ctx.shadowBlur = 0;

    // --- timer: "88:88"
    const TH = 104;
    const TW = 52;
    const TP = 64;
    const CG = 26;
    const ty = by + BH - TH;
    const tx0 = 34;
    const hasColon = time.includes(':');
    const tchars = time.replace(':', '').toUpperCase().slice(-4);
    const tslots = [' ', ' ', ' ', ' '];
    if (hasColon) {
      const [mm, ss] = time.split(':');
      const m = mm.slice(-2);
      for (let i = 0; i < m.length; i++) tslots[2 - m.length + i] = m[i];
      const s = (ss ?? '').padStart(2, '0').slice(0, 2);
      tslots[2] = s[0];
      tslots[3] = s[1];
    } else {
      for (let i = 0; i < tchars.length; i++) tslots[i] = tchars[i];
    }
    for (let i = 0; i < 4; i++) {
      const x = tx0 + i * TP + (i >= 2 ? CG : 0);
      drawDigit(ctx, x, ty, TW, TH, time ? SEG[tslots[i]] ?? 0 : 0, ghost, lit && !!time);
    }
    const cx = tx0 + 2 * TP - (TP - TW) / 2 + CG / 2 - 6;
    drawDot(ctx, cx + TH * 0.62 * SKEW, ty + TH * 0.32, 5.5, ghost, lit && hasColon);
    drawDot(ctx, cx + TH * 0.3 * SKEW, ty + TH * 0.7, 5.5, ghost, lit && hasColon);

    // indicatori minori: icona cronometro e batteria (spenti / accesi tenui)
    ctx.strokeStyle = lit && time ? 'rgba(200,225,255,0.55)' : ghost;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(48, 40, 11, 0, Math.PI * 2);
    ctx.moveTo(48, 40);
    ctx.lineTo(48, 33);
    ctx.stroke();
    ctx.strokeStyle = lit ? 'rgba(200,225,255,0.4)' : ghost;
    ctx.strokeRect(CW - 76, 22, 40, 18);
    ctx.fillStyle = lit ? 'rgba(200,225,255,0.4)' : ghost;
    ctx.fillRect(CW - 36, 27, 4, 8);
    ctx.fillRect(CW - 72, 26, 26, 10);

    dispTex.needsUpdate = true;
  };

  const setDisplay = (g: number, tm?: string, lb?: string) => {
    grams = g;
    if (tm !== undefined) time = tm;
    if (lb !== undefined) label = lb;
    redraw();
  };

  const setActive = (on: boolean) => {
    active = on;
    redraw();
  };

  const press = (b: 'tare' | 'timer') => {
    buttons[b].t = 0;
  };

  const update = (dt: number) => {
    const target = active ? 1 : 0.55;
    glow += (target - glow) * Math.min(1, dt * 8);
    dispMat.color.setScalar(glow);
    for (const k of ['tare', 'timer'] as const) {
      const b = buttons[k];
      b.t = Math.min(1, b.t + dt / 0.35);
      const p = Math.sin(Math.PI * Math.min(1, b.t / 0.6)) * (b.t < 0.6 ? 1 : 0);
      const base = active ? 0.5 : 0.18;
      b.mat.color.setScalar(base + p * 0.9 + (1 - b.t) * 0.25);
      const s = 1 - p * 0.08;
      b.mesh.scale.set(s, s, 1);
      b.mesh.position.y = GLASS_TOP + 0.002 - p * 0.004;
    }
  };

  setDisplay(0, '0:00');
  return { group, setDisplay, setActive, press, update };
}
