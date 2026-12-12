import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createV60, V60_DIMS, type V60Model } from './models/v60';
import { createScale, SCALE_TOP, type ScaleModel } from './models/scale';
import { createKettle, type KettleModel } from './models/kettle';
import type { EnvPart } from './env/layout';

// ambiente "caffè vintage" (+ tocco boliviano): moduli caricati uno alla volta dopo il set
const ENV_MODULES = import.meta.glob<Record<string, unknown>>([
  './env/architecture.ts', './env/furniture.ts', './env/decor.ts', './env/lighting.ts', './env/bolivia.ts',
]);
import { animate, createTimeline } from 'animejs';
import 'animejs/adapters/three';

export type Pickable = 'kettle' | 'dripper' | 'scale' | 'server';
export type Anchor = Pickable | 'cone';
export type Stage = 'intro' | 'setup' | 'heat' | 'grind' | 'rinse' | 'dose' | 'tare' | 'ready' | 'brew' | 'done';

// ——— Geometria di riferimento (unità ≈ cm) ———
const KETTLE_BASE = { x: 21, z: -5 };
const DRIPPER_BASE = SCALE_TOP; // il drip decanter (cono + caraffa) poggia sulla bilancia
const CONE_Y0 = DRIPPER_BASE + V60_DIMS.coneY0; // punta interna del cono
const CONE_Y1 = DRIPPER_BASE + V60_DIMS.coneY1; // bordo superiore interno
const CONE_R0 = V60_DIMS.coneR0;
const CONE_R1 = V60_DIMS.coneR1;
const coneR = (y: number) => CONE_R0 + ((y - CONE_Y0) * (CONE_R1 - CONE_R0)) / (CONE_Y1 - CONE_Y0);
// cono "ideale" del filtro, con apice reale (estrapolato) per scalare il letto di caffè
const FILTER_APEX_Y = CONE_Y0 - (CONE_R0 * (CONE_Y1 - CONE_Y0)) / (CONE_R1 - CONE_R0) + 0.25;
const FILTER_H = CONE_Y1 - FILTER_APEX_Y;
const FILTER_R = CONE_R1 - 0.12;
const CONE_VOL = (Math.PI * FILTER_R * FILTER_R * FILTER_H) / 3; // "ml"

function noiseTexture(size: number, base: string, dots: string[], count: number, rMax: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    g.fillStyle = dots[(Math.random() * dots.length) | 0];
    g.globalAlpha = 0.35 + Math.random() * 0.65;
    g.beginPath();
    g.arc(Math.random() * size, Math.random() * size, 0.4 + Math.random() * rMax, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function softDot(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

interface Particle { m: THREE.Matrix4; p: THREE.Vector3; v: THREE.Vector3; alive: boolean; s: number; }

export class BrewScene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  clock = new THREE.Timer();
  ready: Promise<void>;
  private envParts: EnvPart[] = [];
  private stats?: { update(): void };
  private frame = 0;

  private dripper = new THREE.Group();
  private filter!: THREE.Mesh;
  private v60!: V60Model;
  private scaleM!: ScaleModel;
  private kettleM!: KettleModel;
  private bed!: THREE.Mesh;
  private slurry!: THREE.Mesh;
  private slurryMat!: THREE.MeshPhysicalMaterial;
  private kettle = new THREE.Group(); // pivot = punta del beccuccio
  private stream!: THREE.Mesh;
  private streamMat!: THREE.ShaderMaterial;
  private drip!: THREE.Mesh;
  private dripMat!: THREE.MeshBasicMaterial;
  private splash!: THREE.Mesh;
  private spoon = new THREE.Group();
  private steam: THREE.Sprite[] = [];
  private grounds!: THREE.InstancedMesh;
  private groundParticles: Particle[] = [];
  private bubbles!: THREE.InstancedMesh;

  // stato animabile (anime.js anima questi numeri)
  state = {
    bed: 0.0001, // frazione volume caffè
    slurryMl: 0, // acqua nel cono
    serverMl: 0,
    filterWet: 0,
    filterIn: 0,
    pourAmount: 0, // 0..1 intensità del getto
    dripAmount: 0,
    steamKettle: 0,
    steamServer: 0,
    swirl: 0,
    bloom: 0,
    orbit: 1,
  };
  private stage: Stage = 'intro';
  private pourAngle = 0;
  private dpr = Math.min(window.devicePixelRatio, 1.5);

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    // ombre ricalcolate a intervalli (luce fissa, si muove solo il bollitore): meno lavoro per frame su mobile
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.localClippingEnabled = true;

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);
    this.camera.position.set(34, 30, 46);
    this.controls = new OrbitControls(this.camera, canvas);
    for (const ev of ['pointerdown', 'pointermove', 'wheel'] as const) canvas.addEventListener(ev, () => this.markActive(), { passive: true });
    this.controls.target.set(0, 11, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 170;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.ready = this.init();
  }

  /**
   * Costruisce la scena a pezzi, restituendo il controllo al browser tra un pezzo e l'altro:
   * niente task lunghi che bloccano tocchi e scroll mentre il 3D si carica.
   */
  private async init() {
    const yieldToMain = () => new Promise<void>((r) => {
      const sch = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
      if (sch?.yield) void sch.yield().then(r);
      else setTimeout(r, 0);
    });
    const steps: (() => void)[] = [
      () => {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        this.scene.environmentIntensity = 0.6;
        pmrem.dispose();
      },
      () => this.buildScale(),
      () => this.buildDripper(),
      () => this.buildKettle(),
      () => { this.buildFlows(); this.buildSpoon(); this.buildParticles(); },
    ];
    const times: [string, number][] = [];
    if (import.meta.env.DEV) (window as unknown as { __buildTimes: typeof times }).__buildTimes = times;
    for (const [i, step] of steps.entries()) {
      const t0 = performance.now();
      step();
      times.push([`step${i}`, Math.round(performance.now() - t0)]);
      await yieldToMain();
    }
    // la stanza intorno: un modulo per task, così nessun blocco lungo
    for (const load of Object.values(ENV_MODULES)) {
      try {
        const mod = await load();
        const factory = Object.entries(mod).find(([k, v]) => k.startsWith('create') && typeof v === 'function')?.[1] as (() => EnvPart) | undefined;
        if (!factory) continue;
        const t0 = performance.now();
        const part = factory();
        times.push([part.group.name, Math.round(performance.now() - t0)]);
        this.scene.add(part.group);
        this.envParts.push(part);
      } catch (e) {
        console.error('ambiente: modulo non caricato', e);
      }
      await yieldToMain();
      // lascia respirare il browser tra un modulo e l'altro
      await new Promise<void>((r) => {
        const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
        if (idle) idle(() => r(), { timeout: 300 }); else setTimeout(r, 30);
      });
    }
    // senza il modulo luci (non dovrebbe succedere) usa le luci di base
    if (!this.envParts.some((p) => p.group.name === 'lighting')) this.buildLights();
    // compila gli shader in parallelo (KHR_parallel_shader_compile) prima del primo frame
    const tc = performance.now();
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined);
    times.push(['compile', Math.round(performance.now() - tc)]);
    await yieldToMain();
    // solo sviluppo: pannello FPS/CPU/GPU con ?stats nell'indirizzo (rimosso dal build di produzione)
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('stats')) {
      const { default: Stats } = await import('stats-gl');
      const stats = new Stats({ trackGPU: true });
      await stats.init(this.renderer);
      stats.dom.style.cssText += ';position:fixed;left:0;bottom:0;top:auto;z-index:99';
      document.body.appendChild(stats.dom);
      this.stats = stats;
    }
    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ————————————————————————— build —————————————————————————
  private buildLights() {
    const hemi = new THREE.HemisphereLight(0xfff1df, 0x2a1c14, 0.5);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe2c0, 2.6);
    key.position.set(18, 40, 22);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -30;
    key.shadow.camera.right = 30;
    key.shadow.camera.top = 30;
    key.shadow.camera.bottom = -30;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.04;
    key.shadow.radius = 6;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xc98a5a, 1.4);
    rim.position.set(-30, 18, -24);
    this.scene.add(rim);
  }



  private buildScale() {
    this.scaleM = createScale();
    this.scaleM.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scaleM.setActive(true);
    this.scene.add(this.scaleM.group);
  }

  setDisplay(grams: number, time = '', label = 'g') {
    this.scaleM.setDisplay(grams, time, label);
  }

  /** temperatura del bollitore, all'istante (stato derivato dal flow) */
  setKettleTemp(c: number) {
    this.kettleM.setTemperature(c);
  }

  /** il display della base del bollitore sale fino alla temperatura target */
  heatTo(c: number) {
    const o = { c: 22 };
    animate(o, { c, duration: 3500, ease: 'outCubic', onUpdate: () => this.kettleM.setTemperature(o.c) });
  }

  pressScale(b: 'tare' | 'timer') {
    this.scaleM.press(b);
  }

  /** il decanter è un unico oggetto: caraffa = dripper */
  private get serverGroup(): THREE.Group { return this.dripper; }

  private buildDripper() {
    const g = this.dripper;
    this.v60 = createV60();
    this.v60.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(this.v60.group);
    this.filter = this.v60.filter;
    this.filter.position.y = 14;
    this.filter.visible = false;

    // letto di caffè: cono con apice in basso, scalato in modo uniforme dall'apice
    const bedTex = noiseTexture(256, '#5a3720', ['#3b2213', '#6d4527', '#2a170c', '#7d5330'], 4200, 1.6);
    const bedGeo = new THREE.ConeGeometry(FILTER_R, FILTER_H, 72, 1, false);
    bedGeo.rotateX(Math.PI);
    bedGeo.translate(0, FILTER_H / 2, 0);
    this.bed = new THREE.Mesh(bedGeo, new THREE.MeshStandardMaterial({ map: bedTex, roughness: 1, bumpMap: bedTex, bumpScale: 1.2 }));
    this.bed.position.y = FILTER_APEX_Y - DRIPPER_BASE;
    this.bed.scale.setScalar(0.0001);
    g.add(this.bed);

    const slurryGeo = bedGeo.clone();
    this.slurryMat = new THREE.MeshPhysicalMaterial({
      color: 0x6b3a18, roughness: 0.12, transparent: true, opacity: 0.94,
      clearcoat: 1, clearcoatRoughness: 0.1, map: noiseTexture(256, '#7a4a24', ['#a8743f', '#5b3216', '#c4925a'], 900, 3),
    });
    this.slurry = new THREE.Mesh(slurryGeo, this.slurryMat);
    this.slurry.position.y = this.bed.position.y;
    this.slurry.scale.setScalar(0.0001);
    g.add(this.slurry);

    g.position.y = DRIPPER_BASE;
    g.rotation.y = Math.PI * 0.8; // manico verso sinistra/dietro
    this.scene.add(g);
  }

  private buildKettle() {
    const k = createKettle();
    this.kettleM = k;
    k.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    k.base.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    // asse del corpo rispetto al pivot (punta del beccuccio)
    const axis = k.tipOffset.clone().multiplyScalar(-1);
    k.base.position.set(KETTLE_BASE.x, 0, KETTLE_BASE.z);
    this.scene.add(k.base);
    this.kettleRest.set(KETTLE_BASE.x - axis.x, k.baseHeight + k.restTipHeight, KETTLE_BASE.z - axis.z);
    this.kettle = k.group;
    this.kettle.position.copy(this.kettleRest);
    this.scene.add(this.kettle);
  }
  private kettleRest = new THREE.Vector3();

  private buildFlows() {
    // getto d'acqua del bollitore: cilindro con shader che scorre
    this.streamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vView;
        void main(){ vUv = uv; vN = normalize(normalMatrix*normal);
          vec4 mv = modelViewMatrix*vec4(position,1.); vView = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform float uTime; uniform float uAmount; varying vec2 vUv; varying vec3 vN; varying vec3 vView;
        float h(float n){ return fract(sin(n)*43758.5453); }
        void main(){
          float fres = pow(1.0-abs(dot(vN,vView)),2.0);
          float flow = sin((vUv.y*40.0 + uTime*28.0)) * 0.5 + 0.5;
          float streak = smoothstep(0.6,1.0,sin(vUv.x*6.2831*3.0 + vUv.y*8.0 + uTime*6.0));
          vec3 col = mix(vec3(0.78,0.88,0.95), vec3(1.0), fres*0.8 + streak*0.3 + flow*0.08);
          float a = (0.35 + fres*0.6 + streak*0.15) * uAmount;
          gl_FragColor = vec4(col, a);
        }`,
    });
    const sg = new THREE.CylinderGeometry(0.17, 0.12, 1, 16, 24, true);
    sg.translate(0, -0.5, 0);
    this.stream = new THREE.Mesh(sg, this.streamMat);
    this.stream.visible = false;
    this.scene.add(this.stream);

    this.splash = new THREE.Mesh(
      new THREE.TorusGeometry(0.6, 0.08, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xf2e6d6, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.splash.rotation.x = Math.PI / 2;
    this.scene.add(this.splash);

    // filo di caffè che cade nel server
    this.dripMat = new THREE.MeshBasicMaterial({ color: 0x6a2c0c, transparent: true, opacity: 0 });
    const dg = new THREE.CylinderGeometry(0.09, 0.06, 1, 10, 1, true);
    dg.translate(0, -0.5, 0);
    this.drip = new THREE.Mesh(dg, this.dripMat);
    this.drip.position.set(0, DRIPPER_BASE + V60_DIMS.dripY, 0);
    this.scene.add(this.drip);

    // vapore
    const dot = softDot();
    for (let i = 0; i < 18; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, opacity: 0, depthWrite: false, color: 0xfff4e8 }));
      s.userData = { seed: Math.random(), src: i % 2 };
      this.steam.push(s);
      this.scene.add(s);
    }
  }

  private buildSpoon() {
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xd9d4cc, metalness: 1, roughness: 0.2 });
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 12, 12), mat);
    stick.position.y = 6;
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 12), mat);
    bowl.scale.set(1, 0.3, 1.5);
    this.spoon.add(stick, bowl);
    this.spoon.rotation.z = 0.25;
    this.spoon.visible = false;
    this.scene.add(this.spoon);
  }

  private buildParticles() {
    const N = 500;
    const geo = new THREE.DodecahedronGeometry(0.13, 0);
    this.grounds = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x4a2a16, roughness: 1 }), N);
    this.grounds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.grounds.frustumCulled = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) {
      this.grounds.setMatrixAt(i, zero);
      this.groundParticles.push({ m: new THREE.Matrix4(), p: new THREE.Vector3(), v: new THREE.Vector3(), alive: false, s: 1 });
    }
    this.scene.add(this.grounds);

    const bgeo = new THREE.SphereGeometry(0.22, 12, 8);
    this.bubbles = new THREE.InstancedMesh(bgeo, new THREE.MeshPhysicalMaterial({ color: 0xc89a6a, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85 }), 60);
    this.bubbles.frustumCulled = false;
    for (let i = 0; i < 60; i++) this.bubbles.setMatrixAt(i, zero);
    this.dripper.add(this.bubbles);
  }

  // ————————————————————————— API —————————————————————————
  private camTween?: ReturnType<typeof animate>[];
  private flyTo(pos: [number, number, number], target: [number, number, number], duration = 2200) {
    this.camTween?.forEach((a) => { a.pause(); });
    const c = this.camera.position, tg = this.controls.target;
    // numeri semplici animati, applicati a camera e target a ogni update
    const o = { px: c.x, py: c.y, pz: c.z, tx: tg.x, ty: tg.y, tz: tg.z };
    this.camTween = [
      animate(o, {
        px: pos[0], py: pos[1], pz: pos[2], tx: target[0], ty: target[1], tz: target[2],
        duration, ease: 'inOutCubic',
        onUpdate: () => { c.set(o.px, o.py, o.pz); tg.set(o.tx, o.ty, o.tz); },
      }),
    ];
  }

  private kettleTween?: ReturnType<typeof animate>;
  private moveKettle(pose: 'rest' | 'pour' | 'heat', duration = 1400) {
    this.kettleTween?.pause();
    if (pose === 'rest' || pose === 'heat') {
      const r = this.kettleRest;
      this.kettleTween = animate(this.kettle, { x: r.x, y: r.y, z: r.z, rotateZ: 0, rotateY: 0, duration, ease: 'inOutQuart' });
    } else {
      this.kettleTween = animate(this.kettle, { x: 1.4, y: CONE_Y1 + 6.5, z: 0, rotateZ: 34, rotateY: 0, duration, ease: 'inOutQuart' });
    }
    this.kettleM.setHeating(pose === 'heat' ? 1 : 0);
  }

  // direzione di vista, punto guardato e raggio del soggetto da inquadrare (cm)
  private camPoses: Record<Stage, { dir: [number, number, number]; target: [number, number, number]; r: number }> = {
    intro: { dir: [0.2, 0.42, 1], target: [10, 10, -2], r: 23 },
    setup: { dir: [0.05, 0.4, 1], target: [10, 9, -2], r: 19 },
    heat: { dir: [0.75, 0.3, 1], target: [19, 8, -5], r: 11 },
    grind: { dir: [0.15, 1.4, 0.7], target: [0, 19, 0], r: 8 },
    rinse: { dir: [0.4, 0.8, 1], target: [1, 18, 0], r: 10 },
    dose: { dir: [0.15, 1.4, 0.7], target: [0, 19, 0], r: 8 },
    tare: { dir: [0.15, 0.55, 1], target: [0, 4, 3], r: 9.5 },
    ready: { dir: [0.05, 0.4, 1], target: [10, 10, -2], r: 21 },
    brew: { dir: [0.35, 0.3, 1], target: [6, 15, 0], r: 17 },
    done: { dir: [0.2, 0.45, 1], target: [0, 9, 0], r: 13 },
  };

  private poseFor(stage: Stage): [[number, number, number], [number, number, number]] {
    const { dir, target, r } = this.camPoses[stage];
    const v = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const h = v * this.camera.aspect;
    // solo la parte alta (~45%) dello schermo è libera dal foglio
    // in alto la didascalia, in basso i comandi: resta libero ~70% dell'altezza
    const dist = Math.max(r / h, r / (v * 0.7)) * 1.05;
    const d = new THREE.Vector3(...dir).normalize().multiplyScalar(dist);
    return [[target[0] + d.x, target[1] + d.y, target[2] + d.z], target];
  }


  setStage(stage: Stage) {
    this.stage = stage;
    const [p, t] = this.poseFor(stage);
    this.flyTo(p, t);
    this.state.orbit = stage === 'intro' ? 1 : 0;

    animate(this.state, { steamKettle: stage === 'heat' || stage === 'rinse' ? 1 : 0.25, duration: 1500 });
    if (stage === 'brew') this.moveKettle('pour');
    else this.moveKettle(stage === 'heat' ? 'heat' : 'rest');

    if (stage === 'done') animate(this.state, { steamServer: 1, duration: 2000 });
  }

  resetBrew() {
    animate(this.state, { bed: 0.0001, slurryMl: 0, serverMl: 0, filterWet: 0, filterIn: 0, steamServer: 0, duration: 900, ease: 'inOutQuad' });
    this.filter.visible = false;
  }

  // ——— animazioni di preparazione interrompibili ———
  private prepAnims: { pause(): unknown }[] = [];
  private groundsSpawn?: ReturnType<typeof setInterval>;
  private track<T extends { pause(): unknown }>(a: T): T {
    this.prepAnims.push(a);
    return a;
  }

  /**
   * Ferma ogni animazione di preparazione in corso e porta la scena allo stato finale indicato,
   * all'istante. Usato da "Già fatto" e quando si passa alla versata saltando dei passi:
   * niente più filtro che cade mentre il bollitore versa.
   */
  settle(o: { filter?: boolean; wet?: number; bed?: number }) {
    if (o.filter === false) {
      this.filter.visible = false;
      this.filter.position.y = 14;
      this.state.filterIn = 0;
    }
    this.prepAnims.forEach((a) => { a.pause(); });
    this.prepAnims = [];
    clearInterval(this.groundsSpawn);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.groundParticles.forEach((p, i) => { p.alive = false; this.grounds.setMatrixAt(i, zero); });
    this.grounds.instanceMatrix.needsUpdate = true;
    const s = this.state;
    if (o.filter) {
      this.filter.visible = true;
      this.filter.position.y = 0;
      this.filter.rotation.y = 0;
      s.filterIn = 1;
    }
    if (o.wet !== undefined) s.filterWet = o.wet;
    if (o.bed !== undefined) s.bed = o.bed;
    // fine del risciacquo: caraffa vuota e dritta, niente getto né gocce
    s.serverMl = 0;
    s.pourAmount = 0;
    s.dripAmount = 0;
    this.serverGroup.rotation.z = 0;
    this.moveKettle(this.stage === 'brew' ? 'pour' : this.stage === 'heat' ? 'heat' : 'rest', 600);
  }

  /** filtro che scende nel dripper + risciacquo */
  placeFilter(): Promise<void> {
    this.filter.visible = true;
    this.filter.position.y = 14;
    this.filter.rotation.y = -1.2;
    return new Promise((res) => {
      this.track(createTimeline({ onComplete: () => res() })
        .add(this.filter, { y: [14, 0], rotateY: [-70, 0], duration: 1500, ease: 'outBounce' })
        .add(this.state, { filterIn: 1, duration: 10 }));
    });
  }

  rinseFilter(): Promise<void> {
    return new Promise((res) => {
      this.moveKettle('pour', 1000);
      this.track(createTimeline({ onComplete: () => res() })
        .add(this.state, { pourAmount: 1, duration: 400 }, 1000)
        .add(this.state, { filterWet: 1, slurryMl: 0, duration: 2600, ease: 'outQuad' }, 1000)
        .add(this.state, { serverMl: 90, dripAmount: 0.9, duration: 2600, ease: 'inQuad' }, 1300)
        .add(this.state, { pourAmount: 0, duration: 300 }, 3600)
        .add(this.state, { dripAmount: 0, duration: 600 }, 4000)
        .call(() => this.moveKettle('rest', 1200), 3900)
        // scarta l'acqua del risciacquo
        .add(this.serverGroup, { rotateZ: [0, -10, 0], duration: 1400, ease: 'inOutSine' }, 4600)
        .add(this.state, { serverMl: 0, duration: 1200, ease: 'inQuad' }, 4700));
    });
  }

  /** caffè macinato che cade nel filtro */
  addGrounds(fraction: number): Promise<void> {
    const N = this.groundParticles.length;
    let i = 0;
    clearInterval(this.groundsSpawn);
    const spawn = setInterval(() => {
      for (let k = 0; k < 14 && i < N; k++, i++) {
        const pt = this.groundParticles[i];
        pt.alive = true;
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * 1.2;
        pt.p.set(Math.cos(a) * rr + 0.5, CONE_Y1 + 10 + Math.random() * 2, Math.sin(a) * rr);
        pt.v.set((Math.random() - 0.5) * 2, -4 - Math.random() * 4, (Math.random() - 0.5) * 2);
        pt.s = 0.6 + Math.random() * 0.9;
      }
      if (i >= N) clearInterval(spawn);
    }, 40);
    this.groundsSpawn = spawn;
    return new Promise((res) => {
      this.track(animate(this.state, { bed: fraction, duration: 2600, delay: 500, ease: 'outCubic', onComplete: () => res() }));
    });
  }

  /** stato della brew in tempo reale */
  updateBrew(o: { slurryMl: number; serverMl: number; pouring: boolean; bloom: boolean; draining: number }) {
    this.state.slurryMl = o.slurryMl;
    this.state.serverMl = o.serverMl;
    this.state.dripAmount += ((o.draining > 0.05 ? Math.min(1, 0.35 + o.draining / 3) : 0) - this.state.dripAmount) * 0.1;
    this.state.pourAmount += ((o.pouring ? 1 : 0) - this.state.pourAmount) * 0.2;
    this.state.bloom += ((o.bloom ? 1 : 0) - this.state.bloom) * 0.05;
  }

  swirl() {
    animate(this.dripper, { rotateX: [0, 4, -4, 3, -3, 0], rotateZ: [0, -4, 4, -3, 3, 0], duration: 2200, ease: 'inOutSine' });
    animate(this.state, { swirl: [0, 1, 0], duration: 2400 });
  }

  stir() {
    const sp = this.spoon;
    sp.visible = true;
    const y = CONE_Y1 - 2;
    const path = { a: 0 };
    sp.position.set(1.6, y, 0);
    animate(path, {
      a: [0, Math.PI * 2, 0],
      duration: 3000,
      ease: 'inOutSine',
      onUpdate: () => {
        sp.position.x = Math.cos(path.a) * 1.6;
        sp.position.z = Math.sin(path.a) * 1.6;
      },
      onComplete: () => { sp.visible = false; },
    });
    animate(this.state, { swirl: [0, 1, 0], duration: 3000 });
  }

  pulseScale() {
    animate(this.serverGroup, { y: [SCALE_TOP, SCALE_TOP - 0.08, SCALE_TOP], duration: 500, ease: 'outElastic' });
  }

  // ————————————————————————— interazione —————————————————————————
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  private pickRoots(): [Pickable, THREE.Object3D][] {
    return [
      ['kettle', this.kettle], ['kettle', this.kettleM.base], ['dripper', this.dripper],
      ['scale', this.scaleM.group],
    ];
  }

  /** oggetto toccato alle coordinate client, o null */
  pick(clientX: number, clientY: number): Pickable | null {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    let best: { d: number; name: Pickable } | null = null;
    for (const [name, root] of this.pickRoots()) {
      const hit = this.raycaster.intersectObject(root, true).find((h) => h.object.visible);
      if (hit && (!best || hit.distance < best.d)) best = { d: hit.distance, name };
    }
    return best?.name ?? null;
  }

  private anchorWorld(name: Anchor, out: THREE.Vector3): THREE.Vector3 {
    switch (name) {
      case 'dripper': return out.set(0, CONE_Y1 + 2.2, 0);
      case 'cone': return out.set(0, CONE_Y1 - 1, 0);
      case 'scale': return out.set(0, SCALE_TOP + 0.2, 7.2);
      case 'server': return out.set(0, DRIPPER_BASE + V60_DIMS.dripY * 0.45, 4);
      case 'kettle': {
        const o = this.kettleM.tipOffset;
        return this.kettle.localToWorld(out.set(-o.x, -o.y + 16, -o.z));
      }
    }
  }

  /** posizione su schermo (px, relativa al canvas) di un punto della scena */
  toScreen(name: Anchor): { x: number; y: number } | null {
    const v = this.anchorWorld(name, this.tmpA).project(this.camera);
    if (v.z > 1) return null;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
  }
  private tmpA = new THREE.Vector3();

  /** piccolo rimbalzo dell'oggetto toccato */
  poke(name: Pickable) {
    const root = name === 'kettle' ? this.kettleM.base : name === 'dripper' ? this.v60.group : name === 'scale' ? this.scaleM.group : this.serverGroup;
    animate(root, { scale: [1, 1.05, 1], duration: 500, ease: 'outElastic(1, .5)' });
    if (name === 'kettle') animate(this.kettle, { scale: [1, 1.05, 1], duration: 500, ease: 'outElastic(1, .5)' });
  }

  setControlsEnabled(on: boolean) {
    this.controls.enabled = on;
  }

  private frameCbs: (() => void)[] = [];
  onFrame(cb: () => void) {
    this.frameCbs.push(cb);
  }

  // ————————————————————————— loop —————————————————————————
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpV = new THREE.Vector3();

  /** segnala attività (tocchi, estrazione): la scena torna subito a 60 fps */
  markActive() {
    this.lastActive = performance.now();
  }
  private lastActive = 0;
  private skipFrame = false;

  /** c'è qualcosa in movimento che merita 60 fps? */
  private isBusy(): boolean {
    const s = this.state;
    const running = (a: { pause(): unknown }) => (a as { completed?: boolean }).completed === false;
    return performance.now() - this.lastActive < 2500
      || !!this.camTween?.some(running)
      || this.prepAnims.some(running)
      || s.pourAmount > 0.02 || s.dripAmount > 0.02 || s.swirl > 0.01;
  }

  private tick() {
    // a riposo (solo vapore, ventilatore, polvere) basta un frame su due: meno batteria e calore su mobile
    if (!this.isBusy()) {
      this.skipFrame = !this.skipFrame;
      if (this.skipFrame) return;
    }
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.getElapsed();
    const s = this.state;

    if (s.orbit > 0.5 && !this.camTween?.some((a) => !a.completed)) {
      this.controls.autoRotate = true;
      this.controls.autoRotateSpeed = 0.6;
    } else this.controls.autoRotate = false;
    this.controls.update();

    // letto + slurry: scala uniforme dall'apice del cono
    const bedVol = s.bed * CONE_VOL;
    const bedScale = Math.max(0.0001, Math.cbrt(s.bed));
    const bloomPuff = 1 + s.bloom * 0.06 + Math.sin(t * 2) * 0.01 * s.bloom;
    this.bed.scale.set(bedScale, bedScale * bloomPuff, bedScale);
    const slurryVol = s.slurryMl > 0.5 ? bedVol * 0.55 + s.slurryMl : 0;
    const sl = Math.min(0.97, Math.cbrt(slurryVol / CONE_VOL));
    const slurryVisible = sl > bedScale * 0.98;
    this.slurry.visible = slurryVisible;
    if (slurryVisible) this.slurry.scale.setScalar(Math.max(sl, bedScale * 1.01));
    if (this.slurryMat.map) {
      this.slurryMat.map.rotation += dt * (0.05 + s.swirl * 2.5 + s.pourAmount * 0.6);
      this.slurryMat.map.center.set(0.5, 0.5);
    }
    // bolle del bloom
    const zero = this.tmpM.makeScale(0, 0, 0);
    const surfY = FILTER_APEX_Y - DRIPPER_BASE + FILTER_H * (slurryVisible ? this.slurry.scale.x : bedScale) * (slurryVisible ? 1 : bloomPuff);
    const surfR = FILTER_R * (slurryVisible ? this.slurry.scale.x : bedScale);
    for (let i = 0; i < 60; i++) {
      if (s.bloom < 0.05 || s.bed < 0.01) { this.bubbles.setMatrixAt(i, zero); continue; }
      const ph = (t * 0.6 + i * 0.37) % 1;
      const a = i * 2.39996;
      const rr = Math.sqrt((i * 0.618) % 1) * surfR * 0.85;
      const sc = Math.sin(ph * Math.PI) * s.bloom * (0.5 + ((i * 7) % 5) / 6);
      this.tmpM.compose(this.tmpV.set(Math.cos(a) * rr, surfY + 0.05, Math.sin(a) * rr), this.tmpQ.identity(), this.tmpS.setScalar(sc));
      this.bubbles.setMatrixAt(i, this.tmpM);
    }
    this.bubbles.instanceMatrix.needsUpdate = true;

    // filtro bagnato
    if (s.filterIn > 0 && !this.filter.visible) { this.filter.visible = true; this.filter.position.y = 0; this.filter.rotation.y = 0; }
    this.v60.setFilterWet(s.filterWet);
    this.v60.update?.(dt, t);
    for (const p of this.envParts) p.update?.(dt, t);
    this.scaleM.update?.(dt, t);
    this.kettleM.update?.(dt, t);

    // caraffa: il liquido lo gestisce il modello del decanter (segue la forma a campana)
    const coffeeness = Math.min(1, s.bed * 8);
    this.v60.setLiquid(s.serverMl, coffeeness);
    const lvl = this.v60.liquidLevel(s.serverMl);

    // getto dal bollitore
    const pa = s.pourAmount;
    this.stream.visible = pa > 0.02;
    if (this.stream.visible) {
      this.pourAngle += dt * 2.4;
      const rr = 1.4 * Math.min(1, s.bed > 0.01 ? 1 : 0.6);
      const ox = Math.cos(this.pourAngle) * rr, oz = Math.sin(this.pourAngle) * rr;
      // il bollitore segue la spirale
      if (this.stage === 'brew' || this.stage === 'rinse') {
        this.kettle.position.x += (ox + 0.2 - this.kettle.position.x) * 0.08;
        this.kettle.position.z += (oz - this.kettle.position.z) * 0.08;
      }
      this.kettle.getWorldPosition(this.tmpV);
      const tipY = this.tmpV.y;
      const targetY = DRIPPER_BASE + Math.max(surfY, CONE_Y0 - DRIPPER_BASE + 1);
      this.stream.position.copy(this.tmpV);
      this.stream.scale.set(pa, Math.max(0.1, tipY - targetY), pa);
      this.streamMat.uniforms.uAmount.value = pa;
      this.splash.position.set(this.tmpV.x, targetY + 0.05, this.tmpV.z);
      const sp = (t * 3) % 1;
      this.splash.scale.setScalar(0.5 + sp * 1.4);
      (this.splash.material as THREE.MeshBasicMaterial).opacity = (1 - sp) * 0.6 * pa;
    } else (this.splash.material as THREE.MeshBasicMaterial).opacity = 0;
    this.streamMat.uniforms.uTime.value = t;

    // filo nel server
    const da = s.dripAmount;
    this.dripMat.opacity = Math.min(0.9, da);
    const serverTop = this.serverGroup.position.y + lvl;
    this.drip.scale.set(0.4 + da * 0.8, Math.max(0.1, DRIPPER_BASE + V60_DIMS.dripY - serverTop), 0.4 + da * 0.8);
    this.drip.visible = da > 0.03;
    this.dripMat.color.setHex(0xcfe5ef).lerp(new THREE.Color(0x6a2c0c), coffeeness);

    // vapore
    this.kettle.getWorldPosition(this.tmpV);
    for (const sp of this.steam) {
      const { seed, src } = sp.userData as { seed: number; src: number };
      const life = (t * 0.25 + seed) % 1;
      const amt = src === 0 ? s.steamKettle : Math.max(s.steamServer, Math.min(1, s.serverMl / 150) * 0.6);
      const base = src === 0
        ? this.tmpV.clone()
        : new THREE.Vector3(0, CONE_Y1 + 0.5, 0);
      sp.position.set(
        base.x + Math.sin(t * 0.7 + seed * 20) * (0.5 + life * 2),
        base.y + life * 9,
        base.z + Math.cos(t * 0.5 + seed * 10) * (0.5 + life * 1.5),
      );
      sp.scale.setScalar((2 + life * 6) * (src === 1 ? 0.6 : 1));
      (sp.material as THREE.SpriteMaterial).opacity = Math.sin(life * Math.PI) * (src === 1 ? 0.12 : 0.22) * amt;
    }

    // particelle di macinato
    let any = false;
    const bedTopY = DRIPPER_BASE + FILTER_APEX_Y - DRIPPER_BASE + FILTER_H * bedScale;
    this.groundParticles.forEach((pt, i) => {
      if (!pt.alive) return;
      any = true;
      pt.v.y -= 30 * dt;
      pt.p.addScaledVector(pt.v, dt);
      const maxR = coneR(Math.max(CONE_Y0, pt.p.y)) - 0.3;
      const rr = Math.hypot(pt.p.x, pt.p.z);
      if (pt.p.y < CONE_Y1 && rr > maxR) {
        pt.p.x *= maxR / rr;
        pt.p.z *= maxR / rr;
        pt.v.x *= -0.3;
        pt.v.z *= -0.3;
      }
      if (pt.p.y < bedTopY + 0.1) {
        pt.alive = false;
        this.grounds.setMatrixAt(i, zero);
        return;
      }
      this.tmpM.compose(pt.p, this.tmpQ.setFromAxisAngle(this.tmpV.set(1, 1, 0).normalize(), t * 4 + i), this.tmpS.setScalar(pt.s));
      this.grounds.setMatrixAt(i, this.tmpM);
    });
    if (any || this.groundsDirty) {
      this.grounds.instanceMatrix.needsUpdate = true;
      this.groundsDirty = any;
    }

    if ((this.frame++ & 3) === 0) this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    this.stats?.update();
    for (const cb of this.frameCbs) cb();
  }
  private groundsDirty = true;

  /** sposta il centro dell'inquadratura quando il pannello UI è aperto */
  private offset = { k: 0 };
  setPanelOpen(open: boolean) {
    animate(this.offset, { k: open ? 0 : 0, duration: 1100, ease: 'inOutCubic', onUpdate: () => this.applyOffset() });
  }
  private applyOffset() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    // mobile-only: il bottom sheet (k=1) o il testo hero (k=-1) coprono la parte bassa → alza la scena
    const k = this.offset.k;
    const oy = h * (k > 0 ? 0.25 : 0.2) * Math.abs(k);
    this.camera.setViewOffset(w, h, 0, oy, w, h);
    this.camera.updateProjectionMatrix();
  }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyOffset();
    this.camera.updateProjectionMatrix();
  }

  /** frazione del volume del cono occupata da `grams` di macinato */
  static bedFractionFor(grams: number): number {
    return Math.min(0.45, (grams * 2.3) / CONE_VOL);
  }
}
