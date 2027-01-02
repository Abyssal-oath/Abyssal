# ABYSSAL OATH

An oath sworn in code, sealed in darkness.

A static showcase and identity site for the [Abyssal-oath](https://github.com/Abyssal-oath)
GitHub organization — a forbidden digital cathedral built with hand-rolled HTML,
CSS, and vanilla JavaScript. Zero dependencies, zero build step, zero invented data.

![Abyssal Oath homepage](docs/homepage.webp)

## 🎥 Demo

Walkthrough of the Abyssal Oath showcase — the Threshold, the Oath, live Archives, the Order constellation, the interactive Void terminal and summoning rite, and the Exit.

https://github.com/user-attachments/assets/17ab128b-7b0c-4b36-b481-adc1bbb17b17

📁 [MP4](docs/demo-walkthrough.mp4) · [WebM](docs/demo-walkthrough.webm)

## Run locally

Any static server works. From this directory:

```sh
python3 -m http.server 8080
# then open http://localhost:8080
```

## Structure

- `index.html` — sections 01–06: Threshold, Oath, Archives, Order, Void, Exit
- `sanctum.html` / `sanctum.css` / `sanctum.js` — The Inner Sanctum: the member-only chamber (GitHub-OAuth gated, SSE chat); see `docs/SANCTUM.md`
- `api/` — the serverless API behind /api/*: auth, sessions, messages, members, stream
- `db/schema.sql` — the sanctum's Postgres schema
- `tests/` — 37-test suite over a fake GitHub + in-memory store (`npm test`)
- `styles.css` — token system, ritual layout, responsive rules
- `app.js` — reveals, sigil parallax, terminal, live GitHub data adapter
- `constellation.js` — the Order constellation: live public members in a circular void (pagination, cache, visibility-aware polling)
- `audio.js` — procedural Web Audio horror soundscape (no audio assets)
- `gl/` — Three.js experience: `boot.js`, `engine.js`, `world.js`, `shaders.js`, `config.js`
- `vendor/three.module.min.js` — self-hosted Three.js (MIT), no CDN dependency
- `favicon.svg` — the seven-pointed seal
- `assets/fonts/` — self-hosted OFL type (UnifrakturMaguntia, Cormorant Garamond, JetBrains Mono)

## Data honesty

Repository and member listings are fetched live from the GitHub public API at
runtime. When the API is unreachable, the site falls back to a clearly labeled
offline cache (last verified date shown) — counts, stars, and profiles are never
invented. The constellation maps **public** org members only: GitHub's public
endpoint does not expose private membership, and no tokens ever ship to the
client — an authorized backend would be required to include private members.

## The void does not forget.
