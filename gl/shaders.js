// Abyssal Oath 3D — procedural GLSL. No textures, no post-processing.
import * as THREE from "three";

const NOISE = /* glsl */ `
float aoHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float aoNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(aoHash(i), aoHash(i + vec3(1, 0, 0)), f.x),
        mix(aoHash(i + vec3(0, 1, 0)), aoHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(aoHash(i + vec3(0, 0, 1)), aoHash(i + vec3(1, 0, 1)), f.x),
        mix(aoHash(i + vec3(0, 1, 1)), aoHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float aoFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * aoNoise(p); p *= 2.03; a *= 0.5; }
  return v;
}
`;

const CORE_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;
void main() {
  vN = normalize(normalMatrix * normal);
  vP = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CORE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPulse;
uniform float uOpen;
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;
${NOISE}
void main() {
  vec3 vp = normalize(vP);
  float f = aoFbm(vp * 2.3 + vec3(0.0, uTime * 0.03, uTime * 0.015));
  float band = 0.16 + uOpen * 0.30;
  float vein = 1.0 - smoothstep(0.0, band, abs(f - 0.5));
  vein = pow(vein, 2.0);
  vec3 base = vec3(0.035, 0.035, 0.042);
  float breathe = 0.85 + 0.15 * sin(uTime * 0.7);
  vec3 hot = vec3(0.82, 0.02, 0.02) * (1.1 * breathe + uPulse * 2.5 + uOpen * 1.4);
  vec3 col = mix(base, hot, clamp(vein, 0.0, 1.0));
  vec3 V = normalize(cameraPosition - vW);
  float rim = pow(1.0 - abs(dot(V, normalize(vN))), 3.0);
  col += vec3(0.9, 0.88, 0.82) * rim * 0.10;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function makeCoreMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 }, uOpen: { value: 0 } },
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG
  });
}

const DISK_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DISK_FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 c = vUv - 0.5;
  float r = length(c) * 2.0;
  float a = atan(c.y, c.x);
  float bands = aoFbm(vec3(a * 2.5, r * 5.0 - uTime * 0.5, 3.7));
  float ring = smoothstep(1.0, 0.55, r) * smoothstep(0.26, 0.48, r);
  float streak = bands * bands;
  vec3 col = mix(vec3(0.35, 0.01, 0.01), vec3(1.0, 0.16, 0.08), streak) * (0.6 + uIntensity);
  col += vec3(1.0, 0.35, 0.2) * pow(smoothstep(0.55, 0.3, r), 3.0) * 0.8;
  float alpha = ring * (0.22 + 0.78 * streak);
  gl_FragColor = vec4(col, alpha);
}
`;

export function makeDiskMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 0.7 } },
    vertexShader: DISK_VERT,
    fragmentShader: DISK_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
}

const STORM_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform float uSwirl;
uniform float uDisturb;
uniform float uShockR;
uniform float uShockS;
uniform vec2 uPointer;
uniform vec3 uCenter;
uniform float uPixelRatio;
varying float vHeat;
varying float vAlpha;
void main() {
  float radius = aSeed.x;
  float ang = aSeed.y + uTime * aSeed.w * (1.2 + uSwirl) / (0.4 + radius * 0.12);
  vec3 p = vec3(cos(ang) * radius,
                aSeed.z + sin(uTime * 0.35 + aSeed.y * 3.0) * 1.1,
                sin(ang) * radius);
  p.x += uPointer.x * uDisturb * radius * 0.12;
  p.z += uPointer.y * uDisturb * radius * 0.12;
  float d = length(p.xz) + 0.0001;
  float ring = exp(-pow((d - uShockR) * 0.35, 2.0)) * uShockS;
  p.x += (p.x / d) * ring * 3.0;
  p.z += (p.z / d) * ring * 3.0;
  vec4 mv = modelViewMatrix * vec4(p + uCenter, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.001);
  gl_PointSize = min((140.0 / dist) * (0.5 + fract(aSeed.w * 7.0) * 0.8) * uPixelRatio, 22.0 * uPixelRatio);
  vHeat = smoothstep(16.0, 3.0, radius) + ring * 0.8;
  vAlpha = smoothstep(120.0, 20.0, dist) * smoothstep(0.4, 2.5, dist);
}
`;

const SPIRAL_VERT = /* glsl */ `
attribute vec3 aSeed;
uniform float uTime;
uniform float uRate;
uniform vec3 uCenter;
uniform float uPixelRatio;
varying float vHeat;
varying float vAlpha;
void main() {
  float r = 7.5 - mod(aSeed.x + uTime * uRate * aSeed.z, 6.8);
  float ang = aSeed.y + uTime * (0.6 + aSeed.z) * (8.0 / (1.0 + r));
  vec3 p = vec3(cos(ang) * r,
                (fract(aSeed.y * 13.7) - 0.5) * (0.4 + r * 0.35),
                sin(ang) * r);
  vec4 mv = modelViewMatrix * vec4(p + uCenter, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.001);
  gl_PointSize = min((120.0 / dist) * uPixelRatio, 20.0 * uPixelRatio);
  vHeat = smoothstep(7.5, 1.0, r);
  vAlpha = smoothstep(90.0, 15.0, dist) * smoothstep(0.4, 2.0, dist);
}
`;

const POINT_FRAG = /* glsl */ `
varying float vHeat;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float m = smoothstep(0.5, 0.08, length(c));
  vec3 bone = vec3(0.55, 0.53, 0.48);
  vec3 blood = vec3(0.85, 0.05, 0.04);
  vec3 col = mix(bone * 0.5, blood * 1.4, clamp(vHeat, 0.0, 1.0));
  gl_FragColor = vec4(col, m * 0.55 * vAlpha);
}
`;

export function makeStormMaterial(center) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSwirl: { value: 0 }, uDisturb: { value: 0 },
      uShockR: { value: 0 }, uShockS: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uCenter: { value: center },
      uPixelRatio: { value: 1 }
    },
    vertexShader: STORM_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
}

export function makeSpiralMaterial(center) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uRate: { value: 0.5 },
      uCenter: { value: center },
      uPixelRatio: { value: 1 }
    },
    vertexShader: SPIRAL_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
}

const LIQUID_VERT = /* glsl */ `
uniform float uTime;
uniform float uRing;
varying vec3 vN;
varying vec3 vW;
varying float vD;
${NOISE}
void main() {
  float d = (aoFbm(position * 1.3 + vec3(0.0, uTime * 0.22, uTime * 0.1)) - 0.5) * (0.6 + uRing * 0.25);
  vec3 p = position + normal * d;
  vD = d;
  vN = normalize(normalMatrix * normal);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const LIQUID_FRAG = /* glsl */ `
uniform float uTime;
uniform float uRing;
varying vec3 vN;
varying vec3 vW;
varying float vD;
${NOISE}
void main() {
  vec3 base = vec3(0.03, 0.03, 0.036);
  float vein = aoFbm(vW * 1.1 + vec3(0.0, uTime * 0.1, 0.0));
  vein = pow(smoothstep(0.45, 0.8, vein), 2.0) * 0.4;
  vec3 col = base + vec3(0.7, 0.02, 0.02) * vein;
  vec3 V = normalize(cameraPosition - vW);
  float rim = pow(1.0 - abs(dot(V, normalize(vN))), 2.5);
  col += vec3(0.9, 0.88, 0.82) * rim * (0.10 + uRing * 0.35);
  col += vec3(0.82, 0.03, 0.03) * abs(vD) * 0.35;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function makeLiquidMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uRing: { value: 0 } },
    vertexShader: LIQUID_VERT,
    fragmentShader: LIQUID_FRAG
  });
}
