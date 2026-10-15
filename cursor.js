/* ══════════════════════════════════════════════════════════════
   ABYSSAL OATH — demonic cursor (progressive enhancement)
   Dagger tip (direct) + aura & broken ring (interpolated) + embers.
   Fine pointers only. Never intercepts input. Respects reduced motion.
   ══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  if (!window.matchMedia("(pointer: fine)").matches) return;
  if (!window.matchMedia("(hover: hover)").matches) return;

  var layer = document.getElementById("cursor-layer");
  if (!layer) return;
  var tip = layer.querySelector(".cur-tip");
  var aura = layer.querySelector(".cur-aura");
  var ring = layer.querySelector(".cur-ring");
  var pulse = layer.querySelector(".cur-pulse");
  var canvas = document.getElementById("cursor-embers");
  if (!tip || !aura || !ring || !canvas) return;

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ctx = null;
  try {
    ctx = canvas.getContext("2d");
  } catch (err) {
    ctx = null;
  }

  var px = -100;
  var py = -100;
  var ax = -100;
  var ay = -100;
  var rx = -100;
  var ry = -100;
  var lastMove = 0;
  var visible = false;
  var raf = 0;
  var running = false;
  var lastSpawn = 0;

  var MAX_EMBERS = 36;
  var embers = [];

  function sizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  sizeCanvas();

  function setTransform(el, x, y, extra) {
    el.style.transform = "translate3d(" + x + "px," + y + "px,0)" + (extra || "");
  }

  function spawn(x, y, burst) {
    if (!ctx || reduceMotion) return;
    if (embers.length >= MAX_EMBERS) embers.shift();
    var n = burst ? 10 : 1;
    for (var i = 0; i < n; i++) {
      var a = burst ? (i / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
      var sp = burst ? 0.8 + Math.random() * 1.4 : 0.2 + Math.random() * 0.5;
      embers.push({
        x: x, y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.35,
        life: 1,
        decay: 0.022 + Math.random() * 0.02,
        size: 1.4 + Math.random() * 1.4
      });
    }
  }

  function drawEmbers() {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (var i = embers.length - 1; i >= 0; i--) {
      var e = embers[i];
      e.x += e.vx;
      e.y += e.vy;
      e.vy -= 0.008;
      e.life -= e.decay;
      if (e.life <= 0) {
        embers.splice(i, 1);
        continue;
      }
      var hot = Math.floor(208 - 69 * (1 - e.life));
      ctx.fillStyle = "rgba(" + hot + "," + Math.floor(30 * e.life + 5) + ",18," + (e.life * 0.85).toFixed(3) + ")";
      var s = e.size * (0.4 + e.life * 0.6);
      ctx.fillRect(e.x - s / 2, e.y - s / 2, s, s);
    }
  }

  function clearState() {
    layer.classList.remove("is-hover", "is-down", "is-select", "is-disabled", "is-field",
      "sp-sigil", "sp-relic", "sp-secret", "sp-rune", "sp-core");
  }

  function stateFromTarget(t) {
    if (!t || !t.closest) return null;
    if (t.closest("input,textarea,select,[contenteditable='true']")) return "field";
    var out = { disabled: false, special: null, hover: false };
    if (t.closest("[disabled],[aria-disabled='true']")) out.disabled = true;
    var sp = t.closest("[data-cursor]");
    if (sp && sp.getAttribute) out.special = sp.getAttribute("data-cursor");
    if (t.closest("a,button,summary,[role='button']")) out.hover = true;
    return out;
  }

  function applyState(st) {
    clearState();
    if (!st) return;
    if (st === "field") {
      layer.classList.add("is-field");
      return;
    }
    if (st.disabled) layer.classList.add("is-disabled");
    if (st.hover) layer.classList.add("is-hover");
    if (st.special === "sigil" || st.special === "relic" || st.special === "secret" ||
        st.special === "rune" || st.special === "core") {
      layer.classList.add("sp-" + st.special);
      layer.classList.add("is-hover");
    }
  }

  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (!visible) return;
    if (!reduceMotion && now - lastMove > 2500) layer.classList.add("is-idle");
    else layer.classList.remove("is-idle");
    if (reduceMotion) {
      setTransform(tip, px, py);
      setTransform(aura, ax = px, ay = py);
      setTransform(ring, rx = px, ry = py);
      return;
    }
    setTransform(tip, px, py);
    ax += (px - ax) * 0.28;
    ay += (py - ay) * 0.28;
    rx += (px - rx) * 0.16;
    ry += (py - ry) * 0.16;
    setTransform(aura, ax, ay);
    setTransform(ring, rx, ry);
    if (now - lastMove < 120) {
      if (now - lastSpawn > 26) {
        lastSpawn = now;
        spawn(px, py, false);
      }
    }
    drawEmbers();
  }

  function start() {
    if (running) return;
    running = true;
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function show() {
    if (!visible) {
      visible = true;
      layer.hidden = false;
      document.body.classList.add("curse");
      layer.classList.add("is-on");
      start();
    }
  }

  function hide() {
    visible = false;
    layer.classList.remove("is-on");
    embers.length = 0;
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  /* ── input wiring (all removable for deterministic cleanup) ── */
  function onMove(e) {
    px = e.clientX;
    py = e.clientY;
    lastMove = performance.now();
    show();
  }
  function onOver(e) {
    applyState(stateFromTarget(e.target));
  }
  function onDown(e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    layer.classList.add("is-down");
    spawn(px, py, true);
    if (pulse && !reduceMotion) {
      pulse.style.left = px + "px";
      pulse.style.top = py + "px";
      pulse.classList.remove("go");
      void pulse.offsetWidth;
      pulse.classList.add("go");
    }
  }
  function onUp() {
    layer.classList.remove("is-down", "is-select");
  }
  function onSelectStart(e) {
    if (e.target && e.target.closest &&
        e.target.closest("input,textarea,[contenteditable='true']")) return;
    layer.classList.add("is-select");
  }
  function onSelectionChange() {
    var sel = document.getSelection();
    if (!sel || sel.isCollapsed) layer.classList.remove("is-select");
  }
  function onLeave() { hide(); }
  function onBlur() { hide(); }
  function onResize() { sizeCanvas(); }
  var riteOn = false;
  var hoardFull = false;
  function paintEmpowered() {
    layer.classList.toggle("empowered", riteOn || hoardFull);
  }
  function onHoard(e) {
    var n = e.detail && typeof e.detail.found === "number" ? e.detail.found : 0;
    hoardFull = n >= 4;
    paintEmpowered();
  }
  function onRite(e) {
    riteOn = !!(e.detail && e.detail.done);
    paintEmpowered();
  }
  function destroy() {
    stop();
    document.body.classList.remove("curse");
    window.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerover", onOver);
    window.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointerup", onUp);
    document.removeEventListener("selectstart", onSelectStart);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("abyss:hoard", onHoard);
    window.removeEventListener("abyss:rite", onRite);
    window.removeEventListener("pagehide", destroy);
  }

  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerover", onOver, { passive: true });
  window.addEventListener("pointerdown", onDown, { passive: true });
  window.addEventListener("pointerup", onUp, { passive: true });
  document.addEventListener("selectstart", onSelectStart, { passive: true });
  document.addEventListener("selectionchange", onSelectionChange);
  document.documentElement.addEventListener("pointerleave", onLeave);
  window.addEventListener("blur", onBlur);
  window.addEventListener("resize", onResize);
  window.addEventListener("abyss:hoard", onHoard);
  window.addEventListener("abyss:rite", onRite);
  window.addEventListener("pagehide", destroy);
})();
