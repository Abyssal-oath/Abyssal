// Abyssal Oath 3D — progressive enhancement entry. The site works without this.
async function boot() {
  try {
    if (window.requestIdleCallback) {
      await new Promise((r) => window.requestIdleCallback(r, { timeout: 1500 }));
    } else {
      await new Promise((r) => setTimeout(r, 60));
    }
    await import("three");
    const canvas = document.getElementById("abyss-canvas");
    if (!canvas) return;
    let context = null;
    try {
      context = canvas.getContext("webgl2") || canvas.getContext("webgl");
    } catch (err) {
      return;
    }
    if (!context) return;
    const { initEngine } = await import("./engine.js");
    initEngine(canvas);
    document.body.classList.add("gl-ready");
  } catch (err) {
    // Silent fallback: the website remains exactly as it was.
  }
}
boot();
