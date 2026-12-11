// Anteprima composta dell'ambiente (solo sviluppo): /preview/cafe?view=app|wide&only=architecture,decor
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createScale, SCALE_TOP } from '../models/scale';
import { createV60 } from '../models/v60';
import { createKettle } from '../models/kettle';
import { CAMERA_HINTS, type EnvPart } from './layout';

const modules = import.meta.glob<Record<string, () => EnvPart>>(['./architecture.ts', './furniture.ts', './decor.ts', './lighting.ts', './bolivia.ts']);

export async function previewCafe() {
  const q = new URLSearchParams(location.search);
  const canvas = document.querySelector('canvas')!;
  const r = new THREE.WebGLRenderer({ canvas, antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  r.setSize(innerWidth, innerHeight, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.localClippingEnabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a130e);
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;

  // set da caffè come nell'app
  const scale = createScale();
  scale.setActive(true);
  scale.setDisplay(15, '0:00');
  scene.add(scale.group);
  const v60 = createV60();
  v60.group.position.y = SCALE_TOP;
  scene.add(v60.group);
  const k = createKettle();
  k.base.position.set(21, 0, -5);
  scene.add(k.base);
  k.group.position.set(21 + k.tipOffset.x, k.baseHeight + k.restTipHeight, -5 + k.tipOffset.z);
  scene.add(k.group);

  const only = q.get('only')?.split(',');
  const parts: EnvPart[] = [];
  let tris = 0;
  for (const [path, load] of Object.entries(modules)) {
    const name = path.replace('./', '').replace('.ts', '');
    if (only && !only.includes(name)) continue;
    try {
      const mod = await load();
      const factory = Object.entries(mod).find(([k, v]) => k.startsWith('create') && typeof v === 'function')?.[1] as (() => EnvPart) | undefined;
      if (!factory) continue;
      const part = factory();
      parts.push(part);
      scene.add(part.group);
    } catch (e) {
      console.error('env module failed', name, e);
    }
  }
  // luci di riserva se il modulo luci non c'è ancora
  if (!parts.some((p) => p.group.name === 'lighting')) {
    scene.add(new THREE.HemisphereLight(0xfff1df, 0x2a1c14, 0.7));
    const key = new THREE.DirectionalLight(0xffe2c0, 2.4);
    key.position.set(120, 160, 60);
    scene.add(key);
  }
  scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });

  const view = (q.get('view') ?? 'app') as keyof typeof CAMERA_HINTS;
  const hint = CAMERA_HINTS[view] ?? CAMERA_HINTS.app;
  const cam = new THREE.PerspectiveCamera(hint.fov, innerWidth / innerHeight, 0.1, 2000);
  cam.position.fromArray(q.get('pos')?.split(',').map(Number) ?? [...hint.pos]);
  cam.lookAt(...((q.get('target')?.split(',').map(Number) ?? [...hint.target]) as [number, number, number]));
  const clock = new THREE.Timer();
  let frames = 0;
  r.setAnimationLoop(() => {
    clock.update();
    for (const p of parts) p.update?.(clock.getDelta(), clock.getElapsed());
    r.render(scene, cam);
    frames++;
  });
  (window as unknown as { cafeInfo: unknown }).cafeInfo = {
    parts: parts.map((p) => p.group.name), triangles: Math.round(tris),
    drawCalls: () => r.info.render.calls, frames: () => frames,
  };
}
