import { animate, createTimeline, stagger, splitText } from 'animejs';
import type { BrewScene } from './scene';
import { bedFractionFor, lazyScene } from './lazy-scene';
import {
  buildRecipe, currentPourIndex, diagnose, fmtTime, isPouring, METHODS, targetAt,
  type Recipe, type RecipeOptions, type Taste,
} from './recipes';
import { beep, speak, setSound, setVoice, soundOn, voiceOn } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll(s)] as T[];

type Screen = 'intro' | 'setup' | 'prep' | 'brew' | 'done';
type Task = 'heat' | 'grind' | 'rinse' | 'dose';
const FLOW: Screen[] = ['setup', 'prep', 'brew', 'done'];
const TASKS: Task[] = ['heat', 'grind', 'rinse', 'dose'];
const LABELS: Record<string, string> = { setup: 'Ricetta', prep: 'Prepara', brew: 'Versa', done: 'Assaggia' };

const STORE = 'fioritura:v1';
const defaults: RecipeOptions = { method: 'hoffmann', coffee: 15, roast: 'light', balance: 'balanced', strength: 'standard' };

let opts: RecipeOptions = { ...defaults, ...(JSON.parse(localStorage.getItem(STORE) || '{}') as Partial<RecipeOptions>) };
let recipe: Recipe = buildRecipe(opts);
let scene: BrewScene;
let current: Screen = 'intro';
const doneTasks = new Set<Task>();
let wakeLock: { release(): Promise<void> } | null = null;

export function initApp() {
  scene = lazyScene($<HTMLCanvasElement>('#scene'));
  buildStepsNav();
  bindSetup();
  bindNav();
  bindToggles();
  bindPrep();
  bindBrew();
  bindDone();
  refreshRecipe();
  go('intro', true);
  introAnimation();
  if (import.meta.env.DEV) devJump();
}

/** solo sviluppo: #go=brew&t=70 salta direttamente a una fase */
function devJump() {
  const q = new URLSearchParams(location.hash.slice(1));
  const stage = q.get('go') as Screen | null;
  if (!stage) return;
  go(stage);
  const t = Number(q.get('t'));
  if (stage === 'brew' && t) {
    setTimeout(() => {
      brew.started = brew.running = true;
      $('#b-start').textContent = 'Pausa';
      brew.t = t;
      brew.last = performance.now();
      loop();
    }, 1500);
  }
}

// ————————————————————— navigazione —————————————————————
function buildStepsNav() {
  const nav = $('#steps');
  nav.innerHTML = FLOW.map((s, i) => `<button data-go="${s}" data-step="${s}"><i>${i + 1}</i><span>${LABELS[s]}</span></button>`).join('');
}

function bindNav() {
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
    if (b) go(b.dataset.go as Screen);
  });
}

function go(stage: Screen, instant = false) {
  if (stage === current && !instant) return;
  if (current === 'brew' && stage !== 'brew') stopBrew(false);
  const prev = current;
  current = stage;
  document.body.dataset.stage = stage;
  scene.setStage(stage === 'prep' ? nextTask() ?? 'dose' : stage);

  const idx = FLOW.indexOf(stage);
  $$('#steps [data-step]').forEach((b, i) => {
    b.classList.toggle('active', i === idx);
    b.classList.toggle('done', idx > -1 && i < idx);
  });

  const hero = $('[data-screen="intro"]');
  const panel = $('#panel');
  if (stage === 'intro') {
    panel.classList.remove('open');
    scene.setPanelOpen(false);
    hero.hidden = false;
    if (!instant) introAnimation();
  } else {
    if (prev === 'intro') animate(hero, { opacity: [1, 0], translateY: [0, -20], duration: 500, ease: 'inQuad', onComplete: () => { hero.hidden = true; } });
    panel.classList.add('open');
    scene.setPanelOpen(true);
  }

  $$('#panel .screen').forEach((s) => {
    const on = s.dataset.screen === stage;
    if (on) {
      s.hidden = false;
      const dir = FLOW.indexOf(prev) > idx ? -1 : 1;
      animate(s, { opacity: [0, 1], translateX: [24 * dir, 0], duration: 600, ease: 'outExpo' });
    } else s.hidden = true;
  });
  panelScrollTop();

  if (stage === 'prep') { refreshTasks(); showTip(nextTask() ?? 'dose'); }
  if (stage === 'brew') resetBrew();
  if (stage === 'done') showDone();

  const hint = $('#hint3d');
  if (stage !== 'intro' && !hint.dataset.shown) {
    hint.dataset.shown = '1';
    animate(hint, { opacity: [0, 0.7, 0.7, 0], duration: 5000, ease: 'linear' });
  }
}

function panelScrollTop() {
  $('#panel').scrollTo({ top: 0, behavior: 'smooth' });
}

function splitReveal(el: HTMLElement) {
  if (!el.dataset.text) el.dataset.text = el.textContent || '';
  el.textContent = el.dataset.text;
  const { chars } = splitText(el, { chars: true });
  animate(chars, { opacity: [0, 1], translateY: ['0.6em', 0], delay: stagger(14), duration: 600, ease: 'outExpo' });
}

function introAnimation() {
  const hero = $('[data-screen="intro"]');
  hero.style.opacity = '1';
  hero.style.transform = '';
  const title = $('.hero-title', hero);
  if (!title.dataset.html) title.dataset.html = title.innerHTML;
  title.innerHTML = title.dataset.html;
  const { words } = splitText(title, { words: true });
  createTimeline()
    .add(words, { opacity: [0, 1], translateY: ['100%', 0], rotateX: [-60, 0], delay: stagger(60), duration: 1100, ease: 'outExpo' }, 300)
    .add(['.hero-sub', '.hero-cta'], { opacity: [0, 1], translateY: [20, 0], delay: stagger(120), duration: 900, ease: 'outExpo' }, 900);
}


// ————————————————————— setup —————————————————————
function bindSetup() {
  $$('#methods .method').forEach((b) => b.addEventListener('click', () => {
    const m = b.dataset.method as RecipeOptions['method'];
    if (m === opts.method) return;
    opts.method = m;
    opts.coffee = METHODS[m].defaultCoffee;
    refreshRecipe(true);
  }));
  $$('[data-dose]').forEach((b) => b.addEventListener('click', () => {
    opts.coffee = Math.max(10, Math.min(30, opts.coffee + Number(b.dataset.dose)));
    refreshRecipe(true);
    animate('#dose', { scale: [1.25, 1], duration: 500, ease: 'outElastic(1, .5)' });
  }));
  $$('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    (opts as unknown as Record<string, string>)[seg.dataset.opt!] = b.dataset.v!;
    refreshRecipe(true);
  }));
}

function refreshRecipe(anim = false) {
  recipe = buildRecipe(opts);
  localStorage.setItem(STORE, JSON.stringify(opts));
  $$('#methods .method').forEach((b) => b.classList.toggle('active', b.dataset.method === opts.method));
  $$('.seg').forEach((seg) => {
    const v = (opts as unknown as Record<string, string>)[seg.dataset.opt!];
    $$('button', seg).forEach((b) => b.classList.toggle('active', b.dataset.v === v));
  });
  $('#dose').textContent = String(opts.coffee);
  const kOnly = $('.kasuya-only');
  const showK = opts.method === 'kasuya';
  if (showK !== !kOnly.hidden) {
    kOnly.hidden = !showK;
    if (showK && anim) animate(kOnly, { opacity: [0, 1], translateY: [-10, 0], duration: 500, ease: 'outExpo' });
  }

  const ratioTxt = `1:${recipe.ratio.toFixed(recipe.ratio % 1 ? 1 : 0)}`;
  $('#summary').innerHTML = `
    <div><span>Acqua</span><b>${recipe.water} g</b></div>
    <div><span>Rapporto</span><b>${ratioTxt}</b></div>
    <div><span>Temp.</span><b>${recipe.tempC}°</b></div>`;
  if (anim) animate($$('#summary b'), { opacity: [0.2, 1], duration: 500, delay: stagger(30) });
  $('#tk-heat').textContent = `${recipe.water + 200} ml a ${recipe.tempC} °C`;
  $('#tk-grind').textContent = `${recipe.coffee} g · ${recipe.grind.toLowerCase()}`;
  $('#tk-dose').textContent = `${recipe.coffee} g nel filtro, poi tara`;
}

const TIPS: Record<Task, () => string> = {
  heat: () => `Acqua filtrata. 200 ml in più servono per sciacquare.`,
  grind: () => `${recipe.grindHint} Macina subito prima.`,
  rinse: () => 'Toglie il gusto di carta e scalda tutto.',
  dose: () => 'Livella e fai un buchino al centro. Poi tara a 0.',
};

function nextTask(): Task | undefined {
  return TASKS.find((t) => !doneTasks.has(t));
}

function refreshTasks() {
  $$('#tasks .task').forEach((b) => b.classList.toggle('done', doneTasks.has(b.dataset.task as Task)));
  const n = nextTask();
  $$('#tasks .task').forEach((b) => b.classList.toggle('next', b.dataset.task === n));
  $('[data-screen="prep"] .btn.primary').classList.toggle('ready', !n);
}

function showTip(t: Task) {
  const el = $('#task-tip');
  el.textContent = TIPS[t]();
  animate(el, { opacity: [0, 1], translateY: [6, 0], duration: 500, ease: 'outExpo' });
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

// ————————————————————— preparazione —————————————————————
let busy = false;
async function runTask(t: Task) {
  if (busy) return;
  busy = true;
  scene.setStage(t);
  showTip(t);
  $$('#tasks .task').forEach((b) => b.classList.toggle('active', b.dataset.task === t));
  if (t === 'heat') {
    scene.heatTo(recipe.tempC);
    await wait(2600);
  } else if (t === 'grind') {
    await wait(1800);
  } else if (t === 'rinse') {
    await scene.placeFilter();
    await scene.rinseFilter();
  } else {
    if (scene.state.filterIn < 1) { await scene.placeFilter(); scene.state.filterWet = 1; }
    const o = { g: 0 };
    animate(o, { g: recipe.coffee, duration: 3000, delay: 400, ease: 'outCubic', onUpdate: () => scene.setDisplay(o.g) });
    await scene.addGrounds(bedFractionFor(recipe.coffee));
    await wait(500);
    scene.setDisplay(0, 'TARE');
    scene.pulseScale();
    scene.pressScale('tare');
    beep(1200, 0.06);
  }
  doneTasks.add(t);
  beep(990, 0.05);
  busy = false;
  refreshTasks();
  const b = $(`#tasks [data-task="${t}"]`);
  animate($('.tick', b), { scale: [0.4, 1], duration: 600, ease: 'outBack' });
  const n = nextTask();
  if (n) { showTip(n); }
  else {
    $('#task-tip').textContent = 'Tutto pronto.';
    animate('[data-screen="prep"] .btn.primary', { scale: [1, 1.05, 1], duration: 700, ease: 'outElastic(1, .5)' });
  }
}

function bindPrep() {
  $('#tasks').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.task');
    if (b) void runTask(b.dataset.task as Task);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ————————————————————— estrazione —————————————————————
const brew = {
  running: false,
  started: false,
  t: 0,
  last: 0,
  raf: 0,
  lastIdx: -2,
  warned: -1,
  // simulazione visiva
  poured: 0,
  inCone: 0,
  absorbed: 0,
  server: 0,
  drawdown: 0,
  k: 0.04,
};

function bindBrew() {
  $('#b-start').addEventListener('click', () => {
    if (!brew.started) startBrew();
    else if (brew.running) pauseBrew();
    else resumeBrew();
  });
  $('#b-reset').addEventListener('click', () => { stopBrew(false); resetBrew(); });
  $('#b-finish').addEventListener('click', () => {
    brew.drawdown = brew.t;
    stopBrew(true);
    go('done');
  });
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
    el.title = `${fmtTime(p.start)} ${p.title}`;
    el.innerHTML = `<span>${isWater ? p.target : p.action === 'stir' ? '↻' : '∿'}</span>`;
    tl.appendChild(el);
    prev = p.target;
  });
  const fin = document.createElement('div');
  fin.className = 'seg-p finish';
  fin.style.left = `${(recipe.finishAt / total) * 100}%`;
  fin.innerHTML = '<span>☕</span>';
  tl.appendChild(fin);
  animate($$('.seg-p', tl), { scaleY: [0, 1], opacity: [0, 1], delay: stagger(60), duration: 600, ease: 'outBack' });
}

function resetBrew() {
  Object.assign(brew, { running: false, started: false, t: 0, lastIdx: -2, warned: -1, poured: 0, inCone: 0, absorbed: 0, server: 0, drawdown: 0 });
  const lastWater = [...recipe.pours].reverse().find((p, i, a) => p.target > (a[i + 1]?.target ?? 0));
  const lastEnd = lastWater?.end ?? 120;
  brew.k = Math.min(0.12, Math.max(0.03, Math.log(40) / Math.max(20, recipe.finishAt - lastEnd)));
  $('#b-start').textContent = 'Inizia';
  $('#b-finish').hidden = true;
  $('#b-total').textContent = `/ ${fmtTime(recipe.finishAt)}`;
  $('#b-time').textContent = '0:00';
  $('#b-target').textContent = '0';
  $('#b-step-k').textContent = '';
  document.body.classList.remove('pouring');
  $('#b-step').textContent = 'Pronto';
  $('#b-note').textContent = 'Bilancia a zero. Premi Inizia e versa al via.';
  $('#b-next').textContent = '';
  $<HTMLElement>('#b-bar').style.width = '0%';
  setRing(0);
  buildTimeline();
  $<HTMLElement>('#playhead').style.left = '0%';
  scene.setDisplay(0, '0:00');
  // assicura caffè e filtro in scena anche se l'utente ha saltato "Mostrami"
  if (scene.state.bed < 0.01) {
    void scene.placeFilter();
    scene.state.filterWet = 1;
    animate(scene.state, { bed: bedFractionFor(recipe.coffee), duration: 1200, ease: 'outCubic' });
  }
  animate(scene.state, { slurryMl: 0, serverMl: 0, duration: 600 });
}

async function startBrew() {
  brew.started = true;
  $('#b-start').textContent = '…';
  const cd = $('#countdown');
  cd.hidden = false;
  for (const n of ['3', '2', '1']) {
    cd.textContent = n;
    beep(660, 0.08);
    animate(cd, { scale: [1.8, 1], opacity: [0, 1, 0], duration: 900, ease: 'outExpo' });
    await wait(1000);
  }
  cd.hidden = true;
  if (!brew.started) return;
  beep(990, 0.18);
  scene.pressScale('timer');
  requestWakeLock();
  brew.running = true;
  brew.last = performance.now();
  $('#b-start').textContent = 'Pausa';
  loop();
}

function pauseBrew() {
  brew.running = false;
  cancelAnimationFrame(brew.raf);
  $('#b-start').textContent = 'Riprendi';
}
function resumeBrew() {
  brew.running = true;
  brew.last = performance.now();
  $('#b-start').textContent = 'Pausa';
  loop();
}
function stopBrew(keep: boolean) {
  brew.running = false;
  brew.started = keep && brew.started;
  cancelAnimationFrame(brew.raf);
  releaseWakeLock();
  speechSynthesis?.cancel();
}

function setRing(_k: number) { /* progresso mostrato dalla timeline */ }

function loop() {
  if (!brew.running) return;
  const now = performance.now();
  const dt = Math.min(0.1, (now - brew.last) / 1000);
  brew.last = now;
  brew.t += dt;
  const t = brew.t;

  // ——— simulazione (solo visiva) ———
  const target = targetAt(recipe, t);
  const added = Math.max(0, target - brew.poured);
  brew.poured = target;
  const absorbCap = recipe.coffee * 2;
  const toAbsorb = Math.min(added, Math.max(0, absorbCap - brew.absorbed));
  brew.absorbed += toAbsorb;
  brew.inCone += added - toAbsorb;
  const k = t < 40 ? brew.k * 0.25 : brew.k;
  const drained = brew.inCone * (1 - Math.exp(-k * dt));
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

  // ——— UI ———
  $('#b-time').textContent = fmtTime(t);
  $('#b-target').textContent = String(Math.round(target));
  setRing(t / recipe.finishAt);
  $<HTMLElement>('#playhead').style.left = `${Math.min(100, (t / (recipe.finishAt + 15)) * 100)}%`;
  if (p) {
    const k2 = Math.min(1, Math.max(0, (t - p.start) / (p.end - p.start)));
    $<HTMLElement>('#b-bar').style.width = `${k2 * 100}%`;
  }

  // cambio step
  if (idx !== brew.lastIdx) {
    brew.lastIdx = idx;
    if (p) onStep(p, idx);
  }
  // pre-avviso 5 s prima del prossimo versamento
  const next = recipe.pours[idx + 1];
  if (next) {
    const left = next.start - t;
    $('#b-next').textContent = `${next.title} tra ${Math.ceil(left)} s`;
    if (left <= 5 && brew.warned !== idx + 1) {
      brew.warned = idx + 1;
      beep(520, 0.06);
      speak(`Preparati: ${next.title}`);
      animate('#b-next', { opacity: [0.3, 1], duration: 600, ease: 'outExpo' });
    }
  } else if (t < recipe.finishAt) {
    $('#b-next').textContent = `Fine a ${fmtTime(recipe.finishAt)}`;
  }

  const lastPour = recipe.pours[recipe.pours.length - 1];
  if (t > lastPour.end && $('#b-finish').hidden) {
    $('#b-finish').hidden = false;
    $('#b-step-k').textContent = '';
    document.body.classList.remove('pouring');
    $('#b-step').textContent = 'Lascia scendere';
    $('#b-note').textContent = 'Quando il letto è asciutto, premi Finito.';
    animate('#now', { opacity: [0.4, 1], translateY: [8, 0], duration: 600, ease: 'outExpo' });
    animate('#b-finish', { scale: [0.6, 1], opacity: [0, 1], duration: 700, ease: 'outBack' });
    speak('Lascia scendere.');
  }
  if (t >= recipe.finishAt && brew.warned !== 999) {
    brew.warned = 999;
    beep(990, 0.2);
    setTimeout(() => beep(1320, 0.25), 220);
    speak('Tempo! Togli il dripper.');
  }
  if (t > recipe.finishAt + 90) {
    brew.drawdown = t;
    stopBrew(true);
    go('done');
    return;
  }
  brew.raf = requestAnimationFrame(loop);
}

function onStep(p: Recipe['pours'][number], idx: number) {
  $('#b-step-k').textContent = `${idx + 1} di ${recipe.pours.length}`;
  $('#b-step').textContent = p.title;
  $('#b-note').textContent = p.note;
  splitReveal($('#b-step'));
  animate('#b-note', { opacity: [0, 1], translateY: [8, 0], duration: 600, ease: 'outExpo' });
  animate('#b-target', { scale: [1.12, 1], duration: 700, ease: 'outElastic(1, .6)' });
  $$('#timeline .seg-p').forEach((s, i) => s.classList.toggle('current', i === idx));
  beep(880, 0.12);
  navigator.vibrate?.(120);
  speak(p.title);
  if (p.action === 'swirl') setTimeout(() => scene.swirl(), Math.max(0, (p.end - p.start) * 1000 - (p.bloom ? 0 : 1000)));
  if (p.action === 'stir') scene.stir();
}

// ————————————————————— fine —————————————————————
function showDone() {
  const dd = brew.drawdown;
  $('#done-lead').innerHTML = dd
    ? `Finito a <b>${fmtTime(dd)}</b> · ideale ${fmtTime(recipe.finishWindow[0])}–${fmtTime(recipe.finishWindow[1])}. Assaggia tiepido.`
    : 'Assaggia tiepido: si sente meglio.';
  $('#advice').innerHTML = '';
  $$('#tastes button').forEach((b) => b.classList.remove('active'));
  if (scene.state.serverMl < 50) animate(scene.state, { serverMl: recipe.water - recipe.coffee * 2, slurryMl: 0, duration: 1500 });
  scene.state.dripAmount = 0;
  scene.state.pourAmount = 0;
  scene.setDisplay(recipe.water, dd ? fmtTime(dd) : '');
}

function bindDone() {
  $('#tastes').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    $$('#tastes button').forEach((x) => x.classList.toggle('active', x === b));
    const tips = diagnose(b.dataset.taste as Taste, brew.drawdown, recipe);
    const ul = $('#advice');
    ul.innerHTML = tips.map((t) => `<li>${t}</li>`).join('');
    animate($$('li', ul), { opacity: [0, 1], translateX: [-14, 0], delay: stagger(90), duration: 600, ease: 'outExpo' });
    if (b.dataset.taste === 'perfect') confetti(b);
  });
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

// ————————————————————— wake lock —————————————————————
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
