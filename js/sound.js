/* Sound effects made in the browser, so there are no audio files to load.
   Browsers only allow sound after the first tap, so the audio engine starts then. */
(function () {
  let ctx = null;
  let noise = null;
  let muted = false;
  try { muted = localStorage.getItem('fb.muted') === '1'; } catch (e) {}

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      // One second of soft noise, reused for every paper sound.
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.12 * white) / 1.12;   // gentle low-pass: papery, not hissy
        d[i] = last * 3.2;
      }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function env(gain, t, attack, peak, release) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
  }

  function paper(duration, fromHz, toHz, peak) {
    const c = ensure(); if (!c || muted) return;
    const t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = noise; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(fromHz, t);
    bp.frequency.exponentialRampToValueAtTime(toHz, t + duration);
    const g = c.createGain(); env(g, t, duration * 0.35, peak, duration * 0.65);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t, Math.random() * 0.5); src.stop(t + duration + 0.05);
  }

  function tone(type, fromHz, toHz, duration, peak, delay) {
    const c = ensure(); if (!c || muted) return;
    const t = c.currentTime + (delay || 0);
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(fromHz, t);
    o.frequency.exponentialRampToValueAtTime(toHz, t + duration);
    const g = c.createGain(); env(g, t, 0.008, peak, duration);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + duration + 0.05);
  }

  window.Sound = {
    unlock: ensure,
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem('fb.muted', muted ? '1' : '0'); } catch (e) {}
      if (!muted) this.tap();
    },
    /* a soft wooden "pop" for buttons */
    tap: function () { tone('sine', 620, 300, 0.09, 0.22); },
    /* a springy hop for the animals */
    boing: function () { tone('sine', 260, 620, 0.16, 0.2); tone('sine', 620, 420, 0.12, 0.12, 0.15); },
    /* page turn: a quick swish of paper, then it settles */
    pageTurn: function () {
      paper(0.34, 900, 3200, 0.5);
      tone('triangle', 150, 90, 0.07, 0.12, 0.27);
    },
    /* pulling a book off the shelf and opening it */
    openBook: function () {
      tone('sine', 190, 110, 0.16, 0.3);
      paper(0.45, 500, 2400, 0.35);
      tone('sine', 660, 990, 0.18, 0.1, 0.18);
    },
    /* closing the book */
    closeBook: function () {
      paper(0.22, 2200, 600, 0.35);
      tone('sine', 140, 70, 0.2, 0.4, 0.12);
    }
  };

  window.addEventListener('pointerdown', ensure, { once: true, passive: true });
  window.addEventListener('keydown', ensure, { once: true });
})();
