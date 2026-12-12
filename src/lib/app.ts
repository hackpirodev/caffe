import { animate, splitText, stagger } from 'animejs';
import type { Anchor, BrewScene, Pickable, Stage } from './scene';
import { bedFractionFor, lazyScene } from './lazy-scene';
import {
  buildRecipe, currentPourIndex, diagnose, fmtTime, isPouring, METHODS, targetAt,
  type Recipe, type RecipeOptions, type Taste,
} from './recipes';
import { beep, speak, setSound, setVoice, soundOn, voiceOn } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll(s)] as T[];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// L'interfaccia è la scena: si avanza toccando gli oggetti.
type Screen = 'intro' | 'setup' | 'prep' | 'brew' | 'done';
type Task = 'heat' | 'rinse' | 'dose' | 'tare';
const TASKS: { id: Task; on: Pickable; stage: Stage; label: string; title: string; text: () => string }[] = [
  { id: 'heat', on: 'kettle', stage: 'heat', label: 'Scalda', title: 'Scalda l’acqua', text: () => `${recipe.water + 200} ml a ${recipe.tempC} °C. Tocca il bollitore.` },
  { id: 'rinse', on: 'dripper', stage: 'rinse', label: 'Filtro', title: 'Sciacqua il filtro', text: () => 'Bagna la carta e butta l’acqua. Tocca il dripper.' },
  { id: 'dose', on: 'dripper', stage: 'dose', label: 'Caffè', title: `Macina e versa`, text: () => `${recipe.coffee} g, ${recipe.grind.toLowerCase()}. ${recipe.grindHint} Tocca il dripper.` },
  { id: 'tare', on: 'scale', stage: 'tare', label: 'Tara', title: 'Tara a zero', text: () => 'Tutto sulla bilancia. Tocca la bilancia.' },
];
const PROGRESS: Screen[] = ['setup', 'prep', 'brew', 'done'];

const STORE = 'fioritura:v1';
const defaults: RecipeOptions = { method: 'hoffmann', coffee: 15, roast: 'light', balance: 'balanced', strength: 'standard' };
let opts: RecipeOptions = { ...defaults, ...(JSON.parse(localStorage.getItem(STORE) || '{}') as Partial<RecipeOptions>) };
let recipe: Recipe = buildRecipe(opts);
let scene: BrewScene;
let screen: Screen = 'intro';
let taskIdx = 0;
let busy = false;
/** cambia ogni volta che si esce da Prepara: le animazioni vecchie non fanno più avanzare i passi */
let prepGen = 0;
let wakeLock: { release(): Promise<void> } | null = null;

export function initApp() {
  scene = lazyScene($<HTMLCanvasElement>('#scene'));
  $('#progress').innerHTML = PROGRESS.map((s) => `<li data-p="${s}"></li>`).join('');
  bindScenePointer();
  bindTags();
  bindDock();
  bindToggles();
  refreshRecipe();
  go('intro');
  requestAnimationFrame(placeTags);
  if (import.meta.env.DEV) devJump();
}

/** solo sviluppo: #go=brew&t=70 salta direttamente a una fase */
function devJump() {
  const q = new URLSearchParams(location.hash.slice(1));
  const s = q.get('go') as Screen | null;
  if (!s) return;
  go(s);
  const t = Number(q.get('t'));
  if (s === 'brew' && t) setTimeout(() => { brew.started = brew.running = true; brew.t = t; brew.last = performance.now(); loop(); }, 1500);
}

// ————————————————————— didascalia e hotspot —————————————————————
function caption(title: string, text = '', step = '', reveal = true) {
  const t = $('#cap-title');
  const changed = t.dataset.text !== title;
  t.dataset.text = title;
  t.textContent = title;
  $('#cap-text').textContent = text;
  $('#cap-step').textContent = step;
  if (reveal && changed) {
    const { chars } = splitText(t, { chars: true });
    animate(chars, { opacity: [0, 1], translateY: ['0.5em', 0], delay: stagger(12), duration: 550, ease: 'outExpo' });
    animate('#cap-text', { opacity: [0, 1], duration: 500, delay: 150 });
  }
}

let hotspotTarget: Pickable | null = null;
function hotspot(on: Pickable | null, label = '') {
  const hs = $('#hs');
  hotspotTarget = on;
  if (!on) { hs.hidden = true; return; }
  hs.dataset.anchor = on;
  $('#hs-label').textContent = label;
  if (hs.hidden) {
    hs.hidden = false;
    animate(hs, { scale: [0.4, 1], opacity: [0, 1], duration: 600, ease: 'outBack' });
  }
}

/** a ogni frame aggancia tag e hotspot alla proiezione degli oggetti */
function placeTags() {
  const app = $('#app');
  const W = app.clientWidth;
  const H = app.clientHeight;
  const top = app.getBoundingClientRect().top;
  // niente sovrapposizioni con la didascalia (in alto) e con i comandi (in basso)
  const minY = $('#caption').getBoundingClientRect().bottom - top + 12;
  const maxY = H - (screen === 'brew' ? 250 : 92);
  for (const el of $$('#tags > [data-anchor]')) {
    if (el.hidden) continue;
    const p = scene.toScreen(el.dataset.anchor as Anchor) as { x: number; y: number } | null;
    if (!p) { el.style.visibility = 'hidden'; continue; }
    el.style.visibility = 'visible';
    const w = el.offsetWidth, h = el.offsetHeight;
    const place = el.dataset.place ?? 'center';
    let x = p.x - w / 2;
    let y = place === 'above' ? p.y - h - 14 : place === 'below' ? p.y + 14 : p.y - h / 2;
    x = Math.max(10, Math.min(W - w - 10, x));
    y = Math.max(minY, Math.min(maxY - h, y));
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  }
  requestAnimationFrame(placeTags);
}

// ————————————————————— navigazione —————————————————————
function go(next: Screen) {
  if (screen === 'brew' && next !== 'brew') stopBrew(false);
  if (screen === 'prep' && next !== 'prep') {
    prepGen++;
    if (busy) { scene.settle({}); busy = false; }
  }
  const from = screen;
  screen = next;
  document.body.dataset.stage = next;
  const pi = PROGRESS.indexOf(next);
  $$('#progress li').forEach((li, i) => { li.classList.toggle('done', i < pi); li.classList.toggle('active', i === pi); });
  $$('#tags .tag').forEach((t) => { t.hidden = t.dataset.show !== next; });
  $('#brew-hud').hidden = next !== 'brew';
  $('#drag-hint').hidden = true;
  dock(null);

  if (next === 'intro') {
    scene.setStage('intro');
    caption('Il V60, fatto bene.', 'Tu versi, io ti dico quanto e quando. Ricette di Hoffmann e Kasuya.');
    hotspot('dripper', 'Tocca per iniziare');
    setTimeout(showDragHint, 2600);
  }
  if (next === 'setup') {
    if (from !== 'intro') taskIdx = 0;
    scene.setStage('setup');
    scene.setDisplay(opts.coffee, '', 'g');
    caption('La tua ricetta', 'Scegli il metodo. Trascina sulla bilancia per cambiare la dose.', '', true);
    hotspot(null);
    dock('Prepara', () => go('prep'));
    animate($$('#tags .tag:not([hidden])'), { opacity: [0, 1], scale: [0.9, 1], delay: stagger(90, { start: 500 }), duration: 600, ease: 'outBack' });
  }
  if (next === 'prep') { taskIdx = 0; showTask(); }
  if (next === 'brew') enterBrew();
  if (next === 'done') showDone();
}

function dock(label: string | null, action?: () => void, opt: { back?: boolean; reset?: boolean } = {}) {
  const main = $('#d-main');
  main.classList.remove('quiet');
  main.hidden = !label;
  if (label) main.textContent = label;
  mainAction = action ?? null;
  $('#d-back').hidden = !opt.back;
  $('#d-reset').hidden = !opt.reset;
}
let mainAction: (() => void) | null = null;

function bindDock() {
  $('#d-main').addEventListener('click', () => mainAction?.());
  $('#d-back').addEventListener('click', () => go('setup'));
  $('#d-reset').addEventListener('click', () => { stopBrew(false); enterBrew(); });
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
    if (b) go(b.dataset.go as Screen);
  });
  $('#hs').addEventListener('click', () => { if (hotspotTarget) onTap(hotspotTarget); });
}

// ————————————————————— tocchi sulla scena —————————————————————
function bindScenePointer() {
  const cv = $<HTMLCanvasElement>('#scene');
  let down: { x: number; y: number; t: number; dose?: number } | null = null;
  cv.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
    // in ricetta: trascinare sulla bilancia cambia la dose
    if (screen === 'setup' && scene.pick(e.clientX, e.clientY) === 'scale') {
      down.dose = opts.coffee;
      scene.setControlsEnabled(false);
      cv.setPointerCapture(e.pointerId);
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (down?.dose !== undefined) {
      const v = Math.max(10, Math.min(30, down.dose + Math.round((e.clientX - down.x) / 16)));
      if (v !== opts.coffee) { opts.coffee = v; refreshRecipe(); beep(1400, 0.02); }
    } else if (e.pointerType === 'mouse') hoverCursor(e);
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) hideDragHint();
  });
  cv.addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    scene.setControlsEnabled(true);
    if (!d || d.dose !== undefined) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8 && performance.now() - d.t < 500) {
      const hit = scene.pick(e.clientX, e.clientY) as Pickable | null;
      if (hit) onTap(hit);
    }
  });
}

let lastHover = 0;
function hoverCursor(e: PointerEvent) {
  const now = performance.now();
  if (now - lastHover < 80) return;
  lastHover = now;
  const hit = scene.pick(e.clientX, e.clientY);
  const active = (hit && hit === hotspotTarget) || (screen === 'setup' && hit === 'scale');
  $('#scene').style.cursor = active ? 'pointer' : 'grab';
}

function onTap(hit: Pickable) {
  if (busy) return;
  scene.poke(hit);
  if (screen === 'intro') { go('setup'); return; }
  if (screen === 'prep') {
    const task = TASKS[taskIdx];
    if (task && hit === task.on) void runTask(task.id);
    else if (!task && hit === 'kettle') go('brew');
    else nudgeHotspot();
    return;
  }
  if (screen === 'brew') {
    if (!brew.started && (hit === 'kettle' || hit === 'dripper')) void startBrew();
    else if (brew.finishable && hit === 'dripper') finishBrew();
    return;
  }
}

function nudgeHotspot() {
  animate('#hs', { scale: [1, 1.25, 1], duration: 600, ease: 'outElastic(1, .5)' });
}

let dragHintShown = false;
function showDragHint() {
  if (dragHintShown || screen !== 'intro') return;
  dragHintShown = true;
  const h = $('#drag-hint');
  h.hidden = false;
  animate(h, { opacity: [0, 1], duration: 400 });
  animate($('i', h), { translateX: [-40, 40, -40], duration: 2400, loop: 2, ease: 'inOutSine', onComplete: hideDragHint });
}
function hideDragHint() {
  const h = $('#drag-hint');
  if (h.hidden) return;
  animate(h, { opacity: 0, duration: 300, onComplete: () => { h.hidden = true; } });
}

// ————————————————————— ricetta —————————————————————
function bindTags() {
  $$('#tags .seg').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    const key = seg.dataset.opt!;
    if (key === 'method') {
      const m = b.dataset.v as RecipeOptions['method'];
      if (m !== opts.method) { opts.method = m; opts.coffee = METHODS[m].defaultCoffee; }
    } else (opts as unknown as Record<string, string>)[key] = b.dataset.v!;
    refreshRecipe(true);
  }));
  $$('[data-dose]').forEach((b) => b.addEventListener('click', () => {
    opts.coffee = Math.max(10, Math.min(30, opts.coffee + Number(b.dataset.dose)));
    refreshRecipe(true);
  }));
  $('#tastes').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    $$('#tastes button').forEach((x) => x.classList.toggle('active', x === b));
    const [head, ...rest] = diagnose(b.dataset.taste as Taste, brew.drawdown, recipe);
    caption(head, rest.join(' '), 'Com’è?');
    if (b.dataset.taste === 'perfect') confetti(b);
  });
}

function refreshRecipe(anim = false) {
  recipe = buildRecipe(opts);
  localStorage.setItem(STORE, JSON.stringify(opts));
  const val: Record<string, string> = { ...(opts as unknown as Record<string, string>) };
  $$('#tags .seg').forEach((seg) => $$('button', seg).forEach((b) => b.classList.toggle('active', b.dataset.v === val[seg.dataset.opt!])));
  $('.kasuya-only').hidden = opts.method !== 'kasuya';
  $('#dose').textContent = String(recipe.coffee);
  $('#dose-water').textContent = `${recipe.water} g acqua · ${recipe.grind.toLowerCase()}`;
  $('#temp').textContent = String(recipe.tempC);
  if (screen === 'setup') scene.setDisplay(recipe.coffee, '', 'g');
  if (anim) animate('#dose, #temp', { scale: [1.2, 1], duration: 450, ease: 'outElastic(1, .6)' });
}

function bindToggles() {
  const s = $('#t-sound'), v = $('#t-voice');
  const sync = () => {
    s.classList.toggle('on', soundOn()); s.setAttribute('aria-pressed', String(soundOn()));
    v.classList.toggle('on', voiceOn()); v.setAttribute('aria-pressed', String(voiceOn()));
  };
  s.addEventListener('click', () => { setSound(!soundOn()); sync(); if (soundOn()) beep(880, 0.08); });
  v.addEventListener('click', () => { setVoice(!voiceOn()); sync(); if (voiceOn()) speak('Guida vocale attiva'); });
  sync();
}

// ————————————————————— preparazione: tocca gli oggetti in ordine —————————————————————
function showTask() {
  const task = TASKS[taskIdx];
  if (!task) {
    scene.setStage('ready');
    caption('Tutto pronto', 'Tocca il bollitore quando sei pronto a versare.', '');
    hotspot('kettle', 'Versa');
    dock(null, undefined, { back: true });
    return;
  }
  scene.setStage(task.stage);
  caption(task.title, task.text(), `${taskIdx + 1} di ${TASKS.length}`);
  hotspot(task.on, task.label);
  dock('Già fatto', () => { skipTask(task.id); taskIdx++; showTask(); }, { back: true });
  $('#d-main').classList.add('quiet');
}

/** porta la scena (vera o in caricamento) allo stato finale, all'istante */
function settleScene(o: { filter?: boolean; wet?: number; bed?: number }) {
  scene.settle(o);
  if (o.filter) scene.state.filterIn = 1;
  if (o.wet !== undefined) scene.state.filterWet = o.wet;
  if (o.bed !== undefined) scene.state.bed = o.bed;
}

/** "Già fatto": il passo è stato fatto davvero, quindi la scena mostra il suo risultato */
function skipTask(t: Task) {
  if (t === 'heat') scene.heatTo(recipe.tempC);
  if (t === 'rinse') settleScene({ filter: true, wet: 1 });
  if (t === 'dose') settleScene({ filter: true, wet: 1, bed: bedFractionFor(recipe.coffee) });
  if (t === 'tare') { settleScene({}); scene.setDisplay(0, 'TARE'); }
}

async function runTask(t: Task) {
  const gen = prepGen;
  busy = true;
  hotspot(null);
  dock(null);
  if (t === 'heat') {
    scene.heatTo(recipe.tempC);
    await wait(3000);
  } else if (t === 'rinse') {
    await scene.placeFilter();
    await scene.rinseFilter();
  } else if (t === 'dose') {
    if (scene.state.filterIn < 1) { await scene.placeFilter(); scene.state.filterWet = 1; }
    const o = { g: 0 };
    animate(o, { g: recipe.coffee, duration: 3000, delay: 400, ease: 'outCubic', onUpdate: () => scene.setDisplay(o.g) });
    await scene.addGrounds(bedFractionFor(recipe.coffee));
  } else {
    scene.pressScale('tare');
    scene.pulseScale();
    scene.setDisplay(0, 'TARE');
    await wait(900);
  }
  // nel frattempo l'utente è uscito da Prepara: niente avanzamento fantasma
  if (gen !== prepGen || screen !== 'prep') return;
  beep(990, 0.06);
  busy = false;
  taskIdx++;
  showTask();
}

// ————————————————————— estrazione —————————————————————
const brew = {
  running: false, started: false, finishable: false,
  t: 0, last: 0, raf: 0, lastIdx: -2, warned: -1,
  poured: 0, inCone: 0, absorbed: 0, server: 0, drawdown: 0, k: 0.04,
};

function enterBrew() {
  Object.assign(brew, { running: false, started: false, finishable: false, t: 0, lastIdx: -2, warned: -1, poured: 0, inCone: 0, absorbed: 0, server: 0, drawdown: 0 });
  const lastWater = [...recipe.pours].reverse().find((p, i, a) => p.target > (a[i + 1]?.target ?? 0));
  brew.k = Math.min(0.12, Math.max(0.03, Math.log(40) / Math.max(20, recipe.finishAt - (lastWater?.end ?? 120))));
  scene.setStage('brew');
  // caffè e filtro presenti anche se la preparazione è stata saltata
  settleScene(scene.state.bed < 0.01 ? { filter: true, wet: 1, bed: bedFractionFor(recipe.coffee) } : { filter: true });
  animate(scene.state, { slurryMl: 0, serverMl: 0, duration: 600 });
  scene.setDisplay(0, '0:00');
  document.body.classList.remove('pouring');
  $('#b-total').textContent = `/ ${fmtTime(recipe.finishAt)}`;
  $('#b-time').textContent = '0:00';
  $('#b-target').textContent = '0';
  upNext(null);
  $<HTMLElement>('#b-bar').style.width = '0%';
  buildTimeline();
  caption('Pronto a versare', 'Tocca il bollitore: partono 3 secondi, poi versa.', '');
  hotspot('kettle', 'Via');
  dock(null, undefined, { back: true });
}

function buildTimeline() {
  const tl = $('#timeline');
  $$('.seg-p', tl).forEach((n) => n.remove());
  const total = recipe.finishAt + 15;
  let prev = 0;
  recipe.pours.forEach((p) => {
    const el = document.createElement('div');
    const isWater = p.target > prev;
    el.className = `seg-p ${isWater ? 'water' : 'action'}`;
    el.style.left = `${(p.start / total) * 100}%`;
    el.style.width = `${Math.max(1.6, ((p.end - p.start) / total) * 100)}%`;
    tl.appendChild(el);
    prev = p.target;
  });
  const fin = document.createElement('div');
  fin.className = 'seg-p finish';
  fin.style.left = `${(recipe.finishAt / total) * 100}%`;
  tl.appendChild(fin);
  $<HTMLElement>('#playhead').style.left = '0%';
}

async function startBrew() {
  brew.started = true;
  hotspot(null);
  const cd = $('#countdown');
  cd.hidden = false;
  for (const n of ['3', '2', '1']) {
    cd.textContent = n;
    beep(660, 0.08);
    animate(cd, { scale: [1.6, 1], opacity: [0, 1, 0], duration: 900, ease: 'outExpo' });
    await wait(1000);
  }
  cd.hidden = true;
  if (!brew.started || screen !== 'brew') return;
  beep(990, 0.18);
  scene.pressScale('timer');
  void requestWakeLock();
  brew.running = true;
  brew.last = performance.now();
  dock('Pausa', togglePause, { reset: true });
  loop();
}

function togglePause() {
  if (brew.running) {
    brew.running = false;
    cancelAnimationFrame(brew.raf);
    $('#d-main').textContent = 'Riprendi';
  } else {
    brew.running = true;
    brew.last = performance.now();
    $('#d-main').textContent = 'Pausa';
    loop();
  }
}

function stopBrew(keep: boolean) {
  upNext(null);
  brew.running = false;
  brew.started = keep && brew.started;
  cancelAnimationFrame(brew.raf);
  releaseWakeLock();
  window.speechSynthesis?.cancel();
}

function finishBrew() {
  brew.drawdown = brew.t;
  stopBrew(true);
  go('done');
}

function loop() {
  if (!brew.running) return;
  const now = performance.now();
  const dt = Math.min(0.1, (now - brew.last) / 1000);
  brew.last = now;
  brew.t += dt;
  const t = brew.t;

  // simulazione visiva di cono e caraffa
  const target = targetAt(recipe, t);
  const added = Math.max(0, target - brew.poured);
  brew.poured = target;
  const toAbsorb = Math.min(added, Math.max(0, recipe.coffee * 2 - brew.absorbed));
  brew.absorbed += toAbsorb;
  brew.inCone += added - toAbsorb;
  const drained = brew.inCone * (1 - Math.exp(-(t < 40 ? brew.k * 0.25 : brew.k) * dt));
  brew.inCone -= drained;
  brew.server += drained;
  const pouring = isPouring(recipe, t);
  document.body.classList.toggle('pouring', pouring);
  const idx = currentPourIndex(recipe, t);
  const p = recipe.pours[idx];
  scene.updateBrew({
    slurryMl: brew.inCone + (t > 2 ? brew.absorbed * 0.3 * Math.max(0, 1 - (t - recipe.finishAt) / 30) : 0),
    serverMl: brew.server,
    pouring,
    bloom: !!p?.bloom && t < 45,
    draining: drained / dt,
  });
  scene.setDisplay(target, fmtTime(t));

  $('#b-time').textContent = fmtTime(t);
  $('#b-target').textContent = String(Math.round(target));
  $<HTMLElement>('#playhead').style.left = `${Math.min(100, (t / (recipe.finishAt + 15)) * 100)}%`;
  if (p) $<HTMLElement>('#b-bar').style.width = `${Math.min(1, Math.max(0, (t - p.start) / (p.end - p.start))) * 100}%`;

  if (idx !== brew.lastIdx) {
    brew.lastIdx = idx;
    if (p) onStep(p, idx);
  }
  const next = recipe.pours[idx + 1];
  if (next) {
    const left = next.start - t;
    upNext('Prossimo', next.title, left);
    if (left <= 5 && brew.warned !== idx + 1) {
      brew.warned = idx + 1;
      beep(520, 0.06);
      speak(`Preparati: ${next.title}`);
    }
  } else if (t < recipe.finishAt) upNext('Alla fine', 'Togli il dripper', recipe.finishAt - t);
  else upNext(null);

  const lastPour = recipe.pours[recipe.pours.length - 1];
  if (t > lastPour.end && !brew.finishable) {
    brew.finishable = true;
    document.body.classList.remove('pouring');
    caption('Lascia scendere', 'Quando il letto è asciutto, tocca il dripper.', '');
    hotspot('dripper', 'Finito');
    speak('Lascia scendere.');
  }
  if (t >= recipe.finishAt && brew.warned !== 999) {
    brew.warned = 999;
    beep(990, 0.2);
    setTimeout(() => beep(1320, 0.25), 220);
    speak('Tempo! Togli il dripper.');
  }
  if (t > recipe.finishAt + 90) { finishBrew(); return; }
  brew.raf = requestAnimationFrame(loop);
}

/** badge "prossimo passaggio" in alto al centro; null lo nasconde */
let upNextSec = -1;
function upNext(label: string | null, title = '', left = 0) {
  const el = $('#up-next');
  if (!label) { el.hidden = true; upNextSec = -1; return; }
  if (el.hidden) {
    el.hidden = false;
    animate(el, { opacity: [0, 1], translateY: [-8, 0], duration: 500, ease: 'outExpo' });
  }
  const sec = Math.max(0, Math.ceil(left));
  $('#un-label').textContent = label;
  $('#un-title').textContent = title;
  el.classList.toggle('soon', sec <= 10);
  el.classList.toggle('now', sec <= 5);
  if (sec !== upNextSec) {
    upNextSec = sec;
    $('#un-sec').textContent = sec >= 60 ? fmtTime(sec) : `${sec}`;
    if (sec <= 5) animate('#un-sec', { scale: [1.25, 1], duration: 450, ease: 'outBack' });
  }
}

function onStep(p: Recipe['pours'][number], idx: number) {
  caption(p.title, p.note, `${idx + 1} di ${recipe.pours.length}`);
  animate('#b-target', { scale: [1.12, 1], duration: 700, ease: 'outElastic(1, .6)' });
  $$('#timeline .seg-p').forEach((s, i) => s.classList.toggle('current', i === idx));
  beep(880, 0.12);
  navigator.vibrate?.(120);
  speak(p.title);
  if (p.action === 'swirl') setTimeout(() => scene.swirl(), Math.max(0, (p.end - p.start) * 1000 - (p.bloom ? 0 : 1000)));
  if (p.action === 'stir') scene.stir();
}

// ————————————————————— assaggio —————————————————————
function showDone() {
  const dd = brew.drawdown;
  scene.setStage('done');
  hotspot(null);
  caption('Com’è?', dd ? `Finito a ${fmtTime(dd)}, ideale ${fmtTime(recipe.finishWindow[0])}–${fmtTime(recipe.finishWindow[1])}. Assaggia tiepido.` : 'Assaggia tiepido: si sente meglio.');
  $$('#tastes button').forEach((b) => b.classList.remove('active'));
  if (scene.state.serverMl < 50) animate(scene.state, { serverMl: recipe.water - recipe.coffee * 2, slurryMl: 0, duration: 1500 });
  scene.state.dripAmount = 0;
  scene.state.pourAmount = 0;
  scene.setDisplay(recipe.water, dd ? fmtTime(dd) : '');
  dock('Un’altra tazza', () => go('setup'));
  animate('#tag-taste button', { opacity: [0, 1], scale: [0.8, 1], delay: stagger(60, { start: 700 }), duration: 500, ease: 'outBack' });
}

function confetti(origin: HTMLElement) {
  const r = origin.getBoundingClientRect();
  const colors = ['#E0A43A', '#8FC3D9', '#F2EFEA', '#7A4A22'];
  const bits = Array.from({ length: 36 }, (_, i) => {
    const d = document.createElement('i');
    d.className = 'confetti';
    d.style.background = colors[i % colors.length];
    d.style.left = `${r.left + r.width / 2}px`;
    d.style.top = `${r.top + r.height / 2}px`;
    document.body.appendChild(d);
    return d;
  });
  animate(bits, {
    translateX: () => (Math.random() - 0.5) * 420,
    translateY: () => -Math.random() * 300 - 60,
    rotate: () => Math.random() * 720,
    opacity: [1, 0],
    duration: () => 1200 + Math.random() * 800,
    ease: 'outCubic',
    onComplete: () => bits.forEach((b) => b.remove()),
  });
}

async function requestWakeLock() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
  } catch { /* non supportato */ }
}
function releaseWakeLock() {
  void wakeLock?.release();
  wakeLock = null;
}
