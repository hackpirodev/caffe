import type { BrewScene, Stage } from './scene';

// Copia leggera delle misure del cono (vedi models/v60.ts → V60_DIMS) per non
// importare three.js nel bundle iniziale.
const Y0 = 22.2 - 5 / Math.tan(Math.PI / 6), Y1 = 22.2, R0 = 0.7, R1 = 5.7;
const APEX = Y0 - (R0 * (Y1 - Y0)) / (R1 - R0) + 0.25;
const H = Y1 - APEX;
const R = R1 - 0.12;
const CONE_VOL = (Math.PI * R * R * H) / 3;

/** frazione del volume del cono occupata da `grams` di macinato */
export const bedFractionFor = (grams: number) => Math.min(0.45, (grams * 2.3) / CONE_VOL);

/**
 * Restituisce subito un oggetto con l'API di BrewScene. three.js e i modelli
 * vengono caricati dopo il primo paint; fino ad allora le chiamate sono no-op
 * (stage e pannello vengono ricordati e applicati al caricamento).
 */
export function lazyScene(canvas: HTMLCanvasElement, onReady?: () => void): BrewScene {
  let real: BrewScene | null = null;
  const pending: { stage?: Stage; panel?: boolean } = {};
  const state = {
    bed: 0.0001, slurryMl: 0, serverMl: 0, filterWet: 0, filterIn: 0,
    pourAmount: 0, dripAmount: 0, steamKettle: 0, steamServer: 0, swirl: 0, bloom: 0, orbit: 1,
  };

  const load = async () => {
    const { BrewScene } = await import('./scene');
    const s = new BrewScene(canvas);
    await s.ready;
    // porta nella scena vera quanto deciso prima del caricamento (filtro, caffè, ...)
    Object.assign(s.state, state);
    real = s;
    if (import.meta.env.DEV) (window as unknown as { __scene: BrewScene }).__scene = s;
    if (pending.panel !== undefined) s.setPanelOpen(pending.panel);
    if (pending.stage) s.setStage(pending.stage);
    canvas.classList.add('ready');
    onReady?.();
  };
  const start = () => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(() => void load(), { timeout: 1200 });
    else setTimeout(() => void load(), 200);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });

  return new Proxy({} as BrewScene, {
    get(_t, prop: string) {
      if (real) {
        const v = (real as unknown as Record<string, unknown>)[prop];
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(real) : v;
      }
      if (prop === 'state') return state;
      if (prop === 'setStage') return (s: Stage) => { pending.stage = s; };
      if (prop === 'setPanelOpen') return (o: boolean) => { pending.panel = o; };
      if (prop === 'pick' || prop === 'toScreen') return () => null;
      if (prop === 'settle' || prop === 'heatTo' || prop === 'setDisplay' || prop === 'setKettleTemp' || prop === 'markActive') return () => undefined;
      return () => Promise.resolve();
    },
  });
}
