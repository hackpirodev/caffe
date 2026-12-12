import { describe, expect, it } from 'vitest';
import { buildRecipe, diagnose, fmtTime, isPouring, METHODS, targetAt, type RecipeOptions } from '../recipes';

const METHOD_IDS = ['hoffmann', 'kasuya'] as const;
const ROASTS = ['light', 'medium', 'dark'] as const;
const BALANCES = ['sweet', 'balanced', 'bright'] as const;
const STRENGTHS = ['light', 'standard', 'strong'] as const;

function* allOptions(): Generator<RecipeOptions> {
  for (const method of METHOD_IDS) for (const roast of ROASTS) for (const balance of BALANCES)
    for (const strength of STRENGTHS) for (const coffee of [10, 15, 20, 30])
      yield { method, roast, balance, strength, coffee };
}

describe('buildRecipe: invarianti per ogni combinazione', () => {
  for (const o of allOptions()) {
    it(`${o.method} ${o.roast} ${o.balance} ${o.strength} ${o.coffee}g`, () => {
      const r = buildRecipe(o);
      expect(r.water).toBe(Math.round(o.coffee * METHODS[o.method].ratio));
      expect(r.tempC).toBeGreaterThanOrEqual(80);
      expect(r.tempC).toBeLessThanOrEqual(100);
      // versamenti ordinati, con durata positiva e peso non decrescente
      for (let i = 0; i < r.pours.length; i++) {
        const p = r.pours[i];
        expect(p.end).toBeGreaterThan(p.start);
        if (i > 0) {
          expect(p.start).toBeGreaterThanOrEqual(r.pours[i - 1].end);
          expect(p.target).toBeGreaterThanOrEqual(r.pours[i - 1].target);
        }
      }
      // alla fine sulla bilancia c'è tutta l'acqua, e il peso non scende mai
      expect(targetAt(r, r.finishAt)).toBe(r.water);
      let prev = 0;
      for (let t = 0; t <= r.finishAt; t += 0.5) {
        const w = targetAt(r, t);
        expect(w).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = w;
      }
    });
  }
});

describe('Hoffmann', () => {
  const r = buildRecipe({ method: 'hoffmann', coffee: 15, roast: 'light', balance: 'balanced', strength: 'standard' });
  it('bloom = 2× il caffè, 60% entro 1:15, 250 g totali', () => {
    expect(r.pours[0].target).toBe(30);
    expect(targetAt(r, 75)).toBe(150);
    expect(r.water).toBe(250);
  });
  it('mescolata e swirl non sono versamenti', () => {
    const stir = r.pours.find((p) => p.action === 'stir')!;
    expect(isPouring(r, (stir.start + stir.end) / 2)).toBe(false);
    expect(isPouring(r, 60)).toBe(true);
  });
});

describe('Kasuya 4:6', () => {
  const base = { method: 'kasuya' as const, coffee: 20, roast: 'light' as const };
  it('il primo 40% decide il gusto', () => {
    const sweet = buildRecipe({ ...base, balance: 'sweet', strength: 'standard' });
    const bright = buildRecipe({ ...base, balance: 'bright', strength: 'standard' });
    for (const r of [sweet, bright]) expect(r.pours[1].target).toBe(Math.round(r.water * 0.4));
    expect(sweet.pours[0].target).toBeLessThan(sweet.pours[1].target - sweet.pours[0].target);
    expect(bright.pours[0].target).toBeGreaterThan(bright.pours[1].target - bright.pours[0].target);
  });
  it('il 60% finale ha più versamenti se il corpo è più pieno', () => {
    const n = (strength: 'light' | 'standard' | 'strong') => buildRecipe({ ...base, balance: 'balanced', strength }).pours.length - 2;
    expect([n('light'), n('standard'), n('strong')]).toEqual([2, 3, 4]);
  });
});

describe('utilità', () => {
  it('fmtTime', () => {
    expect(fmtTime(0)).toBe('0:00');
    expect(fmtTime(75)).toBe('1:15');
    expect(fmtTime(210)).toBe('3:30');
  });
  it('diagnose dà sempre un consiglio', () => {
    const r = buildRecipe({ method: 'hoffmann', coffee: 15, roast: 'light', balance: 'balanced', strength: 'standard' });
    for (const taste of ['sour', 'bitter', 'weak', 'strong', 'perfect'] as const) expect(diagnose(taste, 200, r).length).toBeGreaterThan(0);
    expect(diagnose('sour', 120, r).some((t) => t.includes('veloce'))).toBe(true);
  });
});
