/** Звуки синтезируются в WebAudio — без файлов. */
let ctx: AudioContext | null = null;
let noise: AudioBuffer;
export const sound = { muted: false };
const last: Record<string, number> = {};

export function unlockSound() {
  if (ctx) return void ctx.resume();
  ctx = new AudioContext();
  noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function burst(freq: number, dur: number, vol: number) {
  const src = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
  src.buffer = noise;
  f.type = 'lowpass';
  f.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx!.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx!.currentTime + dur);
  src.connect(f).connect(g).connect(ctx!.destination);
  src.start(0, Math.random() * 0.3, dur);
}

function beep(freq: number, at: number, dur: number, vol = 0.08) {
  const o = ctx!.createOscillator(), g = ctx!.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx!.currentTime + at);
  g.gain.exponentialRampToValueAtTime(0.001, ctx!.currentTime + at + dur);
  o.connect(g).connect(ctx!.destination);
  o.start(ctx!.currentTime + at);
  o.stop(ctx!.currentTime + at + dur);
}

export function play(name: 'shot' | 'flame' | 'boom' | 'check' | 'capture' | 'buy' | 'radio') {
  if (!ctx || sound.muted) return;
  const gap = { shot: 0.07, flame: 0.12, boom: 0.06, check: 0.6, capture: 0.08, buy: 0.1, radio: 0.3 }[name];
  if (ctx.currentTime - (last[name] ?? -1) < gap) return;
  last[name] = ctx.currentTime;
  if (name === 'shot') burst(2600, 0.07, 0.12);
  else if (name === 'flame') burst(700, 0.2, 0.14);
  else if (name === 'boom') burst(420, 0.9, 0.7);
  else if (name === 'radio') { burst(1800, 0.18, 0.12); beep(1200, 0.2, 0.07); beep(900, 0.3, 0.09); }
  else if (name === 'capture') beep(180, 0, 0.09);
  else if (name === 'buy') { beep(520, 0, 0.08); beep(780, 0.08, 0.1); }
  else { beep(660, 0, 0.14); beep(880, 0.16, 0.2); }
}
