import * as THREE from "three";
import type { StyleFinish } from "./styles";

const MODES: Record<StyleFinish, number> = { ink: 0, comic: 1, flat: 2, doodle: 3, paper: 4, watercolor: 5, miniature: 6 };

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Turns a cel-shaded render into a drawing: outlines come from depth and surface direction. */
const fragmentShader = /* glsl */ `
#include <common>
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 res;
uniform float unit;
uniform float seed;
uniform float near;
uniform float far;
uniform int mode;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.22; }
float depthAt(vec2 uv) {
  float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return 2.0 * near * far / (far + near - z * (far - near));
}
vec2 edges(vec2 uv, float width) {
  vec2 o = width * unit / res;
  float d = depthAt(uv);
  float d1 = depthAt(uv + vec2(o.x, 0.0)), d2 = depthAt(uv - vec2(o.x, 0.0));
  float d3 = depthAt(uv + vec2(0.0, o.y)), d4 = depthAt(uv - vec2(0.0, o.y));
  float dd = abs(d1 + d2 - 2.0 * d) + abs(d3 + d4 - 2.0 * d);
  vec3 n = texture2D(tNormal, uv).xyz;
  float nn = distance(texture2D(tNormal, uv + vec2(o.x, 0.0)).xyz, n) + distance(texture2D(tNormal, uv + vec2(0.0, o.y)).xyz, n);
  float calm = smoothstep(75.0, 28.0, d);
  return vec2(smoothstep(0.012, 0.05, dd / d), smoothstep(0.32, 0.75, nn) * calm);
}
vec3 saturate3(vec3 c, float k) { float l = dot(c, vec3(0.3, 0.59, 0.11)); return clamp(mix(vec3(l), c, k), 0.0, 1.0); }

void main() {
  vec2 uv = vUv;
  vec2 px = vUv * res / unit;
  if (mode == 3) uv += (vec2(noise(px * 0.035 + seed * 9.0), noise(px * 0.035 + 40.0 + seed * 9.0)) - 0.5) * 5.0 * unit / res;
  if (mode == 5) uv += (vec2(fbm(px * 0.02), fbm(px * 0.02 + 30.0)) - 0.5) * 11.0 * unit / res;

  gl_FragColor = texture2D(tColor, uv);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 c = gl_FragColor.rgb;
  float luma = dot(c, vec3(0.3, 0.59, 0.11));

  if (mode == 0) {
    vec2 e = edges(uv, 1.25);
    c = mix(saturate3(c, 1.08), c * vec3(0.2, 0.15, 0.2), max(e.x, e.y * 0.75) * 0.92);
  } else if (mode == 1) {
    vec2 e = edges(uv, 2.1);
    c = saturate3(floor(c * 7.0 + 0.5) / 7.0, 1.25);
    vec2 g = mat2(0.866, -0.5, 0.5, 0.866) * px / 6.5;
    float r = (1.0 - smoothstep(0.12, 0.62, luma)) * 0.62;
    float dotMask = 1.0 - smoothstep(r - 0.09, r + 0.09, length(fract(g) - 0.5));
    c = mix(c, c * 0.42, dotMask * step(0.06, r));
    c = mix(c, vec3(0.05, 0.04, 0.07), max(e.x, e.y));
  } else if (mode == 2) {
    c = saturate3(c, 1.06);
  } else if (mode == 3) {
    vec2 e = edges(uv, 1.7);
    vec3 paper = vec3(0.975, 0.958, 0.91) - hash(px) * 0.025;
    float scribble = 0.5 + 0.5 * sin((px.x + px.y) * 0.62 + noise(px * 0.05 + seed * 5.0) * 7.0);
    vec3 crayon = mix(paper, saturate3(c, 1.25), 0.5 + 0.22 * scribble);
    c = mix(paper, crayon, smoothstep(0.99, 0.9, luma) * 0.94);
    float hatch = smoothstep(0.62, 0.9, sin((px.x - px.y) * 0.75 + noise(px * 0.06) * 4.0)) * smoothstep(0.42, 0.14, luma);
    float line = max(e.x, e.y) * (0.72 + 0.28 * noise(px * 0.6 + seed * 20.0));
    c = mix(c, vec3(0.17, 0.16, 0.2), max(line, hatch * 0.4));
  } else if (mode == 4) {
    float d = depthAt(uv);
    float shade = 0.0;
    for (int i = 1; i <= 5; i++) {
      float dn = depthAt(uv + vec2(-1.0, 1.25) * float(i) * 1.5 * unit / res);
      shade += step(0.35, d - dn) * step(d - dn, 60.0) * 0.2;
    }
    vec2 e = edges(uv, 1.8);
    c = saturate3(floor(c * 9.0 + 0.5) / 9.0, 0.95);
    c *= 1.0 - shade * 0.36;
    c = mix(c, vec3(0.99, 0.97, 0.93), e.x * 0.85 * (1.0 - shade));
    c *= 0.93 + 0.1 * noise(px * vec2(0.9, 0.16)) + 0.05 * (hash(floor(px)) - 0.5);
  } else if (mode == 5) {
    vec2 e = edges(uv, 2.6);
    vec3 paper = vec3(0.985, 0.968, 0.93);
    float pigment = fbm(px * 0.012 + luma * 2.0);
    c = mix(saturate3(c, 1.12), paper, 0.1 + 0.34 * pigment);
    c *= 1.0 - 0.32 * max(e.x, e.y * 0.6) * (0.6 + 0.4 * noise(px * 0.08));
    c = mix(c, c * (0.88 + 0.2 * noise(px * 0.75)), 0.75);
    vec2 b = min(vUv, 1.0 - vUv) * res / unit;
    float rim = min(b.x, b.y) + (fbm(px * 0.03) - 0.5) * 34.0;
    c = mix(paper, c, smoothstep(5.0, 17.0, rim));
  } else if (mode == 6) {
    vec2 e = edges(uv, 1.1);
    c = saturate3(floor(c * 8.0 + 0.5) / 8.0, 1.12) * vec3(1.03, 0.98, 0.88);
    c = mix(c, vec3(0.27, 0.07, 0.06), max(e.x, e.y) * 0.9);
    c *= 0.95 + 0.07 * noise(px * 0.8);
    vec2 b = min(vUv, 1.0 - vUv) * res / unit;
    float m = min(b.x, b.y);
    float along = b.x < b.y ? px.y : px.x;
    vec3 gold = vec3(0.87, 0.66, 0.24);
    if (m < 28.0) {
      c = vec3(0.5, 0.09, 0.1);
      float petal = length(vec2(mod(along, 22.0) - 11.0, m - 14.0));
      if (petal < 6.6) c = gold;
      if (petal < 2.6) c = vec3(0.09, 0.32, 0.3);
      if (m < 3.5 || m > 24.5) c = gold;
    }
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export interface RigPainter {
  render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera, seed: number) => void;
  dispose: () => void;
}

export function createPainter(renderer: THREE.WebGLRenderer, finish: StyleFinish | undefined): RigPainter {
  if (!finish) return { render: (scene, camera) => renderer.render(scene, camera), dispose: () => {} };

  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const color = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const normal = new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  normal.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
  const normalMaterial = new THREE.MeshNormalMaterial();
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: color.texture },
      tNormal: { value: normal.texture },
      tDepth: { value: normal.depthTexture },
      res: { value: size },
      // Line widths are set for a 720-pixel short side and scale with the output
      unit: { value: Math.min(size.x, size.y) / 720 },
      seed: { value: 0 },
      near: { value: 0.1 },
      far: { value: 160 },
      mode: { value: MODES[finish] },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene().add(quad);
  const quadCamera = new THREE.Camera();

  return {
    render(scene, camera, seed) {
      const { background } = scene;
      renderer.setRenderTarget(color);
      renderer.render(scene, camera);
      scene.overrideMaterial = normalMaterial;
      scene.background = null;
      renderer.setRenderTarget(normal);
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
      scene.background = background;
      material.uniforms.near.value = camera.near;
      material.uniforms.far.value = camera.far;
      material.uniforms.seed.value = seed % 7;
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    },
    dispose() {
      color.dispose();
      normal.depthTexture?.dispose();
      normal.dispose();
      normalMaterial.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
