// Grana procedurale veloce per le CanvasTexture dell'ambiente.
// Invece di modificare ogni pixel (getImageData su 1024² = milioni di operazioni, centinaia di ms
// su un telefono), si genera una piccola tessera di rumore una volta e la si ripete come pattern
// in modalità "overlay": stesso effetto visivo, costo quasi nullo.

type Ctx = CanvasRenderingContext2D;

const tiles = new Map<string, HTMLCanvasElement>();

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** tessera 128² di rumore grigio centrato su 128 (overlay neutro), ampiezza in livelli 0..255 */
function noiseTile(amp: number, seed: number): HTMLCanvasElement {
  const key = `${amp}|${seed}`;
  const cached = tiles.get(key);
  if (cached) return cached;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const r = rng(seed);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (r() - 0.5) * amp;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  tiles.set(key, c);
  return c;
}

/** sovrappone grana (±amp/2 livelli circa) alla regione, senza toccare la trasparenza esistente */
export function overlayNoise(x: Ctx, X: number, Y: number, w: number, h: number, amp: number, seed = 7, keepAlpha = false) {
  const pattern = x.createPattern(noiseTile(amp, seed), 'repeat');
  if (!pattern) return;
  if (!keepAlpha) {
    x.save();
    x.globalCompositeOperation = 'overlay';
    x.fillStyle = pattern;
    x.fillRect(X, Y, w, h);
    x.restore();
    return;
  }
  // con trasparenze (pizzi, frange): lavora su una copia e ri-maschera con l'alfa originale
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext('2d')!;
  t.drawImage(x.canvas, X, Y, w, h, 0, 0, w, h);
  t.globalCompositeOperation = 'overlay';
  t.fillStyle = pattern;
  t.fillRect(0, 0, w, h);
  t.globalCompositeOperation = 'destination-in';
  t.drawImage(x.canvas, X, Y, w, h, 0, 0, w, h);
  x.clearRect(X, Y, w, h);
  x.drawImage(tmp, X, Y);
}

/** macchie morbide (variazioni lente di tono) disegnate come gradienti radiali */
export function softBlobs(x: Ctx, X: number, Y: number, w: number, h: number, count: number, r: () => number, rMin: number, rMax: number, strength: number) {
  x.save();
  for (let i = 0; i < count; i++) {
    const cx = X + r() * w, cy = Y + r() * h, rad = rMin + r() * (rMax - rMin);
    const v = (r() - 0.5) * strength; // >0 schiarisce, <0 scurisce
    const col = v > 0 ? '255,250,235' : '20,10,0';
    const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${col},${Math.min(0.5, Math.abs(v) / 255)})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = gr;
    x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  x.restore();
}

/** trama di tessitura: tessera a scacchi di fili + righe, ripetuta in overlay (rispetta l'alfa) */
export function weaveOverlay(x: Ctx, X: number, Y: number, w: number, h: number, strength: number, period: number, seed: number) {
  const key = `weave|${strength}|${period}|${seed}`;
  let tile = tiles.get(key);
  if (!tile) {
    const S = period * 32;
    tile = document.createElement('canvas');
    tile.width = tile.height = S;
    const g = tile.getContext('2d')!;
    const img = g.createImageData(S, S);
    const r = rng(seed);
    const rowN = Array.from({ length: S }, () => (r() - 0.5) * 0.1 * strength);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const pick = (Math.floor(j / period) + Math.floor(i / period)) & 1;
      const thread = pick ? 1.04 : 0.93;
      const ridge = 0.96 + 0.06 * Math.sin(((j % period) / period) * Math.PI);
      const f = (thread * ridge * (1 + rowN[j]) - 1) * strength + (r() - 0.5) * 0.05 * strength;
      const v = Math.max(0, Math.min(255, 128 + f * 255));
      const k = (j * S + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v;
      img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    tiles.set(key, tile);
  }
  const pattern = x.createPattern(tile, 'repeat');
  if (!pattern) return;
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext('2d')!;
  t.drawImage(x.canvas, X, Y, w, h, 0, 0, w, h);
  t.globalCompositeOperation = 'overlay';
  t.fillStyle = pattern;
  t.fillRect(0, 0, w, h);
  // variazione lenta di tinta ("abrash")
  t.globalCompositeOperation = 'soft-light';
  const gr = t.createLinearGradient(0, 0, w, h * 0.3);
  for (let s = 0; s <= 6; s++) gr.addColorStop(s / 6, s % 2 ? `rgba(255,255,255,${0.06 * strength})` : `rgba(0,0,0,${0.06 * strength})`);
  t.fillStyle = gr;
  t.fillRect(0, 0, w, h);
  t.globalCompositeOperation = 'destination-in';
  t.drawImage(x.canvas, X, Y, w, h, 0, 0, w, h);
  x.clearRect(X, Y, w, h);
  x.drawImage(tmp, X, Y);
}
