import { describe, expect, it } from 'vitest';
import { nextStep, phaseIndex, PREP_STEPS, READY_SET, setStateAfter, setStateBefore, step, type StepId } from '../flow';

const ORDER: StepId[] = ['intro', 'setup', 'heat', 'rinse', 'dose', 'tare', 'ready', 'brew', 'done'];

describe('flow: unica fonte di verità', () => {
  it('i passi si susseguono nell\'ordine previsto', () => {
    const seen: StepId[] = ['intro'];
    let s = nextStep('intro');
    while (s) { seen.push(s.id); s = nextStep(s.id); }
    expect(seen).toEqual(ORDER);
  });

  it('lo stato dopo un passo è lo stato prima del successivo (fare o saltare è lo stesso)', () => {
    for (let i = 0; i < ORDER.length - 1; i++) expect(setStateAfter(ORDER[i])).toEqual(setStateBefore(ORDER[i + 1]));
  });

  it('effetti della preparazione', () => {
    expect(setStateBefore('heat')).toEqual({ heated: false, filter: 'none', coffee: false, tared: false });
    expect(setStateAfter('heat').heated).toBe(true);
    expect(setStateAfter('rinse').filter).toBe('wet');
    expect(setStateAfter('dose')).toMatchObject({ coffee: true, tared: false });
    expect(setStateAfter('tare').tared).toBe(true);
  });

  it('per versare l\'attrezzatura è sempre pronta', () => {
    expect(setStateBefore('brew')).toEqual(READY_SET);
  });

  it('i passi numerati della preparazione hanno un oggetto da toccare', () => {
    expect(PREP_STEPS.map((s) => s.id)).toEqual(['heat', 'rinse', 'dose', 'tare']);
    for (const s of PREP_STEPS) {
      expect(s.target).not.toBeNull();
      expect(s.hotspot.length).toBeGreaterThan(0);
    }
  });

  it('la barra di avanzamento non torna mai indietro', () => {
    let prev = -1;
    for (const id of ORDER.slice(1)) {
      expect(phaseIndex(id)).toBeGreaterThanOrEqual(prev);
      prev = phaseIndex(id);
    }
    expect(step('done').screen).toBe('done');
  });
});
