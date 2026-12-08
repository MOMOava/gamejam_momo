// Audio for TURN.
//
// Three real MP3 assets (embedded as base64 data URIs by build_audio.mjs):
//   click.mp3 — every button-like action: rotate, hint, skip, move, UI
//   bgm.mp3   — looping background music, started on the first gesture
//   win.mp3   — level cleared
//
// The MP3s are decoded into AudioBuffers on the first user gesture. Until the
// decode lands — or if the environment has no usable AudioContext (tests,
// exotic browsers) — the original synthesised WebAudio sounds are the
// fallback, so there is never a silent press.

import { CLICK_SFX, BGM, WIN_SFX } from './audio_assets.mjs';

// Small dependency-free base64 decoder (no atob/fetch needed).
function b64ToBytes(uri) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lut = new Int16Array(256).fill(-1);
  for (let i = 0; i < chars.length; i++) lut[chars.charCodeAt(i)] = i;
  const b64 = uri.slice(uri.indexOf(',') + 1);
  const out = new Uint8Array(Math.ceil(b64.length * 3 / 4));
  let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < b64.length; i++) {
    const v = lut[b64.charCodeAt(i)];
    if (v < 0) continue;   // skip '=' padding / whitespace
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return out.slice(0, o);   // exact-length copy: decodeAudioData reads the whole ArrayBuffer
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let prepared = false;
  const buffers = { click: null, bgm: null, win: null };
  let bgmStarted = false;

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
    if (!c) return;
    if (c.state === 'suspended') c.resume();
    if (!prepared) {
      prepared = true;
      prepareAssets(c);
    }
  }

  function prepareAssets(c) {
    if (typeof c.decodeAudioData !== 'function') return;
    const decode = async (uri, key) => {
      try {
        buffers[key] = await c.decodeAudioData(b64ToBytes(uri).buffer);
        if (key === 'bgm') startBgm();
      } catch { buffers[key] = null; }   // fall back to synth
    };
    decode(CLICK_SFX, 'click');
    decode(WIN_SFX, 'win');
    decode(BGM, 'bgm');
  }

  function startBgm() {
    const c = ensure();
    if (!c || bgmStarted || !buffers.bgm) return;
    bgmStarted = true;
    const src = c.createBufferSource();
    src.buffer = buffers.bgm;
    src.loop = true;
    const g = c.createGain();
    g.gain.value = 0.35;
    src.connect(g);
    g.connect(master);
    src.start(0);
  }

  // One-shot playback of a decoded asset. Returns false when unavailable so
  // the caller can fall back to the synth sound.
  function playBuf(key, gain = 0.7) {
    const c = ensure();
    if (!c || muted || !buffers[key]) return false;
    const src = c.createBufferSource();
    src.buffer = buffers[key];
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(master);
    src.start(0);
    return true;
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

  // --- synth fallbacks (used only when the MP3 asset is not decoded yet) ----
  const synth = {
    step() { tone({ freq: 220, type: 'square', dur: 0.045, gain: 0.05, slideTo: 180 }); },
    turn() {
      noise({ dur: 0.09, gain: 0.10, filter: 1200 });
      tone({ freq: 300, type: 'triangle', dur: 0.10, gain: 0.10, slideTo: 420 });
      tone({ freq: 660, type: 'sine', dur: 0.16, gain: 0.07, delay: 0.04, slideTo: 880 });
    },
    win() {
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

  const sfx = {
    // move / menu navigation — the button click, quieter because it repeats fast
    step() { if (!playBuf('click', 0.4)) synth.step(); },
    // rotate buttons (Q / E) — same click asset, a touch louder
    turn() { if (!playBuf('click', 0.7)) synth.turn(); },
    turnRising() { if (!playBuf('click', 0.7)) synth.turn(); },
    turnFalling() { if (!playBuf('click', 0.7)) synth.turn(); },
    // wall would land on the player: refusal is a rejection, not a button — synth
    refuse() {
      noise({ dur: 0.14, gain: 0.16, filter: 400 });
      tone({ freq: 140, type: 'sine', dur: 0.16, gain: 0.12, slideTo: 90 });
    },
    win() { if (!playBuf('win', 0.8)) synth.win(); },
    allClear() { if (!playBuf('win', 0.8)) synth.allClear(); },
    ui() { if (!playBuf('click', 0.6)) synth.ui(); },
  };

  return {
    unlock,
    sfx,
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
  };
}
