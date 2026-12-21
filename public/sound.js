'use strict';

// Short sound effects made with the Web Audio API, so there are no audio files
// to ship or license. Used on the host screen only. The choice to mute is kept
// on this device.
(function () {
  const KEY = 'wavelength-muted';
  let ctx = null;
  let muted = localStorage.getItem(KEY) === '1';

  // Browsers only allow sound after a tap, so the context is made on the first pointer press.
  function audio() {
    if (!ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  document.addEventListener('pointerdown', () => audio(), { once: true });

  // One note: a short tone that fades in and out.
  function tone(freq, start, dur, type = 'sine', gain = 0.18) {
    const a = audio();
    if (!a || muted) return;
    const t0 = a.currentTime + start;
    const osc = a.createOscillator();
    const env = a.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env).connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  const EFFECTS = {
    bullseye: () => { tone(523, 0, 0.15); tone(659, 0.12, 0.15); tone(784, 0.24, 0.3); },
    near: () => { tone(440, 0, 0.15); tone(554, 0.12, 0.25); },
    outer: () => { tone(392, 0, 0.2); },
    miss: () => { tone(220, 0, 0.35, 'triangle'); },
    turn: () => { tone(880, 0, 0.12); },
    win: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.15, 0.25, 'square', 0.1)); },
  };

  function play(name) {
    if (EFFECTS[name]) EFFECTS[name]();
  }

  function isMuted() {
    return muted;
  }

  function setMuted(value) {
    muted = Boolean(value);
    localStorage.setItem(KEY, muted ? '1' : '0');
  }

  window.Sound = { play, isMuted, setMuted };
})();
