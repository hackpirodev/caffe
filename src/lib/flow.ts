// Unica fonte di verità del percorso guidato.
// Tutto ciò che l'interfaccia e la scena mostrano deriva da questa lista: barra di avanzamento,
// contatore "2 di 4", oggetto da toccare, didascalia, inquadratura e — soprattutto — lo stato
// dell'attrezzatura. Lo stato del set in un passo è sempre ricavato piegando gli effetti dei passi
// precedenti: che ci si arrivi facendo, saltando ("Già fatto") o tornando indietro, è lo stesso.
import type { Pickable, Stage } from './scene';
import type { Recipe } from './recipes';

export type StepId = 'intro' | 'setup' | 'heat' | 'rinse' | 'dose' | 'tare' | 'ready' | 'brew' | 'done';
/** schermate dell'app (comportamento di dock, HUD, tag) */
export type Screen = 'intro' | 'setup' | 'prep' | 'brew' | 'done';
/** segmenti della barra di avanzamento */
export const PHASES = ['setup', 'prep', 'brew', 'done'] as const;

/** stato dell'attrezzatura: ciò che la scena deve mostrare */
export interface SetState {
  heated: boolean;
  filter: 'none' | 'dry' | 'wet';
  coffee: boolean;
  tared: boolean;
}
export const EMPTY_SET: SetState = { heated: false, filter: 'none', coffee: false, tared: false };
export const READY_SET: SetState = { heated: true, filter: 'wet', coffee: true, tared: true };

export interface StepDef {
  id: StepId;
  screen: Screen;
  stage: Stage;
  /** oggetto da toccare per compiere il passo (e dove sta l'hotspot) */
  target: Pickable | null;
  hotspot: string;
  title: (r: Recipe) => string;
  text: (r: Recipe) => string;
  /** il passo si può segnare come "Già fatto" */
  skippable: boolean;
  /** effetto del passo sull'attrezzatura */
  effect: (s: SetState) => SetState;
}

const same = (s: SetState) => s;

export const STEPS: readonly StepDef[] = [
  {
    id: 'intro', screen: 'intro', stage: 'intro', target: 'dripper', hotspot: 'Tocca per iniziare', skippable: false,
    title: () => 'Il V60, fatto bene.', text: () => 'Tu versi, io ti dico quanto e quando. Ricette di Hoffmann e Kasuya.',
    effect: same,
  },
  {
    id: 'setup', screen: 'setup', stage: 'setup', target: null, hotspot: '', skippable: false,
    title: () => 'La tua ricetta', text: () => 'Scegli il metodo. Trascina sulla bilancia per cambiare la dose.',
    effect: () => EMPTY_SET,
  },
  {
    id: 'heat', screen: 'prep', stage: 'heat', target: 'kettle', hotspot: 'Scalda', skippable: true,
    title: () => 'Scalda l’acqua', text: (r) => `${r.water + 200} ml a ${r.tempC} °C. Tocca il bollitore.`,
    effect: (s) => ({ ...s, heated: true }),
  },
  {
    id: 'rinse', screen: 'prep', stage: 'rinse', target: 'dripper', hotspot: 'Filtro', skippable: true,
    title: () => 'Sciacqua il filtro', text: () => 'Bagna la carta e butta l’acqua. Tocca il dripper.',
    effect: (s) => ({ ...s, filter: 'wet' }),
  },
  {
    id: 'dose', screen: 'prep', stage: 'dose', target: 'dripper', hotspot: 'Caffè', skippable: true,
    title: () => 'Macina e versa', text: (r) => `${r.coffee} g, ${r.grind.toLowerCase()}. ${r.grindHint} Tocca il dripper.`,
    effect: (s) => ({ ...s, filter: s.filter === 'none' ? 'wet' : s.filter, coffee: true, tared: false }),
  },
  {
    id: 'tare', screen: 'prep', stage: 'tare', target: 'scale', hotspot: 'Tara', skippable: true,
    title: () => 'Tara a zero', text: () => 'Tutto sulla bilancia. Tocca la bilancia.',
    effect: (s) => ({ ...s, tared: true }),
  },
  {
    id: 'ready', screen: 'prep', stage: 'ready', target: 'kettle', hotspot: 'Versa', skippable: false,
    title: () => 'Tutto pronto', text: () => 'Tocca il bollitore quando sei pronto a versare.',
    // per versare serve tutto: ciò che non è stato fatto viene dato per fatto
    effect: () => READY_SET,
  },
  {
    id: 'brew', screen: 'brew', stage: 'brew', target: 'kettle', hotspot: 'Via', skippable: false,
    title: () => 'Pronto a versare', text: () => 'Tocca il bollitore: partono 3 secondi, poi versa.',
    effect: same,
  },
  {
    id: 'done', screen: 'done', stage: 'done', target: null, hotspot: '', skippable: false,
    title: () => 'Com’è?', text: () => 'Assaggia tiepido: si sente meglio.',
    effect: same,
  },
];

export const stepIndex = (id: StepId) => STEPS.findIndex((s) => s.id === id);
export const step = (id: StepId) => STEPS[stepIndex(id)];
export const nextStep = (id: StepId): StepDef | undefined => STEPS[stepIndex(id) + 1];

/** passi della preparazione numerati ("2 di 4") */
export const PREP_STEPS = STEPS.filter((s) => s.screen === 'prep' && s.skippable);

/** stato dell'attrezzatura entrando nel passo `id` */
export function setStateBefore(id: StepId): SetState {
  let s = EMPTY_SET;
  for (const d of STEPS) {
    if (d.id === id) return s;
    s = d.effect(s);
  }
  return s;
}
/** stato dell'attrezzatura dopo aver compiuto il passo `id` */
export const setStateAfter = (id: StepId): SetState => step(id).effect(setStateBefore(id));

export function phaseIndex(id: StepId): number {
  return (PHASES as readonly string[]).indexOf(step(id).screen);
}
