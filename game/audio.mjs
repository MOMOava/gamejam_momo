// Procedural audio for TURN. Everything is synthesised with WebAudio — no
// asset files. Design: the room turning is a mechanical "clunk-chime"; walking
// is a dry tick; the refusal is a muted thud; clearing a level is a rising
// arpeggio that resolves, so a win feels like an answer.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    return ctx;
  }

  // Browsers require a gesture before audio starts.
  function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume();
  }

  function tone({ freq, type = 'sine', dur = 0.12, gain = 0.2, slideTo = null, delay = 0 }) {
    const c = ensure();
    if (!c || muted) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise({ dur = 0.08, gain = 0.12, filter = 1800, delay = 0 }) {
    const c = ensure();
    if (!c || muted) return;
    const t0 = c.currentTime + delay;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = filter;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t0);
  }

  const sfx = {
    step() { tone({ freq: 220, type: 'square', dur: 0.045, gain: 0.05, slideTo: 180 }); },
    turn() {
      // mechanical clunk + a bright chime that rises a whole tone each turn
      noise({ dur: 0.09, gain: 0.10, filter: 1200 });
      tone({ freq: 300, type: 'triangle', dur: 0.10, gain: 0.10, slideTo: 420 });
      tone({ freq: 660, type: 'sine', dur: 0.16, gain: 0.07, delay: 0.04, slideTo: 880 });
    },
    turnRising(level) {
      const base = 520 + Math.min(level, 8) * 45;
      noise({ dur: 0.09, gain: 0.10, filter: 1200 });
      tone({ freq: base, type: 'triangle', dur: 0.12, gain: 0.10, slideTo: base * 1.4 });
      tone({ freq: base * 2, type: 'sine', dur: 0.18, gain: 0.06, delay: 0.05, slideTo: base * 2.6 });
    },
    refuse() {
      noise({ dur: 0.14, gain: 0.16, filter: 400 });
      tone({ freq: 140, type: 'sine', dur: 0.16, gain: 0.12, slideTo: 90 });
    },
    win() {
      // rising arpeggio that resolves upward
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.24, gain: 0.10, delay: i * 0.08 }));
      tone({ freq: 1567.98, type: 'sine', dur: 0.5, gain: 0.05, delay: 0.34 });
    },
    allClear() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.3, gain: 0.10, delay: i * 0.1 }));
      tone({ freq: 2093, type: 'sine', dur: 1.0, gain: 0.05, delay: 0.55 });
    },
    ui() { tone({ freq: 660, type: 'sine', dur: 0.05, gain: 0.06 }); },
  };

  return {
    unlock,
    sfx,
    get muted() { return muted; },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; return muted; },
  };
}
