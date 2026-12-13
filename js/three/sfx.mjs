// Procedural combat audio. No asset files and no network: every sound is a short synth
// envelope, so the cannon gets a boom and the gun a reload click without adding megabytes to
// the bundle. The module is inert in Node (no AudioContext), which keeps combat.mjs testable.
//
// The browser only allows audio after a user gesture, so the game calls `unlock()` from the
// first pointerdown / keydown; every other call is safe to make before that (it no-ops).
export function createSfx({ contextFactory, muted = false } = {}) {
  let context = null;
  let master = null;
  let noiseBuffer = null;
  let engineNodes = null;
  let silenced = Boolean(muted);
  let broken = false;

  const factory = contextFactory || (() => {
    const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
    return AudioContext ? new AudioContext() : null;
  });

  function ensure() {
    if (broken || silenced) return null;
    if (context) {
      if (context.state === 'suspended') context.resume?.().catch?.(() => {});
      return context;
    }
    try {
      context = factory();
      if (!context) { broken = true; return null; }
      master = context.createGain();
      master.gain.value = .8;
      master.connect(context.destination);
      // One shared noise buffer: explosions, muzzle blasts and track clanks are all filtered
      // noise, so generating it once keeps every shot allocation-free.
      const length = Math.max(1, Math.floor(context.sampleRate * .6));
      noiseBuffer = context.createBuffer(1, length, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let index = 0; index < length; index++) data[index] = Math.random() * 2 - 1;
      return context;
    } catch {
      broken = true;
      return null;
    }
  }

  function noise(duration, gain, { type = 'lowpass', frequency = 900, q = .7, when = 0 } = {}) {
    const ctx = ensure();
    if (!ctx || !noiseBuffer) return;
    try {
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const amp = ctx.createGain();
      const start = ctx.currentTime + when;
      amp.gain.setValueAtTime(.0001, start);
      amp.gain.exponentialRampToValueAtTime(Math.max(gain, .0002), start + .012);
      amp.gain.exponentialRampToValueAtTime(.0001, start + duration);
      source.connect(filter).connect(amp).connect(master);
      source.start(start);
      source.stop(start + duration + .02);
    } catch { /* audio is optional */ }
  }

  function tone(from, to, duration, gain, { type = 'sine', when = 0 } = {}) {
    const ctx = ensure();
    if (!ctx) return;
    try {
      const oscillator = ctx.createOscillator();
      const amp = ctx.createGain();
      const start = ctx.currentTime + when;
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(Math.max(1, from), start);
      if (to !== from) oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + duration);
      amp.gain.setValueAtTime(.0001, start);
      amp.gain.exponentialRampToValueAtTime(Math.max(gain, .0002), start + .01);
      amp.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(amp).connect(master);
      oscillator.start(start);
      oscillator.stop(start + duration + .02);
    } catch { /* audio is optional */ }
  }

  function setMuted(value) {
    silenced = Boolean(value);
    if (master) master.gain.value = silenced ? 0 : .8;
    return silenced;
  }

  // Engine + tracks: one sawtooth rumble and one filtered noise loop, both started on the first
  // call after the audio context exists. Volume and pitch follow speed, so driving has a speed
  // read-out even when the camera is looking somewhere else.
  function ensureEngine() {
    const ctx = ensure();
    if (!ctx || !noiseBuffer) return null;
    if (engineNodes) return engineNodes;
    try {
      const rumble = ctx.createOscillator();
      rumble.type = 'sawtooth';
      rumble.frequency.value = 40;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 190;
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0;
      rumble.connect(lowpass).connect(rumbleGain).connect(master);
      rumble.start();
      const tracks = ctx.createBufferSource();
      tracks.buffer = noiseBuffer;
      tracks.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 900;
      band.Q.value = .7;
      const trackGain = ctx.createGain();
      trackGain.gain.value = 0;
      tracks.connect(band).connect(trackGain).connect(master);
      tracks.start();
      engineNodes = { rumble, rumbleGain, band, trackGain, tracks };
      return engineNodes;
    } catch {
      engineNodes = null;
      return null;
    }
  }

  return {
    unlock() { ensure(); },
    get muted() { return silenced; },
    setMuted,
    toggleMuted() { return setMuted(!silenced); },
    // Cannon: a low thump plus a filtered crack. Mortars get a deeper, slower boom.
    fire(kind = 'shell', gain = 1) {
      const heavy = kind === 'mortar' ? .78 : 1;
      const level = Math.min(1, Math.max(.05, gain));
      tone(120 * heavy, 42, .38, .2 * level);
      noise(.24, .17 * level, { frequency: 1500 });
      noise(.05, .07 * level, { type: 'highpass', frequency: 2600 });
    },
    // A round landing on the player is felt, not just heard; an enemy hit gets a metal ping.
    hit(onPlayer = false) {
      if (onPlayer) {
        tone(92, 55, .24, .2);
        noise(.2, .13, { frequency: 520 });
      } else {
        tone(1500, 900, .07, .045, { type: 'square' });
        noise(.06, .05, { type: 'highpass', frequency: 3000 });
      }
    },
    explode(distance = 0) {
      const gain = Math.min(1, Math.max(.08, 1 - Math.max(0, distance) / 140));
      noise(.5, .16 * gain, { frequency: 700 });
      tone(72, 40, .45, .15 * gain);
    },
    // Reload finished: two short clicks, easy to hear under the engine.
    ready() {
      tone(880, 880, .045, .03, { type: 'square' });
      tone(1320, 1320, .05, .028, { type: 'square', when: .07 });
    },
    click() { noise(.03, .035, { type: 'highpass', frequency: 1800 }); },
    // 0..1 speed ratio; `load` is 0..1 throttle. Safe to call every frame.
    engine(ratio = 0, load = 0) {
      const nodes = ensureEngine();
      if (!nodes) return;
      const speed = Math.min(1, Math.max(0, Number(ratio) || 0));
      const push = Math.min(1, Math.max(0, Number(load) || 0));
      try {
        nodes.rumble.frequency.value = 38 + speed * 32 + push * 4;
        nodes.rumbleGain.gain.value = .018 + speed * .03 + push * .012;
        nodes.trackGain.gain.value = .004 + speed * .016;
        nodes.band.frequency.value = 720 + speed * 520;
      } catch { /* optional */ }
    },
    stopEngine() {
      if (!engineNodes) return;
      try {
        engineNodes.rumbleGain.gain.value = 0;
        engineNodes.trackGain.gain.value = 0;
        engineNodes.rumble.stop();
        engineNodes.tracks.stop();
      } catch { /* optional */ }
      engineNodes = null;
    },
    dispose() {
      try {
        engineNodes?.rumble.stop?.();
        engineNodes?.tracks.stop?.();
      } catch { /* optional */ }
      engineNodes = null;
      try { context?.close?.(); } catch { /* optional */ }
      context = null;
      master = null;
      noiseBuffer = null;
    }
  };
}
