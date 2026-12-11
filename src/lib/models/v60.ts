// Dripper conico in porcellana smaltata bianca (stile V60 taglia 02) + filtro di carta.
// Unità: cm. Origine = centro del fondo del piattino, y in su. Il manico punta verso +X.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const V60_DIMS = { baseY: 0, coneY0: 0.9, coneY1: 9.2, coneR0: 0.75, coneR1: 5.6 } as const;

export interface V60Model {
  group: THREE.Group;
  filter: THREE.Mesh;
  setFilterWet(k: number): void;
  innerRadiusAt(y: number): number;
  update?(dt: number, t: number): void;
}

const { coneY0, coneY1, coneR0, coneR1 } = V60_DIMS;
const K = (coneR1 - coneR0) / (coneY1 - coneY0); // dr/dy della superficie interna (~0.584 -> 60°)
const WALL_H = 0.52; // spessore orizzontale della parete (~4.5 mm in normale)
const rIn = (y: number) => coneR0 + K * (y - coneY0);
const rOut = (y: number) => rIn(y) + WALL_H;

const PLATE_R = 5.0;
const PLATE_TOP = 0.7;
const RIM_TOP = 9.52;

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
    const ang = Math.acos(THREE.MathUtils.clamp(-d0.dot(d1), -1, 1)); // angolo interno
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
    // centro dell'arco
    const bis = d1.clone().sub(d0).normalize();
    const center = c.clone().addScaledVector(bis, rad2 / Math.sin(ang / 2));
    const a0 = Math.atan2(a.y - center.y, a.x - center.x);
    let a1 = Math.atan2(b.y - center.y, b.x - center.x);
    const cross = d0.x * d1.y - d0.y * d1.x;
    if (cross > 0 && a1 < a0) a1 += Math.PI * 2;
    if (cross < 0 && a1 > a0) a1 -= Math.PI * 2;
    const n = Math.max(3, Math.ceil((Math.abs(a1 - a0) * rad2) / (step * 0.45)));
    for (let k = 1; k <= n; k++) {
      const t = a0 + ((a1 - a0) * k) / n;
      out.push(new THREE.Vector2(center.x + Math.cos(t) * rad2, center.y + Math.sin(t) * rad2));
    }
    cur = b.clone();
  }
  return out;
}

/** Griglia (righe x colonne) -> BufferGeometry indicizzata. wrapU: chiude le colonne ad anello. */
function gridGeometry(rows: THREE.Vector3[][], wrapU: boolean, uvs?: [number, number][][], flip = false) {
  const nr = rows.length;
  const nc = rows[0].length;
  const pos = new Float32Array(nr * nc * 3);
  const uv = new Float32Array(nr * nc * 2);
  for (let j = 0; j < nr; j++)
    for (let i = 0; i < nc; i++) {
      const p = rows[j][i];
      const o = j * nc + i;
      pos.set([p.x, p.y, p.z], o * 3);
      const t = uvs ? uvs[j][i] : [i / (nc - 1), j / (nr - 1)];
      uv.set(t, o * 2);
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
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- texture procedurali ----------
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** Mappe del corpo: colore + rugosità per riga del profilo (anello d'appoggio non smaltato). */
function bodyMaps(profile: THREE.Vector2[]) {
  const W = 256, H = profile.length;
  const [cc, cx] = canvas(W, H);
  const [rc, rx] = canvas(W, H);
  const cimg = cx.createImageData(W, H);
  const rimg = rx.createImageData(W, H);
  const rnd = rng(7);
  for (let j = 0; j < H; j++) {
    const p = profile[j];
    // anello di appoggio (biscotto opaco) sul fondo
    const foot = p.y < 0.05 && p.x > 3.0 ? 1 : p.y < 0.12 && p.x > 2.9 ? 0.5 : 0;
    const row = H - 1 - j; // flipY
    for (let i = 0; i < W; i++) {
      const n = rnd();
      const o = (row * W + i) * 4;
      const base = foot ? 0.66 + 0.08 * n : 0.085 + 0.05 * n * n;
      const r = Math.round(255 * Math.min(1, base * (foot ? 1 : 1)));
      rimg.data.set([r, r, r, 255], o);
      const tint = foot ? [232, 226, 214] : [255, 255, 255];
      const f = foot ? 0.99 + 0.02 * n : 1;
      cimg.data.set([tint[0] * f, tint[1] * f, tint[2] * f, 255].map((v) => Math.min(255, Math.round(v))), o);
    }
  }
  cx.putImageData(cimg, 0, 0);
  rx.putImageData(rimg, 0, 0);
  const map = new THREE.CanvasTexture(cc);
  map.colorSpace = THREE.SRGBColorSpace;
  const rough = new THREE.CanvasTexture(rc);
  for (const t of [map, rough]) {
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  return { map, rough };
}

/** Rugosità leggermente rumorosa dello smalto per manico e nervature. */
function glazeNoise() {
  const W = 128;
  const [c, x] = canvas(W, W);
  const img = x.createImageData(W, W);
  const rnd = rng(3);
  for (let i = 0; i < W * W; i++) {
    const v = Math.round(255 * (0.08 + 0.05 * rnd() * rnd()));
    img.data.set([v, v, v, 255], i * 4);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Carta: fibre corte, leggera grana, usata come map + bumpMap. */
function paperTexture(seed: number, crimp: boolean) {
  const S = 512;
  const [c, x] = canvas(S, S);
  const rnd = rng(seed);
  x.fillStyle = '#f2f2f2';
  x.fillRect(0, 0, S, S);
  // grana a macchie (flocculazione)
  for (let i = 0; i < 1400; i++) {
    const v = 225 + Math.floor(rnd() * 30);
    x.fillStyle = `rgba(${v},${v},${v},0.35)`;
    const r = 2 + rnd() * 9;
    x.beginPath();
    x.arc(rnd() * S, rnd() * S, r, 0, Math.PI * 2);
    x.fill();
  }
  // fibre
  x.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const v = rnd() < 0.5 ? 200 + Math.floor(rnd() * 30) : 252;
    x.strokeStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.35})`;
    x.lineWidth = 0.6 + rnd() * 0.9;
    const px = rnd() * S, py = rnd() * S;
    const a = rnd() * Math.PI * 2, l = 4 + rnd() * 16;
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + Math.cos(a + 0.4) * l * 0.5, py + Math.sin(a + 0.4) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
  }
  if (crimp) {
    // goffratura della cucitura: trattini obliqui regolari
    x.strokeStyle = 'rgba(175,175,175,0.55)';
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

// ---------- geometrie ----------
function buildBody() {
  const by = 0.26; // fondo incassato attorno al foro
  const profile = roundedProfile(
    [
      [coneR0, 0.55, 0], // inizio a metà del foro
      [coneR0, by, 0.1], // spigolo inferiore del foro
      [2.95, by, 0.12],
      [3.2, 0.0, 0.1], // anello d'appoggio
      [4.85, 0.0, 0.1],
      [PLATE_R, 0.16, 0.12],
      [PLATE_R, PLATE_TOP - 0.12, 0.0],
      [PLATE_R, PLATE_TOP, 0.14], // bordo superiore del piattino
      [rOut(PLATE_TOP), PLATE_TOP, 0.55], // raccordo cono/piattino
      [rOut(9.0), 9.0, 0.5], // il labbro sale quasi verticale: bordo ispessito
      [rOut(9.0) + 0.08, RIM_TOP, 0.18],
      [rIn(RIM_TOP), RIM_TOP, 0.12],
      [coneR0, coneY0, 0.09], // fondo della superficie interna
      [coneR0, 0.55, 0],
    ],
    0.11,
  );
  const SEG = 112;
  const g = new THREE.LatheGeometry(profile, SEG);
  return { geo: g, profile };
}

function buildRibs() {
  const COUNT = 12;
  const NS = 70, NU = 7;
  const y0 = 1.55, y1 = 8.55;
  const twist = 0.95; // rad di avvitamento totale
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
      const N = new THREE.Vector3(-Math.cos(th) * lean, K * lean, -Math.sin(th) * lean); // verso l'interno
      const B = new THREE.Vector3().crossVectors(q, N).normalize();
      const env = smooth(0, 0.14, s) * smooth(1, 0.8, s);
      const h = 0.125 * env;
      const w = 0.2 * (0.55 + 0.45 * env);
      const row: THREE.Vector3[] = [];
      for (let u = 0; u <= NU; u++) {
        const uu = (u / NU) * 2 - 1;
        const prof = Math.pow(Math.cos((uu * Math.PI) / 2), 1.6);
        row.push(p.clone().addScaledVector(B, uu * w).addScaledVector(N, h * prof - 0.035));
      }
      rows.push(row);
    }
    geos.push(gridGeometry(rows, false));
  }
  return geos;
}

function buildHandle() {
  const ctrl = [
    [4.05, 0.25],
    [4.25, 1.0],
    [5.0, 2.0],
    [6.0, 3.6],
    [6.85, 5.5],
    [7.3, 7.15],
    [7.18, 8.05],
    [6.8, 8.5],
    [6.25, 8.68],
    [5.66, 8.9],
].map(([x, y]) => new THREE.Vector3(x, y, 0));
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  const NS = 110, NR = 28;
  const pts = curve.getSpacedPoints(NS);
  const Z = new THREE.Vector3(0, 0, 1);
  const rows: THREE.Vector3[][] = [];
  for (let k = 0; k <= NS; k++) {
    const s = k / NS;
    const T = pts[Math.min(NS, k + 1)].clone().sub(pts[Math.max(0, k - 1)]).normalize();
    const N = new THREE.Vector3().crossVectors(T, Z).normalize();
    // raccordi: la sezione si allarga vicino agli attacchi
    const fil = 0.75 * Math.exp(-((s / 0.1) ** 2)) + 0.45 * Math.exp(-(((1 - s) / 0.05) ** 2));
    const a = 0.55 * (1 + fil * 0.6); // spessore nel piano
    const b = 0.72 * (1 + fil * 0.4); // larghezza (z)
    const row: THREE.Vector3[] = [];
    for (let i = 0; i < NR; i++) {
      const ph = (i / NR) * Math.PI * 2;
      const c = Math.cos(ph), sn = Math.sin(ph);
      const e = 0.62; // superellisse (sezione a nastro arrotondato)
      const cx = Math.sign(c) * Math.pow(Math.abs(c), e);
      const sy = Math.sign(sn) * Math.pow(Math.abs(sn), e);
      row.push(pts[k].clone().addScaledVector(N, cx * a).addScaledVector(Z, sy * b));
    }
    rows.push(row);
  }
  return gridGeometry(rows, true);
}

// ---------- filtro ----------
const SEAM_TH = Math.PI * 0.62; // cucitura verso il lato posteriore-sinistro
const F_OFF = 0.135; // distanza orizzontale dalla parete interna (~0.115 in normale)
const F_TIP = 0.36;
const F_TOP = coneY1 + 1.1;
const ruffle = (() => {
  const rnd = rng(11);
  const waves = [5, 7, 9, 13, 17, 23, 29].map((k) => ({ k, ph: rnd() * 6.28, a: 1 / Math.sqrt(k), sy: (rnd() - 0.5) * 2.2 }));
  return (th: number, y: number) => waves.reduce((s, w) => s + w.a * Math.sin(w.k * th + w.ph + w.sy * y), 0) * 0.55;
})();
const topY = (th: number) => F_TOP + 0.07 * Math.sin(2 * th + 1.1) + 0.045 * Math.sin(5 * th + 2.3) + 0.02 * Math.sin(11 * th + 0.4);
function filterR(y: number, th: number) {
  const yb = coneY0;
  const rb = coneR0 - F_OFF;
  let r: number;
  if (y >= yb) r = rIn(y) - F_OFF;
  else r = rb * Math.sqrt(Math.max(0, (y - F_TIP) / (yb - F_TIP)));
  const up = smooth(coneY1 - 0.2, F_TOP + 0.1, y);
  r += 0.2 * up * up; // leggera svasatura sopra il bordo
  // piega del pacchetto opposta alla cucitura
  const d = Math.atan2(Math.sin(th - SEAM_TH - Math.PI), Math.cos(th - SEAM_TH - Math.PI)) * Math.max(r, 0.3);
  r -= 0.045 * Math.exp(-((d / 0.12) ** 2)) * smooth(F_TIP, coneY0 + 1, y);
  r += (0.012 + 0.085 * smooth(coneY1 - 0.9, F_TOP, y)) * ruffle(th, y) * smooth(F_TIP, coneY0 + 0.5, y);
  return r;
}

function buildFilter() {
  const NU = 150, NV = 92;
  const rows: THREE.Vector3[][] = [];
  const uvs: [number, number][][] = [];
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    const row: THREE.Vector3[] = [];
    const urow: [number, number][] = [];
    for (let i = 0; i <= NU; i++) {
      const th = SEAM_TH + (i / NU) * Math.PI * 2;
      const y = F_TIP + (topY(th) - F_TIP) * t;
      const r = filterR(y, th);
      row.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r));
      urow.push([(i / NU) * 6, y / 3.2]);
    }
    rows.push(row);
    uvs.push(urow);
  }
  return gridGeometry(rows, false, uvs);
}

/** Lembo ripiegato della cucitura (doppio strato) appoggiato sul lato interno. */
function buildSeam() {
  const NV = 80, NU = 6;
  const W = 0.85; // cm
  const rows: THREE.Vector3[][] = [];
  const uvs: [number, number][][] = [];
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    const y = F_TIP + 0.12 + (topY(SEAM_TH) - 0.02 - F_TIP - 0.12) * t;
    const row: THREE.Vector3[] = [];
    const urow: [number, number][] = [];
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const rBase = filterR(y, SEAM_TH);
      const wt = W * smooth(F_TIP, coneY0 + 1.2, y) + 0.12; // si stringe verso la punta
      const th = SEAM_TH + (u * wt) / Math.max(0.3, rBase);
      const r = filterR(y, th) - (0.03 * (1 - u) + 0.016 + 0.01 * Math.sin(u * Math.PI));
      row.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r));
      urow.push([u * 0.5, y / 3.2]);
    }
    rows.push(row);
    uvs.push(urow);
  }
  return gridGeometry(rows, false, uvs);
}

// ---------- modello ----------
export function createV60(): V60Model {
  const group = new THREE.Group();
  group.name = 'v60';

  const { geo: bodyGeo, profile } = buildBody();
  const maps = bodyMaps(profile);
  const glaze = {
    color: new THREE.Color(0xe9e6e0),
    envMapIntensity: 1.5,
    roughness: 1,
    metalness: 0,
    clearcoat: 0.7,
    clearcoatRoughness: 0.07,
    sheen: 0.25,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0xffffff),
    ior: 1.52,
    specularIntensity: 0.9,
  };
  const bodyMat = new THREE.MeshPhysicalMaterial({ ...glaze, map: maps.map, roughnessMap: maps.rough });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.name = 'v60-body';
  group.add(body);

  const noise = glazeNoise();
  const detailMat = new THREE.MeshPhysicalMaterial({ ...glaze, roughnessMap: noise });
  const detail = new THREE.Mesh(mergeGeometries([...buildRibs(), buildHandle()], false)!, detailMat);
  detail.name = 'v60-ribs-handle';
  group.add(detail);

  // filtro
  const dry = new THREE.Color(0xf3efe6);
  const wet = new THREE.Color(0xb98d62);
  const paperMap = paperTexture(21, false);
  const filterMat = new THREE.MeshPhysicalMaterial({
    color: dry.clone(),
    map: paperMap,
    bumpMap: paperMap,
    bumpScale: 0.6,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
    sheen: 0.4,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(0xffffff),
    clearcoat: 0,
    clearcoatRoughness: 0.35,
    shadowSide: THREE.FrontSide,
  });
  const seamMap = paperTexture(22, true);
  const seamMat = filterMat.clone();
  seamMat.map = paperMap;
  seamMat.bumpMap = seamMap;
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
      m.sheen = THREE.MathUtils.lerp(0.4, 0.15, w);
      m.sheenColor.setRGB(1, 1, 1).lerp(new THREE.Color(0xd9b48a), w);
    }
    filterMat.bumpScale = THREE.MathUtils.lerp(0.6, 0.25, w);
    seamMat.bumpScale = THREE.MathUtils.lerp(2.2, 1.2, w);
  };
  setFilterWet(0);

  return {
    group,
    filter,
    setFilterWet,
    innerRadiusAt: (y: number) => rIn(THREE.MathUtils.clamp(y, coneY0, coneY1)),
  };
}
