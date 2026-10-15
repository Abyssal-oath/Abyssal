# ABYSSAL OATH

An oath sworn in code, sealed in darkness.

A static showcase and identity site for the [Abyssal-oath](https://github.com/Abyssal-oath)
GitHub organization — a forbidden digital cathedral built with hand-rolled HTML,
CSS, and vanilla JavaScript. Zero dependencies, zero build step, zero invented data.

## Run locally

Any static server works. From this directory:

```sh
python3 -m http.server 8080
# then open http://localhost:8080
```

## Structure

- `index.html` — sections 01–06: Threshold, Oath, Archives, Order, Void, Exit
- `styles.css` — token system, ritual layout, responsive rules
- `app.js` — reveals, sigil parallax, terminal, live GitHub data adapter
- `audio.js` — procedural Web Audio horror soundscape (no audio assets)
- `gl/` — Three.js experience: `boot.js`, `engine.js`, `world.js`, `shaders.js`, `config.js`
- `vendor/three.module.min.js` — self-hosted Three.js (MIT), no CDN dependency
- `favicon.svg` — the seven-pointed seal
- `assets/fonts/` — self-hosted OFL type (UnifrakturMaguntia, Cormorant Garamond, JetBrains Mono)

## Data honesty

Repository and member listings are fetched live from the GitHub public API at
runtime. When the API is unreachable, the site falls back to a clearly labeled
offline cache (last verified date shown) — counts, stars, and profiles are never
invented.

## The void does not forget.
