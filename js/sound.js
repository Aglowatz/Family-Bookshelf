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

  /* ───────── Background music for the shelf: a soft music-box tune, made in the browser ─────────
     Eight bars that loop. Each bar is eight short notes (0 = rest); the bass plays on beats 1 and 3. */
  const TUNE = [
    [76, 79, 84, 79, 76, 79, 81, 79], [76, 81, 84, 81, 76, 81, 83, 81],
    [77, 81, 84, 81, 77, 81, 86, 84], [74, 79, 83, 79, 74, 79, 83, 86],
    [88, 0, 84, 0, 79, 0, 76, 0],     [81, 0, 84, 0, 88, 0, 84, 0],
    [77, 81, 84, 81, 79, 83, 86, 83], [84, 0, 79, 0, 76, 0, 72, 0]
  ];
  const BASS = [[48, 55], [45, 52], [53, 48], [43, 50], [48, 55], [45, 52], [53, 55], [48, 43]];
  const STEP = 60 / 96 / 2;                 // one short note, at 96 beats a minute
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  let musicOn = true;
  try { musicOn = localStorage.getItem('fb.music') !== '0'; } catch (e) {}
  let musicWanted = false;                  // the page says whether music fits right now (shelf: yes, reading: no)
  let musicGain = null, musicTimer = null, nextStep = 0, nextTime = 0, loops = 0;

  function chime(midi, t, loud) {           // music-box note: a pure tone with a little sparkle, fading quickly
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(loud, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
    g.connect(musicGain);
    [[1, 1], [2, 0.28], [4, 0.07]].forEach(([mult, amt]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(midi) * mult;
      const og = ctx.createGain(); og.gain.value = amt;
      o.connect(og).connect(g); o.start(t); o.stop(t + 1);
    });
  }
  function pluck(midi, t) {                 // soft bass
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(musicGain); o.start(t); o.stop(t + 0.55);
  }
  function schedule() {
    if (!ctx || !musicGain) return;
    while (nextTime < ctx.currentTime + 0.35) {
      const bar = Math.floor(nextStep / 8) % 8, i = nextStep % 8;
      const note = TUNE[bar][i];
      // every other time round, the busy bars thin out so the loop does not feel mechanical
      const thin = loops % 2 === 1 && bar < 4 && i % 2 === 1;
      if (note && !thin) chime(note, nextTime, i % 4 === 0 ? 0.5 : 0.34);
      if (i === 0) pluck(BASS[bar][0], nextTime);
      if (i === 4) pluck(BASS[bar][1], nextTime);
      nextStep++; nextTime += STEP;
      if (nextStep % 64 === 0) loops++;
    }
  }
  function syncMusic() {
    const play = musicOn && musicWanted && !!ctx && ctx.state === 'running' && !document.hidden;
    if (play && !musicTimer) {
      if (!musicGain) { musicGain = ctx.createGain(); musicGain.connect(ctx.destination); }
      musicGain.gain.cancelScheduledValues(ctx.currentTime);
      musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      musicGain.gain.exponentialRampToValueAtTime(0.085, ctx.currentTime + 1.2);      // fade in, and stay quiet
      nextTime = ctx.currentTime + 0.1;
      nextStep = Math.floor(nextStep / 8) * 8;                                        // resume at the start of a bar
      musicTimer = setInterval(schedule, 100); schedule();
    } else if (!play && musicTimer) {
      clearInterval(musicTimer); musicTimer = null;
      if (musicGain && ctx) {
        musicGain.gain.cancelScheduledValues(ctx.currentTime);
        musicGain.gain.setValueAtTime(Math.max(0.0001, musicGain.gain.value), ctx.currentTime);
        musicGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);   // fade out
      }
    }
  }
  window.Sound.music = {
    isOn: function () { return musicOn; },
    setOn: function (on) { musicOn = !!on; try { localStorage.setItem('fb.music', musicOn ? '1' : '0'); } catch (e) {} ensure(); syncMusic(); },
    want: function (yes) { musicWanted = !!yes; syncMusic(); },
    playing: function () { return !!musicTimer; }
  };
  document.addEventListener('visibilitychange', syncMusic);
  const firstTouch = () => { ensure(); setTimeout(syncMusic, 60); };
  window.addEventListener('pointerdown', firstTouch, { passive: true });
  window.addEventListener('keydown', firstTouch);

  window.addEventListener('pointerdown', ensure, { once: true, passive: true });
  window.addEventListener('keydown', ensure, { once: true });
})();
