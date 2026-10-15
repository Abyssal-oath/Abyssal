// Abyssal Oath 3D — one renderer, one loop, one scroll-driven world.
import * as THREE from "three";
import { TIERS, TIER_ORDER, WAYPOINTS, FOG_DENSITY } from "./config.js";
import { buildWorld } from "./world.js";

function lerp3(a, b, k) {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function samplePath(t) {
  const W = WAYPOINTS;
  if (t <= 0) return { p: W[0][1], l: W[0][2] };
  for (let i = 1; i < W.length; i++) {
    if (t <= W[i][0]) {
      const k0 = (t - W[i - 1][0]) / (W[i][0] - W[i - 1][0]);
      const k = k0 * k0 * (3 - 2 * k0);
      return { p: lerp3(W[i - 1][1], W[i][1], k), l: lerp3(W[i - 1][2], W[i][2], k) };
    }
  }
  const last = W[W.length - 1];
  return { p: last[1], l: last[2] };
}

export function initEngine(canvas) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x050505, FOG_DENSITY);
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);

  let tierIdx = window.innerWidth < 700 ? 2 : ((navigator.hardwareConcurrency || 8) <= 4 ? 1 : 0);
  const world = buildWorld(scene);
  function applyTier() {
    const tier = TIERS[TIER_ORDER[tierIdx]];
    const pr = Math.min(window.devicePixelRatio || 1, tier.dpr);
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    world.setQuality(tier);
    world.setPixelRatio(pr);
  }
  applyTier();

  const pointer = { x: 0, y: 0, active: false, lastMove: 0 };
  let scrollTarget = 0;
  let scrollCur = 0;
  let introT = 0;
  const flags = { riteDone: false, hoard: 0, repoCount: 0, hoardCelebrated: false };
  const awake = { phase: "idle", t: 0, invoker: null, lastFocus: null };

  function readScroll() {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    scrollTarget = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
  }

  function zoneFor(t) {
    if (t < 0.12) return "cathedral";
    if (t < 0.3) return "oath";
    if (t < 0.48) return "archives";
    if (t < 0.62) return "order";
    if (t < 0.88) return "void";
    return "exit";
  }
  let lastZone = "";
  function checkZone() {
    const z = zoneFor(scrollCur);
    if (z !== lastZone) {
      lastZone = z;
      window.dispatchEvent(new CustomEvent("abyss:zone", { detail: { zone: z } }));
    }
  }
  function sfx(name) {
    const A = window.__abyssAudio;
    if (A) {
      try { A.sfx(name); } catch (err) { /* audio must never break the scene */ }
    }
  }

  function placeCamera() {
    const s = samplePath(scrollCur);
    const introLift = Math.max(0, 1 - introT) * 3;
    camera.position.set(
      s.p[0] + pointer.x * 1.2,
      s.p[1] + pointer.y * 0.6,
      s.p[2] + introLift
    );
    camera.lookAt(s.l[0] + pointer.x * 0.8, s.l[1] + pointer.y * 0.4, s.l[2]);
  }

  function renderFrame(dt, time) {
    if (!reduceMotion) introT = Math.min(1, introT + dt / 3);
    else introT = 1;
    placeCamera();
    world.update(reduceMotion ? 0 : dt, time, scrollCur, pointer, camera);
    renderer.render(scene, camera);
  }

  /* ── awakening timeline: one state machine, no scattered timeouts ── */
  const veil = document.getElementById("awaken-veil");
  const veilTitle = document.getElementById("awaken-title");
  const veilStats = document.getElementById("awaken-stats");
  const veilReturn = document.getElementById("awaken-return");

  function eligible() { return flags.riteDone && flags.hoard >= 4; }
  function whyNot() {
    if (!flags.riteDone && flags.hoard < 4) return "the rite is incomplete and fragments are missing.";
    if (!flags.riteDone) return "the rite is incomplete — five runes, one order.";
    return "fragments missing — " + flags.hoard + " of 4 recovered.";
  }
  function showVeil() {
    if (!veil) return;
    if (veilStats) {
      veilStats.textContent = "rite: complete · fragments: " + flags.hoard + " of 4 · repositories on record: " + flags.repoCount;
    }
    awake.lastFocus = document.activeElement;
    veil.hidden = false;
    document.body.classList.add("null-state");
    sfx("awakeningResolve");
    if (veilTitle) veilTitle.focus({ preventScroll: true });
    announce("The awakening opens. A hidden null-state of the site is revealed.");
  }
  function hideVeil() {
    if (veil) veil.hidden = true;
    document.body.classList.remove("null-state");
    const back = awake.lastFocus && document.contains(awake.lastFocus) ? awake.lastFocus : awake.invoker;
    if (back && back.focus) back.focus({ preventScroll: true });
    awake.invoker = null;
  }
  function announce(text) {
    const live = document.getElementById("site-live");
    if (live) live.textContent = text;
  }
  function awaken(invoker) {
    if (!eligible() || awake.phase !== "idle") return false;
    awake.invoker = invoker || null;
    updateAwakening.spiked = false;
    sfx("fracture");
    sfx("awakeningStart");
    window.dispatchEvent(new CustomEvent("abyss:core", { detail: { open: 1 } }));
    if (reduceMotion) {
      world.setOpenTarget(1);
      world.setSpinBoost(1.6);
      awake.phase = "open";
      renderFrame(0.016, 0);
      showVeil();
      return true;
    }
    awake.phase = "cinematic";
    awake.t = 0;
    world.setCinematic(true);
    world.fracture();
    announce("The deep inhales. Hold still — the awakening begins. Escape releases it.");
    return true;
  }
  function returnToSite() {
    awake.phase = "idle";
    updateAwakening.spiked = false;
    sfx("awakeningEnd");
    world.setCinematic(false);
    world.setSpinBoost(1.6);
    renderer.toneMappingExposure = 1;
    scene.fog.color.setHex(0x050505);
    hideVeil();
    announce("You return to the threshold. The core remains open — it remembers.");
    requestRender();
  }
  function updateAwakening(dt) {
    if (awake.phase !== "cinematic") return;
    awake.t += dt;
    const t = awake.t;
    if (t < 1.2) {
      const gloom = t / 1.2;
      renderer.toneMappingExposure = 1 - gloom * 0.65;
    } else if (t < 2.6) {
      world.setOpenTarget(1);
      world.setSpinBoost(6);
    } else if (t < 3.2) {
      if (!updateAwakening.spiked) {
        updateAwakening.spiked = true;
        world.pulse();
        world.shock();
        sfx("awakeningImpact");
        scene.fog.color.setHex(0x1a0202);
      }
    } else {
      updateAwakening.spiked = false;
      renderer.toneMappingExposure = 1;
      scene.fog.color.setHex(0x050505);
      awake.phase = "open";
      showVeil();
    }
  }

  /* ── events from the site ── */
  function checkEligible() {
    window.dispatchEvent(new CustomEvent("abyss:eligible", { detail: { eligible: eligible() } }));
  }
  window.addEventListener("abyss:rite", (e) => {
    world.setRiteDone(!!(e.detail && e.detail.done));
    flags.riteDone = !!(e.detail && e.detail.done);
    requestRender();
    checkEligible();
  });
  window.addEventListener("abyss:hoard", (e) => {
    const n = e.detail && typeof e.detail.found === "number" ? e.detail.found : 0;
    flags.hoard = n;
    world.setHoard(n);
    world.setWatchful(n >= 4);
    if (n >= 4 && !flags.hoardCelebrated) {
      flags.hoardCelebrated = true;
      sfx("fracture");
      if (!reduceMotion) world.fracture();
    }
    requestRender();
    checkEligible();
  });
  window.addEventListener("abyss:repos", (e) => {
    const list = e.detail && Array.isArray(e.detail.repos) ? e.detail.repos : [];
    flags.repoCount = list.length;
    world.setRepos(list);
    requestRender();
  });
  window.addEventListener("abyss:repo-focus", (e) => {
    world.focusRepo(e.detail && typeof e.detail.index === "number" ? e.detail.index : -1);
  });
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (awake.phase === "cinematic") {
      awake.phase = "open";
      world.setOpenTarget(1);
      world.setSpinBoost(1.6);
      renderer.toneMappingExposure = 1;
      scene.fog.color.setHex(0x050505);
      showVeil();
    } else if (awake.phase === "open") {
      returnToSite();
    }
  });
  if (veilReturn) veilReturn.addEventListener("click", returnToSite);

  /* ── input: pointer + scroll + resize + visibility ── */
  let lastPointerEvent = 0;
  window.addEventListener("pointermove", (e) => {
    const now = performance.now();
    if (now - lastPointerEvent < 30) return;
    lastPointerEvent = now;
    pointer.x = Math.max(-1, Math.min(1, (e.clientX / window.innerWidth) * 2 - 1));
    pointer.y = Math.max(-1, Math.min(1, -((e.clientY / window.innerHeight) * 2 - 1)));
    pointer.active = true;
    pointer.lastMove = now;
  }, { passive: true });
  window.addEventListener("pointerdown", () => {
    world.pulse();
    world.shock();
    world.liquidSwell();
  }, { passive: true });
  window.addEventListener("scroll", () => { readScroll(); requestRender(); }, { passive: true });
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      applyTier();
      requestRender();
    }, 150);
  });

  /* ── main loop: single rAF, paused when hidden ── */
  const clock = new THREE.Clock();
  let raf = 0;
  let running = false;
  let frames = 0;
  let acc = 0;
  function loop() {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    const time = clock.elapsedTime;
    if (performance.now() - pointer.lastMove > 2500) pointer.active = false;
    scrollCur += (scrollTarget - scrollCur) * Math.min(1, dt * 2.4);
    if (Math.abs(scrollTarget - scrollCur) < 0.0004) scrollCur = scrollTarget;
    checkZone();
    updateAwakening(dt);
    renderFrame(dt, time);
    frames += 1;
    acc += dt;
    if (frames >= 150) {
      const avg = acc / frames;
      if (avg > 0.028 && tierIdx < TIER_ORDER.length - 1) {
        tierIdx += 1;
        applyTier();
      }
      frames = 0;
      acc = 0;
    }
  }
  function start() {
    if (running || reduceMotion) return;
    running = true;
    clock.start();
    raf = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }
  // reduced motion: render one static tableau per state change, no loop
  let renderQueued = false;
  function requestRender() {
    if (!reduceMotion || renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      readScroll();
      scrollCur = scrollTarget;
      checkZone();
      renderFrame(0.016, 1.5);
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { stop(); clock.stop(); }
    else start();
  });

  readScroll();
  scrollCur = scrollTarget;
  checkZone();
  renderFrame(0.016, 0.5);
  start();

  const api = {
    awaken(invoker) { return awaken(invoker || null); },
    isEligible: eligible,
    whyNot,
    zone() { return lastZone; },
    debug() {
      return {
        calls: renderer.info.render.calls,
        tris: renderer.info.render.triangles,
        tier: TIER_ORDER[tierIdx],
        scroll: Number(scrollCur.toFixed(3)),
        phase: awake.phase,
        running
      };
    },
    destroy() {
      stop();
      world.dispose();
      renderer.dispose();
    }
  };
  window.__abyss3d = api;
  return api;
}
