// Architettura del caffè vintage: pareti in intonaco salvia/oliva, pavimento in cotto, soffitto chiaro,
// vetrata con telaio a griglia verde e luce esterna sovraesposta, pilastro in doghe di recupero,
// capriate in legno scuro, mattoni a vista dove l'intonaco è caduto, balconcino verde con balaustra.
// Geometria statica fusa per materiale (≈10 draw call), texture procedurali su canvas.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CEILING_Y, FLOOR_Y, PILLAR, ROOM, WINDOW, type EnvPart } from './layout';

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

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function mat(px: number, py: number, pz: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return _m.compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

/** raccoglie geometrie (posizione, normale, uv, colore) da fondere in un'unica mesh */
class Bucket {
  geos: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation = 0xffffff) {
    const geo = g.clone().applyMatrix4(m);
    _c.set(color);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([_c.r, _c.g, _c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geos.push(geo);
    g.dispose();
    return geo;
  }
  mesh(material: THREE.Material, name: string) {
    const geo = mergeGeometries(this.geos)!;
    this.geos.forEach((g) => g.dispose());
    this.geos = [];
    const m = new THREE.Mesh(geo, material);
    m.name = name;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    return m;
  }
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ───────────────────────── texture procedurali ─────────────────────────

/** intonaco a macchie: grigio chiaro neutro, tinto dal colore dei vertici (≈ #848f60) */
function plasterTexture(): THREE.CanvasTexture {
  const S = 512;
  const { c, g } = canvas(S, S);
  const r = rng(11);
  g.fillStyle = '#e6e6dc';
  g.fillRect(0, 0, S, S);
  // macchie larghe, disegnate anche ai bordi opposti per la ripetizione senza cuciture
  const blob = (x: number, y: number, rad: number, col: string) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
      gr.addColorStop(0, col);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
    }
  };
  // macchie piccole (≈1/3 rispetto a prima) e a contrasto dimezzato: niente nuvole che sembrano sporco
  for (let i = 0; i < 160; i++) {
    const light = r() < 0.5;
    const a = light ? 0.05 + r() * 0.08 : 0.03 + r() * 0.05;
    blob(r() * S, r() * S, 10 + r() * 37, light ? `rgba(255,255,245,${a})` : `rgba(70,70,40,${a})`);
  }
  // grana fine
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 16;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // qualche crepa sottile e striature di pennellata
  g.strokeStyle = 'rgba(60,60,40,0.13)';
  g.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    let x = r() * S, y = r() * S;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 22; y += 6 + r() * 10; g.lineTo(x, y); }
    g.stroke();
  }
  return tex(c, true);
}

/** venatura del legno: base chiara con striature orizzontali, tinta dal colore per istanza/vertice */
function grainTexture(): THREE.CanvasTexture {
  const W = 512, H = 64;
  const { c, g } = canvas(W, H);
  const r = rng(5);
  g.fillStyle = '#d9d2c8';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) {
    const y = r() * H, a = 0.05 + r() * 0.14;
    g.strokeStyle = r() < 0.7 ? `rgba(40,25,15,${a})` : `rgba(255,245,230,${a})`;
    g.lineWidth = 0.6 + r() * 2.2;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= W; x += 32) g.lineTo(x, y + Math.sin(x * 0.01 + i) * (1 + r() * 2));
    g.stroke();
  }
  // nodi e segni di chiodi (legno di recupero)
  for (let i = 0; i < 5; i++) {
    const x = r() * W, y = 10 + r() * (H - 20);
    g.fillStyle = 'rgba(40,22,12,0.35)';
    g.beginPath(); g.ellipse(x, y, 6 + r() * 6, 2.5 + r() * 2, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 8; i++) {
    g.fillStyle = 'rgba(20,15,12,0.55)';
    g.fillRect(r() * W, 8 + r() * (H - 16), 2, 2);
  }
  // usura chiara sui bordi
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, 'rgba(0,0,0,0.25)');
  gr.addColorStop(0.12, 'rgba(0,0,0,0)');
  gr.addColorStop(0.88, 'rgba(0,0,0,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  return tex(c);
}

/** pavimento in cotto: 8×8 piastrelle da 40 cm (una ripetizione = 320 cm) con fuga scura */
const FLOOR_TILE = 40;
const FLOOR_N = 8;
function floorTexture(): THREE.CanvasTexture {
  const S = 1024, T = S / FLOOR_N;
  const { c, g } = canvas(S, S);
  const r = rng(23);
  const base = ['#9a5532', '#ad6a3d', '#8c4b2c'];
  g.fillStyle = '#3e2a1e';
  g.fillRect(0, 0, S, S);
  const grout = 3;
  for (let i = 0; i < FLOOR_N; i++) for (let j = 0; j < FLOOR_N; j++) {
    const x = i * T + grout / 2, y = j * T + grout / 2, w = T - grout;
    _c.set(base[Math.floor(r() * base.length)]).offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.06, (r() - 0.5) * 0.06);
    g.fillStyle = `#${_c.getHexString()}`;
    g.fillRect(x, y, w, w);
    // nuvole di cottura e usura al centro
    for (let k = 0; k < 6; k++) {
      const bx = x + r() * w, by = y + r() * w, rad = 12 + r() * 40;
      const gr = g.createRadialGradient(bx, by, 0, bx, by, rad);
      const dark = r() < 0.55;
      gr.addColorStop(0, dark ? `rgba(90,40,15,${0.1 + r() * 0.15})` : `rgba(240,190,130,${0.08 + r() * 0.14})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.save(); g.beginPath(); g.rect(x, y, w, w); g.clip();
      g.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
      g.restore();
    }
    // bordo leggermente più scuro (piastrella fatta a mano)
    g.strokeStyle = 'rgba(70,30,12,0.28)';
    g.lineWidth = 3;
    g.strokeRect(x + 1.5, y + 1.5, w - 3, w - 3);
  }
  // tozzetti scuri agli incroci delle fughe
  g.fillStyle = '#3a2418';
  for (let i = 0; i <= FLOOR_N; i++) for (let j = 0; j <= FLOOR_N; j++) {
    g.save();
    g.translate((i % FLOOR_N) * T, (j % FLOOR_N) * T);
    g.rotate(Math.PI / 4);
    g.fillRect(-6, -6, 12, 12);
    g.restore();
  }
  // macchie d'usura a bassa frequenza (3–4 piastrelle), ripetute ai bordi per la cucitura
  for (let i = 0; i < 9; i++) {
    const x = r() * S, y = r() * S, rad = T * (1.5 + r() * 0.6);
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
      gr.addColorStop(0, 'rgba(20,8,2,0.09)');
      gr.addColorStop(0.6, 'rgba(20,8,2,0.05)');
      gr.addColorStop(1, 'rgba(20,8,2,0)');
      g.fillStyle = gr;
      g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
    }
  }
  // grana
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 12;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return tex(c, true);
}

/** mattoni a vista con malta, bordo irregolare d'intonaco caduto (alpha) */
const BRICK = { w: 70, h: 90 };
function brickTexture(): THREE.CanvasTexture {
  const PX = 4; // px per cm
  const W = BRICK.w * PX, H = BRICK.h * PX;
  const { c, g } = canvas(W, H);
  const r = rng(31);
  // contorno irregolare
  const pts: [number, number][] = [];
  const N = 40;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const cx = Math.cos(a), sy = Math.sin(a);
    // superellisse: quasi rettangolare con angoli rosicchiati
    const k = 1 / Math.pow(Math.pow(Math.abs(cx), 3.2) + Math.pow(Math.abs(sy), 3.2), 1 / 3.2);
    const jag = 0.78 + r() * 0.2 - (i % 5 === 0 ? r() * 0.12 : 0);
    pts.push([W / 2 + cx * k * jag * W * 0.5, H / 2 + sy * k * jag * H * 0.5]);
  }
  const path = () => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  // bordo d'intonaco rotto (chiaro) appena fuori dal mattone
  g.save();
  path();
  g.lineWidth = 5;
  g.strokeStyle = '#879068';
  g.stroke();
  g.restore();
  g.save();
  path();
  g.clip();
  g.fillStyle = '#5e4a3c'; // malta vecchia, scura
  g.fillRect(0, 0, W, H);
  const bw = 22 * PX, bh = 6.5 * PX, mortar = 1.3 * PX;
  const brickBase = new THREE.Color('#7a3426');
  let row = 0;
  for (let y = -bh / 2; y < H; y += bh + mortar, row++) {
    let x = -(r() * bw);
    while (x < W) {
      const len = bw * (0.85 + r() * 0.3); // lunghezze irregolari ±15%
      const k = 0.9 + r() * 0.2; // ±10% di luminosità
      _c.copy(brickBase).multiplyScalar(k).offsetHSL((r() - 0.5) * 0.02, -0.1 + (r() - 0.5) * 0.06, 0);
      g.fillStyle = `#${_c.getHexString()}`;
      const yy = y + (r() - 0.5) * 1.2;
      g.fillRect(x, yy, len, bh);
      // faccia consumata e sporca
      g.fillStyle = `rgba(${r() < 0.7 ? '30,12,6' : '150,95,70'},${0.04 + r() * 0.06})`;
      g.fillRect(x + r() * len * 0.5, yy + r() * bh * 0.4, len * (0.2 + r() * 0.5), bh * (0.3 + r() * 0.5));
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fillRect(x, yy + bh - 2, len, 2);
      x += len + mortar;
    }
  }
  // fuliggine verso i bordi della chiazza (≈20%)
  {
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(1, H / W);
    const gr = g.createRadialGradient(0, 0, W * 0.15, 0, 0, W * 0.5);
    gr.addColorStop(0, 'rgba(18,10,6,0)');
    gr.addColorStop(1, 'rgba(18,10,6,0.22)');
    g.fillStyle = gr;
    g.fillRect(-W, -W, W * 2, W * 2);
    g.restore();
  }
  // ombra interna in alto/sinistra: il mattone è un po' più indietro dell'intonaco
  path();
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(25,12,6,0.45)';
  g.translate(4, 5);
  g.stroke();
  g.restore();
  // residui d'intonaco sui mattoni
  for (let i = 0; i < 7; i++) {
    const [px, py] = pts[Math.floor(r() * N)];
    g.fillStyle = 'rgba(140,147,108,0.9)';
    g.beginPath(); g.ellipse(px + (W / 2 - px) * 0.08, py + (H / 2 - py) * 0.08, 3 + r() * 7, 2 + r() * 4, r() * 3, 0, Math.PI * 2); g.fill();
  }
  return tex(c);
}

/** esterno sovraesposto: cielo chiarissimo, facciata chiara con due finestre, fronde in alto, marciapiede caldo.
 *  Zona vista dalla vetrata ≈ x 118..394, y 80..460 (il piano è più grande dell'apertura per la parallasse). */
function outdoorTexture(): THREE.CanvasTexture {
  const W = 512, H = 512;
  const { c, g } = canvas(W, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.55, '#fbf8ee');
  gr.addColorStop(1, '#efe6d2');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.filter = 'blur(9px)';
  // facciata di fronte, chiara e calda
  g.fillStyle = 'rgba(214,200,172,0.7)';
  g.fillRect(90, 170, 250, 270);
  g.fillStyle = 'rgba(196,180,150,0.45)'; // cornicione
  g.fillRect(84, 165, 262, 16);
  // due finestre scure
  g.fillStyle = 'rgba(92,86,76,0.6)';
  g.fillRect(140, 230, 52, 82);
  g.fillRect(236, 230, 52, 82);
  g.fillStyle = 'rgba(120,110,95,0.4)';
  g.fillRect(140, 345, 52, 40);
  // massa d'alberi nel terzo alto (verde)
  g.fillStyle = 'rgba(112,150,88,0.75)';
  for (const [x, y, rr] of [[340, 80, 80], [420, 130, 85], [290, 40, 60], [470, 60, 70], [380, 170, 55], [180, 30, 55]] as const) {
    g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(80,118,64,0.45)';
  for (const [x, y, rr] of [[360, 120, 45], [440, 160, 40], [300, 70, 35]] as const) {
    g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(90,70,50,0.45)'; // tronco
  g.fillRect(392, 170, 12, 240);
  // fascia calda a terra (marciapiede e strada)
  const gg = g.createLinearGradient(0, 410, 0, H);
  gg.addColorStop(0, 'rgba(206,170,128,0)');
  gg.addColorStop(0.25, 'rgba(206,170,128,0.65)');
  gg.addColorStop(1, 'rgba(180,140,100,0.75)');
  g.fillStyle = gg;
  g.fillRect(0, 410, W, H - 410);
  g.fillStyle = 'rgba(200,110,85,0.4)'; // cavalletto rosso lontano
  g.fillRect(350, 340, 10, 110);
  g.fillRect(372, 340, 10, 110);
  g.filter = 'none';
  return tex(c);
}

/** riflessi della vetrata: una striscia verticale tenue per vetro (alpha), un solo piano */
function glassStreakTexture(cols: number, rows: number): THREE.CanvasTexture {
  const W = 512, H = 512;
  const { c, g } = canvas(W, H);
  const r = rng(77);
  const cw = W / cols, rh = H / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = i * cw + cw * (0.25 + r() * 0.4), w = cw * (0.12 + r() * 0.12);
    const gr = g.createLinearGradient(x - w, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.save();
    g.beginPath(); g.rect(i * cw, j * rh, cw, rh); g.clip();
    g.translate(x, j * rh + rh / 2); g.transform(1, 0, -0.25, 1, 0, 0); g.translate(-x, -(j * rh + rh / 2));
    g.fillStyle = gr;
    g.fillRect(x - w, j * rh, w * 2, rh);
    g.restore();
  }
  return tex(c);
}

// ───────────────────────── pareti, pavimento, soffitto ─────────────────────────

type Facing = '+x' | '-x' | '+y' | '-y' | '+z';
const WALL_PERIOD = 240; // cm per ripetizione dell'intonaco

/** quad con UV proiettate dal mondo (cm / periodo) per texture continue tra pareti */
function quad(b: Bucket, cx: number, cy: number, cz: number, w: number, h: number, facing: Facing, color: THREE.ColorRepresentation, period: number) {
  const rot: Record<Facing, [number, number]> = { '+z': [0, 0], '+x': [0, Math.PI / 2], '-x': [0, -Math.PI / 2], '+y': [-Math.PI / 2, 0], '-y': [Math.PI / 2, 0] };
  const [rx, ry] = rot[facing];
  const geo = b.add(new THREE.PlaneGeometry(w, h), mat(cx, cy, cz, rx, ry, 0), color);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (facing === '+z') uv.setXY(i, x / period, y / period);
    else if (facing === '+x' || facing === '-x') uv.setXY(i, z / period, y / period);
    else uv.setXY(i, x / period, z / period);
  }
}

const WALL_UP = 0x7d875c; // salvia/oliva sopra lo zoccolo
const WALL_LOW = 0x6f784f; // un filo più scura sotto la riga
const DADO_Y = -40;

/** rettangolo di parete diviso in fascia bassa e alta (tinte diverse) */
function wallRect(b: Bucket, facing: '+z' | '+x' | '-x', at: number, u0: number, u1: number, y0: number, y1: number) {
  const parts: [number, number, number][] = [];
  if (y0 < DADO_Y) parts.push([y0, Math.min(y1, DADO_Y), WALL_LOW]);
  if (y1 > DADO_Y) parts.push([Math.max(y0, DADO_Y), y1, WALL_UP]);
  for (const [a, c, col] of parts) {
    const w = u1 - u0, h = c - a, cu = (u0 + u1) / 2, cy = (a + c) / 2;
    if (facing === '+z') quad(b, cu, cy, at, w, h, facing, col, WALL_PERIOD);
    else quad(b, at, cy, cu, w, h, facing, col, WALL_PERIOD);
  }
}

// ───────────────────────── factory ─────────────────────────

export function createArchitecture(): EnvPart {
  const group = new THREE.Group();
  group.name = 'architecture';
  const r = rng(97);

  const { xMin, xMax, zBack, zFront } = ROOM;
  const W = xMax - xMin, D = zFront - zBack, H = CEILING_Y - FLOOR_Y;
  const midX = (xMin + xMax) / 2, midZ = (zBack + zFront) / 2;

  // ── pareti (fondo, sinistra, destra con l'apertura della vetrata e le sue spallette)
  const walls = new Bucket();
  wallRect(walls, '+z', zBack, xMin, xMax, FLOOR_Y, CEILING_Y);
  wallRect(walls, '+x', xMin, zBack, zFront, FLOOR_Y, CEILING_Y);
  wallRect(walls, '-x', xMax, zBack, WINDOW.zMin, FLOOR_Y, CEILING_Y);
  wallRect(walls, '-x', xMax, WINDOW.zMax, zFront, FLOOR_Y, CEILING_Y);
  wallRect(walls, '-x', xMax, WINDOW.zMin, WINDOW.zMax, FLOOR_Y, WINDOW.yMin);
  wallRect(walls, '-x', xMax, WINDOW.zMin, WINDOW.zMax, WINDOW.yMax, CEILING_Y);
  const REVEAL = 26; // spessore del muro nella vetrata
  const wz = WINDOW.zMax - WINDOW.zMin, wy = WINDOW.yMax - WINDOW.yMin;
  const wcz = (WINDOW.zMin + WINDOW.zMax) / 2, wcy = (WINDOW.yMin + WINDOW.yMax) / 2;
  const rx = xMax + REVEAL / 2;
  quad(walls, rx, WINDOW.yMax, wcz, REVEAL, wz, '-y', 0xa2aa80, WALL_PERIOD); // architrave (più chiaro: prende luce)
  {
    // spallette laterali: facce verso l'interno dell'apertura
    const g1 = walls.add(new THREE.PlaneGeometry(REVEAL, wy), mat(rx, wcy, WINDOW.zMin, 0, 0, 0), 0x9aa378);
    const g2 = walls.add(new THREE.PlaneGeometry(REVEAL, wy), mat(rx, wcy, WINDOW.zMax, 0, Math.PI, 0), 0x9aa378);
    for (const g of [g1, g2]) {
      const pos = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / WALL_PERIOD, pos.getY(i) / WALL_PERIOD);
    }
  }
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTexture(), vertexColors: true, roughness: 0.9, metalness: 0 });
  const wallMesh = walls.mesh(wallMat, 'arch-walls');
  wallMesh.receiveShadow = true;
  wallMesh.castShadow = true; // il muro sopra/accanto alla vetrata ferma il sole
  group.add(wallMesh);

  // ── pavimento in cotto
  const floorTex = floorTexture();
  const floorGeo = new THREE.PlaneGeometry(W, D);
  floorGeo.rotateX(-Math.PI / 2);
  floorGeo.translate(midX, FLOOR_Y, midZ);
  {
    const pos = floorGeo.attributes.position as THREE.BufferAttribute, uv = floorGeo.attributes.uv as THREE.BufferAttribute;
    const P = FLOOR_TILE * FLOOR_N;
    // allinea le fughe al centro del tavolo del set
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - 8 + FLOOR_TILE / 2) / P, -(pos.getZ(i) + 4 + FLOOR_TILE / 2) / P);
  }
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.65, metalness: 0, envMapIntensity: 0.8 }));
  floor.name = 'arch-floor';
  floor.receiveShadow = true;
  floor.matrixAutoUpdate = false;
  group.add(floor);

  // ── soffitto chiaro
  const ceilGeo = new THREE.PlaneGeometry(W, D);
  ceilGeo.rotateX(Math.PI / 2);
  ceilGeo.translate(midX, CEILING_Y, midZ);
  const ceiling = new THREE.Mesh(ceilGeo, new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.95, metalness: 0 }));
  ceiling.name = 'arch-ceiling';
  ceiling.castShadow = true; // niente sole attraverso il soffitto
  ceiling.receiveShadow = true;
  ceiling.matrixAutoUpdate = false;
  group.add(ceiling);

  // ── verniciato (telaio della vetrata, davanzale, zoccolo e riga salvia, balconcino)
  const paint = new Bucket();
  const GREEN = 0x3f6b45;
  {
    // stesse proporzioni della chiazza di sole del modulo luci (3 colonne × 4 righe, 512 px)
    const frameZ = (22 / 512) * wz, mullZ = (16 / 512) * wz;
    const frameY = (22 / 512) * wy, mullY = (16 / 512) * wy;
    const fx = xMax + 4, fd = 6; // telaio a filo interno, profondo 6 cm
    paint.add(box(fd, frameY, wz), mat(fx, WINDOW.yMax - frameY / 2, wcz), GREEN);
    paint.add(box(fd, frameY, wz), mat(fx, WINDOW.yMin + frameY / 2, wcz), GREEN);
    paint.add(box(fd, wy, frameZ), mat(fx, wcy, WINDOW.zMin + frameZ / 2), GREEN);
    paint.add(box(fd, wy, frameZ), mat(fx, wcy, WINDOW.zMax - frameZ / 2), GREEN);
    const cw = (wz - frameZ * 2 - mullZ * 2) / 3;
    for (let i = 1; i < 3; i++) paint.add(box(fd - 1, wy - frameY * 2, mullZ), mat(fx, wcy, WINDOW.zMin + frameZ + i * cw + (i - 0.5) * mullZ), GREEN);
    const rh = (wy - frameY * 2 - mullY * 3) / 4;
    for (let j = 1; j < 4; j++) paint.add(box(fd - 1, mullY, wz - frameZ * 2), mat(fx, WINDOW.yMin + frameY + j * rh + (j - 0.5) * mullY, wcz), GREEN);
    // davanzale in legno verniciato
    paint.add(box(REVEAL + 6, 4, wz + 10), mat(xMax + REVEAL / 2 - 3, WINDOW.yMin - 2, wcz), 0x4d7752);
  }
  const SKIRT = 0x5e6a44, DADO = 0x6e7b4f;
  {
    // fasce lungo le pareti: zoccolo a terra (12 cm) e riga a y = -40
    const runs: { facing: '+z' | '+x' | '-x'; at: number; u0: number; u1: number; dado: boolean }[] = [
      { facing: '+z', at: zBack, u0: xMin, u1: PILLAR.xMin, dado: true },
      { facing: '+z', at: zBack, u0: PILLAR.xMax, u1: xMax, dado: true },
      { facing: '+x', at: xMin, u0: zBack, u1: zFront, dado: true },
      { facing: '-x', at: xMax, u0: zBack, u1: WINDOW.zMin, dado: true },
      { facing: '-x', at: xMax, u0: WINDOW.zMin, u1: WINDOW.zMax, dado: false },
      { facing: '-x', at: xMax, u0: WINDOW.zMax, u1: zFront, dado: true },
    ];
    for (const run of runs) {
      const len = run.u1 - run.u0, cu = (run.u0 + run.u1) / 2;
      const bands: [number, number, number, number][] = [[FLOOR_Y + 6, 12, 1.6, SKIRT]];
      if (run.dado) bands.push([DADO_Y, 4.5, 1.2, DADO]);
      for (const [y, h, d, col] of bands) {
        if (run.facing === '+z') paint.add(box(len, h, d), mat(cu, y, run.at + d / 2), col);
        else {
          const s = run.facing === '+x' ? 1 : -1;
          paint.add(box(d, h, len), mat(run.at + (s * d) / 2, y, cu), col);
        }
      }
    }
  }

  // ── balconcino verde in alto sul muro sinistro
  const BAL = { x: xMin + 1, z: -120, w: 84, y0: 120, y1: 200 };
  const BAL_GREEN = 0x5d7a4e, OCHRE = 0xc9a23a, GLASS = 0x2b3428;
  const balusters: THREE.Matrix4[] = [];
  {
    const { x, z, w, y0 } = BAL;
    const deep = 24;
    // fondo della finestra (ante con vetri scuri) contro il muro
    const winY0 = y0 + 4, winY1 = 190, winH = winY1 - winY0, wcyB = (winY0 + winY1) / 2;
    paint.add(box(3, winH, w - 6), mat(x + 1.5, wcyB, z), GLASS);
    const stile = 5;
    for (const dz of [-(w - 6) / 2 + stile / 2, 0, (w - 6) / 2 - stile / 2]) paint.add(box(5, winH, dz === 0 ? 6 : stile), mat(x + 3, wcyB, z + dz), BAL_GREEN);
    for (const yy of [winY0 + 3, winY1 - 3, wcyB + 4]) paint.add(box(5, 5, w - 6), mat(x + 3, yy, z), BAL_GREEN);
    // pannelli bassi pieni delle ante (sotto la traversa centrale)
    for (const s of [-1, 1]) paint.add(box(3.5, wcyB - winY0 - 6, (w - 6) / 2 - 9), mat(x + 3.5, (winY0 + wcyB) / 2 + 1, z + s * ((w - 6) / 4)), 0x6a8a58);
    // stipiti esterni e cornicione ocra con dentelli
    for (const s of [-1, 1]) paint.add(box(7, winH + 6, 6), mat(x + 3.5, wcyB, z + s * (w / 2 - 3)), BAL_GREEN);
    paint.add(box(12, 4, w + 14), mat(x + 6, BAL.y1 - 7, z), OCHRE);
    paint.add(box(9, 3, w + 10), mat(x + 4.5, BAL.y1 - 3.5, z), 0xb08a2c);
    for (let i = 0; i < 10; i++) paint.add(box(3, 4, 4.5), mat(x + 10.5, BAL.y1 - 11, z - (w + 4) / 2 + 4 + i * ((w - 4) / 9)), OCHRE);
    // soletta del balcone e mensole
    paint.add(box(deep, 5, w + 6), mat(x + deep / 2, y0 + 2.5, z), BAL_GREEN);
    paint.add(box(deep + 2, 2, w + 8), mat(x + deep / 2, y0 - 0.5, z), 0x4a6440);
    for (const s of [-1, 1]) paint.add(box(deep - 4, 10, 5), mat(x + (deep - 4) / 2, y0 - 6.5, z + s * (w / 2 - 6), 0, 0, 0), 0x4a6440);
    // balaustra: corrimano ocra, zoccolo, montanti d'angolo e ritorni laterali
    const bx = x + deep - 4, railY = y0 + 5 + 22;
    paint.add(box(5, 3.5, w + 4), mat(bx, railY + 1.75, z), OCHRE);
    paint.add(box(4, 2.5, w), mat(bx, y0 + 6.2, z), OCHRE);
    for (const s of [-1, 1]) {
      paint.add(box(5, 25, 5), mat(bx, y0 + 5 + 12.5, z + s * (w / 2)), BAL_GREEN);
      paint.add(box(deep - 6, 3.5, 4), mat(x + (deep - 6) / 2, railY + 1.75, z + s * (w / 2)), OCHRE);
    }
    const n = 15;
    for (let i = 0; i < n; i++) {
      const zz = z - w / 2 + 5 + (i * (w - 10)) / (n - 1);
      balusters.push(new THREE.Matrix4().makeTranslation(bx, y0 + 7.5, zz));
    }
  }
  const paintMesh = paint.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 }), 'arch-painted');
  paintMesh.castShadow = true; // i montanti fanno ombra a griglia sul pavimento
  paintMesh.receiveShadow = true;
  group.add(paintMesh);

  // colonnine tornite (instanced)
  {
    const prof: [number, number][] = [[0, 0], [1.6, 0], [1.6, 1.5], [1.0, 2.5], [1.0, 5], [2.0, 8.5], [1.3, 12], [0.8, 14], [1.4, 16], [0.9, 18], [1.6, 18.6], [1.6, 19.5], [0, 19.5]];
    const lathe = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 7);
    const im = new THREE.InstancedMesh(lathe, new THREE.MeshStandardMaterial({ color: OCHRE, roughness: 0.55, metalness: 0 }), balusters.length);
    balusters.forEach((m, i) => im.setMatrixAt(i, m));
    im.name = 'arch-balusters';
    im.matrixAutoUpdate = false;
    im.computeBoundingSphere();
    group.add(im);
  }

  // ── esterno luminoso dietro la vetrata
  {
    const ow = wz + 160, oh = wy + 120;
    const og = new THREE.PlaneGeometry(ow, oh);
    const outdoor = new THREE.Mesh(og, new THREE.MeshStandardMaterial({
      color: 0x000000, emissive: 0xf3efe2, emissiveMap: outdoorTexture(), emissiveIntensity: 1.0, roughness: 1, metalness: 0,
    }));
    outdoor.position.set(xMax + 70, wcy + 10, wcz);
    outdoor.rotation.y = -Math.PI / 2;
    outdoor.name = 'arch-outdoor';
    outdoor.matrixAutoUpdate = false;
    outdoor.updateMatrix();
    group.add(outdoor);
    // riflesso tenue sui vetri (stessa griglia 3×4 del telaio)
    const sg = new THREE.PlaneGeometry(wz, wy);
    const streak = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({
      map: glassStreakTexture(3, 4), transparent: true, opacity: 0.06, depthWrite: false, toneMapped: false,
    }));
    streak.position.set(xMax - 0.5, wcy, wcz);
    streak.rotation.y = -Math.PI / 2;
    streak.name = 'arch-glass';
    streak.renderOrder = 1;
    streak.matrixAutoUpdate = false;
    streak.updateMatrix();
    group.add(streak);
  }

  // ── pilastro rivestito di doghe di recupero (instanced, colore per istanza)
  const grain = grainTexture();
  {
    const PW = PILLAR.xMax - PILLAR.xMin, PD = PILLAR.zFront - zBack, t = 2;
    const pcx = (PILLAR.xMin + PILLAR.xMax) / 2, pcz = (PILLAR.zFront + zBack) / 2;
    const tones = [0x5a3a24, 0x7a4b2c, 0x9a6a43, 0x4a3020];
    const items: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const put = (x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.Color) =>
      items.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)), c: col });
    const MEAN = new THREE.Color(0x6b4429);
    // ventaglio di toni ridotto (−30% verso la media); nella fascia dietro al dripper (y −10..70)
    // ancora più compatto e con jitter di luminosità entro ±6%: una massa calma, non righe a contrasto
    const tone = (yc = 1e9) => {
      const calm = yc > -10 && yc < 70;
      const col = new THREE.Color(tones[Math.floor(r() * tones.length)]).lerp(MEAN, calm ? 0.6 : 0.3);
      col.offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.08, 0);
      return col.multiplyScalar(1 + (r() - 0.5) * (calm ? 0.1 : 0.12));
    };
    // anima scura dietro le fughe
    put(pcx, FLOOR_Y + H / 2, pcz - 1, PW - 2, H, PD - 2, new THREE.Color(0x24160d));
    let y = FLOOR_Y;
    while (y < CEILING_Y - 0.5) {
      const ph = Math.min(9 + r() * 3, CEILING_Y - y);
      const yc = y + ph / 2, hh = ph - 0.5;
      // fronte: una doga intera o due spezzoni
      const fz = PILLAR.zFront - t / 2;
      if (r() < 0.45) {
        const cut = PILLAR.xMin + PW * (0.25 + r() * 0.5);
        put((PILLAR.xMin - t + cut) / 2, yc, fz + (r() - 0.5) * 0.4, cut - (PILLAR.xMin - t) - 0.3, hh, t, tone(yc));
        put((cut + PILLAR.xMax + t) / 2, yc, fz + (r() - 0.5) * 0.4, PILLAR.xMax + t - cut - 0.3, hh, t, tone(yc));
      } else put(pcx, yc, fz, PW + t * 2, hh, t, tone(yc));
      // fianchi
      put(PILLAR.xMin - t / 2, yc, pcz - t / 2, t, hh, PD - t, tone(yc));
      put(PILLAR.xMax + t / 2, yc, pcz - t / 2, t, hh, PD - t, tone(yc));
      y += ph;
    }
    // rivestimento a doghe sul muro destro: fascia accanto alla vetrata e fascione sopra di essa
    const cx = xMax - t / 2;
    const clad = (z0: number, z1: number, y0: number, y1: number) => {
      let yy = y0;
      while (yy < y1 - 0.5) {
        const ph = Math.min(9 + r() * 3, y1 - yy);
        const yc = yy + ph / 2, hh = ph - 0.5;
        if (z1 - z0 > 120 && r() < 0.6) {
          const cut = z0 + (z1 - z0) * (0.3 + r() * 0.4);
          put(cx + (r() - 0.5) * 0.3, yc, (z0 + cut) / 2, t, hh, cut - z0 - 0.3, tone());
          put(cx + (r() - 0.5) * 0.3, yc, (cut + z1) / 2, t, hh, z1 - cut - 0.3, tone());
        } else put(cx + (r() - 0.5) * 0.3, yc, (z0 + z1) / 2, t, hh, z1 - z0, tone());
        yy += ph;
      }
    };
    clad(WINDOW.zMax, WINDOW.zMax + 40, FLOOR_Y, CEILING_Y);
    clad(WINDOW.zMin, WINDOW.zMax, 196, CEILING_Y);
    const im = new THREE.InstancedMesh(box(1, 1, 1), new THREE.MeshStandardMaterial({ map: grain, roughness: 0.82, metalness: 0 }), items.length);
    items.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c); });
    im.name = 'arch-pillar';
    im.receiveShadow = true;
    im.matrixAutoUpdate = false;
    im.computeBoundingSphere();
    group.add(im);
  }

  // ── capriate in legno scuro con piastre bullonate (una mesh)
  {
    const tr = new Bucket();
    const WOOD = 0x3b2618, PLATE = 0x1f1a17;
    const beam = (x0: number, y0: number, x1: number, y1: number, z: number, w: number, h: number, col = WOOD) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      tr.add(box(len, h, w), mat((x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, Math.atan2(y1 - y0, x1 - x0)), col);
    };
    const plate = (x: number, y: number, z: number, w: number) => {
      for (const s of [-1, 1]) {
        tr.add(box(17, 17, 0.8), mat(x, y, z + s * (w / 2 + 0.4)), PLATE);
        for (const [bx, by] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) tr.add(box(1.8, 1.8, 1.2), mat(x + bx, y + by, z + s * (w / 2 + 1.2)), 0x0f0c0a);
      }
    };
    const CH = 14, CW = 12; // sezione corrente
    const chordY = 200 + CH / 2;
    const ridgeX = -25, ridgeY = CEILING_Y - CH / 2 - 0.5;
    const rafterY = (x: number) => x <= ridgeX
      ? chordY + ((x - xMin) / (ridgeX - xMin)) * (ridgeY - chordY)
      : chordY + ((xMax - x) / (xMax - ridgeX)) * (ridgeY - chordY);
    // capriate a z: distanze dai cavi delle lampade (z -146, -92, -34) e dal ventilatore (z 80, r 70) ≥ 15 cm
    const TRUSS_Z = [-118, -12, 180];
    for (const z of TRUSS_Z) {
      beam(xMin, chordY, xMax, chordY, z, CW, CH);
      beam(xMin, chordY + 3, ridgeX, ridgeY, z, CW, CH);
      beam(ridgeX, ridgeY, xMax, chordY + 3, z, CW, CH);
      // monaco e aste: pannelli da ~60 cm, verticali e diagonali verso il colmo
      beam(ridgeX, chordY, ridgeX, ridgeY, z, 10, 12);
      const panels = 4;
      for (const side of [-1, 1]) {
        const end = side < 0 ? xMin : xMax;
        for (let k = 1; k < panels; k++) {
          const xa = end + ((ridgeX - end) * k) / panels;
          const xb = end + ((ridgeX - end) * (k + 1)) / panels;
          beam(xa, chordY, xa, rafterY(xa) - 2, z, 9, 9);
          beam(xa, chordY + 3, xb, rafterY(xb) - 3, z, 9, 9);
          plate(xa, chordY, z, CW);
        }
      }
      plate(ridgeX, chordY, z, CW);
      plate(ridgeX, ridgeY - 4, z, CW);
      for (const end of [xMin + 12, xMax - 12]) plate(end, chordY + 2, z, CW);
    }
    // arcarecci lungo z appoggiati sui puntoni (lontani dai cavi delle lampade x 27/92/150)
    for (const px of [-150, 60]) {
      const yb = rafterY(px) + CH / 2 - 1;
      const ph = CEILING_Y - yb;
      tr.add(box(12, ph, D), mat(px, yb + ph / 2, midZ), WOOD);
    }
    // trave radice contro il muro di fondo, sotto il soffitto
    tr.add(box(W, 14, 12), mat(midX, CEILING_Y - 7, zBack + 6), WOOD);
    const trMesh = tr.mesh(new THREE.MeshStandardMaterial({ map: grain, vertexColors: true, roughness: 0.78, metalness: 0 }), 'arch-trusses');
    trMesh.receiveShadow = true;
    group.add(trMesh);
  }

  // ── mattoni a vista sul muro di fondo (lontano dal poster in x -168..-132)
  {
    const bt = brickTexture();
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(BRICK.w, BRICK.h), new THREE.MeshStandardMaterial({
      map: bt, color: 0xd2cbc4, alphaTest: 0.5, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    bm.position.set(-212, 22, zBack + 0.15);
    bm.name = 'arch-bricks';
    bm.receiveShadow = true;
    bm.matrixAutoUpdate = false;
    bm.updateMatrix();
    group.add(bm);
  }

  for (const c of group.children) if (c.matrixAutoUpdate === false) c.updateMatrix();
  return { group };
}
