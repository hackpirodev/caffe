// Banco di prova isolato per un singolo modello (solo sviluppo).
// Uso: /preview/<nome>?angle=0..360&dist=40&y=6
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export function previewModel(build: () => { group: THREE.Object3D; update?: (dt: number, t: number) => void }) {
  const q = new URLSearchParams(location.search);
  const canvas = document.querySelector('canvas')!;
  const r = new THREE.WebGLRenderer({ canvas, antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.setSize(innerWidth, innerHeight, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.localClippingEnabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a130e);
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  scene.add(new THREE.HemisphereLight(0xfff1df, 0x2a1c14, 0.5));
  const key = new THREE.DirectionalLight(0xffe2c0, 2.6);
  key.position.set(18, 40, 22);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 });
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xc98a5a, 1.4);
  rim.position.set(-30, 18, -24);
  scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color: 0x3a281d, roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const m = build();
  m.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(m.group);
  const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 500);
  const a = (Number(q.get('angle') ?? 30) * Math.PI) / 180;
  const d = Number(q.get('dist') ?? 45);
  const ty = Number(q.get('y') ?? 6);
  const el = Number(q.get('elev') ?? 0.45);
  cam.position.set(Math.sin(a) * d * Math.cos(el), ty + Math.sin(el) * d, Math.cos(a) * d * Math.cos(el));
  cam.lookAt(0, ty, 0);
  const clock = new THREE.Timer();
  r.setAnimationLoop(() => {
    clock.update();
    m.update?.(clock.getDelta(), clock.getElapsed());
    r.render(scene, cam);
  });
  return m;
}
