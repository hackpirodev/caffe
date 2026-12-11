// Bollitore da piano cottura a collo d'oca (~1 L), modellato sulle foto di riferimento.
// Corpo a tronco di cono in acciaio spazzolato, fascia in silicone ardesia con nervature
// a zig-zag e striscia di presa con 3 pad, coperchio piatto a ribalta con termometro,
// leva d'acciaio con pad per il pollice, manico inclinato soft-touch.
// Nessun marchio, logo o testo.
// Unità: centimetri. Y in alto. Beccuccio verso -X, manico verso +X.
// `group` è il pivot: la sua origine coincide con la punta del beccuccio.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface KettleModel {
  group: THREE.Group;
  restTipHeight: number;
  /** posizione della punta rispetto al centro del fondo del bollitore */
  tipOffset: THREE.Vector3;
  base: THREE.Group;
  baseHeight: number;
  setHeating(k: number): void;
  setTemperature(c: number): void;
  update?(dt: number, t: number): void;
}

type V2 = [number, number];

// ---------------------------------------------------------------------------
// dimensioni (dalle proporzioni delle foto: altezza/diametro fondo ≈ 1.3)
const WALL_Y0 = 0.5; // inizio parete sopra il bordino arrotolato
const WALL_Y1 = 13.6; // fine parete (inizio spalla)
const WALL_R0 = 5.38;
const WALL_R1 = 4.26;
const RIM_Y = 14.02; // bordo superiore del corpo
const SLEEVE_Y0 = 3.55; // fascia in silicone
const SLEEVE_Y1 = 12.0;
const SLEEVE_T = 0.12; // spessore base del silicone
const RIB_H = 0.14; // altezza nervature
const RIB_COUNT = 26;
const ZIG_PERIODS = 6;
const ZIG_AMP = 0.16;
const LID_Y = 14.04; // base del coperchio
const LID_T = 0.26; // spessore totale (con smussi)
const LID_TOP = LID_Y + LID_T;
const LID_R = 4.33;

function wallR(y: number) {
  const t = THREE.MathUtils.clamp((y - WALL_Y0) / (WALL_Y1 - WALL_Y0), 0, 1);
  return WALL_R0 + (WALL_R1 - WALL_R0) * t;
}
const SLOPE = Math.atan2(WALL_R0 - WALL_R1, WALL_Y1 - WALL_Y0); // inclinazione della parete

// ---------------------------------------------------------------------------
// helpers
function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}
function lathe(pts: V2[], seg = 96): THREE.LatheGeometry {
  const clean: THREE.Vector2[] = [];
  for (const p of pts) {
    const v = new THREE.Vector2(Math.max(0, p[0]), p[1]);
    const last = clean[clean.length - 1];
    if (!last || last.distanceTo(v) > 1e-4) clean.push(v);
  }
  return new THREE.LatheGeometry(clean, seg);
}
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** mappa di rugosità a righe sottili (spazzolatura lungo u) */
function brushedTexture(): THREE.CanvasTexture {
  const W = 256, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(110,110,110)';
  g.fillRect(0, 0, W, H);
  const r = rand(23);
  for (let i = 0; i < 900; i++) {
    const y = r() * H;
    const v = Math.floor(70 + r() * 110);
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.35})`;
    g.fillRect(0, y, W, 0.4 + r() * 1.2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** quadrante del termometro: niente scritte, solo tacche e zone colorate */
const DIAL_C0 = 20; // °C all'inizio scala
const DIAL_C1 = 110; // °C a fondo scala
const DIAL_A0 = 180; // gradi canvas (0 = ore 3, senso orario): ore 9
const DIAL_A1 = 395; // poco sotto le ore 3
function dialAngleDeg(c: number) {
  const k = THREE.MathUtils.clamp((c - DIAL_C0) / (DIAL_C1 - DIAL_C0), 0, 1);
  return DIAL_A0 + (DIAL_A1 - DIAL_A0) * k;
}
function dialTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const cx = S / 2, R = S / 2;
  const rad = (d: number) => (d * Math.PI) / 180;
  g.fillStyle = '#1d2634';
  g.beginPath(); g.arc(cx, cx, R, 0, Math.PI * 2); g.fill();
  // metà inferiore teal (verso il manico) con granulosità
  g.fillStyle = '#17a596';
  g.beginPath(); g.moveTo(cx, cx); g.arc(cx, cx, R * 0.96, rad(8), rad(172)); g.closePath(); g.fill();
  const r = rand(5);
  for (let i = 0; i < 900; i++) {
    const a = rad(10 + r() * 160), d = r() * R * 0.94;
    g.fillStyle = r() < 0.5 ? 'rgba(120,240,225,0.35)' : 'rgba(0,70,70,0.35)';
    g.fillRect(cx + Math.cos(a) * d, cx + Math.sin(a) * d, 3, 3);
  }
  // fascia arancio a sinistra (ore 9) come nel quadrante reale
  g.fillStyle = '#f08a1c';
  g.beginPath(); g.moveTo(cx, cx); g.arc(cx, cx, R * 0.96, rad(172), rad(186)); g.closePath(); g.fill();
  // zona "ideale" arancio sulla scala (85–96 °C)
  g.strokeStyle = '#f39320';
  g.lineWidth = R * 0.13;
  g.beginPath(); g.arc(cx, cx, R * 0.86, rad(dialAngleDeg(85)), rad(dialAngleDeg(96))); g.stroke();
  // tacche
  for (let t = DIAL_C0; t <= DIAL_C1; t += 5) {
    const a = rad(dialAngleDeg(t));
    const major = t % 10 === 0;
    const r0 = R * (major ? 0.74 : 0.8), r1 = R * 0.92;
    g.strokeStyle = 'rgba(235,240,245,0.9)';
    g.lineWidth = major ? 5 : 3;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cx + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cx + Math.sin(a) * r1);
    g.stroke();
  }
  // grafica centrale grigio chiaro: disco dentellato con voluta
  g.fillStyle = '#cfd2d4';
  g.beginPath();
  const teeth = 36;
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = R * (i % 2 ? 0.36 : 0.4);
    const x = cx + Math.cos(a) * rr, y = cx + Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.fill();
  g.strokeStyle = '#3a4350';
  g.lineWidth = 10;
  g.beginPath(); g.arc(cx + R * 0.05, cx - R * 0.02, R * 0.2, rad(200), rad(470)); g.stroke();
  g.fillStyle = '#3a4350';
  g.beginPath(); g.arc(cx + R * 0.1, cx - R * 0.18, R * 0.06, 0, Math.PI * 2); g.fill();
  // anello interno scuro del vetro
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = 8;
  g.beginPath(); g.arc(cx, cx, R - 4, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// sweep planare (curva nel piano XY): sezione arbitraria, anelli con scala/offset
interface Ring { t: number; s: number; off: number }
function sweep(
  curve: THREE.Curve<THREE.Vector3>,
  rings: Ring[],
  radial: number,
  section: (a: number, t: number) => [number, number],
): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3();
  const B = new THREE.Vector3(0, 0, 1);
  rings.forEach((ring) => {
    curve.getPointAt(ring.t, P);
    curve.getTangentAt(ring.t, T);
    N.set(-T.y, T.x, 0).normalize();
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const [sn, sb] = section(a, ring.t);
      pos.push(
        P.x + T.x * ring.off + (N.x * sn + B.x * sb) * ring.s,
        P.y + T.y * ring.off + (N.y * sn + B.y * sb) * ring.s,
        P.z + T.z * ring.off + (N.z * sn + B.z * sb) * ring.s,
      );
      uv.push(j / radial, ring.t);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const j1 = (j + 1) % radial;
      const a = i * radial + j, b = (i + 1) * radial + j, c = i * radial + j1, d = (i + 1) * radial + j1;
      idx.push(a, c, b, c, d, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** sezione a superellisse (p=2 cerchio, p grande ≈ rettangolo arrotondato) */
function superSection(hn: (t: number) => number, hb: (t: number) => number, p: number) {
  const e = 2 / p;
  return (a: number, t: number): [number, number] => {
    const c = Math.cos(a), s = Math.sin(a);
    return [hn(t) * Math.sign(c) * Math.pow(Math.abs(c), e), hb(t) * Math.sign(s) * Math.pow(Math.abs(s), e)];
  };
}
function ringsUniform(n: number, t0 = 0, t1 = 1): Ring[] {
  const out: Ring[] = [];
  for (let i = 0; i <= n; i++) out.push({ t: t0 + ((t1 - t0) * i) / n, s: 1, off: 0 });
  return out;
}
/** chiusura a cupola in fondo alla curva */
function domeEnd(len: number, k: number): Ring[] {
  const out: Ring[] = [];
  for (let i = 1; i <= k; i++) {
    const ph = (i / k) * Math.PI * 0.5;
    out.push({ t: 1, s: Math.max(0.001, Math.cos(ph)), off: Math.sin(ph) * len });
  }
  return out;
}

// ---------------------------------------------------------------------------
// fascia in silicone: nervature a zig-zag (spigoli netti ai vertici dello zig-zag)
function ribbedSleeve(): THREE.BufferGeometry {
  const vA = SLEEVE_Y0 + 0.22, vB = SLEEVE_Y1 - 0.2;
  const p = (vB - vA) / RIB_COUNT;
  const SPR = 8; // campioni per nervatura
  const uMin = vA - ZIG_AMP - p, uMax = vB + ZIG_AMP + p;
  const rows = Math.ceil((uMax - uMin) / p) * SPR;
  const kinks = ZIG_PERIODS * 2;
  const COLS = 4; // colonne per tratto rettilineo
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const h = (u: number) => {
    const s = (((u - vA) / p) % 1 + 1) % 1;
    return RIB_H * Math.pow(Math.sin(Math.PI * s), 0.6);
  };
  for (let k = 0; k < kinks; k++) {
    const th0 = (k / kinks) * Math.PI * 2, th1 = ((k + 1) / kinks) * Math.PI * 2;
    const z0 = k % 2 ? -ZIG_AMP : ZIG_AMP, z1 = -z0;
    const start = pos.length / 3;
    for (let i = 0; i <= rows; i++) {
      const u = uMin + ((uMax - uMin) * i) / rows;
      const hu = h(u);
      for (let j = 0; j <= COLS; j++) {
        const f = j / COLS;
        const th = th0 + (th1 - th0) * f;
        const v = THREE.MathUtils.clamp(u + z0 + (z1 - z0) * f, vA, vB);
        const r = wallR(v) + SLEEVE_T + hu;
        pos.push(Math.sin(th) * r, v, Math.cos(th) * r);
        uv.push(th / (Math.PI * 2), v / 14);
      }
    }
    const row = COLS + 1;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < COLS; j++) {
        const a = start + i * row + j, b = a + 1, c = a + row, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** striscia liscia verticale della presa (patch sul cono) */
function gripStrip(thC: number, halfW: number): THREE.BufferGeometry {
  const COLS = 18;
  const vs = [SLEEVE_Y0 - 0.01, SLEEVE_Y0 + 0.05, SLEEVE_Y0 + 0.12, SLEEVE_Y1 - 0.12, SLEEVE_Y1 - 0.05, SLEEVE_Y1 + 0.01];
  const lift = [0, 0.7, 1, 1, 0.7, 0];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const D = RIB_H + 0.08;
  vs.forEach((v, i) => {
    for (let j = 0; j <= COLS; j++) {
      const f = j / COLS;
      const th = thC - halfW + 2 * halfW * f;
      const e = Math.min(f, 1 - f) * 2 * halfW; // distanza angolare dal bordo
      const edge = Math.sin(Math.min(1, e / 0.07) * Math.PI * 0.5);
      const r = wallR(v) + SLEEVE_T + D * edge * lift[i] - 0.03 * (1 - edge);
      pos.push(Math.sin(th) * r, v, Math.cos(th) * r);
      uv.push(f, i / (vs.length - 1));
    }
  });
  const row = COLS + 1;
  for (let i = 0; i < vs.length - 1; i++) {
    for (let j = 0; j < COLS; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** profilo del coperchio: cerchio + linguetta posteriore squadrata verso la cerniera, con feritoie */
function lidShape(thermoX: number): THREE.Shape {
  const half = 3.1, back = 4.85, cr = 0.35;
  const xi = Math.sqrt(LID_R * LID_R - half * half);
  const a0 = Math.atan2(half, xi);
  const s = new THREE.Shape();
  s.moveTo(xi, half);
  s.absarc(0, 0, LID_R, a0, Math.PI * 2 - a0, false);
  s.lineTo(back - cr, -half);
  s.quadraticCurveTo(back, -half, back, -half + cr);
  s.lineTo(back, half - cr);
  s.quadraticCurveTo(back, half, back - cr, half);
  s.lineTo(xi, half);
  // tre feritoie ad arco concentriche al termometro
  const R = 2.2, w = 0.11, len = 0.17;
  for (const c of [Math.PI - 0.6, Math.PI, Math.PI + 0.6]) {
    const h = new THREE.Path();
    h.absarc(thermoX, 0, R + w, c - len, c + len, false);
    h.absarc(thermoX + Math.cos(c + len) * R, Math.sin(c + len) * R, w, c + len, c + len + Math.PI, false);
    h.absarc(thermoX, 0, R - w, c + len, c - len, true);
    h.absarc(thermoX + Math.cos(c - len) * R, Math.sin(c - len) * R, w, c - len + Math.PI, c - len + Math.PI * 2, false);
    s.holes.push(h);
  }
  return s;
}

// ---------------------------------------------------------------------------
export function createKettle(): KettleModel {
  // ---- materiali
  const brushed = brushedTexture();
  brushed.repeat.set(1, 3);
  const steel = new THREE.MeshPhysicalMaterial({
    color: 0x9e9e9b,
    metalness: 1,
    roughness: 0.75,
    roughnessMap: brushed,
    anisotropy: 0.55,
  });
  const flatBrushed = brushed.clone();
  flatBrushed.repeat.set(0.12, 0.12);
  flatBrushed.rotation = Math.PI / 2;
  const steelFlat = new THREE.MeshPhysicalMaterial({ color: 0xb2b1ad, metalness: 1, roughness: 0.7, roughnessMap: flatBrushed });
  const steelPlain = new THREE.MeshStandardMaterial({ color: 0xb5b3ae, metalness: 1, roughness: 0.28 });
  const silicone = new THREE.MeshPhysicalMaterial({
    color: 0x333b47,
    roughness: 0.62,
    metalness: 0,
    sheen: 0.18,
    sheenColor: new THREE.Color(0x8794a8),
    sheenRoughness: 0.55,
  });
  const softTouch = new THREE.MeshPhysicalMaterial({
    color: 0x3b3f46,
    roughness: 0.72,
    metalness: 0,
    sheen: 0.25,
    sheenColor: new THREE.Color(0x7a808a),
    sheenRoughness: 0.6,
  });
  const padMat = new THREE.MeshPhysicalMaterial({ color: 0x2c3440, roughness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.6 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x23282f, roughness: 0.85 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9, side: THREE.DoubleSide });

  const body = new THREE.Group();
  body.name = 'kettle-body';
  const add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], parent: THREE.Object3D = body) => {
    const mesh = new THREE.Mesh(g, m);
    parent.add(mesh);
    return mesh;
  };

  // ---- corpo in acciaio
  const prof: V2[] = [
    [0, 0.3], [4.85, 0.3], [5.02, 0.22], [5.12, 0.06], [5.28, 0.0], [5.45, 0.04],
    [5.54, 0.15], [5.56, 0.29], [5.5, 0.41], [5.4, 0.48],
  ];
  const wallYs = [WALL_Y0 + 0.02, 1.5, 1.55, 1.6, 3.0, 6, 9, 12, WALL_Y1];
  for (const y of wallYs) prof.push([wallR(y) - (y === 1.55 ? 0.035 : 0), y]);
  prof.push([4.245, 13.78], [4.21, 13.9], [4.14, 13.99], [4.04, RIM_Y], [3.95, RIM_Y - 0.03], [3.9, 13.7], [0, 13.7]);
  add(lathe(prof, 128), steel);
  // fondo interno scuro (visibile dalle feritoie)
  add(new THREE.CircleGeometry(3.9, 40).rotateX(-Math.PI / 2).translate(0, 13.72, 0), inner);

  // ---- fascia in silicone
  add(ribbedSleeve(), silicone);
  // labbri lisci in alto e in basso (coprono la chiusura delle nervature)
  const lipR = (y: number) => wallR(y) + SLEEVE_T + RIB_H + 0.01;
  const yA = SLEEVE_Y0 + 0.27, yB = SLEEVE_Y1 - 0.25;
  add(lathe([
    [wallR(SLEEVE_Y0) - 0.01, SLEEVE_Y0], [lipR(SLEEVE_Y0) - 0.05, SLEEVE_Y0], [lipR(SLEEVE_Y0), SLEEVE_Y0 + 0.05],
    [lipR(yA), yA - 0.03], [lipR(yA) - 0.06, yA], [wallR(yA) + SLEEVE_T, yA + 0.01],
  ], 128), silicone);
  add(lathe([
    [wallR(yB) + SLEEVE_T, yB - 0.01], [lipR(yB) - 0.06, yB], [lipR(yB), yB + 0.03],
    [lipR(SLEEVE_Y1), SLEEVE_Y1 - 0.05], [lipR(SLEEVE_Y1) - 0.05, SLEEVE_Y1], [wallR(SLEEVE_Y1) - 0.01, SLEEVE_Y1],
  ], 128), silicone);

  // striscia di presa con 3 pad (lato beccuccio, verso -Z)
  const stripTh = Math.atan2(-0.8, -0.6);
  const stripHalf = 0.24;
  add(gripStrip(stripTh, stripHalf), silicone);
  const padTh = stripTh + 0.09;
  for (const y of [5.15, 7.8, 10.45]) {
    const g = new RoundedBoxGeometry(0.9, 1.75, 0.5, 3, 0.18);
    const m = add(g, silicone);
    const r = wallR(y) + SLEEVE_T + RIB_H + 0.08;
    m.position.set(Math.sin(padTh) * r, y, Math.cos(padTh) * r);
    m.rotation.order = 'YXZ';
    m.rotation.y = padTh;
    m.rotation.x = -SLOPE;
  }

  // ---- coperchio piatto a ribalta
  const THERMO_X = 2.8;
  const lidGeo = new THREE.ExtrudeGeometry(lidShape(THERMO_X), {
    depth: LID_T - 0.08,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 72,
  });
  lidGeo.rotateX(-Math.PI / 2);
  lidGeo.translate(0, LID_Y + 0.04, 0);
  add(lidGeo, steelFlat);
  // gonna interna del coperchio
  add(new THREE.CylinderGeometry(3.88, 3.88, 0.35, 64, 1, true).translate(0, LID_Y - 0.15, 0), steelPlain);

  // linguetta in gomma sul fronte (lato beccuccio)
  const tab = add(new RoundedBoxGeometry(0.75, 0.62, 2.9, 2, 0.14), rubber);
  tab.position.set(-LID_R + 0.18, LID_TOP + 0.2, 0);

  // ---- staffa del manico, cerniera
  const brY = 12.95;
  const bracket = add(new RoundedBoxGeometry(0.32, 2.1, 2.0, 2, 0.08), steelPlain);
  bracket.position.set(wallR(brY) + 0.12, brY, 0);
  bracket.rotation.z = SLOPE;
  const HINGE = new THREE.Vector3(4.72, 13.98, 0);
  add(new THREE.CylinderGeometry(0.17, 0.17, 2.5, 20).rotateX(Math.PI / 2).translate(HINGE.x, HINGE.y, 0), steelPlain);
  for (const z of [-1.0, 1.0]) {
    const ch = add(new RoundedBoxGeometry(0.75, 0.9, 0.14, 2, 0.05), steelPlain);
    ch.position.set(HINGE.x - 0.12, HINGE.y - 0.3, z);
  }

  // ---- manico: corta testa sotto il pad + impugnatura inclinata (~48°), sezione quadrata arrotondata
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(5.55, 13.6, 0),
    new THREE.Vector3(6.5, 13.62, 0),
    new THREE.Vector3(7.3, 13.35, 0),
    new THREE.Vector3(8.1, 12.55, 0),
    new THREE.Vector3(10.6, 9.7, 0),
    new THREE.Vector3(13.0, 7.0, 0),
  ], false, 'centripetal');
  const domeStart = (len: number, k: number): Ring[] => {
    const out: Ring[] = [];
    for (let i = k; i >= 1; i--) {
      const ph = (i / k) * Math.PI * 0.5;
      out.push({ t: 0, s: Math.max(0.001, Math.cos(ph)), off: -Math.sin(ph) * len });
    }
    return out;
  };
  const hRings = [...domeStart(0.35, 5), ...ringsUniform(64), ...domeEnd(0.45, 6)];
  const hn = (t: number) => 0.76 - 0.05 * Math.sin(Math.PI * THREE.MathUtils.clamp((t - 0.25) / 0.75, 0, 1));
  const hb = (t: number) => 0.9 - 0.08 * t;
  add(sweep(handleCurve, hRings, 32, superSection(hn, hb, 4.5)), softTouch);
  // braccio d'acciaio fisso: dalla staffa alla testa del manico (sotto la leva)
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(4.42, 13.3, 0),
    new THREE.Vector3(4.62, 13.85, 0),
    new THREE.Vector3(5.1, 14.28, 0),
    new THREE.Vector3(5.9, 14.4, 0),
    new THREE.Vector3(6.9, 14.42, 0),
  ], false, 'centripetal');
  add(sweep(armCurve, ringsUniform(24), 20, superSection(() => 0.06, () => 0.62, 10)), steelPlain);

  // ---- leva d'acciaio: dal termometro, sopra la cerniera, fino al pad del pollice
  const strapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(THERMO_X, LID_TOP + 0.06, 0),
    new THREE.Vector3(3.9, LID_TOP + 0.06, 0),
    new THREE.Vector3(4.6, LID_TOP + 0.04, 0),
    new THREE.Vector3(5.1, LID_TOP + 0.16, 0),
    new THREE.Vector3(5.9, LID_TOP + 0.3, 0),
    new THREE.Vector3(6.75, LID_TOP + 0.33, 0),
  ], false, 'centripetal');
  const strapW = (t: number) => 1.62 - 0.12 * Math.sin(Math.PI * t);
  add(sweep(strapCurve, ringsUniform(40), 24, superSection(() => 0.06, strapW, 10)), steelFlat);
  // estremità tonde della leva
  const thermoBase = new THREE.Vector3(THERMO_X, LID_TOP + 0.06, 0);
  add(new THREE.CylinderGeometry(1.66, 1.66, 0.12, 48).translate(thermoBase.x, thermoBase.y, 0), steelFlat);
  const padC = strapCurve.getPointAt(1);
  add(new THREE.CylinderGeometry(1.66, 1.66, 0.12, 48).translate(padC.x, padC.y, 0), steelFlat);
  // pad del pollice
  add(lathe([[0, 0], [1.6, 0], [1.66, 0.1], [1.64, 0.24], [1.5, 0.33], [0, 0.36]], 48).translate(padC.x, padC.y + 0.06, 0), padMat);

  // ---- termometro analogico
  const thermo = new THREE.Group();
  thermo.position.set(thermoBase.x, thermoBase.y + 0.06, 0);
  body.add(thermo);
  add(lathe([[0, 0], [1.5, 0], [1.56, 0.08], [1.58, 0.35], [1.53, 0.55], [1.42, 0.68], [1.33, 0.7], [1.28, 0.64], [1.26, 0.58], [0, 0.58]], 64), steelPlain, thermo);
  const dial = new THREE.Group();
  dial.position.y = 0.59;
  dial.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1), // canvas destra → -Z
    new THREE.Vector3(-1, 0, 0), // canvas alto → beccuccio (-X)
    new THREE.Vector3(0, 1, 0), // normale del quadrante in alto
  ));
  thermo.add(dial);
  add(new THREE.CircleGeometry(1.3, 48), new THREE.MeshStandardMaterial({ map: dialTexture(), roughness: 0.45 }), dial);
  const needle = new THREE.Group();
  needle.position.z = 0.04;
  dial.add(needle);
  const needleMat = new THREE.MeshStandardMaterial({ color: 0xe8331c, roughness: 0.4, emissive: 0x3a0800 });
  add(new THREE.BoxGeometry(1.15, 0.045, 0.02).translate(0.42, 0, 0), needleMat, needle);
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16).rotateX(Math.PI / 2), needleMat, needle);
  // vetro: cupola trasparente leggera (niente transmission)
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0, clearcoat: 1, depthWrite: false });
  add(new THREE.SphereGeometry(2.2, 40, 6, 0, Math.PI * 2, 0, Math.asin(1.32 / 2.2)).translate(0, 0.62 - Math.sqrt(2.2 * 2.2 - 1.32 * 1.32), 0), glass, thermo);

  // ---- beccuccio a collo d'oca (attacco basso, sale verticale, curva in fuori)
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.5, 3.2, 0),
    new THREE.Vector3(-5.3, 3.28, 0),
    new THREE.Vector3(-6.0, 3.7, 0),
    new THREE.Vector3(-6.42, 4.6, 0),
    new THREE.Vector3(-6.6, 6.0, 0),
    new THREE.Vector3(-6.85, 9.0, 0),
    new THREE.Vector3(-7.08, 11.0, 0),
    new THREE.Vector3(-7.42, 12.25, 0),
    new THREE.Vector3(-8.0, 13.0, 0),
    new THREE.Vector3(-8.75, 13.5, 0),
  ], false, 'centripetal');
  const SL = spoutCurve.getLength();
  const spoutR = (t: number) => {
    const d = t * SL;
    let r = 0.225 - 0.04 * t;
    const s = THREE.MathUtils.clamp((d - 0.6) / 1.0, 0, 1);
    r += 0.28 * Math.pow(1 - s, 2.2); // raccordo saldato al corpo
    return r;
  };
  add(sweep(spoutCurve, ringsUniform(150), 20, (a, t) => [Math.cos(a) * spoutR(t), Math.sin(a) * spoutR(t)]), steel);
  // taglio dritto della punta: corona + interno scuro
  const tipLocal = spoutCurve.getPointAt(1);
  const tipT = spoutCurve.getTangentAt(1);
  const rTip = spoutR(1);
  const tipQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tipT);
  const crown = add(new THREE.RingGeometry(rTip - 0.05, rTip, 20), steelPlain);
  crown.position.copy(tipLocal);
  crown.quaternion.copy(tipQ);
  const bore = add(new THREE.CylinderGeometry(rTip - 0.05, rTip - 0.05, 0.4, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.2), inner);
  bore.position.copy(tipLocal);
  bore.quaternion.copy(tipQ);

  // ---- assemblaggio pivot
  const group = new THREE.Group();
  group.name = 'kettle-pivot';
  body.position.set(-tipLocal.x, -tipLocal.y, -tipLocal.z);
  group.add(body);

  // ---------------------------------------------------------------------------
  // piastra a induzione sottile e minimale
  const base = new THREE.Group();
  base.name = 'kettle-base';
  const BH = 1.0;
  const BR = 8.4;
  const housing = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.7, metalness: 0.2 });
  add(lathe([[0, 0.12], [BR - 0.45, 0.12], [BR - 0.3, 0.2], [BR - 0.22, BH - 0.2], [BR - 0.24, BH - 0.06], [0, BH - 0.06]], 128), housing, base);
  // anello spazzolato sul bordo superiore
  add(lathe([[BR - 0.38, BH - 0.06], [BR - 0.2, BH - 0.06], [BR - 0.12, BH - 0.12], [BR - 0.1, BH - 0.32], [BR - 0.18, BH - 0.34], [BR - 0.22, BH - 0.2]], 128), steel, base);
  // vetro nero
  const glassTop = new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 });
  add(lathe([[0, BH], [BR - 0.42, BH], [BR - 0.36, BH - 0.03], [BR - 0.36, BH - 0.08]], 128), glassTop, base);
  // piedini
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    add(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 20).translate(Math.sin(a) * (BR - 1.6), 0.06, Math.cos(a) * (BR - 1.6)), rubber, base);
  }
  // anello LED serigrafato sul vetro (si illumina in riscaldamento)
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, emissive: 0xff4a14, emissiveIntensity: 0, roughness: 0.5 });
  add(new THREE.RingGeometry(6.15, 6.3, 128).rotateX(-Math.PI / 2).translate(0, BH + 0.004, 0), ledMat, base);
  // piccolo LED di stato sul fronte (+Z)
  const ledDotMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, emissive: 0xff5a1e, emissiveIntensity: 0 });
  add(new THREE.CircleGeometry(0.13, 20).rotateX(-Math.PI / 2).translate(0, BH + 0.004, BR - 1.2), ledDotMat, base);

  // ---- stato
  let heat = 0;
  const setHeating = (k: number) => {
    heat = THREE.MathUtils.clamp(k, 0, 1);
  };
  const setTemperature = (c: number) => {
    // angolo canvas (orario) → rotazione locale (antioraria)
    needle.rotation.z = -THREE.MathUtils.degToRad(dialAngleDeg(c));
  };
  setTemperature(22);

  const update = (_dt: number, t: number) => {
    const breathe = 0.85 + 0.15 * Math.sin(t * 2.4);
    ledMat.emissiveIntensity = heat * 5 * breathe;
    ledMat.color.setScalar(0.03 * (1 - heat));
    ledDotMat.emissiveIntensity = 0.15 + heat * 3 * breathe;
  };
  update(0, 0);

  return {
    group,
    restTipHeight: tipLocal.y,
    tipOffset: tipLocal.clone(),
    base,
    baseHeight: BH,
    setHeating: (k) => { setHeating(k); update(0, 0); },
    setTemperature,
    update,
  };
}
