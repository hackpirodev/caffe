// Luce e atmosfera del caffè: sole di tarda mattinata dalla vetrata a destra (unica luce con ombre),
// riempimento emisferico oliva/terracotta, luce calda delle lampade a mosaico, lame di luce
// volumetriche finte e pulviscolo che fluttua nel sole.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BREW_TABLE, CEILING_Y, FLOOR_Y, ROOM, WINDOW, type EnvPart } from './layout';

/** direzione del sole (dalla vetrata verso l'interno): da +x, dall'alto, leggermente dal fondo */
const SUN_FROM = new THREE.Vector3(1, 0.78, -0.22).normalize();
const SUN_DIST = 420;
const SUN_TARGET = new THREE.Vector3(BREW_TABLE.cx + 10, 0, BREW_TABLE.cz);

/** esposizione (tarata per la stanza diurna color salvia) */
const SUN_INTENSITY = 3.4;
const HEMI = { sky: 0xe8e2c8, ground: 0x7d5a40, i: 0.85 };

/** volume da coprire con la mappa ombre: dal set fino alla vetrata (cosi' i montanti e il muro
 *  sopra la finestra proiettano la propria ombra) e fino al soffitto, per non far filtrare il sole */
const SHADOW_BOX = new THREE.Box3(new THREE.Vector3(-140, FLOOR_Y, ROOM.zBack), new THREE.Vector3(WINDOW.x, CEILING_Y, 60));

/** lampade a mosaico: centri dei globi di decor.ts; la piu' vicina alla camera e' piu' debole */
const PENDANT_COLOR = 0xffb46b;
const PENDANTS: { p: [number, number, number]; i: number }[] = [
  { p: [24, 98, -140], i: 9000 },
  { p: [92, 128, -92], i: 11000 },
  { p: [150, 148, -34], i: 6000 },
];
/** riempimento caldo e basso sopra il set: tiene il tavolo il punto piu' luminoso */
const SET_FILL = { p: [10, 90, 40] as [number, number, number], c: 0xffd9a8, i: 2900 };

/** lame di luce: ingresso sulla vetrata (y, z), larghezza, lunghezza, intensita',
 *  x (mondo) entro cui la lama si e' spenta: quelle vicine al muro di fondo muoiono prima di quadri e lavagna */
const SHAFT_OPACITY = 0.12;
/** le tre lame principali verso il fondo leggono piu' forti: e' la vetrata abbagliante del riferimento */
const SHAFT_OPACITY_BACK = 0.18;
const SHAFTS: { y: number; z: number; w: number; len: number; k: number; fadeX: number; op: number }[] = [
  { y: 176, z: -138, w: 26, len: 150, k: 1.0, fadeX: 158, op: SHAFT_OPACITY_BACK },
  { y: 150, z: -108, w: 20, len: 140, k: 0.75, fadeX: 155, op: SHAFT_OPACITY_BACK },
  { y: 176, z: -78, w: 24, len: 170, k: 0.9, fadeX: 150, op: SHAFT_OPACITY_BACK },
  { y: 118, z: -132, w: 16, len: 110, k: 0.55, fadeX: 165, op: SHAFT_OPACITY },
  { y: 160, z: 34, w: 18, len: 250, k: 0.5, fadeX: 60, op: SHAFT_OPACITY },
];

const MOTES = 360;

function createSun(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xffd9a8, SUN_INTENSITY);
  sun.name = 'sun';
  sun.position.copy(SUN_TARGET).addScaledVector(SUN_FROM, SUN_DIST);
  sun.target.position.copy(SUN_TARGET);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.5;
  sun.shadow.radius = 2;

  // frustum ortografico stretto: proietta gli angoli del volume nello spazio luce
  const view = new THREE.Matrix4().lookAt(sun.position, sun.target.position, new THREE.Vector3(0, 1, 0));
  view.setPosition(sun.position);
  const inv = view.clone().invert();
  const b = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? SHADOW_BOX.max.x : SHADOW_BOX.min.x, i & 2 ? SHADOW_BOX.max.y : SHADOW_BOX.min.y, i & 4 ? SHADOW_BOX.max.z : SHADOW_BOX.min.z);
    b.expandByPoint(v.applyMatrix4(inv));
  }
  const cam = sun.shadow.camera;
  cam.left = b.min.x - 2;
  cam.right = b.max.x + 2;
  cam.bottom = b.min.y - 2;
  cam.top = b.max.y + 2;
  cam.near = Math.max(1, -b.max.z - 40);
  cam.far = -b.min.z + 10;
  cam.updateProjectionMatrix();
  return sun;
}

const shaftVert = /* glsl */ `
  attribute float aSeed;
  attribute float aK;
  attribute float aFadeX;
  varying vec2 vUv;
  varying float vSeed;
  varying float vK;
  varying float vFadeX;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    vK = aK;
    vFadeX = aFadeX;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const shaftFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uFloorY;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vSeed;
  varying float vK;
  varying float vFadeX;
  varying vec3 vWorld;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    float across = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.65, vUv.x);
    float along = smoothstep(0.0, 0.25, vUv.y) * pow(1.0 - vUv.y, 1.3);
    float n = noise(vec2(vUv.x * 3.0 + vSeed * 7.0, vUv.y * 5.0 - uTime * 0.06 + vSeed));
    n = 0.55 + 0.45 * mix(n, noise(vec2(vUv.x * 9.0 - uTime * 0.05, vUv.y * 14.0 + vSeed * 3.0)), 0.4);
    float floorFade = smoothstep(uFloorY, uFloorY + 25.0, vWorld.y);
    float xFade = smoothstep(vFadeX, vFadeX + 40.0, vWorld.x);
    float a = across * along * n * floorFade * xFade * vK * uOpacity;
    gl_FragColor = vec4(uColor * a, 1.0);
  }
`;

/** ingresso della lama sul piano della vetrata, tutta dentro l'apertura */
function shaftStart(s: { y: number; z: number; w: number }): THREE.Vector3 {
  return new THREE.Vector3(WINDOW.x, Math.min(s.y, WINDOW.yMax - s.w * 0.8), s.z);
}

function createShafts(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const dir = SUN_FROM.clone().negate();
  // asse orizzontale perpendicolare al raggio e asse "verticale" perpendicolare a entrambi
  const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(side, dir).normalize();
  const geos: THREE.BufferGeometry[] = [];
  SHAFTS.forEach((s, idx) => {
    const start = shaftStart(s);
    for (const axis of [side, up]) {
      const g = new THREE.PlaneGeometry(1, 1);
      g.translate(0.5, 0.5, 0); // x: 0..1 attraverso, y: 0..1 lungo
      const pos = g.attributes.position as THREE.BufferAttribute;
      const p = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i), l = pos.getY(i);
        p.copy(start).addScaledVector(axis, (u - 0.5) * s.w * (axis === up ? 1.6 : 1)).addScaledVector(dir, l * s.len);
        pos.setXYZ(i, p.x, p.y, p.z);
      }
      g.deleteAttribute('normal');
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Array(pos.count).fill(idx * 1.37 + 0.3), 1));
      g.setAttribute('aK', new THREE.Float32BufferAttribute(new Array(pos.count).fill(s.k * s.op), 1));
      g.setAttribute('aFadeX', new THREE.Float32BufferAttribute(new Array(pos.count).fill(s.fadeX), 1));
      geos.push(g);
    }
  });
  const geo = mergeGeometries(geos)!;
  geos.forEach((g) => { g.dispose(); });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xffe6c4) }, uFloorY: { value: FLOOR_Y }, uOpacity: { value: 1 } },
    vertexShader: shaftVert,
    fragmentShader: shaftFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'lightShafts';
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { mesh, mat };
}

const moteVert = /* glsl */ `
  uniform float uTime;
  uniform float uPx;
  attribute vec4 aRnd;
  varying float vA;
  void main() {
    vec3 p = position;
    float t = uTime * (0.6 + aRnd.x * 0.8) + aRnd.y * 40.0;
    p.x += sin(t * 0.21 + aRnd.z * 6.28) * 4.0;
    p.y += sin(t * 0.13 + aRnd.w * 6.28) * 5.0;
    p.z += cos(t * 0.17 + aRnd.y * 6.28) * 4.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = 0.18 + aRnd.w * 0.28;
    gl_PointSize = max(1.0, size * uPx / -mv.z);
    vA = (0.35 + 0.65 * (0.5 + 0.5 * sin(t * 1.3 + aRnd.z * 20.0))) * smoothstep(-8.0, -40.0, mv.z);
  }
`;

const moteFrag = /* glsl */ `
  uniform vec3 uColor;
  varying float vA;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c) * 4.0;
    float a = (1.0 - d) * vA;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(uColor * a * 0.85, 1.0);
  }
`;

function createMotes(): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const dir = SUN_FROM.clone().negate();
  const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(side, dir).normalize();
  const pos = new Float32Array(MOTES * 3);
  const rnd = new Float32Array(MOTES * 4);
  let seed = 7;
  const r = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const p = new THREE.Vector3();
  const main = SHAFTS.slice(0, 4);
  for (let i = 0; i < MOTES; i++) {
    const s = main[i % main.length];
    const start = shaftStart(s);
    const l = r() ** 1.3 * Math.min(s.len * 0.75, (WINDOW.x - s.fadeX - 15) / -dir.x);
    p.copy(start).addScaledVector(dir, l)
      .addScaledVector(side, (r() - 0.5) * s.w * 1.1)
      .addScaledVector(up, (r() - 0.5) * s.w * 1.4);
    if (p.y < FLOOR_Y + 15) p.y = FLOOR_Y + 15 + r() * 30;
    pos.set([p.x, p.y, p.z], i * 3);
    rnd.set([r(), r(), r(), r()], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPx: { value: 900 }, uColor: { value: new THREE.Color(0xfff0d0) } },
    vertexShader: moteVert,
    fragmentShader: moteFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'dustMotes';
  points.frustumCulled = false;
  points.renderOrder = 11;
  const size = new THREE.Vector2();
  // dimensione in pixel coerente con fov e risoluzione reali
  points.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getDrawingBufferSize(size);
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
    mat.uniforms.uPx.value = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  };
  return { points, mat };
}

/** proietta un punto della vetrata sul pavimento lungo la direzione del sole */
function toFloor(y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const t = (y - FLOOR_Y) / SUN_FROM.y;
  return out.set(WINDOW.x - SUN_FROM.x * t, FLOOR_Y + 0.4, z - SUN_FROM.z * t);
}

const T = BREW_TABLE;
/** piani orizzontali che fanno ombra nella chiazza (x0..x1, z0..z1 all'altezza y) */
const PATCH_OCCLUDERS: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [
  { x0: T.cx - T.w / 2, x1: T.cx + T.w / 2, z0: T.cz - T.d / 2, z1: T.cz + T.d / 2, y: T.top },
  { x0: 92 - 40, x1: 92 + 40, z0: -102 - 32.5, z1: -102 + 32.5, y: 0 }, // tavolo teal
  { x0: 7, x1: 157, z0: -172, z1: -136, y: FLOOR_Y + 45 }, // panca salvia (seduta)
];

/** chiazza di sole a griglia sul pavimento (la vetrata proiettata): il direzionale da solo illumina tutto */
function createSunPatch(): THREE.Mesh {
  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.filter = 'blur(7px)';
  const cols = 3, rows = 4, frame = 22, mull = 16;
  const cw = (W - frame * 2 - mull * (cols - 1)) / cols;
  const rh = (H - frame * 2 - mull * (rows - 1)) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const k = 0.75 + 0.25 * Math.sin(i * 2.1 + j * 1.3); // vetri un po' diversi
    g.fillStyle = `rgb(${255 * k},${236 * k},${205 * k})`;
    g.fillRect(frame + i * (cw + mull), frame + j * (rh + mull), cw, rh);
  }
  // ombre dei piani (tavolo del set, tavolo teal, seduta della panca): ogni piano proiettato
  // all'indietro sulla vetrata lungo il sole, in coordinate canvas
  g.filter = 'blur(10px)';
  g.fillStyle = '#000';
  for (const o of PATCH_OCCLUDERS) {
    g.beginPath();
    const corners: [number, number][] = [[o.x0, o.z0], [o.x1, o.z0], [o.x1, o.z1], [o.x0, o.z1]];
    corners.forEach(([x, z], i) => {
      const t = (WINDOW.x - x) / SUN_FROM.x;
      const wy = o.y + SUN_FROM.y * t, wz = z + SUN_FROM.z * t;
      const px = ((wz - WINDOW.zMin) / (WINDOW.zMax - WINDOW.zMin)) * W;
      const py = (1 - (wy - WINDOW.yMin) / (WINDOW.yMax - WINDOW.yMin)) * H;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    });
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // vertici: (z, y) della vetrata -> pavimento; uv: u lungo z, v lungo y
  const geo = new THREE.BufferGeometry();
  const v = new THREE.Vector3();
  const yLo = WINDOW.yMin, yHi = WINDOW.yMax;
  const pts = [
    toFloor(yLo, WINDOW.zMin, v).toArray(), toFloor(yLo, WINDOW.zMax, v).toArray(),
    toFloor(yHi, WINDOW.zMax, v).toArray(), toFloor(yHi, WINDOW.zMin, v).toArray(),
  ].flat();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, color: 0xffd9a8, transparent: true, opacity: 0.32, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'sunPatch';
  m.renderOrder = 5;
  return m;
}

export function createLighting(): EnvPart {
  const group = new THREE.Group();
  group.name = 'lighting';

  const sun = createSun();
  group.add(sun, sun.target);
  group.userData.sun = sun;

  // riempimento: cielo caldo/oliva dall'alto, rimbalzo terracotta dal pavimento
  const hemi = new THREE.HemisphereLight(HEMI.sky, HEMI.ground, HEMI.i);
  hemi.name = 'fill';
  group.add(hemi);

  // luce calda delle lampade a mosaico (senza ombre, raggio limitato)
  for (const [i, d] of PENDANTS.entries()) {
    const l = new THREE.PointLight(PENDANT_COLOR, d.i, 320, 2);
    l.name = `pendant${i}`;
    l.position.set(...d.p);
    group.add(l);
  }
  const fill = new THREE.PointLight(SET_FILL.c, SET_FILL.i, 260, 2);
  fill.name = 'setFill';
  fill.position.set(...SET_FILL.p);
  group.add(fill);

  const patch = createSunPatch();
  group.add(patch);
  group.userData.sunPatch = patch;
  // l'architettura proietta gia' la vera ombra a griglia della vetrata: la chiazza additiva la raddoppierebbe
  patch.visible = false;
  const patchMat = patch.material as THREE.MeshBasicMaterial;

  const { mesh: shafts, mat: shaftMat } = createShafts();
  group.add(shafts);
  const { points: motes, mat: moteMat } = createMotes();
  group.add(motes);

  const baseSun = sun.intensity;
  return {
    group,
    update(_dt, t) {
      shaftMat.uniforms.uTime.value = t;
      moteMat.uniforms.uTime.value = t;
      // nuvole leggerissime che passano davanti al sole
      const cloud = 0.5 + 0.5 * Math.sin(t * 0.07) * Math.sin(t * 0.031 + 1.3);
      sun.intensity = baseSun * (0.93 + 0.07 * cloud);
      patchMat.opacity = 0.32 * (0.85 + 0.15 * cloud);
      shaftMat.uniforms.uColor.value.setRGB(1, 0.9, 0.77).multiplyScalar(0.85 + 0.15 * cloud);
    },
  };
}
