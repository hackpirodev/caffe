// Ricette V60 basate sui due metodi più usati e documentati:
// - James Hoffmann, "Ultimate V60 Technique" (60 g/L, bloom 2×, pour 60% + 40%, stir + swirl)
// - Tetsu Kasuya, metodo 4:6 (World Brewers Cup 2016, 1:15, 40% gusto + 60% forza)

export type MethodId = 'hoffmann' | 'kasuya';
export type Roast = 'light' | 'medium' | 'dark';
export type Balance = 'sweet' | 'balanced' | 'bright';
export type Strength = 'light' | 'standard' | 'strong';

export interface Pour {
  /** secondi dall'inizio */
  start: number;
  /** fine del versamento (s) */
  end: number;
  /** peso totale sulla bilancia alla fine del versamento (g) */
  target: number;
  title: string;
  note: string;
  action?: 'swirl' | 'stir';
  bloom?: boolean;
}

export interface Recipe {
  method: MethodId;
  name: string;
  author: string;
  coffee: number;
  water: number;
  ratio: number;
  tempC: number;
  grind: string;
  grindHint: string;
  grindLevel: number; // 0 = finissimo, 1 = grosso
  pours: Pour[];
  /** quando togliere il dripper / fine drawdown (s) */
  finishAt: number;
  finishWindow: [number, number];
}

export interface RecipeOptions {
  method: MethodId;
  coffee: number;
  roast: Roast;
  balance: Balance;
  strength: Strength;
}

export const METHODS: Record<MethodId, { name: string; author: string; tagline: string; ratio: number; defaultCoffee: number }> = {
  hoffmann: {
    name: 'Ultimate V60',
    author: 'James Hoffmann',
    tagline: 'Pulito, dolce e ripetibile. Il riferimento per tazze limpide e definite.',
    ratio: 1000 / 60, // 60 g/L ≈ 1:16.7
    defaultCoffee: 15,
  },
  kasuya: {
    name: 'Metodo 4:6',
    author: 'Tetsu Kasuya',
    tagline: 'Campione del mondo 2016. Regoli dolcezza, acidità e corpo con i versamenti.',
    ratio: 15,
    defaultCoffee: 20,
  },
};

const r = (n: number) => Math.round(n);

function tempFor(method: MethodId, roast: Roast): number {
  if (method === 'hoffmann') return roast === 'light' ? 100 : roast === 'medium' ? 94 : 88;
  return roast === 'light' ? 93 : roast === 'medium' ? 90 : 86;
}

export function buildRecipe(o: RecipeOptions): Recipe {
  const m = METHODS[o.method];
  const coffee = o.coffee;
  const water = r(coffee * m.ratio);
  const tempC = tempFor(o.method, o.roast);

  if (o.method === 'hoffmann') {
    const bloom = r(coffee * 2);
    const p60 = r(water * 0.6);
    return {
      method: 'hoffmann',
      name: m.name,
      author: m.author,
      coffee,
      water,
      ratio: m.ratio,
      tempC,
      grind: 'Medio-fine',
      grindHint: 'Come sale fino (Comandante ~24 click).',
      grindLevel: 0.38,
      pours: [
        { start: 0, end: 10, target: bloom, title: 'Bloom', note: `${bloom} g, bagna tutto. Poi ruota il dripper.`, action: 'swirl', bloom: true },
        { start: 45, end: 75, target: p60, title: `Fino a ${p60} g`, note: 'A spirale, flusso costante. Evita i bordi.' },
        { start: 75, end: 105, target: water, title: `Fino a ${water} g`, note: 'Più piano.' },
        { start: 108, end: 114, target: water, title: 'Mescola', note: 'Un giro per verso, col cucchiaio.', action: 'stir' },
        { start: 118, end: 124, target: water, title: 'Ruota', note: 'Un giro leggero: il letto si livella.', action: 'swirl' },
      ],
      finishAt: 210,
      finishWindow: [180, 225],
    };
  }

  // Kasuya 4:6
  const first = water * 0.4;
  const last = water * 0.6;
  const split = o.balance === 'sweet' ? 5 / 12 : o.balance === 'bright' ? 7 / 12 : 0.5;
  const p1 = r(first * split);
  const p2 = r(first);
  const nLast = o.strength === 'light' ? 2 : o.strength === 'strong' ? 4 : 3;
  const lastStarts: Record<number, number[]> = { 2: [90, 140], 3: [90, 130, 160], 4: [90, 120, 145, 170] };
  const each = last / nLast;
  const pours: Pour[] = [
    { start: 0, end: 10, target: p1, title: `Fino a ${p1} g`, note: o.balance === 'sweet' ? 'Più piccolo = più dolce.' : o.balance === 'bright' ? 'Più grande = più acidità.' : 'Metà del 40%.', bloom: true, action: 'swirl' },
    { start: 45, end: 55, target: p2, title: `Fino a ${p2} g`, note: 'Chiude la parte del gusto.' },
  ];
  lastStarts[nLast].forEach((s, i) => {
    const target = r(first + each * (i + 1));
    pours.push({
      start: s,
      end: s + 10,
      target,
      title: `Fino a ${target} g`,
      note: i === nLast - 1 ? 'Ultimo versamento.' : 'Aspetta che scenda.',
    });
  });
  return {
    method: 'kasuya',
    name: m.name,
    author: m.author,
    coffee,
    water,
    ratio: m.ratio,
    tempC,
    grind: 'Medio-grossa',
    grindHint: 'Come sale grosso (Comandante ~30 click).',
    grindLevel: 0.62,
    pours,
    finishAt: 210,
    finishWindow: [195, 225],
  };
}

/** Peso target sulla bilancia al secondo t */
export function targetAt(recipe: Recipe, t: number): number {
  let w = 0;
  for (const p of recipe.pours) {
    if (t < p.start) break;
    if (t >= p.end) { w = p.target; continue; }
    const k = (t - p.start) / (p.end - p.start);
    return w + (p.target - w) * k;
  }
  return w;
}

export function currentPourIndex(recipe: Recipe, t: number): number {
  let idx = -1;
  recipe.pours.forEach((p, i) => { if (t >= p.start) idx = i; });
  return idx;
}

/** true se in questo istante si sta versando acqua (non mescolando / swirl) */
export function isPouring(recipe: Recipe, t: number): boolean {
  let prev = 0;
  for (const p of recipe.pours) {
    if (t >= p.start && t < p.end && p.target > prev) return true;
    prev = p.target;
  }
  return false;
}

export function fmtTime(s: number): string {
  const sign = s < 0 ? '-' : '';
  s = Math.abs(Math.floor(s));
  return `${sign}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export type Taste = 'sour' | 'bitter' | 'weak' | 'strong' | 'perfect';

export function diagnose(taste: Taste, drawdown: number, recipe: Recipe): string[] {
  const out: string[] = [];
  const [lo, hi] = recipe.finishWindow;
  switch (taste) {
    case 'sour': out.push('Sotto-estratto.', 'Macina 2 click più fine.', `Acqua a ${Math.min(100, recipe.tempC + 3)} °C.`); break;
    case 'bitter': out.push('Sovra-estratto.', 'Macina 2 click più grosso.', `Acqua a ${recipe.tempC - 3} °C.`); break;
    case 'weak': out.push('Troppo leggero.', `Usa ${recipe.coffee + 1} g di caffè.`); break;
    case 'strong': out.push('Troppo intenso.', `Usa ${Math.max(10, recipe.coffee - 1)} g di caffè.`); break;
    case 'perfect': out.push('Questa è la tua ricetta. Segnati la macinatura.'); break;
  }
  if (taste !== 'perfect' && drawdown && drawdown < lo) out.push(`Scende troppo veloce (${fmtTime(drawdown)}): più fine.`);
  if (taste !== 'perfect' && drawdown && drawdown > hi + 20) out.push(`Scende troppo lento (${fmtTime(drawdown)}): più grosso.`);
  return out;
}
