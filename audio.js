/* ══════════════════════════════════════════════════════════════
   ABYSSAL AUDIO — procedural horror soundscape (Web Audio, no assets)
   Layers: drone · rumble · wind · core hum · whispers.
   Ritual SFX + awakening score. Silent until explicitly enabled.
   Mute is immediate; nothing audible without a user gesture. Ever.
   ══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var STORE_KEY = "abyssal-sound-v1";
  var state = {
    enabled: false,
    armed: false,
    volume: 0.7,
    zone: "cathedral",
    coreOpen: 0,
    hoard: 0,
    lastWhisper: 0,
    lastSigil: 0,
    lastHorizon: 0
  };

  var ctx = null;
  var N = {}; // nodes
  var timers = [];
  var noiseBuf = null;

  /* ── persistence: volume always restored; sound never starts audible ── */
  function loadPref() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(STORE_KEY) : null;
      var p = raw ? JSON.parse(raw) : null;
      if (p && typeof p.volume === "number") {
        state.volume = Math.min(1, Math.max(0, p.volume));
      }
      if (p && p.enabled === true) state.armed = true;
    } catch (e) { /* private mode: defaults stand */ }
  }
  function savePref() {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(STORE_KEY, JSON.stringify({ enabled: state.enabled, volume: state.volume }));
      }
    } catch (e) { /* private mode: preference lasts the visit */ }
  }

  function later(fn, ms) {
    var id = setTimeout(fn, ms);
    timers.push(id);
    return id;
  }
  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  /* ── graph: built once, on first explicit enable ── */
  function buildGraph() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    var now = ctx.currentTime;

    N.master = ctx.createGain();
    N.master.gain.value = 0;
    N.comp = ctx.createDynamicsCompressor();
    N.comp.threshold.value = -20;
    N.comp.knee.value = 20;
    N.comp.ratio.value = 8;
    N.comp.attack.value = 0.003;
    N.comp.release.value = 0.3;
    N.master.connect(N.comp);
    N.comp.connect(ctx.destination);

    // shared echo + generated cathedral reverb
    N.delay = ctx.createDelay(1);
    N.delay.delayTime.value = 0.34;
    var fb = ctx.createGain();
    fb.gain.value = 0.32;
    N.delay.connect(fb);
    fb.connect(N.delay);
    var delayWet = ctx.createGain();
    delayWet.gain.value = 0.15;
    N.delay.connect(delayWet);
    delayWet.connect(N.master);
    N.convolver = ctx.createConvolver();
    N.convolver.buffer = makeImpulse(2.8, 2.5);
    N.wet = ctx.createGain();
    N.wet.gain.value = 0.35;
    N.convolver.connect(N.wet);
    N.wet.connect(N.master);

    noiseBuf = makeNoise(2);

    // drone: detuned sub pair + high fifth, slow and dark
    N.droneGain = ctx.createGain();
    N.droneGain.gain.value = 0;
    var droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 200;
    [[41, "sine"], [41.6, "sine"], [82.4, "triangle"]].forEach(function ([freq, type]) {
      var o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.connect(droneFilter);
      o.start(now);
    });
    droneFilter.connect(N.droneGain);
    N.droneGain.connect(N.master);
    N.droneGain.connect(N.convolver);

    // rumble: looped noise through a near-sub lowpass, wanders slowly
    N.rumbleGain = ctx.createGain();
    N.rumbleGain.gain.value = 0;
    var rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 85;
    loopNoise().connect(rumbleFilter);
    rumbleFilter.connect(N.rumbleGain);
    N.rumbleGain.connect(N.master);

    // wind: bandpassed noise drifting across the stereo field
    N.windGain = ctx.createGain();
    N.windGain.gain.value = 0;
    var windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.4;
    var windPan = makePanner();
    loopNoise().connect(windFilter);
    windFilter.connect(N.windGain);
    N.windGain.connect(windPan.in);
    windPan.out.connect(N.master);
    windPan.out.connect(N.convolver);
    N.windPan = windPan;

    // core hum: fifth that deepens as the core opens
    N.humGain = ctx.createGain();
    N.humGain.gain.value = 0;
    [55, 110.5].forEach(function (freq) {
      var o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq;
      o.connect(N.humGain);
      o.start(now);
    });
    N.humGain.connect(N.master);
    return true;
  }

  function makeNoise(seconds) {
    var len = Math.floor(ctx.sampleRate * seconds);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  function loopNoise() {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.start();
    return src;
  }
  function makeImpulse(seconds, decay) {
    var rate = ctx.sampleRate;
    var len = Math.floor(rate * seconds);
    var buf = ctx.createBuffer(2, len, rate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }
  function makePanner() {
    if (ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      return { in: p, out: p, pan: p.pan, stereo: true };
    }
    var g = ctx.createGain();
    return { in: g, out: g, pan: null, stereo: false };
  }

  function ready() {
    return state.enabled && ctx && ctx.state === "running" && !document.hidden;
  }
  function masterTarget() {
    return state.enabled ? Math.pow(state.volume, 1.6) * 0.9 : 0;
  }
  function rampMaster() {
    if (!ctx) return;
    N.master.gain.setTargetAtTime(masterTarget(), ctx.currentTime, 0.06);
  }

  /* ── ambient zones: slow crossfades, never abrupt ── */
  var ZONES = {
    cathedral: { drone: 0.16, rumble: 0.07, wind: 0.06, hum: 0.02 },
    oath: { drone: 0.14, rumble: 0.06, wind: 0.05, hum: 0.02 },
    archives: { drone: 0.13, rumble: 0.08, wind: 0.04, hum: 0.03 },
    order: { drone: 0.14, rumble: 0.07, wind: 0.05, hum: 0.04 },
    void: { drone: 0.17, rumble: 0.10, wind: 0.04, hum: 0.10 },
    exit: { drone: 0.12, rumble: 0.05, wind: 0.05, hum: 0.02 }
  };
  function applyZone() {
    if (!ctx) return;
    var z = ZONES[state.zone] || ZONES.cathedral;
    var t = ctx.currentTime;
    N.droneGain.gain.setTargetAtTime(z.drone, t, 2.0);
    N.rumbleGain.gain.setTargetAtTime(z.rumble, t, 2.0);
    N.windGain.gain.setTargetAtTime(z.wind, t, 2.0);
    N.humGain.gain.setTargetAtTime(z.hum + state.coreOpen * 0.1, t, 2.0);
  }

  /* ── slow wander: rumble breathes, wind crosses the room ── */
  function wander() {
    if (!ready()) return;
    var t = ctx.currentTime;
    N.rumbleGain.gain.setTargetAtTime(0.05 + Math.random() * 0.07, t, 3.0);
    if (N.windPan.stereo) {
      N.windPan.pan.setTargetAtTime(Math.random() * 1.4 - 0.7, t, 4.0);
    }
    later(wander, 6000 + Math.random() * 4000);
  }
  function whisper() {
    if (ready() && ctx.currentTime - state.lastWhisper > 15) {
      breath();
      if (Math.random() < 0.25) later(breath, 700);
    }
    later(whisper, 18000 + Math.random() * 27000);
  }
  function breath() {
    if (!ready()) return;
    var t = ctx.currentTime;
    state.lastWhisper = t;
    var dur = 1.6 + Math.random() * 1.4;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 0.5 + Math.random() * 0.3;
    var bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 2;
    var f0 = 450 + Math.random() * 450;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.linearRampToValueAtTime(f0 + 300, t + dur * 0.4);
    bp.frequency.linearRampToValueAtTime(f0 - 150, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.04, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0, t + dur);
    var pan = makePanner();
    var fromLeft = Math.random() < 0.5;
    src.connect(bp);
    bp.connect(g);
    g.connect(pan.in);
    pan.out.connect(N.master);
    pan.out.connect(N.convolver);
    if (pan.stereo) {
      pan.pan.setValueAtTime(fromLeft ? -0.8 : 0.8, t);
      pan.pan.linearRampToValueAtTime(fromLeft ? 0.6 : -0.6, t + dur);
    }
    src.start(t);
    src.stop(t + dur + 0.1);
    src.onended = function () { src.disconnect(); bp.disconnect(); g.disconnect(); };
  }

  /* ── one-shot helpers ── */
  function tone(freq, type, peak, attack, decay, dest, slideTo) {
    var t = ctx.currentTime;
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + attack + decay);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g);
    g.connect(dest || N.master);
    if (dest !== N.convolver) {
      var send = ctx.createGain();
      send.gain.value = 0.4;
      g.connect(send);
      send.connect(N.convolver);
    }
    o.start(t);
    o.stop(t + attack + decay + 0.1);
    o.onended = function () { o.disconnect(); g.disconnect(); };
    return g;
  }
  function noiseHit(dur, filterType, freq, peak, slideTo) {
    var t = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, t);
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(N.master);
    src.start(t);
    src.stop(t + dur + 0.1);
    src.onended = function () { src.disconnect(); f.disconnect(); g.disconnect(); };
  }

  /* ── ritual identities: restrained, distinct, quiet ── */
  var SFX = {
    rune: function () {
      tone(233, "square", 0.10, 0.005, 0.5, N.delay);
      tone(247, "square", 0.08, 0.005, 0.5, N.delay);
      tone(1240, "sine", 0.025, 0.005, 0.3);
    },
    runeError: function () {
      tone(130, "sine", 0.28, 0.01, 0.45, null, 58);
      noiseHit(0.2, "lowpass", 200, 0.10);
    },
    riteComplete: function () {
      var t = ctx.currentTime;
      [110, 164.8].forEach(function (freq) {
        var o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = freq;
        var f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.setValueAtTime(300, t);
        f.frequency.linearRampToValueAtTime(1200, t + 1.2);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.11, t + 1.2);
        g.gain.linearRampToValueAtTime(0, t + 1.9);
        o.connect(f); f.connect(g); g.connect(N.master);
        var send = ctx.createGain(); send.gain.value = 0.5;
        g.connect(send); send.connect(N.convolver);
        o.start(t); o.stop(t + 2);
        o.onended = function () { o.disconnect(); f.disconnect(); g.disconnect(); };
      });
      tone(1318, "sine", 0.04, 0.05, 2.2);
      tone(1975, "sine", 0.022, 0.08, 2.4);
    },
    fragment: function () {
      tone(987, "sine", 0.06, 0.02, 1.6);
      later(function () { if (ready()) tone(1480, "sine", 0.04, 0.02, 1.2); }, 120);
    },
    seal: function () {
      tone(72, "sine", 0.28, 0.005, 0.35);
      noiseHit(0.08, "lowpass", 400, 0.08);
    },
    tick: function () {
      tone(1200, "square", 0.016, 0.004, 0.03);
    },
    sigilHover: function () {
      tone(440, "sine", 0.04, 0.1, 0.5);
      tone(445, "sine", 0.035, 0.1, 0.5);
    },
    fracture: function () {
      noiseHit(0.5, "bandpass", 3000, 0.22, 200);
      tone(46, "sine", 0.5, 0.01, 1.8);
      tone(1750, "square", 0.03, 0.005, 0.3, null, 880);
    },
    horizonEnter: function () {
      var t = ctx.currentTime;
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(150, t);
      f.frequency.linearRampToValueAtTime(600, t + 1.2);
      f.frequency.linearRampToValueAtTime(120, t + 2.5);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.10, t + 1.2);
      g.gain.linearRampToValueAtTime(0, t + 2.6);
      src.connect(f); f.connect(g); g.connect(N.master);
      src.start(t); src.stop(t + 2.7);
      src.onended = function () { src.disconnect(); f.disconnect(); g.disconnect(); };
    },
    watcherBreath: function () {
      var t = ctx.currentTime;
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 300;
      f.Q.value = 1;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.06, t + 2);
      g.gain.linearRampToValueAtTime(0, t + 4.5);
      var pan = makePanner();
      src.connect(f); f.connect(g); g.connect(pan.in);
      pan.out.connect(N.master);
      if (pan.stereo) {
        pan.pan.setValueAtTime(0.3, t);
        pan.pan.linearRampToValueAtTime(-0.5, t + 4.5);
      }
      src.start(t); src.stop(t + 4.6);
      src.onended = function () { src.disconnect(); f.disconnect(); g.disconnect(); };
    },
    awakeningStart: function () {
      var t = ctx.currentTime;
      if (N.droneGain) N.droneGain.gain.setTargetAtTime(0.26, t, 1.2);
      tone(36, "sine", 0.35, 2.2, 1.2);
    },
    awakeningImpact: function () {
      tone(48, "sine", 0.5, 0.01, 2.2);
      noiseHit(0.6, "lowpass", 240, 0.35);
    },
    awakeningResolve: function () {
      tone(220, "sine", 0.075, 1.2, 3.5);
      tone(277.2, "sine", 0.06, 1.4, 3.5);
    },
    awakeningEnd: function () {
      applyZone();
    }
  };

  function sfx(name) {
    if (!ready()) return;
    if (SFX[name]) {
      try { SFX[name](); } catch (e) { /* a failed effect must never break the site */ }
    }
  }

  /* ── power ── */
  function enable(fromGesture) {
    if (state.enabled) return true;
    if (!fromGesture) return false;
    if (!ctx && !buildGraph()) return false;
    state.enabled = true;
    state.armed = false;
    savePref();
    paintUI();
    ctx.resume();
    rampMaster();
    applyZone();
    clearTimers();
    later(wander, 2500);
    later(whisper, 9000 + Math.random() * 9000);
    return true;
  }
  function disable() {
    state.enabled = false;
    state.armed = false;
    savePref();
    paintUI();
    clearTimers();
    if (ctx) {
      N.master.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      ctx.suspend();
    }
  }

  /* ── UI: toggle + slider, keyboard-native, screen-reader labeled ── */
  var toggleBtn;
  var stateLabel;
  var slider;
  function paintUI() {
    if (!toggleBtn) return;
    toggleBtn.setAttribute("aria-pressed", String(state.enabled));
    if (stateLabel) stateLabel.textContent = state.enabled ? "ON" : "OFF";
    toggleBtn.classList.toggle("is-live", state.enabled);
  }
  function initUI() {
    toggleBtn = document.getElementById("sound-toggle");
    stateLabel = document.getElementById("sound-state");
    slider = document.getElementById("sound-volume");
    if (!toggleBtn) return;
    if (slider) {
      slider.value = String(Math.round(state.volume * 100));
      slider.addEventListener("input", function () {
        state.volume = Math.min(1, Math.max(0, Number(slider.value) / 100));
        rampMaster();
        savePref();
      });
    }
    toggleBtn.addEventListener("click", function () {
      if (state.enabled) disable();
      else enable(true);
    });
    // armed preference: resume on the next explicit gesture, never before
    if (state.armed) {
      var arm = function () {
        window.removeEventListener("pointerdown", arm);
        window.removeEventListener("keydown", arm);
        if (state.armed) enable(true);
      };
      window.addEventListener("pointerdown", arm);
      window.addEventListener("keydown", arm);
    }
    paintUI();
  }

  /* ── self-wiring: scenes, ritual, relics — no app.js edits required ── */
  function initWiring() {
    window.addEventListener("abyss:zone", function (e) {
      var z = e.detail && e.detail.zone;
      if (typeof z !== "string") return;
      var enteredVoid = z === "void" && state.zone !== "void";
      state.zone = z;
      applyZone();
      if (enteredVoid && ready() && ctx.currentTime - state.lastHorizon > 25) {
        state.lastHorizon = ctx.currentTime;
        sfx("horizonEnter");
      }
    });
    window.addEventListener("abyss:rite", function (e) {
      if (e.detail && e.detail.done) sfx("riteComplete");
    });
    window.addEventListener("abyss:rune", function (e) {
      sfx(e.detail && e.detail.ok ? "rune" : "runeError");
    });
    var lastHoard = -1;
    window.addEventListener("abyss:hoard", function (e) {
      var n = e.detail && typeof e.detail.found === "number" ? e.detail.found : 0;
      if (lastHoard >= 0 && n > lastHoard) {
        sfx("fragment");
        if (n === 4) sfx("watcherBreath");
      }
      lastHoard = n;
      state.hoard = n;
    });
    window.addEventListener("abyss:core", function () {
      state.coreOpen = 1;
      applyZone();
    });
    var seal = document.querySelector(".seal");
    if (seal) {
      seal.addEventListener("toggle", function () {
        if (seal.open) sfx("seal");
      });
    }
    var sigil = document.getElementById("sigil-wrap");
    if (sigil) {
      sigil.addEventListener("mouseenter", function () {
        if (!ready()) return;
        if (ctx.currentTime - state.lastSigil < 3.5) return;
        state.lastSigil = ctx.currentTime;
        sfx("sigilHover");
      });
    }
    var term = document.getElementById("term-form");
    if (term) {
      term.addEventListener("submit", function () { sfx("tick"); });
    }
    document.addEventListener("visibilitychange", function () {
      if (!ctx) return;
      if (document.hidden) {
        clearTimers();
        ctx.suspend();
      } else if (state.enabled) {
        ctx.resume();
        rampMaster();
        applyZone();
        clearTimers();
        later(wander, 2000);
        later(whisper, 8000 + Math.random() * 8000);
      }
    });
    window.addEventListener("pagehide", function () {
      clearTimers();
      try { if (ctx) ctx.close(); } catch (e) { /* gone already */ }
      ctx = null;
    });
  }

  loadPref();
  initUI();
  initWiring();

  window.__abyssAudio = {
    toggle: function () {
      if (state.enabled) { disable(); return false; }
      return enable(true);
    },
    enable: function () { return enable(true); },
    disable: disable,
    isEnabled: function () { return state.enabled; },
    sfx: sfx,
    setZone: function (z) { state.zone = z; applyZone(); },
    setVolume: function (v) {
      state.volume = Math.min(1, Math.max(0, v));
      if (slider) slider.value = String(Math.round(state.volume * 100));
      rampMaster();
      savePref();
    }
  };
})();
