// Bollitore elettrico a collo d'oca (design generico, nessun marchio).
// Unità: centimetri. Y in alto. Beccuccio verso -X, manico verso +X.
// `group` è il pivot: la sua origine coincide con la punta del beccuccio.
import * as THREE from 'three';

export interface KettleModel {
  group: THREE.Group;
  restTipHeight: number;
  /** posizione della punta rispetto al centro del fondo del bollitore (extra, comodo per il posizionamento) */
  tipOffset: THREE.Vector3;
  base: THREE.Group;
  baseHeight: number;
  setHeating(k: number): void;
  setTemperature(c: number): void;
  update?(dt: number, t: number): void;
}

type V2 = [number, number];

// ---------------------------------------------------------------------------
// helpers di profilo
function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number): V2[] {
  const out: V2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}
function line(a: V2, b: V2, n: number, skipFirst = true): V2[] {
  const out: V2[] = [];
  for (let i = skipFirst ? 1 : 0; i <= n; i++) {
    const t = i / n;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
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

// ---------------------------------------------------------------------------
// texture procedurali
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function walnutTexture(): THREE.CanvasTexture {
  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const r = rand(7);
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, '#4a2f1e');
  grd.addColorStop(0.5, '#5b3a25');
  grd.addColorStop(1, '#4a2f1e');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // venature lungo v (verticali nella canvas)
  for (let i = 0; i < 150; i++) {
    const x0 = r() * W;
    const amp = 2 + r() * 10;
    const freq = 0.004 + r() * 0.01;
    const ph = r() * 6.28;
    const dark = r() < 0.6;
    g.strokeStyle = dark ? `rgba(30,16,8,${0.15 + r() * 0.35})` : `rgba(140,96,60,${0.08 + r() * 0.18})`;
    g.lineWidth = 0.6 + r() * (dark ? 2.6 : 1.6);
    g.beginPath();
    for (let y = -4; y <= H + 4; y += 4) {
      const x = x0 + Math.sin(y * freq + ph) * amp + Math.sin(y * freq * 3.1 + ph * 2) * amp * 0.25;
      if (y < 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // pori
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(20,10,5,${0.15 + r() * 0.25})`;
    g.fillRect(r() * W, r() * H, 1, 2 + r() * 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function powderBump(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const r = rand(11);
  for (let i = 0; i < S * S; i++) {
    const v = 110 + r() * 40;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 3);
  return t;
}

function brushedTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9a9a9a';
  g.fillRect(0, 0, S, S);
  const r = rand(23);
  for (let i = 0; i < 400; i++) {
    const y = r() * S;
    const v = Math.floor(120 + r() * 110);
    g.fillStyle = `rgba(${v},${v},${v},0.25)`;
    g.fillRect(0, y, S, 0.5 + r());
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// tubo con raggio variabile (beccuccio)
interface SweepOpts {
  curve: THREE.Curve<THREE.Vector3>;
  segments: number;
  radial: number;
  radius: (t: number) => number;
  wall: number;
  /** spostamento lungo la tangente dell'ultimo anello in funzione dell'offset (taglio obliquo) */
  cut?: (offset: THREE.Vector3) => number;
  steelFrom?: number; // segmento da cui l'esterno diventa acciaio
}

function sweptSpout(o: SweepOpts): THREE.BufferGeometry {
  const { curve, segments, radial } = o;
  const frames = curve.computeFrenetFrames(segments, false);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const P = new THREE.Vector3();
  const off = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  const ring = (inner: boolean) => {
    const start = pos.length / 3;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      curve.getPointAt(t, P);
      const N = frames.normals[i], B = frames.binormals[i], T = frames.tangents[i];
      const rad = o.radius(t) - (inner ? o.wall : 0);
      // derivata del raggio per normali corrette sul cono
      const dr = (o.radius(Math.min(1, t + 0.002)) - o.radius(Math.max(0, t - 0.002))) / (0.004 * curve.getLength());
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        nrm.set(0, 0, 0).addScaledVector(N, Math.cos(a)).addScaledVector(B, Math.sin(a));
        off.copy(nrm).multiplyScalar(rad);
        const v = P.clone().add(off);
        if (i === segments && o.cut) v.addScaledVector(T, o.cut(off));
        pos.push(v.x, v.y, v.z);
        const n = nrm.clone().addScaledVector(T, -dr).normalize();
        if (inner) n.negate();
        nor.push(n.x, n.y, n.z);
        uv.push(j / radial, t);
      }
    }
    return start;
  };
  const so = ring(false);
  const si = ring(true);
  const row = radial + 1;
  const outerIdx: number[] = [];
  const steelIdx: number[] = [];
  for (let i = 0; i < segments; i++) {
    const target = o.steelFrom !== undefined && i >= o.steelFrom ? steelIdx : outerIdx;
    for (let j = 0; j < radial; j++) {
      const a = so + i * row + j, b = so + (i + 1) * row + j;
      target.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const innerIdx: number[] = [];
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = si + i * row + j, b = si + (i + 1) * row + j;
      innerIdx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // bordo della punta (anello piatto)
  const rimStart = pos.length / 3;
  const lastO = so + segments * row, lastI = si + segments * row;
  const Tl = frames.tangents[segments];
  for (let j = 0; j <= radial; j++) {
    for (const base of [lastO, lastI]) {
      pos.push(pos[(base + j) * 3], pos[(base + j) * 3 + 1], pos[(base + j) * 3 + 2]);
      nor.push(Tl.x, Tl.y, Tl.z);
      uv.push(j / radial, base === lastO ? 1 : 0);
    }
  }
  const rimIdx: number[] = [];
  for (let j = 0; j < radial; j++) {
    const a = rimStart + j * 2, b = a + 1, c = a + 2, d = a + 3;
    rimIdx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const all = [...outerIdx, ...steelIdx, ...rimIdx, ...innerIdx];
  geo.setIndex(all);
  let s = 0;
  geo.addGroup(s, outerIdx.length, 0); s += outerIdx.length;
  geo.addGroup(s, steelIdx.length + rimIdx.length, 1); s += steelIdx.length + rimIdx.length;
  geo.addGroup(s, innerIdx.length, 2);
  return geo;
}

// tubo a raggio variabile semplice (per bracci del manico)
function variableTube(curve: THREE.Curve<THREE.Vector3>, seg: number, radial: number, rx: (t: number) => number, rz: (t: number) => number): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(seg, false);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, P);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const v = P.clone().addScaledVector(N, Math.cos(a) * rx(t)).addScaledVector(B, Math.sin(a) * rz(t));
      pos.push(v.x, v.y, v.z);
      uv.push(j / radial, t);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < seg; i++) for (let j = 0; j < radial; j++) {
    const a = i * row + j, b = (i + 1) * row + j;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// raggio del corpo alla quota y (sezione esterna)
const BODY_R0 = 5.1, BODY_R1 = 4.5, BODY_Y0 = 0.55, BODY_Y1 = 9.3;
function bodyRadiusAt(y: number) {
  const t = THREE.MathUtils.clamp((y - BODY_Y0) / (BODY_Y1 - BODY_Y0), 0, 1);
  return BODY_R0 + (BODY_R1 - BODY_R0) * t;
}

// ---------------------------------------------------------------------------
export function createKettle(): KettleModel {
  // ---- materiali
  const bump = powderBump();
  const black = new THREE.MeshPhysicalMaterial({
    color: 0x161616,
    roughness: 0.55,
    metalness: 0.25,
    clearcoat: 0.3,
    clearcoatRoughness: 0.45,
    bumpMap: bump,
    bumpScale: 0.6,
  });
  const blackInner = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.8, metalness: 0.1, side: THREE.DoubleSide });
  const brushed = brushedTexture();
  const steel = new THREE.MeshStandardMaterial({ color: 0xd6d4d0, metalness: 1, roughness: 0.28, roughnessMap: brushed });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x6d6a66, metalness: 1, roughness: 0.35 });
  const wood = new THREE.MeshPhysicalMaterial({ map: walnutTexture(), roughness: 0.5, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.5 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.95 });

  const body = new THREE.Group();
  body.name = 'kettle-body';
  const add = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], parent: THREE.Object3D = body) => {
    const mesh = new THREE.Mesh(g, m);
    parent.add(mesh);
    return mesh;
  };

  // ---- corpo (lathe)
  const prof: V2[] = [];
  prof.push([0, 0.22]);
  prof.push(...line([0, 0.22], [4.3, 0.22], 4));
  prof.push(...arc(4.3, 0.12, 0.1, Math.PI / 2, 0, 3)); // scende al piede
  prof.push([4.4, 0.04]);
  prof.push(...arc(4.5, 0.06, 0.06, Math.PI, Math.PI * 1.5, 3)); // piede
  prof.push([4.7, 0.0]);
  // smusso inferiore + raccordo verso parete
  for (let i = 1; i <= 8; i++) {
    const t = i / 8, u = 1 - t;
    prof.push([u * u * 4.7 + 2 * u * t * 4.98 + t * t * BODY_R0, u * u * 0 + 2 * u * t * 0.04 + t * t * BODY_Y0]);
  }
  for (let i = 1; i <= 16; i++) {
    const y = BODY_Y0 + ((BODY_Y1 - BODY_Y0) * i) / 16;
    prof.push([bodyRadiusAt(y), y]);
  }
  // spalla arrotondata
  const shoulder = arc(3.85, BODY_Y1, BODY_R1 - 3.85, 0, Math.PI / 2, 14);
  prof.push(...shoulder.slice(1));
  // bordo della bocca: labbro arrotolato
  prof.push([3.82, BODY_Y1 + 0.7]);
  prof.push(...arc(3.78, BODY_Y1 + 0.62, 0.08, Math.PI / 2, Math.PI, 4));
  prof.push([3.7, BODY_Y1 + 0.3]);
  prof.push([3.7, 9.4]);
  prof.push([0.0, 9.4]);
  const bodyGeo = lathe(prof, 128);
  add(bodyGeo, black);

  // anello d'acciaio sottile alla base della parete (dettaglio)
  const footRing = new THREE.TorusGeometry(4.98, 0.035, 8, 128);
  footRing.rotateX(Math.PI / 2);
  footRing.translate(0, 0.5, 0);
  add(footRing, darkSteel);

  // ---- coperchio
  const lidTop = BODY_Y1 + 0.95;
  const lidProf: V2[] = [];
  for (let i = 0; i <= 14; i++) {
    const x = (3.3 * i) / 14;
    lidProf.push([x, lidTop + 0.25 * (1 - Math.pow(x / 3.3, 2.2))]);
  }
  lidProf.push(...arc(3.3, lidTop - 0.12, 0.12, Math.PI / 2, 0, 5).slice(1));
  lidProf.push([3.42, BODY_Y1 + 0.82]);
  lidProf.push([3.66, BODY_Y1 + 0.8]);
  lidProf.push([3.68, BODY_Y1 + 0.74]);
  lidProf.push([3.64, BODY_Y1 + 0.7]);
  lidProf.push([3.64, BODY_Y1 + 0.3]);
  lidProf.push([0, BODY_Y1 + 0.3]);
  add(lathe(lidProf, 128), black);
  // filo d'acciaio al bordo del coperchio
  const lidRing = new THREE.TorusGeometry(3.47, 0.035, 10, 128);
  lidRing.rotateX(Math.PI / 2);
  lidRing.translate(0, BODY_Y1 + 0.84, 0);
  add(lidRing, steel);
  // fondo interno scuro (si vede attraverso la fessura)
  const darkDisk = new THREE.CircleGeometry(3.7, 48);
  darkDisk.rotateX(-Math.PI / 2);
  darkDisk.translate(0, BODY_Y1 + 0.1, 0);
  add(darkDisk, blackInner);

  // pomello: stelo nero + legno di noce
  const knobBase = lidTop + 0.2;
  const stem = lathe([[0, knobBase - 0.05], [0.55, knobBase - 0.05], [0.55, knobBase + 0.05], [0.38, knobBase + 0.12], [0.36, knobBase + 0.3], [0, knobBase + 0.3]], 48);
  add(stem, steel);
  const kp: V2[] = [[0, knobBase + 0.28], [0.5, knobBase + 0.28]];
  kp.push(...arc(0.5, knobBase + 0.5, 0.22, -Math.PI / 2, 0, 5).slice(1).map(([x, y]) => [x + 0.0, y] as V2));
  kp.push([0.78, knobBase + 0.9]);
  kp.push(...arc(0.6, knobBase + 0.92, 0.18, 0, Math.PI / 2, 6).slice(1));
  kp.push([0.3, knobBase + 1.12]);
  kp.push([0, knobBase + 1.14]);
  add(lathe(kp, 64), wood);

  // ---- beccuccio a collo d'oca
  const sp: V2[] = [
    [-3.7, 1.9],
    [-5.2, 2.05],
    [-6.3, 2.55],
    [-7.0, 3.75],
    [-7.25, 5.6],
    [-7.4, 7.6],
    [-7.9, 9.4],
    [-9.0, 10.55],
    [-10.4, 11.05],
    [-11.75, 11.0],
  ];
  const spoutCurve = new THREE.CatmullRomCurve3(sp.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const L = spoutCurve.getLength();
  const rootT = 1.45 / L; // tratto immerso/raccordo
  const spoutR = (t: number) => {
    const u = THREE.MathUtils.clamp((t - rootT) / (1 - rootT), 0, 1);
    let r = 0.56 + (0.25 - 0.56) * Math.pow(u, 0.85);
    // raccordo svasato verso il corpo
    const d = (t * L) / 1.0; // cm lungo la curva
    const s = THREE.MathUtils.clamp((d - 0.9) / 2.2, 0, 1);
    r += 0.34 * Math.pow(1 - s, 2.0);
    // leggera svasatura della punta
    const tip = Math.max(0, (t - 0.975) / 0.025);
    r += 0.035 * tip * tip;
    return r;
  };
  const SEG = 180;
  const up = new THREE.Vector3(0, 1, 0);
  const spoutGeo = sweptSpout({
    curve: spoutCurve,
    segments: SEG,
    radial: 28,
    radius: spoutR,
    wall: 0.06,
    cut: (off) => -off.dot(up) * 0.45, // il labbro inferiore sporge: taglio salvagoccia
    steelFrom: SEG - 3,
  });
  add(spoutGeo, [black, steel, blackInner]);
  // punta del beccuccio (centro dell'uscita)
  const tipLocal = spoutCurve.getPointAt(1);

  // ---- manico controbilanciato
  const gTop = new THREE.Vector3(8.35, 9.35, 0);
  const gBot = new THREE.Vector3(7.55, 3.9, 0);
  const gripDir = gTop.clone().sub(gBot);
  const gripLen = gripDir.length();
  gripDir.normalize();
  const gp: V2[] = [];
  const GN = 28;
  for (let i = 0; i <= GN; i++) {
    const s = i / GN;
    // sezione ergonomica: rigonfia in basso, assottigliata in alto
    const r = 0.62 + 0.14 * Math.sin(Math.PI * Math.pow(s, 0.8)) - 0.05 * s;
    gp.push([r, s * gripLen]);
  }
  const gEnd: V2[] = [];
  const r0 = gp[0][0], r1 = gp[GN][0];
  gEnd.push([0, -0.12], [r0 * 0.6, -0.1], [r0 * 0.9, -0.04]);
  const gripPts: V2[] = [...gEnd, ...gp, [r1 * 0.9, gripLen + 0.04], [r1 * 0.6, gripLen + 0.1], [0, gripLen + 0.12]];
  const gripGeo = lathe(gripPts, 48);
  gripGeo.scale(1, 1, 0.82);
  const grip = add(gripGeo, wood);
  grip.position.copy(gBot);
  grip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), gripDir);
  // ghiere d'acciaio alle estremità dell'impugnatura
  for (const [s, rr] of [[0, r0], [1, r1]] as const) {
    const fer = new THREE.CylinderGeometry(rr * 0.92, rr * 0.92, 0.22, 40, 1, true);
    fer.scale(1, 1, 0.82);
    const fm = add(fer, black);
    fm.position.copy(gBot).addScaledVector(gripDir, s === 0 ? -0.15 : gripLen + 0.15);
    fm.quaternion.copy(grip.quaternion);
    const cap = new THREE.CircleGeometry(rr * 0.92, 40);
    cap.rotateX(s === 0 ? Math.PI / 2 : -Math.PI / 2);
    cap.translate(0, s === 0 ? -0.11 : 0.11, 0);
    cap.scale(1, 1, 0.82);
    const cm = add(cap, black);
    cm.position.copy(fm.position);
    cm.quaternion.copy(grip.quaternion);
    const ring = new THREE.TorusGeometry(rr * 0.93, 0.03, 6, 48);
    ring.rotateX(Math.PI / 2);
    ring.scale(1, 1, 0.82);
    const rm = add(ring, steel);
    rm.position.copy(gBot).addScaledVector(gripDir, s === 0 ? -0.03 : gripLen + 0.03);
    rm.quaternion.copy(grip.quaternion);
  }
  // braccio superiore: piatto, curvo, dal corpo alla testa dell'impugnatura
  const topEnd = gTop.clone().addScaledVector(gripDir, 0.26);
  const armTop = new THREE.CatmullRomCurve3([
    new THREE.Vector3(3.9, 8.6, 0),
    new THREE.Vector3(5.2, 9.35, 0),
    new THREE.Vector3(6.6, 9.95, 0),
    new THREE.Vector3(7.75, 10.05, 0),
    topEnd.clone().add(new THREE.Vector3(0.05, 0.05, 0)),
    topEnd.clone().addScaledVector(gripDir, -0.3),
  ], false, 'centripetal');
  add(variableTube(armTop, 64, 20, (t) => 0.42 - 0.08 * t, () => 0.5), black);
  // braccio inferiore
  const botEnd = gBot.clone().addScaledVector(gripDir, -0.26);
  const armBot = new THREE.CatmullRomCurve3([
    new THREE.Vector3(4.4, 3.5, 0),
    new THREE.Vector3(5.6, 3.35, 0),
    new THREE.Vector3(6.75, 3.3, 0),
    botEnd.clone().add(new THREE.Vector3(0.0, -0.05, 0)),
    botEnd.clone().addScaledVector(gripDir, 0.3),
  ], false, 'centripetal');
  add(variableTube(armBot, 48, 20, (t) => 0.3 - 0.03 * t, () => 0.38), black);
  // piastrine di fissaggio + rivetti
  const screwMat = new THREE.MeshStandardMaterial({ color: 0x8a8682, metalness: 1, roughness: 0.3 });
  const mount = (y: number, h: number, w: number) => {
    const r = bodyRadiusAt(y);
    const pad = new THREE.CapsuleGeometry(w / 2, h - w, 8, 24);
    pad.scale(0.32, 1, 1);
    const pm = add(pad, black);
    pm.position.set(r - 0.05, y, 0);
    pm.rotation.z = Math.atan2(BODY_R0 - BODY_R1, BODY_Y1 - BODY_Y0);
    for (const s of [-1, 1]) {
      const sc = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 16);
      sc.rotateZ(Math.PI / 2);
      const sm = add(sc, screwMat);
      sm.position.set(r + 0.11, y + s * (h / 2 - w * 0.45), 0);
      const slot = new THREE.BoxGeometry(0.02, 0.1, 0.022);
      const slm = add(slot, blackInner);
      slm.position.set(r + 0.135, sm.position.y, 0);
      slm.rotation.x = 0.6 * s;
    }
  };
  mount(8.7, 2.0, 0.95);
  mount(3.45, 1.4, 0.75);

  // ---- assemblaggio pivot
  const group = new THREE.Group();
  group.name = 'kettle-pivot';
  body.position.set(-tipLocal.x, -tipLocal.y, -tipLocal.z);
  group.add(body);

  // ---------------------------------------------------------------------------
  // base elettrica
  const base = new THREE.Group();
  base.name = 'kettle-base';
  const BH = 1.3;
  const BR = 6.6;
  const bp: V2[] = [];
  bp.push([0, 0.06], [BR - 0.35, 0.06]);
  bp.push(...arc(BR - 0.35, 0.36, 0.3, -Math.PI / 2, 0, 6).slice(1));
  bp.push([BR - 0.08, BH - 0.35]);
  bp.push(...arc(BR - 0.38, BH - 0.3, 0.3, 0, Math.PI / 2, 8).slice(1));
  bp.push([5.25, BH]);
  bp.push(...arc(5.25, BH - 0.06, 0.06, Math.PI / 2, Math.PI, 3).slice(1));
  bp.push([5.18, BH - 0.12]);
  bp.push([0, BH - 0.12]);
  add(lathe(bp, 128), black, base);
  // piedino in gomma
  const foot = lathe([[0, 0], [BR - 0.6, 0], [BR - 0.6, 0.07], [0, 0.07]], 64);
  add(foot, rubber, base);
  // anello d'acciaio sul bordo superiore
  const bRing = new THREE.TorusGeometry(BR - 0.16, 0.03, 8, 128);
  bRing.rotateX(Math.PI / 2);
  bRing.translate(0, BH - 0.36, 0);
  add(bRing, steel, base);
  // anello LED nella gola
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x1a0c06, emissive: 0xff6a1a, emissiveIntensity: 0, roughness: 0.4 });
  const ledRing = new THREE.TorusGeometry(5.2, 0.05, 8, 128);
  ledRing.rotateX(Math.PI / 2);
  ledRing.translate(0, BH - 0.08, 0);
  add(ledRing, ledMat, base);
  // connettore centrale (nascosto dal bollitore)
  add(new THREE.CylinderGeometry(0.9, 1.0, 0.25, 32).translate(0, BH, 0), darkSteel, base);

  // display della temperatura sul bordo frontale (+Z)
  const dc = document.createElement('canvas');
  dc.width = 256; dc.height = 128;
  const dctx = dc.getContext('2d')!;
  const dispTex = new THREE.CanvasTexture(dc);
  dispTex.colorSpace = THREE.SRGBColorSpace;
  let lastTemp = NaN;
  const drawTemp = (c: number) => {
    const v = Math.round(c);
    if (v === lastTemp) return;
    lastTemp = v;
    dctx.fillStyle = '#000';
    dctx.fillRect(0, 0, 256, 128);
    dctx.fillStyle = '#ff8a3a';
    dctx.font = '600 84px "JetBrains Mono", ui-monospace, monospace';
    dctx.textAlign = 'center';
    dctx.textBaseline = 'middle';
    dctx.fillText(`${v}°`, 128, 70);
    dispTex.needsUpdate = true;
  };
  drawTemp(93);
  const dispMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.15, metalness: 0.2, emissive: 0xffffff, emissiveMap: dispTex, emissiveIntensity: 0.9 });
  const dispAng = -0.12; // leggermente verso il beccuccio
  const dispR = BR - 0.5;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), dispMat);
  // posizionato sul bordo superiore smussato
  disp.position.set(Math.sin(dispAng) * (dispR - 0.25), BH + 0.012, Math.cos(dispAng) * (dispR - 0.25));
  disp.rotation.order = 'YXZ';
  disp.rotation.y = dispAng;
  disp.rotation.x = -Math.PI / 2;
  base.add(disp);
  // cornice del display
  const bezel = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.74), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.3, metalness: 0.4 }));
  bezel.position.copy(disp.position).add(new THREE.Vector3(0, -0.006, 0));
  bezel.rotation.copy(disp.rotation);
  base.add(bezel);

  // manopola sul fianco frontale
  const knobAng = 0.32;
  const knob = new THREE.Group();
  const kb = lathe([[0, 0], [0.55, 0], [0.55, 0.05], ...arc(0.47, 0.42, 0.08, 0, Math.PI / 2, 4), [0, 0.5]], 48);
  // gola zigrinata simulata: anello d'acciaio
  add(kb, black, knob);
  const kr = new THREE.TorusGeometry(0.56, 0.025, 6, 48);
  kr.rotateX(Math.PI / 2);
  kr.translate(0, 0.06, 0);
  add(kr, steel, knob);
  const tick = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.3), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd2a8, emissiveIntensity: 0.5 }));
  tick.position.set(0, 0.505, -0.22);
  knob.add(tick);
  const knobPivot = new THREE.Group();
  knobPivot.add(knob);
  knob.rotation.x = Math.PI / 2; // asse lungo +Z
  knobPivot.position.set(Math.sin(knobAng) * (BR - 0.08), BH * 0.47, Math.cos(knobAng) * (BR - 0.08));
  knobPivot.rotation.y = knobAng;
  base.add(knobPivot);
  // LED di stato accanto alla manopola
  const ledDotMat = new THREE.MeshStandardMaterial({ color: 0x220c04, emissive: 0xff5a10, emissiveIntensity: 0.05 });
  const ledDot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 8), ledDotMat);
  const la = knobAng + 0.16;
  ledDot.position.set(Math.sin(la) * (BR - 0.07), BH * 0.47, Math.cos(la) * (BR - 0.07));
  base.add(ledDot);

  // ---- stato
  let heat = 0;
  const setHeating = (k: number) => {
    heat = THREE.MathUtils.clamp(k, 0, 1);
  };
  const setTemperature = (c: number) => {
    drawTemp(c);
    // la manopola indica la temperatura impostata (40..100 °C)
    const k = THREE.MathUtils.clamp((c - 40) / 60, 0, 1);
    knob.rotation.y = THREE.MathUtils.lerp(2.2, -2.2, k);
  };
  setTemperature(93);

  const update = (_dt: number, t: number) => {
    const breathe = 0.85 + 0.15 * Math.sin(t * 2.4);
    ledMat.emissiveIntensity = heat * 2.2 * breathe;
    ledDotMat.emissiveIntensity = 0.08 + heat * 3 * breathe;
    dispMat.emissiveIntensity = 0.55 + heat * 0.6;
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
