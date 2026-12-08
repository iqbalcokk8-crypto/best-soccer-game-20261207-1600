// Tiny WebAudio sound effects, synthesised at run time: no audio files, no
// network. Kick thump, pass tick, whistle, crowd roar on a goal. Mute with M.
export function createAudio() {
  let ctx = null;
  let muted = false;
  let crowdGain = null;

  function ensure() {
    if (ctx) return ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0.0;
      crowdGain.connect(ctx.destination);
    } catch { ctx = null; }
    return ctx;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g); g.connect(c.destination);
    o.start(); o.stop(c.currentTime + dur);
  }
  function noise(dur, vol, low) {
    if (muted) return;
    const c = ensure(); if (!c) return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = low || 900;
    const g = c.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(c.destination); src.start();
  }
  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    isMuted() { return muted; },
    kick(power) { tone(150 + power * 60, 0.09, 'sine', 0.35, 60); noise(0.06, 0.15, 600); },
    pass() { tone(520, 0.06, 'triangle', 0.16, 700); },
    bounce() { tone(220, 0.05, 'sine', 0.10, 140); },
    whistle(long) {
      tone(2350, long ? 0.5 : 0.16, 'square', 0.07);
      if (long) setTimeout(() => tone(2350, 0.5, 'square', 0.07), 550);
    },
    goal() {
      noise(1.6, 0.5, 1400);
      tone(392, 0.5, 'triangle', 0.18, 523); tone(523, 0.6, 'triangle', 0.15, 659);
    },
    crowd(excited) {
      if (muted) return;
      const c = ensure(); if (!c || !crowdGain) return;
      const now = c.currentTime;
      crowdGain.gain.cancelScheduledValues(now);
      crowdGain.gain.setValueAtTime(crowdGain.gain.value, now);
      crowdGain.gain.linearRampToValueAtTime(excited ? 0.16 : 0.05, now + 0.4);
      crowdGain.gain.linearRampToValueAtTime(0.02, now + (excited ? 2.4 : 1.0));
    },
  };
}
