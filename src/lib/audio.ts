let ctx: AudioContext | null = null;
let sound = localStorage.getItem('fioritura:sound') !== '0';
let voice = localStorage.getItem('fioritura:voice') === '1';

export const soundOn = () => sound;
export const voiceOn = () => voice;
export function setSound(v: boolean) { sound = v; localStorage.setItem('fioritura:sound', v ? '1' : '0'); }
export function setVoice(v: boolean) {
  voice = v;
  localStorage.setItem('fioritura:voice', v ? '1' : '0');
  if (!v) window.speechSynthesis?.cancel();
}

export function beep(freq = 880, dur = 0.1) {
  if (!sound) return;
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.2);
  } catch { /* audio non disponibile */ }
}

let itVoice: SpeechSynthesisVoice | undefined;
export function speak(text: string) {
  if (!voice || !('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  itVoice ??= synth.getVoices().find((v) => v.lang.startsWith('it'));
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'it-IT';
  if (itVoice) u.voice = itVoice;
  u.rate = 1.05;
  synth.speak(u);
}
