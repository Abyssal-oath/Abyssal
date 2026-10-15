// Abyssal Oath 3D — one coherent world, procedural only. No external assets.
import * as THREE from "three";
import { PALETTE } from "./config.js";
import {
  makeCoreMaterial, makeDiskMaterial, makeStormMaterial,
  makeSpiralMaterial, makeLiquidMaterial
} from "./shaders.js";

function mulberry(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runeTexture(words) {
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = S; c.height = S;
  const g = c.getContext("2d");
  const text = words.join(" · ") + " · ";
  g.font = "600 40px 'JetBrains Mono', monospace";
  const widths = [...text].map((ch) => g.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0);
  const R = (S * 0.40 * Math.PI * 2) / Math.max(total, 1);
  g.font = "600 " + Math.min(R, 64) + "px 'JetBrains Mono', monospace";
  const w2 = [...text].map((ch) => g.measureText(ch).width);
  const t2 = w2.reduce((a, b) => a + b, 0);
  g.fillStyle = "#e6e0d5";
  g.textAlign = "center";
  g.textBaseline = "middle";
  let ang = -Math.PI / 2;
  [...text].forEach((ch, i) => {
    const da = (w2[i] / t2) * Math.PI * 2;
    ang += da / 2;
    g.save();
    g.translate(S / 2 + Math.cos(ang) * S * 0.40, S / 2 + Math.sin(ang) * S * 0.40);
    g.rotate(ang + Math.PI / 2);
    g.fillText(ch, 0, 0);
    g.restore();
    ang += da / 2;
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function labelTexture(main, sub, dim) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 256;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 512, 256);
  g.textAlign = "center";
  g.fillStyle = dim ? "#4a463c" : "#e6e0d5";
  g.font = "600 40px 'JetBrains Mono', monospace";
  g.fillText(main.slice(0, 22), 256, 108);
  g.fillStyle = dim ? "#3a372f" : "#8a8578";
  g.font = "400 30px 'JetBrains Mono', monospace";
  g.fillText((sub || "").slice(0, 26), 256, 168);
  g.save();
  g.translate(256, 208);
  g.rotate(Math.PI / 4);
  g.fillStyle = dim ? "#3a372f" : "#d00000";
  g.fillRect(-9, -9, 18, 18);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function numeralTexture(numeral, dim) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 256, 256);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = dim ? "#4a463c" : "#e6e0d5";
  g.font = "400 130px Georgia, serif";
  g.fillText(numeral, 128, 134);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildWorld(scene) {
  const rand = mulberry(1379);
  const stoneMat = new THREE.MeshStandardMaterial({ color: PALETTE.stone, roughness: 0.9, metalness: 0.2 });
  const metalMat = new THREE.MeshStandardMaterial({ color: PALETTE.blackMetal, roughness: 0.35, metalness: 0.9 });
  const boneLine = new THREE.LineBasicMaterial({ color: PALETTE.bone, transparent: true, opacity: 0.4 });
  const redBasic = new THREE.MeshBasicMaterial({ color: PALETTE.ritual });
  const darkBasic = new THREE.MeshBasicMaterial({ color: 0x000000 });

  /* ── ground: near-black reflective disc + faint blood pool ── */
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(130, 48),
    new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1, metalness: 0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -6;
  scene.add(floor);
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(9, 40),
    new THREE.MeshBasicMaterial({ color: PALETTE.blood, transparent: true, opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, -5.9, -2);
  scene.add(pool);

  /* ── lights: few, deliberate ── */
  scene.add(new THREE.AmbientLight(0x181410, 0.7));
  const dir = new THREE.DirectionalLight(PALETTE.bone, 0.65);
  dir.position.set(6, 14, 22);
  scene.add(dir);
  const portalLight = new THREE.PointLight(PALETTE.ritual, 40, 55, 2);
  portalLight.position.set(0, 7, 34);
  scene.add(portalLight);
  const coreLight = new THREE.PointLight(PALETTE.ritual, 90, 85, 2);
  coreLight.position.set(0, 5, -2);
  scene.add(coreLight);
  const fillLight = new THREE.PointLight(PALETTE.bone, 22, 60, 2);
  fillLight.position.set(0, 5, 14);
  scene.add(fillLight);

  /* ── FEATURE 01: the cathedral — towers, arches, portal, rubble ── */
  const cathedral = new THREE.Group();
  function tower(x, z, w, h) {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), stoneMat);
    shaft.position.y = h / 2 - 6;
    g.add(shaft);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 0.72, w * 2.4, 4), stoneMat);
    spire.position.y = h - 6 + w * 1.2;
    spire.rotation.y = Math.PI / 4;
    g.add(spire);
    g.position.set(x, 0, z);
    return g;
  }
  for (let i = 0; i < 16; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (8 + rand() * 10);
    const z = 26 + rand() * 22;
    const t = tower(x, z, 1.8 + rand() * 2.4, 13 + rand() * 19);
    t.rotation.z = (rand() - 0.5) * 0.05;
    cathedral.add(t);
  }
  function pointedArch(width, height, z) {
    const g = new THREE.Group();
    const jambG = new THREE.BoxGeometry(0.9, height, 1.2);
    const left = new THREE.Mesh(jambG, stoneMat);
    left.position.set(-width / 2, height / 2 - 6, 0);
    const right = new THREE.Mesh(jambG, stoneMat);
    right.position.set(width / 2, height / 2 - 6, 0);
    g.add(left, right);
    const armLen = width * 0.62;
    const armG = new THREE.BoxGeometry(0.9, armLen, 1.2);
    const apexY = height - 6 + armLen * 0.32;
    const lArm = new THREE.Mesh(armG, stoneMat);
    lArm.position.set(-width * 0.22, apexY - armLen * 0.18, 0);
    lArm.rotation.z = 0.62;
    const rArm = new THREE.Mesh(armG, stoneMat);
    rArm.position.set(width * 0.22, apexY - armLen * 0.18, 0);
    rArm.rotation.z = -0.62;
    g.add(lArm, rArm);
    g.position.z = z;
    return g;
  }
  [44, 36, 27].forEach((z, i) => cathedral.add(pointedArch(10 + i * 2, 13 + i, z)));
  // the portal: red-edged focal arch
  const portal = pointedArch(9, 14, 34);
  const redEdge = new THREE.LineBasicMaterial({ color: PALETTE.ritual, transparent: true, opacity: 0.75 });
  portal.children.forEach((m) => {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), redEdge);
    e.position.copy(m.position);
    e.rotation.copy(m.rotation);
    portal.add(e);
  });
  cathedral.add(portal);
  for (let i = 0; i < 26; i++) {
    const s = 0.5 + rand() * 2.2;
    const rubble = new THREE.Mesh(new THREE.BoxGeometry(s, s * (0.5 + rand()), s), stoneMat);
    rubble.position.set((rand() - 0.5) * 30, -6 + s * 0.3, 24 + rand() * 24);
    rubble.rotation.set(rand() * 0.8, rand() * Math.PI, rand() * 0.8);
    cathedral.add(rubble);
  }
  scene.add(cathedral);

  /* ── FEATURE 08: infinite void — monoliths, broken arch, secret landmark ── */
  const voidGroup = new THREE.Group();
  [-24, -34, -44].forEach((z, k) => {
    [-7.5, 7.5].forEach((x) => {
      const h = 9 + rand() * 6 + k;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, h, 1.3), stoneMat);
      m.position.set(x + (rand() - 0.5), h / 2 - 6, z);
      m.rotation.z = (rand() - 0.5) * 0.12;
      voidGroup.add(m);
    });
  });
  const brJ1 = new THREE.Mesh(new THREE.BoxGeometry(1, 10, 1.2), stoneMat);
  brJ1.position.set(-5, -1, -30);
  const brJ2 = brJ1.clone();
  brJ2.position.x = 5;
  const fallen = new THREE.Mesh(new THREE.BoxGeometry(11, 1, 1.2), stoneMat);
  fallen.position.set(0.5, -5.2, -29.4);
  fallen.rotation.z = 0.1;
  voidGroup.add(brJ1, brJ2, fallen);
  const secretMat = new THREE.MeshStandardMaterial({ color: 0x0d0d10, roughness: 0.8, metalness: 0.3 });
  const secret = new THREE.Mesh(new THREE.BoxGeometry(2.2, 17, 1.6), secretMat);
  secret.position.set(14, 2.5, -30);
  const secretEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(secret.geometry),
    new THREE.LineBasicMaterial({ color: PALETTE.ritual, transparent: true, opacity: 0.9 })
  );
  secretEdge.position.copy(secret.position);
  secret.visible = false;
  secretEdge.visible = false;
  voidGroup.add(secret, secretEdge);
  scene.add(voidGroup);

  /* ── FEATURE 02: the null core + orbital rings ── */
  const coreMat = makeCoreMaterial();
  const core = new THREE.Mesh(new THREE.SphereGeometry(2.2, 48, 32), coreMat);
  core.position.set(0, 5, -2);
  scene.add(core);
  const rings = [];
  [[3.4, 0.05, 0.12, 0xe6e0d5, 0.45], [4.4, 0.035, -0.09, 0xe6e0d5, 0.35], [5.5, 0.025, 0.2, 0xd00000, 0.6]].forEach(([r, tube, speed, color, op]) => {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 128), mat);
    ring.position.copy(core.position);
    ring.rotation.x = Math.PI / 2 + (rand() - 0.5) * 0.5;
    ring.userData.speed = speed;
    scene.add(ring);
    rings.push(ring);
  });

  /* ── FEATURE 03: the living sigil ── */
  const sigil = new THREE.Group();
  sigil.position.set(0, 5, -14);
  const sigilRings = [];
  [[2.6, 0.035, 0.05], [3.6, 0.03, -0.035], [4.6, 0.025, 0.07]].forEach(([r, tube, speed]) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r, tube, 8, 128),
      new THREE.MeshBasicMaterial({ color: PALETTE.bone, transparent: true, opacity: 0.35 })
    );
    ring.userData.speed = speed;
    sigil.add(ring);
    sigilRings.push(ring);
  });
  const tickGeo = new THREE.BoxGeometry(0.07, 0.55, 0.07);
  const tickMat = new THREE.MeshBasicMaterial({ color: PALETTE.bone, transparent: true, opacity: 0.4 });
  const ticks = new THREE.InstancedMesh(tickGeo, tickMat, 28);
  {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s1 = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      v.set(Math.cos(a) * 4.1, Math.sin(a) * 4.1, 0);
      e.set(0, 0, a);
      q.setFromEuler(e);
      m4.compose(v, q, s1);
      ticks.setMatrixAt(i, m4);
    }
  }
  sigil.add(ticks);
  const runePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 9.6),
    new THREE.MeshBasicMaterial({ map: runeTexture(["NULL", "ENTROPY", "VOID", "OATH", "ABYSS"]), transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide })
  );
  runePlane.position.z = 0.05;
  sigil.add(runePlane);
  const orbiters = [];
  for (let i = 0; i < 5; i++) {
    const o = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), i === 2 ? redBasic.clone() : new THREE.MeshBasicMaterial({ color: PALETTE.bone, transparent: true, opacity: 0.7 }));
    o.userData = { r: 3.1, a: (i / 5) * Math.PI * 2, speed: (i % 2 === 0 ? 1 : -1) * (0.25 + i * 0.05) };
    sigil.add(o);
    orbiters.push(o);
  }
  const sigilEye = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), redBasic.clone());
  sigil.add(sigilEye);
  scene.add(sigil);

  /* ── FEATURE 04: event horizon — disk, dark core, inflow spiral ── */
  const diskMat = makeDiskMaterial();
  const disk = new THREE.Mesh(new THREE.RingGeometry(2.6, 7, 128, 8), diskMat);
  disk.position.set(0, 3.5, -27);
  disk.rotation.x = -0.35;
  scene.add(disk);
  const holeCore = new THREE.Mesh(new THREE.CircleGeometry(2.55, 48), darkBasic);
  holeCore.position.set(0, 3.5, -26.96);
  scene.add(holeCore);
  const spiralMat = makeSpiralMaterial(new THREE.Vector3(0, 3.5, -27));
  const spiralGeo = new THREE.BufferGeometry();
  {
    const N = 420;
    const seeds = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      seeds[i * 3] = rand() * 6.8;
      seeds[i * 3 + 1] = rand() * Math.PI * 2;
      seeds[i * 3 + 2] = 0.4 + rand();
    }
    spiralGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    spiralGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
  }
  const spiral = new THREE.Points(spiralGeo, spiralMat);
  spiral.frustumCulled = false;
  scene.add(spiral);

  /* ── FEATURE 06: bloodstorm vortex ── */
  const stormMat = makeStormMaterial(new THREE.Vector3(0, 4, 6));
  const stormGeo = new THREE.BufferGeometry();
  const STORM_MAX = 6000;
  {
    const seeds = new Float32Array(STORM_MAX * 4);
    for (let i = 0; i < STORM_MAX; i++) {
      seeds[i * 4] = 4 + Math.pow(rand(), 0.7) * 15;
      seeds[i * 4 + 1] = rand() * Math.PI * 2;
      seeds[i * 4 + 2] = (rand() - 0.5) * 11;
      seeds[i * 4 + 3] = 0.4 + rand() * 1.2;
    }
    stormGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(STORM_MAX * 3), 3));
    stormGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  }
  const storm = new THREE.Points(stormGeo, stormMat);
  storm.frustumCulled = false;
  scene.add(storm);

  /* ── FEATURE 05: the watcher — procedural entity in darkness ── */
  const watcher = new THREE.Group();
  watcher.position.set(10.5, 6.5, -18);
  const skullMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.75, metalness: 0.4 });
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7, 1), skullMat);
  skull.scale.set(1.05, 1.5, 1.0);
  watcher.add(skull);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.9, 1.3), skullMat);
  jaw.position.y = -1.7;
  watcher.add(jaw);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a0000 });
  const eyeGeo = new THREE.SphereGeometry(0.22, 12, 10);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.55, 0.3, 1.35);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.55, 0.3, 1.35);
  watcher.add(eyeL, eyeR);
  scene.add(watcher);
  const eyeDim = new THREE.Color(0x1a0000);
  const eyeHot = new THREE.Color(0xff2a1a);

  /* ── FEATURE 07: the oathkeeper — suspended procedural relic ── */
  const sword = new THREE.Group();
  sword.position.set(-5.5, 4.2, -9);
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.24, 4.6, 4), metalMat);
  blade.rotation.y = Math.PI / 4;
  sword.add(blade);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 0.34), metalMat);
  guard.position.y = -2.3;
  sword.add(guard);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8), stoneMat);
  grip.position.y = -2.85;
  sword.add(grip);
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), metalMat);
  pommel.position.y = -3.4;
  sword.add(pommel);
  const bands = [];
  [-1.2, 0, 1.2].forEach((y) => {
    const b = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.27, 0.07, 4),
      new THREE.MeshBasicMaterial({ color: PALETTE.blood, transparent: true, opacity: 0.55 })
    );
    b.rotation.y = Math.PI / 4;
    b.position.y = y;
    sword.add(b);
    bands.push(b);
  });
  scene.add(sword);
  const waveMat = new THREE.MeshBasicMaterial({ color: PALETTE.ritual, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const wave = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 64), waveMat);
  wave.rotation.x = -Math.PI / 2;
  wave.visible = false;
  scene.add(wave);
  let waveT = -1;
  let descended = false;

  /* ── FEATURE 11: forbidden library — repo + lore tablets ── */
  const tablets = new THREE.Group();
  tablets.position.set(6, 3.4, -20);
  scene.add(tablets);
  const repoSlots = [];
  const loreSlots = [];
  function tabletMesh(w, h, edgeColor, edgeOpacity) {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.22), stoneMat);
    g.add(box);
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(box.geometry),
      new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: edgeOpacity })
    );
    g.add(edge);
    g.userData.edge = edge;
    return g;
  }
  function setTabletLabel(group, main, sub, dim) {
    const old = group.userData.label;
    if (old) {
      group.remove(old);
      old.material.map.dispose();
      old.material.dispose();
      old.geometry.dispose();
    }
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.575),
      new THREE.MeshBasicMaterial({ map: labelTexture(main, sub, dim), transparent: true, depthWrite: false })
    );
    label.position.set(0, 0.35, 0.13);
    group.add(label);
    group.userData.label = label;
  }
  const ROMAN = ["I", "II", "III", "IV"];
  ROMAN.forEach((numeral, i) => {
    const t = tabletMesh(1.0, 1.4, PALETTE.bone, 0.18);
    t.position.set(-2.4 + i * 1.35, -0.9 + (i % 2) * 0.35, (i % 2) * 0.4);
    const num = new THREE.Mesh(
      new THREE.PlaneGeometry(0.7, 0.7),
      new THREE.MeshBasicMaterial({ map: numeralTexture(numeral, true), transparent: true, depthWrite: false })
    );
    num.position.z = 0.13;
    t.add(num);
    t.userData.numeral = num;
    t.userData.baseY = t.position.y;
    t.userData.phase = i * 1.3;
    tablets.add(t);
    loreSlots.push(t);
  });

  /* ── FEATURE 09: liquid oblivion ── */
  const liquidMat = makeLiquidMaterial();
  const liquid = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 4), liquidMat);
  liquid.position.set(-7.5, 1.8, -15);
  scene.add(liquid);

  /* ── FEATURE 10: fracture shards (instanced, dormant) ── */
  const shardGlass = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(0.35),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.25, metalness: 0.85 }),
    120
  );
  const shardBlood = new THREE.InstancedMesh(
    new THREE.TetrahedronGeometry(0.22),
    new THREE.MeshBasicMaterial({ color: PALETTE.ritual }),
    24
  );
  shardGlass.visible = false;
  shardBlood.visible = false;
  shardGlass.frustumCulled = false;
  shardBlood.frustumCulled = false;
  scene.add(shardGlass, shardBlood);
  const shardState = { t: -1, vel: [], origin: new THREE.Vector3() };
  const _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _v = new THREE.Vector3();
  const _s = new THREE.Vector3();
  function seedShards(mesh, count, spread) {
    for (let i = 0; i < count; i++) {
      _v.set(rand() - 0.5, rand() - 0.4, rand() - 0.5).normalize()
        .multiplyScalar(spread * (0.4 + rand()));
      shardState.vel.push(_v.clone());
      _e.set(rand() * 3, rand() * 3, rand() * 3);
      _q.setFromEuler(_e);
      _s.setScalar(0.6 + rand() * 0.8);
      _m4.compose(shardState.origin, _q, _s);
      mesh.setMatrixAt(i, _m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /* ── internal state ── */
  const flags = { riteDone: false, hoard: 0, watchful: false, openTarget: 0, spinBoost: 1, cinematic: false };
  let repos = [];
  let repoFocus = -1;
  let repoFocusT = 0;
  let swordY = 4.2;

  const api = {
    setRepos(list) {
      repos = Array.isArray(list) ? list.slice(0, 6) : [];
      repoSlots.forEach((s) => { tablets.remove(s); });
      repoSlots.length = 0;
      repos.forEach((r, i) => {
        const t = tabletMesh(1.3, 1.8, PALETTE.bone, 0.55);
        t.position.set(-1.2 + i * 1.55, 1.15, -0.3 - (i % 2) * 0.35);
        setTabletLabel(t, r.name, r.stars, false);
        t.userData.baseY = t.position.y;
        t.userData.phase = i * 0.9;
        t.userData.isRepo = true;
        tablets.add(t);
        repoSlots.push(t);
      });
    },
    focusRepo(i) { repoFocus = i; repoFocusT = 1.4; },
    setHoard(n) {
      flags.hoard = n;
      const show = n >= 3;
      secret.visible = show;
      secretEdge.visible = show;
      loreSlots.forEach((t, i) => {
        const unlocked = i < n;
        t.userData.edge.material.opacity = unlocked ? 0.85 : 0.18;
        t.userData.edge.material.color.setHex(unlocked ? PALETTE.ritual : PALETTE.bone);
        const num = t.userData.numeral;
        const fresh = numeralTexture(ROMAN[i], !unlocked);
        num.material.map.dispose();
        num.material.map = fresh;
        num.material.needsUpdate = true;
      });
    },
    setRiteDone(done) { flags.riteDone = !!done; },
    setWatchful(b) { flags.watchful = !!b; },
    setOpenTarget(v) { flags.openTarget = v; },
    setSpinBoost(v) { flags.spinBoost = v; },
    setCinematic(b) { flags.cinematic = !!b; },
    pulse() { coreMat.uniforms.uPulse.value = 1; },
    shock() { stormMat.uniforms.uShockS.value = 1; stormMat.uniforms.uShockR.value = 0; },
    liquidSwell() { liquidBoost = 1; },
    fracture() {
      shardState.origin.set(0, 5, -2);
      shardState.t = 0;
      shardState.vel = [];
      seedShards(shardGlass, 120, 7);
      seedShards(shardBlood, 24, 6);
      shardGlass.visible = true;
      shardBlood.visible = true;
    },
    setQuality(tier) {
      stormGeo.setDrawRange(0, tier.storm);
      spiralGeo.setDrawRange(0, tier.spiral);
    },
    setPixelRatio(pr) {
      stormMat.uniforms.uPixelRatio.value = pr;
      spiralMat.uniforms.uPixelRatio.value = pr;
    }
  };

  let liquidBoost = 0;
  const _eyeTarget = new THREE.Color();

  api.update = function (dt, time, scrollT, pointer, camera) {
    const t = time;
    const drift = flags.cinematic ? 0 : 1;

    // storm
    stormMat.uniforms.uTime.value = t;
    stormMat.uniforms.uSwirl.value = 0.3 + (scrollT > 0.55 && scrollT < 0.95 ? 0.9 : 0);
    stormMat.uniforms.uDisturb.value += (((pointer.active && drift) ? 0.8 : 0) - stormMat.uniforms.uDisturb.value) * Math.min(1, dt * 3);
    stormMat.uniforms.uPointer.value.set(pointer.x, pointer.y);
    const sh = stormMat.uniforms;
    if (sh.uShockS.value > 0.001) {
      sh.uShockR.value += dt * 22;
      sh.uShockS.value *= Math.exp(-1.6 * dt);
    } else { sh.uShockS.value = 0; }

    // core
    coreMat.uniforms.uTime.value = t;
    coreMat.uniforms.uPulse.value *= Math.exp(-3 * dt);
    const openU = coreMat.uniforms.uOpen;
    openU.value += (flags.openTarget - openU.value) * Math.min(1, dt * 1.4);
    coreLight.intensity = 90 + Math.sin(t * 0.7) * 12 + coreMat.uniforms.uPulse.value * 120 + openU.value * 90;
    rings.forEach((r) => { r.rotation.z += r.userData.speed * dt * drift * flags.spinBoost; });

    // sigil: independent rings, scroll-linked base rotation, pointer tilt
    sigilRings.forEach((r) => { r.rotation.z += r.userData.speed * dt * drift * flags.spinBoost; });
    runePlane.rotation.z -= dt * 0.03 * drift * flags.spinBoost;
    orbiters.forEach((o) => {
      o.userData.a += o.userData.speed * dt * drift * flags.spinBoost;
      o.position.set(Math.cos(o.userData.a) * o.userData.r, Math.sin(o.userData.a) * o.userData.r, 0.3);
    });
    sigil.rotation.z = scrollT * 2.2;
    sigil.rotation.x = pointer.y * 0.1;
    sigil.rotation.y = pointer.x * 0.14;
    sigilEye.position.x = pointer.x * 0.12;
    sigilEye.position.y = pointer.y * 0.1;

    // horizon
    diskMat.uniforms.uTime.value = t;
    const voidZone = scrollT > 0.6 && scrollT < 0.95 ? 1 : 0;
    const diskTarget = 0.7 + (pointer.active ? 0.5 : 0) + voidZone * 0.6;
    diskMat.uniforms.uIntensity.value += (diskTarget - diskMat.uniforms.uIntensity.value) * Math.min(1, dt * 2);
    disk.rotation.z += dt * 0.12 * drift;
    spiralMat.uniforms.uTime.value = t;

    // watcher: gaze follows, eyes open in the void zone or when watchful
    watcher.lookAt(camera.position);
    const reveal = Math.max(voidZone, flags.watchful ? 1 : 0);
    _eyeTarget.copy(eyeDim).lerp(eyeHot, reveal);
    eyeMat.color.lerp(_eyeTarget, Math.min(1, dt * 2));

    // sword: hover, pointer tilt, rune bands breathe with discoveries, descent rite
    const targetY = flags.riteDone ? 1.4 : 4.2;
    swordY += (targetY - swordY) * Math.min(1, dt * 1.2);
    if (flags.riteDone && !descended && Math.abs(swordY - 1.4) < 0.15) {
      descended = true;
      wave.position.set(sword.position.x, -5.6, sword.position.z);
      wave.visible = true;
      waveT = 0;
      api.shock();
    }
    if (!flags.riteDone) descended = false;
    sword.position.y = swordY + Math.sin(t * 0.8) * 0.25 * drift;
    sword.rotation.y = Math.sin(t * 0.3) * 0.4 * drift + pointer.x * 0.3;
    sword.rotation.z = Math.sin(t * 0.5) * 0.06 * drift;
    bands.forEach((b, i) => {
      b.material.opacity = 0.35 + 0.2 * Math.sin(t * 1.4 + i * 2.1) + flags.hoard * 0.08;
    });
    if (waveT >= 0) {
      waveT += dt;
      const k = waveT / 1.8;
      if (k >= 1) { waveT = -1; wave.visible = false; }
      else {
        const s = 1 + k * 8;
        wave.scale.set(s, s, s);
        waveMat.opacity = 0.5 * (1 - k);
      }
    }

    // tablets: drift + face the visitor + focus flare
    repoFocusT = Math.max(0, repoFocusT - dt);
    const allTablets = repoSlots.concat(loreSlots);
    allTablets.forEach((tb, i) => {
      tb.position.y = tb.userData.baseY + Math.sin(t * 0.8 + tb.userData.phase) * 0.22 * drift;
      tb.lookAt(camera.position);
      const isFocus = repoSlots[i] === tb && repoFocusT > 0 && repoSlots.indexOf(tb) === repoFocus;
      const edge = tb.userData.edge.material;
      if (tb.userData.isRepo) {
        const target = isFocus ? 1.0 : 0.55;
        edge.opacity += (target - edge.opacity) * Math.min(1, dt * 6);
        edge.color.setHex(isFocus ? PALETTE.ember : PALETTE.bone);
      }
    });

    // liquid: staged sigil-beat + pointer swell
    const cycle = t % 26;
    const beat = cycle > 23 ? Math.sin(((cycle - 23) / 3) * Math.PI) : 0;
    liquidBoost = Math.max(0, liquidBoost - dt * 1.2);
    liquidMat.uniforms.uTime.value = t;
    liquidMat.uniforms.uRing.value = Math.max(beat, liquidBoost * 0.6);
    const ls = 1 + liquidMat.uniforms.uRing.value * 0.12;
    liquid.scale.set(ls, 1 / Math.sqrt(ls), ls);
    liquid.rotation.y += dt * 0.15 * drift;

    // fracture shards: expand, fall, dissolve
    if (shardState.t >= 0) {
      shardState.t += dt;
      const k = shardState.t / 1.7;
      if (k >= 1) {
        shardGlass.visible = false;
        shardBlood.visible = false;
        shardState.t = -1;
      } else {
        [[shardGlass, 120, 0], [shardBlood, 24, 120]].forEach(([mesh, count, off]) => {
          for (let i = 0; i < count; i++) {
            mesh.getMatrixAt(i, _m4);
            _m4.decompose(_v, _q, _s);
            const vv = shardState.vel[(off + i) % shardState.vel.length];
            _v.addScaledVector(vv, dt);
            vv.y -= 2.2 * dt;
            _s.setScalar(Math.max(0.001, 1 - k));
            _m4.compose(_v, _q, _s);
            mesh.setMatrixAt(i, _m4);
          }
          mesh.instanceMatrix.needsUpdate = true;
        });
      }
    }
  };

  api.dispose = function () {
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (m.map) m.map.dispose();
          m.dispose();
        });
      }
    });
  };

  return api;
}
