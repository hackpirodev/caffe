// V60 Drip Decanter in vetro (taglia 02): cono a 60° con nervature a spirale e bordo svasato con beccuccio,
// fascia in silicone nero a clessidra sul collo, caraffa a campana con fondo piatto. Filtro in carta kraft.
// Unità: cm. Origine = centro del fondo della caraffa, y in su. Il beccuccio punta verso -X.
// Niente transmission: il vetro è un sottile velo trasparente (blending additivo dei riflessi).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAN30 = Math.tan(Math.PI / 6);
const CONE_R0 = 0.7;
const CONE_R1 = 5.7;
const CONE_Y1 = 22.2;
const CONE_Y0 = CONE_Y1 - (CONE_R1 - CONE_R0) / TAN30; // ≈ 13.54
const RIM_TOP = 22.72;

export const V60_DIMS = {
  coneY0: CONE_Y0,
  coneY1: CONE_Y1,
  coneR0: CONE_R0,
  coneR1: CONE_R1,
  dripY: CONE_Y0 - 0.45,
  height: RIM_TOP,
} as const;

export interface V60Model {
  group: THREE.Group;
  filter: THREE.Mesh;
  setFilterWet(k: number): void;
  innerRadiusAt(y: number): number;
  setLiquid(ml: number, coffeeness: number): void;
  liquidLevel(ml: number): number;
  update?(dt: number, t: number): void;
}

const K = TAN30;
const WALL = 0.25; // spessore orizzontale del cono
const rIn = (y: number) => CONE_R0 + K * (y - CONE_Y0);
const cOut = (y: number) => rIn(y) + WALL;

// fascia in silicone (clessidra) e collo in vetro sotto di essa
const BAND_Y0 = 9.8;
const BAND_Y1 = 17.9;
const BAND_T = 0.28;
const bandR = (y: number) => {
  const t = (y - BAND_Y0) / (BAND_Y1 - BAND_Y0);
  return 4.95 + 0.4 * (t - 0.5) - 0.4 * Math.pow(Math.sin(Math.PI * t), 1.3);
};
const neckOut = (y: number) => (y <= BAND_Y1 ? bandR(y) - BAND_T - 0.01 : bandR(BAND_Y1) - BAND_T - 0.01 + 0.1 * (y - BAND_Y1));
const GLASS = 0.22; // spessore della caraffa
const FLOOR_Y = 0.42;

// ---------- utilità ----------
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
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

/** Polilinea con raccordi circolari agli spigoli. pts: [r, y, raggioRaccordo]. */
function roundedProfile(pts: [number, number, number][], step = 0.12): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  const P = pts.map(([x, y]) => new THREE.Vector2(x, y));
  const pushLine = (a: THREE.Vector2, b: THREE.Vector2) => {
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / (step * 3.5)));
    for (let i = out.length ? 1 : 0; i <= n; i++) out.push(a.clone().lerp(b, i / n));
  };
  let cur = P[0].clone();
  for (let i = 1; i < P.length; i++) {
    const c = P[i];
    const rad = pts[i][2];
    if (i === P.length - 1 || rad <= 0) {
      pushLine(cur, c);
      cur = c.clone();
      continue;
    }
    const d0 = c.clone().sub(P[i - 1]).normalize();
    const d1 = P[i + 1].clone().sub(c).normalize();
    const ang = Math.acos(THREE.MathUtils.clamp(-d0.dot(d1), -1, 1));
    if (ang > Math.PI - 0.02) {
      pushLine(cur, c);
      cur = c.clone();
      continue;
    }
    const lim = 0.48 * Math.min(c.distanceTo(P[i - 1]), c.distanceTo(P[i + 1]));
    let tLen = rad / Math.tan(ang / 2);
    let rad2 = rad;
    if (tLen > lim) {
      tLen = lim;
      rad2 = lim * Math.tan(ang / 2);
    }
    const a = c.clone().addScaledVector(d0, -tLen);
    const b = c.clone().addScaledVector(d1, tLen);
    pushLine(cur, a);
    const bis = d1.clone().sub(d0).normalize();
    const center = c.clone().addScaledVector(bis, rad2 / Math.sin(ang / 2));
    const a0 = Math.atan2(a.y - center.y, a.x - center.x);
    let a1 = Math.atan2(b.y - center.y, b.x - center.x);
    const cross = d0.x * d1.y - d0.y * d1.x;
    if (cross > 0 && a1 < a0) a1 += Math.PI * 2;
    if (cross < 0 && a1 > a0) a1 -= Math.PI * 2;
    const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * rad2) / (step * 0.6)));
    for (let k = 1; k <= n; k++) {
      const t = a0 + ((a1 - a0) * k) / n;
      out.push(new THREE.Vector2(center.x + Math.cos(t) * rad2, center.y + Math.sin(t) * rad2));
    }
    cur = b.clone();
  }
  return out;
}

/** Griglia (righe x colonne) -> BufferGeometry indicizzata. wrapU: chiude le colonne ad anello. */
function gridGeometry(rows: THREE.Vector3[][], wrapU: boolean, uvs?: [number, number][][], flip = false, colors?: THREE.Color[][]) {
  const nr = rows.length;
  const nc = rows[0].length;
  const pos = new Float32Array(nr * nc * 3);
  const uv = new Float32Array(nr * nc * 2);
  const col = colors ? new Float32Array(nr * nc * 3) : null;
  for (let j = 0; j < nr; j++)
    for (let i = 0; i < nc; i++) {
      const p = rows[j][i];
      const o = j * nc + i;
      pos.set([p.x, p.y, p.z], o * 3);
      const t = uvs ? uvs[j][i] : [i / (nc - 1), j / (nr - 1)];
      uv.set(t, o * 2);
      if (col && colors) col.set([colors[j][i].r, colors[j][i].g, colors[j][i].b], o * 3);
    }
  const idx: number[] = [];
  const cols = wrapU ? nc : nc - 1;
  for (let j = 0; j < nr - 1; j++)
    for (let i = 0; i < cols; i++) {
      const i1 = (i + 1) % nc;
      const a = j * nc + i, b = j * nc + i1, c = (j + 1) * nc + i, d = (j + 1) * nc + i1;
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Tornio "a griglia" (x = sinθ·r, z = cosθ·r) con deformazione opzionale per vertice. */
function lathe(profile: THREE.Vector2[], segs: number, deform?: (r: number, y: number, th: number) => [number, number]) {
  const rows = profile.map((p) => {
    const row: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const [r, y] = deform ? deform(p.x, p.y, th) : [p.x, p.y];
      row.push(new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r));
    }
    return row;
  });
  return gridGeometry(rows, true);
}

// ---------- profilo del vetro ----------
/** Esterno della campana: dal fondo alla base della fascia (spline). */
function bellOuter(): THREE.Vector2[] {
  const ctrl = [
    [4.6, 0.04], [5.3, 0.02], [5.88, 0.42], [6.16, 1.3], [6.2, 2.5], [6.08, 3.9],
    [5.78, 5.4], [5.36, 6.9], [4.9, 8.4], [4.6, 9.4], [neckOut(BAND_Y0), BAND_Y0],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0));
  const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  return c.getSpacedPoints(30).map((p) => new THREE.Vector2(p.x, p.y));
}
function offsetIn(pts: THREE.Vector2[], d: number) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const t = b.clone().sub(a).normalize();
    return new THREE.Vector2(p.x - d * t.y, p.y + d * t.x);
  });
}

// bocca della caraffa: il collo sopra la fascia rientra fino ad accogliere il cono di plastica
const MOUTH_Y = 19.4;
const MOUTH_RO = cOut(MOUTH_Y) + 0.03 + GLASS; // raggio esterno del labbro della caraffa

// beccuccio: il bordo svasato si allunga verso -X
const TAB_TH = Math.PI * 1.5;
const tabShape = (th: number) => {
  const d = Math.atan2(Math.sin(th - TAB_TH), Math.cos(th - TAB_TH)) * 6.8; // cm lungo il bordo
  return smooth(1.9, 0.6, Math.abs(d));
};
const rimDeform = (r: number, y: number, th: number): [number, number] => {
  const w = smooth(22.05, 22.62, y) * tabShape(th);
  return [r + 1.35 * w * smooth(5.6, 6.6, r + 0.4), y - 0.12 * w];
};

function glassProfiles() {
  const bell = bellOuter();
  const neckYs: number[] = [];
  for (let y = BAND_Y0 + 0.6; y < BAND_Y1; y += 0.6) neckYs.push(y);
  // il fondo esterno (appoggiato sulla bilancia) non si disegna: un velo in più sul fondo si vede solo come riflesso
  const outer: [number, number, number][] = [
    ...bell.map((p) => [p.x, p.y, 0] as [number, number, number]),
    ...neckYs.map((y) => [neckOut(y), y, 0] as [number, number, number]),
    [neckOut(BAND_Y1), BAND_Y1, 0],
    [4.92, 18.5, 0.6],
    [MOUTH_RO, MOUTH_Y - 0.1, 0.12],
    [MOUTH_RO - GLASS * 0.5, MOUTH_Y + 0.04, 0.1],
  ];
  const bellIn = offsetIn(bell, GLASS).filter((p) => p.y > FLOOR_Y + 0.05).reverse();
  const inner: [number, number, number][] = [
    [MOUTH_RO - GLASS, MOUTH_Y - 0.1, 0],
    [4.92 - GLASS, 18.5, 0.6],
    [neckOut(BAND_Y1) - GLASS, BAND_Y1, 0],
    ...neckYs.slice().reverse().map((y) => [neckOut(y) - GLASS, y, 0] as [number, number, number]),
    ...bellIn.map((p) => [p.x, p.y, 0] as [number, number, number]),
    [bellIn[bellIn.length - 1].x - 0.1, FLOOR_Y, 0.35],
    [0, FLOOR_Y, 0],
  ];
  const b = roundedProfile(inner, 0.11);
  const full = roundedProfile([...outer, ...inner], 0.17);
  return { b, full };
}

/** Cono in plastica nera: parete esterna, bordo svasato (col beccuccio via rimDeform), superficie interna a 60°. */
function coneProfile() {
  return roundedProfile(
    [
      [CONE_R0, CONE_Y0 - 0.3, 0],
      [1.18, CONE_Y0 - 0.36, 0.14],
      [cOut(21.95), 21.95, 0.35],
      [6.55, 22.47, 0.18],
      [6.9, 22.6, 0.07],
      [6.84, RIM_TOP, 0.06],
      [6.45, 22.68, 0.12],
      [CONE_R1, CONE_Y1, 0.3],
      [CONE_R0, CONE_Y0, 0.05],
      [CONE_R0, CONE_Y0 - 0.3, 0],
    ],
    0.14,
  );
}

/** Linee di giunzione dello stampo: due creste sottilissime sulla parete esterna (±Z). */
function buildMoldSeams() {
  const geos: THREE.BufferGeometry[] = [];
  for (const th of [0, Math.PI]) {
    const rows: THREE.Vector3[][] = [];
    for (let k = 0; k <= 12; k++) {
      const y = CONE_Y0 + 0.2 + ((21.8 - CONE_Y0 - 0.2) * k) / 12;
      const r = cOut(y);
      const row: THREE.Vector3[] = [];
      for (const [dt, dr] of [[-0.035, -0.01], [0, 0.022], [0.035, -0.01]]) {
        const t = th + dt / r;
        row.push(new THREE.Vector3(Math.sin(t) * (r + dr), y, Math.cos(t) * (r + dr)));
      }
      rows.push(row);
    }
    geos.push(gridGeometry(rows, false, undefined, true));
  }
  return mergeGeometries(geos, false)!;
}

/** Raggio interno della caraffa alla quota y (dal profilo arrotondato reale). */
function makeInnerLookup(inner: THREE.Vector2[]) {
  return (y: number) => {
    let best = 0;
    for (let i = 0; i < inner.length - 1; i++) {
      const p = inner[i], q = inner[i + 1];
      const lo = Math.min(p.y, q.y), hi = Math.max(p.y, q.y);
      if (y < lo || y > hi || hi - lo < 1e-6) continue;
      const r = p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y);
      if (r > best) best = r;
    }
    return best;
  };
}

// ---------- nervature a spirale nel cono ----------
function buildRibs() {
  const COUNT = 12;
  const NS = 46, NU = 5;
  const y0 = CONE_Y0 + 0.7, y1 = CONE_Y1 - 0.45;
  const twist = 0.95;
  const geos: THREE.BufferGeometry[] = [];
  const lean = 1 / Math.sqrt(1 + K * K);
  for (let r = 0; r < COUNT; r++) {
    const th0 = (r / COUNT) * Math.PI * 2 + 0.13;
    const rows: THREE.Vector3[][] = [];
    const P = (s: number) => {
      const y = y0 + (y1 - y0) * s;
      const th = th0 + twist * Math.pow(s, 1.25);
      const rr = rIn(y);
      return { p: new THREE.Vector3(Math.cos(th) * rr, y, Math.sin(th) * rr), th };
    };
    for (let k = 0; k <= NS; k++) {
      const s = k / NS;
      const { p, th } = P(s);
      const q = P(Math.min(1, s + 0.002)).p.sub(P(Math.max(0, s - 0.002)).p).normalize();
      const N = new THREE.Vector3(-Math.cos(th) * lean, K * lean, -Math.sin(th) * lean);
      const B = new THREE.Vector3().crossVectors(q, N).normalize();
      const env = smooth(0, 0.12, s) * smooth(1, 0.82, s);
      const h = 0.085 * env;
      const w = 0.17 * (0.55 + 0.45 * env);
      const row: THREE.Vector3[] = [];
      for (let u = 0; u <= NU; u++) {
        const uu = (u / NU) * 2 - 1;
        const prof = Math.pow(Math.cos((uu * Math.PI) / 2), 1.6);
        row.push(p.clone().addScaledVector(B, uu * w).addScaledVector(N, h * prof - 0.03));
      }
      rows.push(row);
    }
    geos.push(gridGeometry(rows, false));
  }
  return mergeGeometries(geos, false)!;
}

// ---------- fascia in silicone ----------
function buildBand() {
  const pts: [number, number, number][] = [[neckOut(BAND_Y0) + 0.01, BAND_Y0 + 0.02, 0], [bandR(BAND_Y0) - 0.02, BAND_Y0, 0.12]];
  for (let k = 1; k < 24; k++) {
    const y = BAND_Y0 + ((BAND_Y1 - BAND_Y0) * k) / 24;
    pts.push([bandR(y), y, 0]);
  }
  pts.push([bandR(BAND_Y1) - 0.02, BAND_Y1, 0.12], [neckOut(BAND_Y1) + 0.01, BAND_Y1 - 0.02, 0]);
  return lathe(roundedProfile(pts, 0.1), 72);
}

// ---------- texture ----------
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** Carta kraft: fibre corte e grana, usata come map + bumpMap. */
function paperTexture(seed: number, crimp: boolean) {
  const S = 512;
  const [c, x] = canvas(S, S);
  const rnd = rng(seed);
  x.fillStyle = '#efefef';
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 1600; i++) {
    const v = 215 + Math.floor(rnd() * 40);
    x.fillStyle = `rgba(${v},${v},${v},0.35)`;
    const r = 2 + rnd() * 9;
    x.beginPath();
    x.arc(rnd() * S, rnd() * S, r, 0, Math.PI * 2);
    x.fill();
  }
  x.lineCap = 'round';
  for (let i = 0; i < 3000; i++) {
    const v = rnd() < 0.55 ? 185 + Math.floor(rnd() * 35) : 252;
    x.strokeStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.4})`;
    x.lineWidth = 0.6 + rnd() * 0.9;
    const px = rnd() * S, py = rnd() * S;
    const a = rnd() * Math.PI * 2, l = 4 + rnd() * 16;
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + Math.cos(a + 0.4) * l * 0.5, py + Math.sin(a + 0.4) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
  }
  if (crimp) {
    x.strokeStyle = 'rgba(165,165,165,0.55)';
    x.lineWidth = 4;
    for (let y = -S; y < S * 2; y += 18) {
      x.beginPath();
      x.moveTo(0, y);
      x.lineTo(S, y + S * 0.18);
      x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// ---------- filtro ----------
const SEAM_TH = Math.PI * 0.35;
const F_OFF = 0.1;
const F_TIP = CONE_Y0 - 0.5;
const F_TOP = RIM_TOP + 1.1;
const ruffle = (() => {
  const rnd = rng(11);
  const waves = [3, 5, 7, 9, 13, 17, 23].map((k) => ({ k, ph: rnd() * 6.28, a: 1 / Math.sqrt(k), sy: (rnd() - 0.5) * 2.2 }));
  return (th: number, y: number) => waves.reduce((s, w) => s + w.a * Math.sin(w.k * th + w.ph + w.sy * y), 0) * 0.55;
})();
const topY = (th: number) =>
  F_TOP + 0.3 * Math.sin(2 * th + 1.1) + 0.18 * Math.sin(3 * th + 2.3) + 0.09 * Math.sin(7 * th + 0.4) + 0.04 * Math.sin(13 * th + 1.9);
function filterR(y: number, th: number) {
  const yb = CONE_Y0;
  const rb = CONE_R0 - F_OFF;
  let r: number;
  if (y >= yb) r = rIn(y) - F_OFF;
  else r = rb * Math.sqrt(Math.max(0, (y - F_TIP) / (yb - F_TIP)));
  const up = smooth(CONE_Y1 - 0.1, F_TOP + 0.2, y);
  r += 0.5 * up * up; // la carta si apre sopra il bordo
  const d = Math.atan2(Math.sin(th - SEAM_TH - Math.PI), Math.cos(th - SEAM_TH - Math.PI)) * Math.max(r, 0.3);
  r -= 0.045 * Math.exp(-((d / 0.12) ** 2)) * smooth(F_TIP, CONE_Y0 + 1, y);
  r += (0.012 + 0.22 * smooth(CONE_Y1 - 0.4, F_TOP, y)) * ruffle(th, y) * smooth(F_TIP, CONE_Y0 + 0.5, y);
  return r;
}
/** Bordo superiore più scuro (kraft): moltiplicatore di colore per vertice. */
const EDGE_MUL = new THREE.Color(0.62, 0.3, 0.1);
function edgeColor(y: number, th: number) {
  const d = topY(th) - y;
  const e = smooth(1.05, 0.15, d) * (0.85 + 0.15 * Math.sin(th * 9));
  const lower = 1 - 0.06 * smooth(CONE_Y0 + 3, CONE_Y0, y);
  return new THREE.Color(1, 1, 1).multiplyScalar(lower).lerp(EDGE_MUL, e);
}

function buildFilter() {
  const NU = 96, NV = 56;
  const rows: THREE.Vector3[][] = [];
  const uvs: [number, number][][] = [];
  const cols: THREE.Color[][] = [];
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    const row: THREE.Vector3[] = [];
    const urow: [number, number][] = [];
    const crow: THREE.Color[] = [];
    for (let i = 0; i <= NU; i++) {
      const th = SEAM_TH + (i / NU) * Math.PI * 2;
      const y = F_TIP + (topY(th) - F_TIP) * Math.pow(t, 0.9);
      const r = filterR(y, th);
      row.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r));
      urow.push([(i / NU) * 6, y / 3.2]);
      crow.push(edgeColor(y, th));
    }
    rows.push(row);
    uvs.push(urow);
    cols.push(crow);
  }
  return gridGeometry(rows, false, uvs, false, cols);
}

/** Lembo ripiegato della cucitura (doppio strato) appoggiato sul lato interno. */
function buildSeam() {
  const NV = 60, NU = 5;
  const W = 0.85;
  const rows: THREE.Vector3[][] = [];
  const uvs: [number, number][][] = [];
  const cols: THREE.Color[][] = [];
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    const y = F_TIP + 0.12 + (topY(SEAM_TH) - 0.03 - F_TIP - 0.12) * t;
    const row: THREE.Vector3[] = [];
    const urow: [number, number][] = [];
    const crow: THREE.Color[] = [];
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const rBase = filterR(y, SEAM_TH);
      const wt = W * smooth(F_TIP, CONE_Y0 + 1.2, y) + 0.12;
      const th = SEAM_TH + (u * wt) / Math.max(0.3, rBase);
      const r = filterR(y, th) - (0.03 * (1 - u) + 0.016 + 0.01 * Math.sin(u * Math.PI));
      row.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r));
      urow.push([u * 0.5, y / 3.2]);
      crow.push(edgeColor(y, th));
    }
    rows.push(row);
    uvs.push(urow);
    cols.push(crow);
  }
  return gridGeometry(rows, false, uvs, false, cols);
}

// ---------- materiali ----------
/** Vetro senza transmission: riflessi sommati (ONE) + leggero assorbimento (1 - alpha), più opaco di taglio. */
function glassMaterial(side: THREE.Side, alpha: number, edge: number, tint = 0x0b0f10) {
  const m = new THREE.MeshPhysicalMaterial({
    color: tint,
    roughness: 0.04,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    ior: 1.5,
    specularIntensity: 1,
    envMapIntensity: 2.2,
    transparent: true,
    opacity: alpha,
    depthWrite: false,
    side,
  });
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.onBeforeCompile = (s) => {
    s.uniforms.uEdge = { value: edge };
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform float uEdge;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `float vgFr = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.2);
        // i pannelli luminosi dell'ambiente sommati su più strati bruciano il bianco: compressione per strato
        outgoingLight = outgoingLight / (1.0 + 7.0 * outgoingLight);
        gl_FragColor = vec4(outgoingLight + vec3(0.82, 0.9, 0.92) * vgFr * uEdge * 0.22, clamp(diffuseColor.a + vgFr * uEdge, 0.0, 1.0));`,
      );
  };
  m.customProgramCacheKey = () => 'v60-glass';
  return m;
}
/** Il vetro e il liquido non proiettano ombre piene. */
function noShadow(o: THREE.Object3D) {
  Object.defineProperty(o, 'castShadow', { get: () => false, set: () => {}, configurable: true });
}

// ---------- modello ----------
export function createV60(): V60Model {
  const group = new THREE.Group();
  group.name = 'v60';

  // vetro: caraffa tornita (campana, collo, bocca) — il cono è di plastica, a parte
  const prof = glassProfiles();
  // diviso al colmo del labbro: superficie esterna e superficie della cavità, così l'ordine di disegno
  // (dal fondo verso la camera) è: esterno lontano, cavità lontana/fondo, liquido, cavità vicina, esterno vicino
  let top = 0;
  prof.full.forEach((p, i) => { if (p.y > prof.full[top].y) top = i; });
  const outerGeo = lathe(prof.full.slice(0, top + 1), 84);
  const cavGeo = lathe(prof.full.slice(top), 84);
  const outerBackMat = glassMaterial(THREE.BackSide, 0.07, 0.3);
  outerBackMat.envMapIntensity = 0.45;
  const cavFrontMat = glassMaterial(THREE.FrontSide, 0.05, 0.25);
  cavFrontMat.envMapIntensity = 0.35;
  const cavBackMat = glassMaterial(THREE.BackSide, 0.05, 0.3);
  cavBackMat.envMapIntensity = 0.7;
  const outerFrontMat = glassMaterial(THREE.FrontSide, 0.1, 0.55);
  outerFrontMat.envMapIntensity = 1.1;
  const glassLayers = ([
    [outerGeo, outerBackMat, 1, 'v60-glass-outer-back'],
    [cavGeo, cavFrontMat, 2, 'v60-glass-cavity-far'],
    [cavGeo, cavBackMat, 4, 'v60-glass-cavity-near'],
    [outerGeo, outerFrontMat, 5, 'v60-glass'],
  ] as const).map(([g, m, o, n]) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = o;
    mesh.name = n;
    return mesh;
  });

  // bordi spessi: filo luminoso sul labbro e sul tallone
  const bead = (cr: number, cy: number, rad: number, n: number) => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push(new THREE.Vector2(cr + Math.cos(a) * rad, cy + Math.sin(a) * rad));
    }
    return pts;
  };
  const beadGeo = mergeGeometries([lathe(bead(MOUTH_RO - GLASS * 0.5, MOUTH_Y - 0.03, 0.07, 8), 84), lathe(bead(5.45, 0.26, 0.16, 8), 72)], false)!;
  const beadMat = glassMaterial(THREE.FrontSide, 0.32, 0.6, 0x3a4446);
  const beads = new THREE.Mesh(beadGeo, beadMat);
  beads.name = 'v60-glass-rims';
  beads.renderOrder = 6;

  // dripper in plastica nera lucida (nervature e giunzioni dello stampo comprese)
  const plasticMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d1a18,
    roughness: 0.36,
    metalness: 0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28,
    specularIntensity: 0.8,
    envMapIntensity: 1.1,
  });
  const cone = new THREE.Mesh(
    mergeGeometries([lathe(coneProfile(), 84, rimDeform), buildRibs(), buildMoldSeams()], false)!,
    plasticMat,
  );
  cone.name = 'v60-cone';
  group.add(cone);

  for (const m of [...glassLayers, beads]) {
    noShadow(m);
    group.add(m);
  }

  // fascia in silicone nero opaco
  const bandMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c0c0c,
    roughness: 0.88,
    metalness: 0,
    sheen: 0.5,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0x5a5a5a),
  });
  const band = new THREE.Mesh(buildBand(), bandMat);
  band.name = 'v60-band';
  group.add(band);

  // liquido nella caraffa: tornio del profilo interno, aggiornato solo quando cambia il volume
  const rDec = makeInnerLookup(prof.b);
  const Y_MAX = CONE_Y0 - 0.4;
  const DY = 0.02;
  const vol: number[] = [0];
  for (let y = FLOOR_Y; y < Y_MAX; y += DY) {
    const r = rDec(y + DY / 2);
    vol.push(vol[vol.length - 1] + Math.PI * r * r * DY);
  }
  const liquidLevel = (ml: number) => {
    if (!(ml > 0)) return FLOOR_Y;
    let lo = 0, hi = vol.length - 1;
    if (ml >= vol[hi]) return FLOOR_Y + hi * DY;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (vol[mid] < ml) lo = mid;
      else hi = mid;
    }
    const f = (ml - vol[lo]) / Math.max(1e-6, vol[hi] - vol[lo]);
    return FLOOR_Y + (lo + f) * DY;
  };

  const NW = 30, LS = 56;
  const NROW = NW + 4; // centro fondo, bordo fondo, parete (NW), bordo superficie, centro superficie
  const lpos = new Float32Array(NROW * LS * 3);
  const lgeo = new THREE.BufferGeometry();
  lgeo.setAttribute('position', new THREE.BufferAttribute(lpos, 3));
  const lidx: number[] = [];
  for (let j = 0; j < NROW - 1; j++)
    for (let i = 0; i < LS; i++) {
      const i1 = (i + 1) % LS;
      const a = j * LS + i, b = j * LS + i1, c = (j + 1) * LS + i, d = (j + 1) * LS + i1;
      lidx.push(a, b, c, b, d, c);
    }
  lgeo.setIndex(lidx);
  const liqMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcecef,
    roughness: 0.06,
    metalness: 0,
    clearcoat: 0.25,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 0.45,
  });
  const liquid = new THREE.Mesh(lgeo, liqMat);
  liquid.name = 'v60-liquid';
  liquid.renderOrder = 3;
  liquid.frustumCulled = false;
  liquid.visible = false;
  noShadow(liquid);
  group.add(liquid);

  const water = new THREE.Color(0xd6e8ec);
  const coffee = new THREE.Color(0x4e2006);
  const coffeeGlow = new THREE.Color(0x1f0a02);
  let lastMl = -1;
  const setLiquid = (ml: number, coffeeness: number) => {
    const c = THREE.MathUtils.clamp(coffeeness, 0, 1);
    liqMat.color.copy(water).lerp(coffee, c);
    liqMat.opacity = THREE.MathUtils.lerp(0.16, 0.94, c);
    liqMat.emissive.setRGB(0, 0, 0).lerp(coffeeGlow, c);
    liquid.visible = ml > 0.5;
    if (!liquid.visible || Math.abs(ml - lastMl) < 0.05) return;
    lastMl = ml;
    const h = liquidLevel(ml);
    const y0 = FLOOR_Y + 0.005;
    const ring = (j: number, r: number, y: number) => {
      for (let i = 0; i < LS; i++) {
        const th = (i / LS) * Math.PI * 2;
        lpos.set([Math.sin(th) * r, y, Math.cos(th) * r], (j * LS + i) * 3);
      }
    };
    const rr = (y: number) => Math.max(0, rDec(y) - 0.015);
    ring(0, 0, y0);
    ring(1, rr(y0 + 0.001), y0);
    for (let k = 0; k < NW; k++) {
      const y = y0 + ((h - y0) * k) / (NW - 1);
      ring(2 + k, rr(Math.max(y, y0 + 0.001)), y);
    }
    ring(NW + 2, rr(h), h);
    ring(NW + 3, 0, h);
    lgeo.attributes.position.needsUpdate = true;
    lgeo.computeVertexNormals();
    lgeo.computeBoundingSphere();
  };

  // filtro
  const dry = new THREE.Color(0xdcb47c);
  const wet = new THREE.Color(0x7e4c26);
  const paperMap = paperTexture(21, false);
  const filterMat = new THREE.MeshPhysicalMaterial({
    color: dry.clone(),
    map: paperMap,
    bumpMap: paperMap,
    bumpScale: 0.6,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
    sheen: 0.35,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(0xfff0dc),
    clearcoat: 0,
    clearcoatRoughness: 0.35,
    shadowSide: THREE.FrontSide,
  });
  const seamMat = filterMat.clone();
  seamMat.bumpMap = paperTexture(22, true);
  seamMat.bumpScale = 2.2;
  const filter = new THREE.Mesh(buildFilter(), filterMat);
  filter.name = 'v60-filter';
  const seam = new THREE.Mesh(buildSeam(), seamMat);
  seam.name = 'v60-filter-seam';
  filter.add(seam);
  group.add(filter);

  const setFilterWet = (k: number) => {
    const w = THREE.MathUtils.clamp(k, 0, 1);
    for (const m of [filterMat, seamMat]) {
      m.color.copy(dry).lerp(wet, w);
      m.roughness = THREE.MathUtils.lerp(0.92, 0.5, w);
      m.clearcoat = 0.35 * w;
      m.sheen = THREE.MathUtils.lerp(0.35, 0.12, w);
    }
    filterMat.bumpScale = THREE.MathUtils.lerp(0.6, 0.25, w);
    seamMat.bumpScale = THREE.MathUtils.lerp(2.2, 1.2, w);
  };
  setFilterWet(0);

  return {
    group,
    filter,
    setFilterWet,
    innerRadiusAt: (y: number) => rIn(THREE.MathUtils.clamp(y, CONE_Y0, CONE_Y1)),
    setLiquid,
    liquidLevel,
  };
}
