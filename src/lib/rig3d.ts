import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { heldTime, seededRandom } from "./overlays";
import { createPainter } from "./rigFinish";
import { actorStateAt } from "./scenePlan";
import type { ActorAction, AvatarSpec, Emotion, ScenePlan } from "./schemas";
import type { RigLook, StyleMeta } from "./styles";

/* -------------------------------------------------------------------------- */
/* Materials and shared shapes                                                */
/* -------------------------------------------------------------------------- */

const isRound = (look: RigLook) => look === "soft" || look === "chibi" || look === "clay" || look === "lowpoly" || look === "toon";

function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amount)));
  return `#${c.getHexString()}`;
}

function luma(hex: string): number {
  const c = new THREE.Color(hex).convertLinearToSRGB();
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
}

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, pixel = false): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (pixel) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
  }
  return tex;
}

/** Builds every shape in one art style, and remembers what it made so it can be freed. */
class Kit {
  readonly bump: THREE.CanvasTexture | null;
  private readonly materials = new Map<string, THREE.MeshPhysicalMaterial | THREE.MeshToonMaterial>();
  private readonly steps: THREE.DataTexture | null;
  private readonly pixelMap: THREE.CanvasTexture | null;

  constructor(readonly look: RigLook) {
    const rand = seededRandom("surface");
    // Three hard light steps give cel shading: shadow, base, light
    this.steps = look === "toon" ? new THREE.DataTexture(new Uint8Array([120, 120, 205, 255, 255]), 5, 1, THREE.RedFormat) : null;
    if (this.steps) {
      this.steps.minFilter = this.steps.magFilter = THREE.NearestFilter;
      this.steps.needsUpdate = true;
    }
    this.bump =
      look === "clay"
        ? canvasTexture(256, (ctx, s) => {
            ctx.fillStyle = "#808080";
            ctx.fillRect(0, 0, s, s);
            for (let i = 0; i < 46; i++) {
              // thumbprint whorls
              const x = rand() * s, y = rand() * s, r = 10 + rand() * 20;
              ctx.strokeStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "0,0,0"},0.16)`;
              for (let k = 3; k < r; k += 3.2) {
                ctx.beginPath();
                ctx.ellipse(x, y, k, k * 0.7, i, 0, Math.PI * 1.7);
                ctx.stroke();
              }
            }
          })
        : null;
    if (this.bump) this.bump.wrapS = this.bump.wrapT = THREE.RepeatWrapping;
    this.pixelMap =
      look === "voxel"
        ? canvasTexture(16, (ctx, s) => {
            for (let x = 0; x < s; x++)
              for (let y = 0; y < s; y++) {
                const v = Math.floor(226 + rand() * 29);
                ctx.fillStyle = `rgb(${v},${v},${v})`;
                ctx.fillRect(x, y, 1, 1);
              }
          }, true)
        : null;
  }

  mat(color: string, opts: { metal?: boolean; glow?: number; map?: THREE.Texture; fabric?: boolean } = {}): THREE.MeshPhysicalMaterial | THREE.MeshToonMaterial {
    const key = `${color}|${opts.metal}|${opts.glow}|${opts.map?.uuid}|${opts.fabric}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const { look } = this;
    // Inked styles need some light left in blacks, or hair and suits lose all their folds
    if (look === "toon" && luma(color) < 0.17) color = shade(color, 0.014);
    const m = look === "toon" ? new THREE.MeshToonMaterial({ color: opts.map ? "#ffffff" : color, map: opts.map ?? null, gradientMap: this.steps }) : new THREE.MeshPhysicalMaterial({
      color: opts.map ? "#ffffff" : color,
      map: opts.map ?? this.pixelMap ?? null,
      roughness: opts.metal ? 0.28 : { blocky: 0.5, voxel: 0.95, brick: 0.22, soft: 0.62, chibi: 0.38, clay: 0.86, lowpoly: 0.85, toon: 1 }[look],
      metalness: opts.metal ? 0.85 : 0,
      clearcoat: look === "brick" ? 0.9 : look === "chibi" ? 0.45 : look === "blocky" ? 0.15 : 0,
      clearcoatRoughness: 0.2,
      sheen: opts.fabric && look === "soft" ? 0.9 : 0,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color(shade(color, 0.18)),
      flatShading: look === "lowpoly",
      bumpMap: this.bump,
      bumpScale: 1.6,
    });
    if (opts.glow) {
      m.emissive = new THREE.Color(color);
      m.emissiveIntensity = opts.glow;
    }
    this.materials.set(key, m);
    return m;
  }

  /** Box-like part: rounded, sharp, or fully soft depending on the style. */
  box(w: number, h: number, d: number): THREE.BufferGeometry {
    const m = Math.min(w, h, d);
    switch (this.look) {
      case "voxel": return new THREE.BoxGeometry(w, h, d);
      case "brick": return new RoundedBoxGeometry(w, h, d, 3, m * 0.07);
      case "blocky": return new RoundedBoxGeometry(w, h, d, 4, m * 0.16);
      case "lowpoly": return new THREE.BoxGeometry(w, h, d);
      default: return new RoundedBoxGeometry(w, h, d, 5, m * 0.3);
    }
  }

  ball(r: number): THREE.BufferGeometry {
    if (this.look === "voxel") return new THREE.BoxGeometry(r * 1.7, r * 1.7, r * 1.7);
    if (this.look === "lowpoly") return new THREE.IcosahedronGeometry(r, 1);
    if (this.look === "blocky") return new RoundedBoxGeometry(r * 1.75, r * 1.75, r * 1.75, 4, r * 0.55);
    return new THREE.SphereGeometry(r, 40, 28);
  }

  limb(r: number, len: number): THREE.BufferGeometry {
    if (!isRound(this.look)) return this.box(r * 2, len, r * 2);
    if (this.look === "lowpoly") return new THREE.CylinderGeometry(r, r * 0.85, len, 7);
    return new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 1.2), 10, 24);
  }

  tube(rTop: number, rBottom: number, len: number, open = false): THREE.BufferGeometry {
    const sides = this.look === "voxel" ? 4 : this.look === "lowpoly" ? 8 : 40;
    const g = new THREE.CylinderGeometry(rTop, rBottom, len, sides, 1, open);
    if (this.look === "voxel") g.rotateY(Math.PI / 4);
    return g;
  }

  mesh(geometry: THREE.BufferGeometry, color: string, opts: Parameters<Kit["mat"]>[1] = {}): THREE.Mesh {
    const m = new THREE.Mesh(geometry, this.mat(color, opts));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

function at<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): T {
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}

/* -------------------------------------------------------------------------- */
/* Painted faces and clothing                                                 */
/* -------------------------------------------------------------------------- */

interface FaceState {
  emotion: Emotion;
  mouth: number;
  blink: boolean;
  gaze: number;
}

/** Hand-placed pixels on a 16 x 16 grid, the way block-world skins are painted. */
function drawPixelFace(ctx: CanvasRenderingContext2D, spec: AvatarSpec, f: FaceState) {
  ctx.scale(100 / 16, 100 / 16);
  const px = (c: string, x: number, y: number, w = 1, h = 1) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  const { emotion, blink } = f;
  const shadow = shade(spec.skin, -0.1);
  const brow = spec.hairStyle === "bald" ? shade(spec.skin, -0.3) : spec.hairColor;
  const wide = emotion === "surprised" || emotion === "scared";
  if (isBearded(spec)) {
    px(spec.hairColor, 0, 10, 16, 6);
    px(spec.skin, 5, 10, 6, 1);
  }
  px(shadow, 7, 9, 2, 1);
  if (spec.eyewear !== "sunglasses") {
    for (const x of [2, 10]) {
      if (blink) px(shade(spec.skin, -0.3), x, 8, 4, 1);
      else {
        const top = wide ? 6 : 7;
        px("#ffffff", x, top, 4, 9 - top);
        px(spec.eyeColor, x + (f.gaze > 0.3 ? 2 : f.gaze < -0.3 ? 0 : 1), top, 2, 9 - top);
        if (emotion === "smug" || emotion === "sad" || emotion === "sleepy") px(shadow, x, 7, 4, emotion === "sleepy" ? 2 : 1);
      }
    }
  }
  const lift = wide ? 4 : 5;
  for (const side of [0, 1]) {
    const x = side ? 10 : 2;
    const inner = side ? x : x + 3;
    const outer = side ? x + 3 : x;
    px(brow, x + 1, lift, 2, 1);
    px(brow, inner, lift + (emotion === "angry" ? 1 : emotion === "sad" || emotion === "scared" ? -1 : 0));
    px(brow, outer, lift + (emotion === "angry" ? -1 : emotion === "sad" || emotion === "scared" ? 1 : 0));
  }
  if (spec.facialHair === "mustache" || spec.facialHair === "handlebar") {
    px(spec.hairColor, 4, 10, 8, 1);
    px(spec.hairColor, 3, spec.facialHair === "handlebar" ? 9 : 11);
    px(spec.hairColor, 12, spec.facialHair === "handlebar" ? 9 : 11);
  }
  const lip = shade(spec.skin, -0.28);
  if (f.mouth > 0.1) {
    const h = f.mouth > 0.55 ? 3 : 2;
    px("#4a0f14", 5, 12, 6, h);
    px("#ffffff", 5, 12, 6, 1);
    if (h === 3) px("#d8545c", 6, 14, 4, 1);
  } else if (emotion === "happy") { px(lip, 5, 13, 6, 1); px(lip, 4, 12); px(lip, 11, 12); }
  else if (emotion === "sad" || emotion === "angry") { px(lip, 5, 12, 6, 1); px(lip, 4, 13); px(lip, 11, 13); }
  else if (wide) px("#4a0f14", 7, 12, 2, 2);
  else { px(lip, 5, 12, 6, 1); if (emotion === "smug") px(lip, 11, 11); }
  if (spec.accessories.includes("tilak")) px("#dc2626", 7, 2, 2, 2);
  if (spec.accessories.includes("bindi")) px("#dc2626", 7, 4, 2, 1);
}

function drawFace(ctx: CanvasRenderingContext2D, S: number, spec: AvatarSpec, look: RigLook, f: FaceState) {
  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.scale(S / 100, S / 100);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const { emotion, blink, gaze } = f;
  const mouth = Math.max(0, Math.min(1, f.mouth));

  if (spec.mask) {
    const eye = emotion === "angry" ? "#fb923c" : spec.eyeColor === "#3b2314" ? "#38d9f8" : spec.eyeColor;
    const eh = blink ? 1.5 : emotion === "surprised" || emotion === "scared" ? 15 : emotion === "sleepy" ? 4 : emotion === "smug" ? 6 : 10;
    ctx.shadowColor = eye;
    ctx.shadowBlur = S * 0.03;
    for (const x of [30, 70]) {
      ctx.fillStyle = "#0b1220";
      ctx.beginPath();
      ctx.roundRect(x - 13, 43 - eh / 2 - 2, 26, eh + 4, 4);
      ctx.fill();
      ctx.fillStyle = eye;
      ctx.beginPath();
      ctx.roundRect(x - 11 + gaze * 1.5, 43 - eh / 2, 22, eh, 3);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    const vh = 7 + mouth * 13;
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.roundRect(32, 72 - vh / 2, 36, vh, 3);
    ctx.fill();
    ctx.strokeStyle = mouth > 0.12 ? eye : "#64748b";
    ctx.lineWidth = 1.8;
    for (let x = 38; x <= 62; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, 73 - vh / 2);
      ctx.lineTo(x, 71 + vh / 2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (look === "voxel") {
    drawPixelFace(ctx, spec, f);
    ctx.restore();
    return;
  }

  const simple = look === "blocky" || look === "brick" || look === "lowpoly";
  const big = look === "chibi" ? 1.3 : look === "toon" ? 1.22 : look === "soft" ? 1.12 : look === "clay" ? 0.95 : 0.82;
  const wide = emotion === "surprised" || emotion === "scared" ? 1.22 : emotion === "smug" ? 0.72 : emotion === "angry" ? 0.86 : 1;
  const eyeY = 46;
  const eyeX = 20;
  const line = shade(spec.skin, -0.32);
  const brow = spec.hairStyle === "bald" || spec.hairColor === "#d4d4d8" ? shade(spec.hairColor, -0.35) : shade(spec.hairColor, -0.03);

  // Warm cheeks and soft shading give the painted face some depth
  for (const x of [22, 78]) {
    const g = ctx.createRadialGradient(x, 64, 0, x, 64, 12);
    g.addColorStop(0, `rgba(232,86,76,${emotion === "happy" ? 0.34 : 0.2})`);
    g.addColorStop(1, "rgba(232,86,76,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - 12, 52, 24, 24);
  }

  if (emotion === "angry") {
    // Going red in the face reads from any distance, even behind glasses
    const g = ctx.createRadialGradient(50, 52, 8, 50, 52, 50);
    g.addColorStop(0, "rgba(214,40,32,0.4)");
    g.addColorStop(0.7, "rgba(214,40,32,0.26)");
    g.addColorStop(1, "rgba(214,40,32,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 100, 100);
  }

  if (isBearded(spec)) {
    ctx.fillStyle = spec.hairColor;
    ctx.beginPath();
    ctx.moveTo(6, 58);
    ctx.quadraticCurveTo(14, 66, 27, 65);
    ctx.quadraticCurveTo(50, 57, 73, 65);
    ctx.quadraticCurveTo(86, 66, 94, 58);
    ctx.lineTo(92, 88);
    ctx.quadraticCurveTo(50, 116, 8, 88);
    ctx.closePath();
    ctx.fill();
  }

  if (spec.eyewear !== "sunglasses") {
    for (const side of [-1, 1]) {
      const x = 50 + side * eyeX;
      if (blink || (emotion === "happy" && mouth < 0.1 && simple)) {
        ctx.strokeStyle = "#1c1412";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        if (blink && emotion !== "happy") ctx.arc(x, eyeY - 3, 8 * big, 0.25, Math.PI - 0.25);
        else ctx.arc(x, eyeY + 4, 7 * big, Math.PI + 0.3, -0.3);
        ctx.stroke();
        continue;
      }
      const rx = 8.6 * big;
      const ry = 10.6 * big * wide;
      if (simple && look !== "blocky") {
        // Printed dot eyes with a highlight
        ctx.fillStyle = "#17110f";
        ctx.beginPath();
        ctx.ellipse(x + gaze, eyeY, 5.4, 7 * wide, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(x + gaze - 1.7, eyeY - 2.6, 1.8, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x, eyeY, rx, ry, 0, 0, Math.PI * 2);
      const white = ctx.createLinearGradient(0, eyeY - ry, 0, eyeY + ry);
      white.addColorStop(0, "#d9dde6");
      white.addColorStop(0.35, "#ffffff");
      ctx.fillStyle = white;
      ctx.fill();
      ctx.clip();
      const ir = Math.min(rx, ry) * 0.76;
      const ix = x + gaze * 2.4;
      const iy = eyeY + ry * 0.08;
      const iris = ctx.createRadialGradient(ix, iy + ir * 0.4, ir * 0.1, ix, iy, ir);
      iris.addColorStop(0, shade(spec.eyeColor, 0.24));
      iris.addColorStop(0.75, spec.eyeColor);
      iris.addColorStop(1, shade(spec.eyeColor, -0.14));
      ctx.fillStyle = iris;
      ctx.beginPath();
      ctx.arc(ix, iy, ir, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0a0706";
      ctx.beginPath();
      ctx.arc(ix, iy, ir * (emotion === "scared" ? 0.36 : 0.52), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ix - ir * 0.32, iy - ir * 0.36, ir * 0.26, 0, Math.PI * 2);
      ctx.arc(ix + ir * 0.3, iy + ir * 0.34, ir * 0.12, 0, Math.PI * 2);
      ctx.fill();
      if (emotion === "smug" || emotion === "sad" || emotion === "sleepy") {
        const lid = eyeY - ry + ry * (emotion === "sleepy" ? 1.12 : 0.62);
        ctx.fillStyle = shade(spec.skin, -0.04);
        ctx.fillRect(x - rx, eyeY - ry - 1, rx * 2, lid - (eyeY - ry) + 1);
        if (emotion === "sleepy") {
          ctx.fillStyle = "#1c1412";
          ctx.fillRect(x - rx, lid - 0.6, rx * 2, 1.7);
        }
      }
      ctx.restore();
      ctx.strokeStyle = "#1c1412";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, eyeY, rx, ry, 0, Math.PI * 1.06, Math.PI * 1.94);
      ctx.stroke();
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.ellipse(x, eyeY, rx, ry, 0, 0.25, Math.PI - 0.25);
      ctx.stroke();
    }
  }

  // Eyebrows carry most of the acting
  const framed = spec.eyewear === "glasses";
  // Brows sit above the frames so they are never hidden by them
  const by = eyeY - 16 * Math.max(0.95, big) * (wide > 1 ? 1.14 : 1) - (framed ? 5 : 0);
  const tilt = { neutral: 0, happy: -1, sad: 4.5, angry: -7.5, surprised: -1, scared: 5, smug: 0, sleepy: 3 }[emotion];
  ctx.strokeStyle = brow;
  ctx.lineWidth = (spec.facialHair === "none" ? 3 : 4.2) * (emotion === "angry" ? 1.25 : 1);
  for (const side of [-1, 1]) {
    const x = 50 + side * eyeX;
    const lift = emotion === "smug" && side === 1 ? -5 : 0;
    ctx.beginPath();
    ctx.moveTo(x - side * 8.5, by - tilt * 0.85 + lift);
    ctx.quadraticCurveTo(x, by - 3 + lift, x + side * 8.5, by + tilt * 0.55 + 1 + lift);
    ctx.stroke();
  }

  // Mouth
  const my = 76;
  const mw = { neutral: 10, happy: 15, sad: 10, angry: 12, surprised: 7, scared: 11, smug: 11, sleepy: 8 }[emotion];
  if (mouth > 0.1) {
    const mh = 3 + mouth * 13;
    const lips = new Path2D();
    if (emotion === "happy" || emotion === "neutral" || emotion === "smug") {
      lips.moveTo(50 - mw, my - 3);
      lips.quadraticCurveTo(50, my - 1, 50 + mw, my - 3);
      lips.quadraticCurveTo(50 + mw * 0.8, my + mh, 50, my + mh);
      lips.quadraticCurveTo(50 - mw * 0.8, my + mh, 50 - mw, my - 3);
    } else lips.ellipse(50, my + 1, mw * 0.9, mh * 0.75, 0, 0, Math.PI * 2);
    ctx.save();
    ctx.fillStyle = "#4a0f14";
    ctx.fill(lips);
    ctx.clip(lips);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(50 - mw, my - 6, mw * 2, 5.4);
    ctx.fillStyle = "#d8545c";
    ctx.beginPath();
    ctx.ellipse(50, my + mh + 1, mw * 0.62, mh * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.3;
    ctx.stroke(lips);
  } else {
    ctx.strokeStyle = shade(spec.skin, -0.42);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    if (emotion === "happy") ctx.arc(50, my - 10, 15, 0.42, Math.PI - 0.42);
    else if (emotion === "sad") ctx.arc(50, my + 11, 12, Math.PI + 0.55, -0.55);
    else if (emotion === "surprised") ctx.ellipse(50, my, 4.4, 5.6, 0, 0, Math.PI * 2);
    else if (emotion === "angry") { ctx.moveTo(40, my + 2); ctx.quadraticCurveTo(50, my - 4, 60, my + 2); }
    else if (emotion === "scared") { ctx.moveTo(39, my); for (let i = 1; i <= 6; i++) ctx.lineTo(39 + i * 3.7, my + (i % 2 ? -2.6 : 2.2)); }
    else if (emotion === "smug") { ctx.moveTo(42, my + 1); ctx.quadraticCurveTo(54, my + 4, 62, my - 5); }
    else { ctx.moveTo(42, my - 1); ctx.quadraticCurveTo(50, my + 3, 58, my - 1); }
    ctx.stroke();
  }

  if (spec.facialHair === "mustache" || isBearded(spec)) {
    ctx.fillStyle = spec.hairColor;
    ctx.beginPath();
    ctx.moveTo(50, 63);
    ctx.bezierCurveTo(42, 58, 32, 62, 28, 73);
    ctx.bezierCurveTo(36, 73, 44, 74, 50, 70);
    ctx.bezierCurveTo(56, 74, 64, 73, 72, 73);
    ctx.bezierCurveTo(68, 62, 58, 58, 50, 63);
    ctx.fill();
  } else if (spec.facialHair === "handlebar") {
    ctx.strokeStyle = spec.hairColor;
    ctx.lineWidth = 5.4;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(50, 67);
      ctx.bezierCurveTo(50 + s * 12, 65, 50 + s * 19, 76, 50 + s * 28, 68);
      ctx.quadraticCurveTo(50 + s * 34, 61, 50 + s * 29, 57);
      ctx.stroke();
    }
  }
  if (spec.accessories.includes("tilak")) {
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.ellipse(50, 24, 1.8, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (spec.accessories.includes("bindi")) {
    ctx.fillStyle = "#c81e1e";
    ctx.beginPath();
    ctx.arc(50, 30, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function isBearded(spec: AvatarSpec): boolean {
  return spec.facialHair === "beard" || spec.facialHair === "long-beard";
}

/** Front of the torso: plackets, lapels, zips, embroidery and weave. */
function drawOutfit(ctx: CanvasRenderingContext2D, S: number, spec: AvatarSpec, wrap: boolean) {
  const base = spec.topColor;
  // Trim has to stay readable even when it was described in nearly the same colour as the cloth
  const near = Math.abs(luma(base) - luma(spec.topAccentColor)) < 0.09;
  const accent = near ? shade(spec.topAccentColor, luma(base) > 0.4 ? -0.24 : 0.24) : spec.topAccentColor;
  ctx.fillStyle = spec.vestColor ?? base;
  ctx.fillRect(0, 0, S, S);
  const rand = seededRandom(`${base}${spec.topStyle}`);
  // Fine weave
  ctx.globalAlpha = 0.035;
  for (let i = 0; i < S; i += Math.max(2, S / 170)) {
    ctx.fillStyle = rand() > 0.5 ? "#ffffff" : "#000000";
    ctx.fillRect(i, 0, S / 400 + 0.5, S);
    ctx.fillRect(0, i, S, S / 400 + 0.5);
  }
  ctx.globalAlpha = 1;
  ctx.save();
  // On wrapped (round) torsos only the middle third faces the camera
  if (wrap) {
    ctx.translate(S * 0.33, 0);
    ctx.scale((S * 0.34) / 100, S / 100);
  } else ctx.scale(S / 100, S / 100);
  const dark = shade(base, -0.12);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const buttons = (x: number, from: number, to: number, n: number, color: string) => {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, from + ((to - from) * i) / Math.max(1, n - 1), 2, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  if (spec.vestColor) {
    // The garment underneath shows through the open front
    ctx.beginPath();
    ctx.moveTo(26, -2); ctx.lineTo(74, -2); ctx.lineTo(62, 46); ctx.lineTo(62, 102); ctx.lineTo(38, 102); ctx.lineTo(38, 46);
    ctx.closePath();
    ctx.fillStyle = base;
    ctx.fill();
    ctx.strokeStyle = shade(spec.vestColor, luma(spec.vestColor) > 0.3 ? -0.14 : 0.12);
    ctx.lineWidth = 2.4;
    ctx.stroke();
    buttons(67, 52, 90, 4, accent);
  }
  switch (spec.topStyle) {
    case "kurta":
      ctx.fillStyle = shade(base, 0.05);
      ctx.fillRect(43, 0, 14, 62);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.7;
      ctx.strokeRect(43, -4, 14, 66);
      for (let y = 6; y < 60; y += 7) {
        ctx.beginPath();
        ctx.moveTo(43, y); ctx.lineTo(39, y + 3.5); ctx.lineTo(43, y + 7);
        ctx.moveTo(57, y); ctx.lineTo(61, y + 3.5); ctx.lineTo(57, y + 7);
        ctx.stroke();
      }
      buttons(50, 9, 52, 4, accent);
      break;
    case "hoodie":
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(22, 94); ctx.lineTo(30, 62); ctx.lineTo(70, 62); ctx.lineTo(78, 94);
      ctx.closePath();
      ctx.fillStyle = shade(base, -0.05);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(41, 2); ctx.lineTo(39, 34); ctx.moveTo(59, 2); ctx.lineTo(61, 30);
      ctx.stroke();
      break;
    case "suit":
    case "jacket":
      ctx.fillStyle = spec.topStyle === "suit" ? "#f8fafc" : accent;
      ctx.beginPath();
      ctx.moveTo(31, 0); ctx.lineTo(69, 0); ctx.lineTo(56, spec.topStyle === "suit" ? 62 : 100); ctx.lineTo(44, spec.topStyle === "suit" ? 62 : 100);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = dark;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(50 + s * 19, 0); ctx.lineTo(50 + s * 33, 15); ctx.lineTo(50 + s * 26, 22); ctx.lineTo(50 + s * 30, 27); ctx.lineTo(50 + s * 6, 63); ctx.lineTo(50 + s * 10, 34);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = spec.accessoryColor;
      ctx.beginPath();
      ctx.moveTo(74, 28); ctx.lineTo(84, 28); ctx.lineTo(81, 21); ctx.lineTo(78, 26); ctx.lineTo(75, 20);
      ctx.fill();
      buttons(50, 72, 88, 2, shade(base, -0.24));
      break;
    case "armor":
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = shade(base, 0.09 - i * 0.05);
        ctx.beginPath();
        ctx.roundRect(12 + i * 4, 8 + i * 29, 76 - i * 8, 26, 5);
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      buttons(20, 14, 76, 3, accent);
      buttons(80, 14, 76, 3, accent);
      break;
    case "saree":
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(62, 0); ctx.lineTo(96, 0); ctx.lineTo(38, 100); ctx.lineTo(0, 100);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.moveTo(67, 0); ctx.lineTo(91, 0); ctx.lineTo(33, 100); ctx.lineTo(5, 100);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 9; i++) buttons(72 - i * 7.4, 8 + i * 11, 0, 1, accent);
      break;
    case "shirt":
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(45, 12); ctx.lineTo(45, 101); ctx.moveTo(55, 12); ctx.lineTo(55, 101);
      ctx.stroke();
      buttons(50, 24, 92, 5, "#f8fafc");
      ctx.beginPath();
      ctx.roundRect(66, 38, 20, 20, 2);
      ctx.stroke();
      ctx.fillStyle = accent;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(50, 9); ctx.lineTo(50 + s * 11, 23); ctx.lineTo(50 + s * 26, 0); ctx.lineTo(50 + s * 14, -2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    case "dress":
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(50, 0, 20, 0, Math.PI);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillRect(0, 82, 100, 8);
      break;
    default:
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(50, -2, 17, 0, Math.PI);
      ctx.stroke();
      if (!spec.accessories.includes("lanyard")) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.roundRect(24, 40, 52, 13, 2);
        ctx.fill();
      }
  }
  if (spec.accessories.includes("tie")) {
    ctx.fillStyle = spec.accessoryColor;
    ctx.beginPath();
    ctx.moveTo(45, 0); ctx.lineTo(55, 0); ctx.lineTo(53, 8); ctx.lineTo(57, 48); ctx.lineTo(50, 57); ctx.lineTo(43, 48); ctx.lineTo(47, 8);
    ctx.fill();
  }
  if (spec.accessories.includes("lanyard")) {
    ctx.strokeStyle = spec.accessoryColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(34, 0); ctx.lineTo(50, 44); ctx.lineTo(66, 0);
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.roundRect(41, 44, 18, 24, 2);
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.fillRect(45, 48, 10, 9);
    ctx.fillRect(44, 60, 12, 2);
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Characters                                                                 */
/* -------------------------------------------------------------------------- */

interface Pose {
  armLx: number; armRx: number; armLz: number; armRz: number; elbowL: number; elbowR: number;
  legL: number; legR: number; kneeL: number; kneeR: number;
  y: number; lean: number; roll: number; yaw: number; headX: number; headY: number; headZ: number;
}
const REST: Pose = {
  armLx: 0, armRx: 0, armLz: 0.09, armRz: 0.09, elbowL: 0.14, elbowR: 0.14, legL: 0, legR: 0, kneeL: 0, kneeR: 0,
  y: 0, lean: 0, roll: 0, yaw: 0, headX: 0, headY: 0, headZ: 0,
};

/** Arms and legs: positive x swings forward. */
function poseFor(action: ActorAction, t: number, mouth: number, ph: number): Pose {
  const s = Math.sin;
  const breathe = s(t * 2.1 + ph);
  const idle: Pose = {
    ...REST, armLz: 0.1 + breathe * 0.015, armRz: 0.1 + breathe * 0.015, y: breathe * 0.012, headY: s(t * 0.7 + ph) * 0.12,
    headZ: s(t * 0.53 + ph) * 0.03, roll: s(t * 0.8 + ph) * 0.012,
  };
  switch (action) {
    case "talk": {
      const g = 0.45 + mouth * 0.6;
      return { ...idle, armRx: 0.55 + s(t * 3.3 + ph) * 0.35 * g, elbowR: 0.95 + s(t * 4.1) * 0.35 * g, armRz: 0.2 + s(t * 2.3) * 0.1, armLx: 0.25 + s(t * 2.7 + 1.4) * 0.22 * g, elbowL: 0.6, headX: -mouth * 0.07 + s(t * 2.9) * 0.05, headY: s(t * 1.7 + ph) * 0.13, headZ: s(t * 2.2) * 0.06, y: mouth * 0.05 };
    }
    case "walk": {
      const a = s(t * 6.6 + ph);
      return { ...idle, legL: a * 0.6, legR: -a * 0.6, kneeL: Math.max(0, -Math.cos(t * 6.6 + ph)) * 0.7, kneeR: Math.max(0, Math.cos(t * 6.6 + ph)) * 0.7, armLx: -a * 0.55, armRx: a * 0.55, elbowL: 0.35, elbowR: 0.35, y: Math.abs(Math.cos(t * 6.6 + ph)) * 0.09, roll: a * 0.03, lean: 0.05, headY: 0 };
    }
    case "run": {
      const a = s(t * 11 + ph);
      return { ...idle, legL: a * 1.05, legR: -a * 1.05, kneeL: 0.35 + Math.max(0, -Math.cos(t * 11 + ph)) * 1.1, kneeR: 0.35 + Math.max(0, Math.cos(t * 11 + ph)) * 1.1, armLx: -a * 1.1, armRx: a * 1.1, elbowL: 1.4, elbowR: 1.4, y: Math.abs(Math.cos(t * 11 + ph)) * 0.24, lean: 0.24, headX: -0.12, headY: 0 };
    }
    case "wave": return { ...idle, armRz: 2.55 + s(t * 9) * 0.3, elbowR: 0.25, headZ: 0.09, y: Math.abs(s(t * 4.5)) * 0.04 };
    case "jump": {
      const p = (t * 1.25 + ph * 0.1) % 1;
      const air = Math.max(0, s(Math.min(1, Math.max(0, (p - 0.22) / 0.6)) * Math.PI));
      const crouch = p < 0.22 ? s((p / 0.22) * Math.PI) : p > 0.82 ? s(((p - 0.82) / 0.18) * Math.PI) * 0.8 : 0;
      return { ...idle, y: air * 1.15 - crouch * 0.28, legL: crouch * 0.55 + air * 0.3, legR: crouch * 0.55 - air * 0.25, kneeL: crouch * 1.1 + air * 0.6, kneeR: crouch * 1.1 + air * 0.3, armLz: 0.2 + air * 2.1, armRz: 0.2 + air * 2.1, armLx: -crouch * 0.6, armRx: -crouch * 0.6, lean: crouch * 0.2 };
    }
    case "dance": {
      const b = t * 7.4 + ph;
      return { ...idle, armLz: 1.4 + s(b) * 0.9, armRz: 1.4 - s(b) * 0.9, elbowL: 0.9 + s(b * 2) * 0.4, elbowR: 0.9 - s(b * 2) * 0.4, legL: Math.max(0, s(b)) * 0.55, legR: Math.max(0, -s(b)) * 0.55, kneeL: Math.max(0, s(b)) * 0.9, kneeR: Math.max(0, -s(b)) * 0.9, y: Math.abs(s(b)) * 0.17, roll: s(b) * 0.12, yaw: s(b / 2) * 0.4, headZ: -s(b) * 0.14 };
    }
    case "point": return { ...idle, armRx: 1.5 + s(t * 2.4) * 0.05, armRz: 0.32, elbowR: 0.03, armLz: 0.5, elbowL: 1.5, lean: 0.07, headX: -mouth * 0.05, headZ: -0.04 };
    case "cheer": return { ...idle, armLz: 2.6 + s(t * 10) * 0.18, armRz: 2.6 - s(t * 10) * 0.18, y: Math.abs(s(t * 6.6)) * 0.34, headX: -0.18, kneeL: 0.12, kneeR: 0.12 };
    case "sit": return { ...idle, legL: 1.5, legR: 1.5, kneeL: 1.5, kneeR: 1.5, armLx: 0.55, armRx: 0.55, elbowL: 0.7, elbowR: 0.7, y: -0.72 + breathe * 0.01 };
    case "look-up": return { ...idle, headX: -0.5, lean: -0.05, armLx: 0.15, armRx: 0.9 + breathe * 0.03, elbowR: 1.1 };
    case "scared": { const j = s(t * 38 + ph) * 0.022; return { ...idle, armLx: 1.15 + j, armRx: 1.15 - j, armLz: -0.18, armRz: -0.18, elbowL: 1.75, elbowR: 1.75, lean: -0.13, roll: j, headX: 0.08, headY: j * 2, kneeL: 0.3, kneeR: 0.3, legL: 0.16, legR: 0.16, y: -0.05 }; }
    case "hold": return { ...idle, armLx: 0.95 + breathe * 0.03, armRx: 0.95 + breathe * 0.03, armLz: -0.16, armRz: -0.16, elbowL: 0.72, elbowR: 0.72, headX: 0.16 };
    case "phone-call": return { ...idle, armRx: 1.25 + breathe * 0.03, armRz: 0.62, elbowR: 2.25, armLx: 0.2 + mouth * 0.25, elbowL: 0.5, headZ: 0.1 + s(t * 1.9) * 0.03, headX: -mouth * 0.06 };
    case "laugh": { const h = Math.abs(s(t * 9.5 + ph)); return { ...idle, armLx: 0.75, armRx: 0.75, armLz: -0.22, armRz: -0.22, elbowL: 1.35, elbowR: 1.35, lean: s(t * 1.7 + ph) * 0.14, headX: -0.24 + h * 0.13, headZ: s(t * 2.3 + ph) * 0.12, y: h * 0.07, roll: s(t * 1.3 + ph) * 0.05 }; }
    default: return idle;
  }
}

function mixPose(a: Pose, b: Pose, k: number): Pose {
  if (k >= 1) return b;
  const out = { ...b };
  for (const key of Object.keys(b) as Array<keyof Pose>) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

export interface CharacterRig {
  root: THREE.Group;
  height: number;
  /** Arm-to-arm width at rest */
  width: number;
  headY: number;
  hands: THREE.Group;
  update: (t: number, state: ReturnType<typeof actorStateAt>, mouth: number, gaze: number) => void;
}

function faceController(look: RigLook, spec: AvatarSpec) {
  const size = look === "voxel" ? 64 : 768;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (look === "voxel") {
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
  }
  let last = "";
  const layer = { map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false };
  const material = look === "toon" ? new THREE.MeshToonMaterial(layer) : new THREE.MeshStandardMaterial({ ...layer, roughness: 0.55 });
  if (spec.mask) {
    material.emissiveMap = tex;
    material.emissive = new THREE.Color("#ffffff");
    material.emissiveIntensity = 0.75;
  }
  return {
    material,
    set(f: FaceState) {
      const key = `${f.emotion}|${Math.round(f.mouth * 10)}|${f.blink}|${Math.round(f.gaze * 8)}`;
      if (key === last) return;
      last = key;
      drawFace(ctx, size, spec, look, f);
      tex.needsUpdate = true;
    },
  };
}

const blinkAt = (t: number, ph: number) => (t + ph * 1.37) % 3.4 > 3.27 || (t + ph * 0.71) % 8.9 > 8.78;

function addHair(kit: Kit, head: THREE.Group, spec: AvatarSpec, hx: number, hy: number, hz: number, round: boolean): THREE.Object3D[] {
  const swinging: THREE.Object3D[] = [];
  const style = spec.hairStyle;
  if (style === "bald" || spec.headwear === "turban" || spec.headwear === "hood") {
    if (style !== "braid" && style !== "long") return swinging;
  }
  const c = spec.hairColor;
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, color = c) => {
    const m = at(kit.mesh(g, color, { fabric: true }), x, y, z, rx, ry, rz);
    m.scale.set(sx, sy, sz);
    head.add(m);
    return m;
  };
  if (style === "sides") {
    for (const s of [-1, 1]) {
      add(kit.ball(hx * 0.36), s * hx * 0.98, hy * 0.16, -hz * 0.12);
      add(kit.ball(hx * 0.28), s * hx * 0.92, -hy * 0.14, -hz * 0.34);
    }
    return swinging;
  }
  if (style === "curly") {
    const rand = seededRandom("curls");
    for (let i = 0; i < 46; i++) {
      const u = i / 46;
      const phi = Math.acos(1 - 1.12 * u);
      const th = i * 2.39996;
      const y = Math.cos(phi);
      const z = Math.sin(phi) * Math.sin(th);
      if (z > 0.35 && y < 0.62) continue;
      add(kit.ball(hx * (0.27 + rand() * 0.1)), Math.sin(phi) * Math.cos(th) * hx * 1.02, y * hy * 1.02 + hy * 0.06, z * hz * 1.02);
    }
    return swinging;
  }

  if (kit.look === "brick") {
    // Moulded hairpiece that snaps over the stud
    add(new THREE.CylinderGeometry(hx * 0.98, hx * 1.13, hy * 0.62, 48), 0, hy * 0.86, 0);
    add(new THREE.CylinderGeometry(hx * 1.13, hx * 1.13, hy * 1.35, 40, 1, false, Math.PI * 0.62, Math.PI * 0.76), 0, hy * 0.12, -0.02);
    for (let i = 0; i < 5; i++) {
      const a = -0.9 + i * 0.44;
      add(kit.box(hx * 0.52, hy * (0.42 + (i % 2) * 0.1), 0.2), Math.sin(a) * hx * 1.03, hy * 0.6, Math.cos(a) * hx * 1.03, 0, a, 0.14);
    }
  } else if (round) {
    const seg = kit.look === "lowpoly" ? 11 : 48;
    const cap = add(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.6), 0, Math.PI * 2, 0, Math.PI * 0.53), 0, hy * 0.05, -hz * 0.05, -0.6);
    const puff = kit.look === "lowpoly" ? 1.2 : 1.11;
    cap.scale.set(hx * puff, hy * (puff + 0.03), hz * puff);
    // Two more shells tilted either way make a side parting with a real hairline
    for (const [roll, grow, pitch] of [[-0.3, 0.018, -0.5], [0.36, 0.034, -0.62]] as const) {
      const sweep = add(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.6), 0, Math.PI * 2, 0, Math.PI * 0.5), 0, hy * 0.05, -hz * 0.05, pitch, 0, roll);
      sweep.scale.set(hx * (puff + grow), hy * (puff + 0.03 + grow), hz * (puff + grow));
    }
    if (!["bald", "sides"].includes(style)) for (const s of [-1, 1]) add(kit.ball(1), s * hx * 0.98, hy * 0.08, hz * 0.16, 0, 0, s * 0.05, hx * 0.12, hy * 0.3, hz * 0.17);
  } else {
    const top = kit.look === "voxel" ? 0.16 : 0.24;
    add(kit.box(hx * 2.14, top * 1.7, hz * 2.14), 0, hy + top * 0.42, 0);
    add(kit.box(hx * 2.14, hy * 1.3, 0.2), 0, hy * 0.42, -hz - 0.02);
    for (const s of [-1, 1]) add(kit.box(0.17, hy * 0.74, hz * 1.5), s * (hx + 0.02), hy * 0.7, -hz * 0.22);
    for (let i = 0; i < 4; i++) add(kit.box(hx * 0.54, hy * (0.34 + (i % 2) * 0.13), 0.2), -hx * 0.76 + i * hx * 0.505, hy * 0.88, hz + 0.02, 0, 0, 0.09);
  }

  if (style === "spiky" && round && kit.look !== "lowpoly") {
    // Thick swept tufts read as tousled hair on smooth characters
    const rand = seededRandom("tufts");
    for (let ring = 0; ring < 3; ring++) {
      const n = [9, 7, 3][ring];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ring * 0.4;
        const r = [0.8, 0.5, 0.14][ring];
        const tuft = add(kit.ball(1), Math.cos(a) * hx * r, hy * (1.24 - r * 0.62), Math.sin(a) * hz * r, 0, 0, 0, hx * 0.24, hy * (0.3 + rand() * 0.1), hx * 0.19);
        tuft.rotation.set(Math.sin(a) * r * 1.1 + (rand() - 0.3) * 0.5, 0, -Math.cos(a) * r * 1.1 - 0.35 - rand() * 0.4);
      }
    }
  } else if (style === "spiky") {
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2;
      const r = i % 2 ? 0.55 : 0.88;
      const spike = add(new THREE.ConeGeometry(hx * 0.24, hy * 0.66, kit.look === "voxel" ? 4 : 10), Math.cos(a) * hx * r, hy * (1.18 - r * 0.24), Math.sin(a) * hz * r);
      spike.rotation.set(Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65);
    }
  }
  if (style === "bob" || style === "long") {
    const drop = style === "bob" ? 1.15 : 2.3;
    if (round) {
      add(kit.ball(1), 0, -hy * (drop * 0.35 - 0.2), -hz * 0.5, 0, 0, 0, hx * 1.02, hy * drop * 0.62, hz * 0.62);
      for (const s of [-1, 1]) add(kit.limb(hx * 0.2, hy * drop * 0.95), s * hx * 0.96, -hy * drop * 0.2, hz * 0.02, 0, 0, s * 0.06);
    } else {
      add(kit.box(hx * 2.1, hy * drop, 0.32), 0, hy * 0.6 - (hy * drop) / 2, -hz - 0.04);
      for (const s of [-1, 1]) add(kit.box(0.2, hy * drop * 0.8, hz * 0.9), s * (hx + 0.05), hy * 0.7 - hy * drop * 0.4, -hz * 0.3);
    }
  }
  if (style === "bun") {
    add(kit.ball(hx * 0.48), 0, hy * 1.12, -hz * 0.55);
    const band = add(new THREE.TorusGeometry(hx * 0.3, 0.05, 10, 26), 0, hy * 0.92, -hz * 0.47, 1.2, 0, 0, 1, 1, 1, spec.accessoryColor);
    band.castShadow = false;
  }
  if (style === "braid") {
    // Worn forward over the shoulder, so this identity detail is visible from the front
    const braid = at(new THREE.Group(), hx * (round ? 0.84 : 1.04), -hy * 0.3, hz * 0.2);
    for (let i = 0; i < 7; i++) {
      const k = 1 - i * 0.055;
      const m = at(kit.mesh(kit.ball(hx * 0.21 * k), c, { fabric: true }), i % 2 ? 0.045 : -0.045, -i * hx * 0.27, Math.min(3, i) * hz * 0.17);
      m.scale.y = 1.15;
      braid.add(m);
    }
    braid.add(at(kit.mesh(new THREE.TorusGeometry(hx * 0.15, 0.05, 10, 22), spec.accessoryColor, { metal: true }), 0, -hx * 1.74, hz * 0.51, Math.PI / 2));
    braid.add(at(kit.mesh(kit.ball(hx * 0.16), c), 0, -hx * 1.98, hz * 0.52));
    head.add(braid);
    swinging.push(braid);
  }
  return swinging;
}

function addHeadwear(kit: Kit, head: THREE.Group, spec: AvatarSpec, hx: number, hy: number, hz: number, round: boolean) {
  const c = spec.headwearColor;
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, opts = {}, color = c) => {
    const m = at(kit.mesh(g, color, opts), x, y, z, rx, ry, rz);
    head.add(m);
    return m;
  };
  if (spec.headwear === "turban") {
    if (!round) hx = hz = hx * 1.24;
    for (let i = 0; i < 5; i++) {
      const m = add(new THREE.TorusGeometry(hx * (0.95 - i * 0.12), hx * 0.26, 14, 44), 0, hy * (0.62 + i * 0.15), -hz * 0.05, Math.PI / 2 + (i % 2 ? 0.16 : -0.13), 0, i * 0.5, { fabric: true }, i % 2 ? shade(c, -0.05) : c);
      m.scale.y = hz / hx;
    }
    add(kit.ball(hx * 0.62), 0, hy * 1.22, 0, 0, 0, 0, { fabric: true });
    add(kit.ball(hx * 0.15), 0, hy * 0.86, hz * 1.17, 0, 0, 0, { metal: true }, spec.accessoryColor);
  } else if (spec.headwear === "hood") {
    if (round) {
      const m = add(new THREE.SphereGeometry(1, 48, 32, Math.PI * 0.82, Math.PI * 1.36), 0, 0.02, -hz * 0.06, 0, 0, 0, { fabric: true });
      m.scale.set(hx * 1.22, hy * 1.24, hz * 1.24);
      (m.material as THREE.Material).side = THREE.DoubleSide;
    } else {
      add(kit.box(hx * 2.5, 0.3, hz * 2.45), 0, hy + 0.13, -0.04, 0, 0, 0, { fabric: true });
      add(kit.box(hx * 2.5, hy * 2.2, 0.3), 0, 0, -hz - 0.1, 0, 0, 0, { fabric: true });
      for (const s of [-1, 1]) add(kit.box(0.27, hy * 2.2, hz * 2.4), s * (hx + 0.12), 0, -0.04, 0, 0, 0, { fabric: true });
    }
  } else if (spec.headwear === "crown") {
    add(kit.tube(hx * 0.82, hx * 0.76, hy * 0.42, true), 0, hy * 1.12, 0, 0, 0, 0, { metal: true }, "#f5b301");
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add(new THREE.ConeGeometry(hx * 0.15, hy * 0.36, 6), Math.cos(a) * hx * 0.79, hy * 1.46, Math.sin(a) * hx * 0.79, 0, 0, 0, { metal: true }, "#f5b301");
    }
  } else if (spec.headwear === "cap" || spec.headwear === "hat") {
    const dome = round ? new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2) : kit.box(2, 0.62, 2);
    const m = add(dome, 0, round ? hy * 0.4 : hy + 0.14, 0, 0, 0, 0, { fabric: true });
    m.scale.set(hx * 1.13, round ? hy * 0.92 : 1, hz * 1.13);
    if (spec.headwear === "cap") add(kit.box(hx * 1.55, 0.11, hz * 0.95), 0, round ? hy * 0.45 : hy * 0.88, hz * 1.38, 0.13, 0, 0, {}, shade(c, -0.07));
    else add(kit.tube(hx * 1.75, hx * 1.75, 0.1), 0, round ? hy * 0.44 : hy * 0.94, 0);
  }
}

function buildHuman(kit: Kit, spec: AvatarSpec, ph: number): CharacterRig {
  const { look } = kit;
  const round = isRound(look);
  const metal = spec.creature === "robot";
  const chibi = look === "chibi";
  const build = { child: 0.8, slim: 0.96, average: 1, large: 1.05 }[spec.build];
  const girth = { child: 0.96, slim: 0.84, average: 1, large: 1.26 }[spec.build];
  const legLen = chibi ? 0.95 : round ? 1.75 : 1.75;
  const torsoH = chibi ? 1.15 : round ? 1.72 : 1.85;
  const torsoW = (chibi ? 1.15 : round ? 1.42 : 1.86) * girth;
  const torsoD = (chibi ? 0.95 : round ? 0.95 : 0.98) * girth;
  const limbR = (chibi ? 0.21 : round ? 0.215 : 0.43) * (round ? Math.sqrt(girth) : 1);
  const armLen = chibi ? 0.98 : round ? 1.6 : 1.8;
  const headScale = chibi ? 1.55 : look === "soft" || look === "toon" ? 1.12 : look === "clay" ? 1.1 : 1;
  const childHead = spec.build === "child" ? 1.16 : 1;
  const [hx, hy, hz] = (look === "blocky" ? [0.7, 0.66, 0.66] : look === "voxel" ? [0.8, 0.8, 0.8] : look === "brick" ? [0.64, 0.64, 0.64] : [0.74, 0.8, 0.74]).map((v) => v * headScale * childHead);

  const root = new THREE.Group();
  const body = new THREE.Group();
  const hips = at(new THREE.Group(), 0, legLen, 0);
  root.add(body);
  body.add(hips);

  /* Torso */
  const outfit = canvasTexture(look === "voxel" ? 32 : 768, (ctx, s) => drawOutfit(ctx, s, spec, round), look === "voxel");
  const cloth = { fabric: true, metal: metal || spec.topStyle === "armor" };
  const torsoColor = spec.vestColor ?? spec.topColor;
  let torso: THREE.Mesh;
  if (round) {
    const pts = ([[0.4, 0], [0.47, 0.05], [0.445, 0.3], [0.46, 0.55], [0.5, 0.78], [0.46, 0.92], [0.3, 0.99], [0.16, 1.03]] as const).map(([r, y]) => new THREE.Vector2(r * torsoW, y * torsoH));
    const smooth = look === "lowpoly" ? pts : new THREE.SplineCurve(pts).getPoints(28);
    torso = kit.mesh(new THREE.LatheGeometry(smooth, look === "lowpoly" ? 9 : 56, Math.PI), torsoColor, { ...cloth, map: outfit });
    torso.scale.z = torsoD / torsoW;
  } else {
    const plain = kit.mat(torsoColor, cloth);
    const front = kit.mat(torsoColor, { ...cloth, map: outfit });
    const g = look === "brick" ? kit.tube(torsoW * 0.5, torsoW * 0.66, torsoH) : kit.box(torsoW, torsoH, torsoD);
    if (look === "brick") {
      const trapezoid = new THREE.CylinderGeometry(torsoW * 0.56, torsoW * 0.72, torsoH, 4, 1);
      trapezoid.rotateY(Math.PI / 4);
      torso = new THREE.Mesh(trapezoid, plain);
      torso.scale.z = torsoD / torsoW;
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(torsoW * 0.86, torsoH * 0.96), front);
      const tilt = Math.atan(((0.72 - 0.56) * torsoW * Math.SQRT1_2 * (torsoD / torsoW)) / torsoH);
      at(decal, 0, torsoH / 2, 0.64 * torsoW * Math.SQRT1_2 * (torsoD / torsoW) + 0.012, -tilt);
      hips.add(decal);
      g.dispose();
    } else torso = new THREE.Mesh(g, [plain, plain, plain, plain, front, plain]);
    torso.position.y = torsoH / 2;
  }
  torso.castShadow = torso.receiveShadow = true;
  hips.add(torso);

  /* Skirted garments */
  const skirtLen = { kurta: 0.95, dress: 1.2, saree: legLen * 0.96, armor: 0.42, jacket: 0.24, suit: 0.22, hoodie: 0.12, tshirt: 0.08, shirt: 0.08 }[spec.topStyle] * (chibi ? 0.62 : 1);
  if (skirtLen > 0.2) {
    const flare = spec.topStyle === "dress" ? 1.42 : spec.topStyle === "kurta" ? 1.16 : 1.08;
    const skirt = round
      ? kit.mesh(new THREE.CylinderGeometry(torsoW * 0.47, torsoW * 0.47 * flare, skirtLen, look === "lowpoly" ? 9 : 48, 1, true), spec.topColor, cloth)
      : kit.mesh(new RoundedBoxGeometry(torsoW * 1.06, skirtLen + 0.3, torsoD * 1.1, 2, look === "voxel" ? 0.001 : 0.05), spec.topColor, cloth);
    if (round) {
      skirt.scale.z = torsoD / torsoW + 0.06;
      (skirt.material as THREE.Material).side = THREE.DoubleSide;
    }
    hips.add(at(skirt, 0, -skirtLen / 2 + (round ? 0.06 : 0.21), 0));
    if (["kurta", "dress", "saree"].includes(spec.topStyle)) {
      const hem = round
        ? kit.mesh(new THREE.TorusGeometry(torsoW * 0.47 * flare, 0.035, 8, 48), spec.topAccentColor)
        : kit.mesh(kit.box(torsoW * 1.07, 0.09, torsoD * 1.12), spec.topAccentColor);
      if (round) {
        hem.rotation.x = Math.PI / 2;
        hem.scale.y = torsoD / torsoW + 0.06;
      }
      hem.position.y = -skirtLen + 0.07;
      hips.add(hem);
    }
  }

  /* Limbs */
  const sleeve = spec.topStyle === "tshirt" || spec.topStyle === "dress" || spec.topStyle === "saree" ? 0.45 : 1;
  const skin = metal ? "#aeb9c7" : spec.skin;
  const makeLimb = (len: number, r: number, upper: string, lower: string, end: THREE.Object3D, leg = false) => {
    const pivot = new THREE.Group();
    const joint = at(new THREE.Group(), 0, -len / 2, 0);
    if (round) {
      pivot.add(at(kit.mesh(kit.limb(r, len / 2 + r * 0.9), upper, { fabric: true, metal }), 0, -len / 4, 0));
      const reach = leg ? len / 2 - r * 0.2 : len / 2 + r * 0.7;
      joint.add(at(kit.mesh(kit.limb(r * 0.93, reach), lower, { fabric: upper === lower, metal }), 0, leg ? -len / 2 + r * 0.6 + reach / 2 : -len / 4, 0));
    } else if (upper === lower) {
      pivot.add(at(kit.mesh(kit.box(r * 2, len, r * 2), upper, { fabric: true, metal }), 0, -len / 2, 0));
    } else {
      pivot.add(at(kit.mesh(kit.box(r * 2, len, r * 2), lower, { metal }), 0, -len / 2, 0));
      pivot.add(at(kit.mesh(kit.box(r * 2.08, len * 0.45, r * 2.08), upper, { fabric: true, metal }), 0, -len * 0.21, 0));
    }
    end.position.y = -len / 2;
    if (!round) end.position.y = -len;
    (round ? joint : pivot).add(end);
    pivot.add(joint);
    return { pivot, joint };
  };
  const hand = () => {
    const g = new THREE.Group();
    if (look === "brick") {
      const claw = kit.mesh(new THREE.TorusGeometry(0.21, 0.09, 14, 28, Math.PI * 1.5), skin);
      g.add(at(claw, 0, -0.17, 0.06, Math.PI / 2, 0, Math.PI * 0.75));
    } else if (round) {
      const palm = kit.mesh(kit.ball(limbR * 1.12), skin, { metal });
      palm.scale.set(0.68, 1.1, 0.95);
      g.add(palm);
      if (look !== "lowpoly" && !chibi) {
        for (let i = 0; i < 3; i++) g.add(at(kit.mesh(kit.limb(limbR * 0.3, limbR * 1.15), skin, { metal }), 0, -limbR * 1.15, (i - 1) * limbR * 0.55));
        g.add(at(kit.mesh(kit.limb(limbR * 0.29, limbR * 0.95), skin, { metal }), 0, -limbR * 0.3, limbR * 0.95, -0.75));
      }
    } else g.add(at(kit.mesh(kit.box(limbR * 1.98, 0.3, limbR * 1.98), skin, { metal }), 0, 0.12, 0));
    return g;
  };
  const shoe = () => {
    const g = new THREE.Group();
    if (round) {
      const m = kit.mesh(kit.ball(limbR * 1.35), spec.shoeColor, { metal });
      m.scale.set(0.9, 0.68, 1.45);
      g.add(at(m, 0, limbR * 0.86, limbR * 0.5));
    } else g.add(at(kit.mesh(kit.box(limbR * 2.06, 0.32, limbR * 2.25), spec.shoeColor, { metal }), 0, 0.15, 0.05));
    return g;
  };
  const armR = round ? limbR * 0.86 : limbR * (look === "voxel" ? 0.86 : 0.9);
  const shoulderX = round ? torsoW * 0.47 : torsoW / 2 + armR * 1.02;
  const armColor = sleeve < 1 ? skin : spec.topColor;
  const armL = makeLimb(armLen, armR, spec.topColor, armColor, hand());
  const armRt = makeLimb(armLen, armR, spec.topColor, armColor, hand());
  const shoulderY = torsoH - (round ? 0.24 : armR + 0.03);
  hips.add(at(armL.pivot, -shoulderX, shoulderY, 0), at(armRt.pivot, shoulderX, shoulderY, 0));
  if (!round) for (const a of [armL, armRt]) a.pivot.children.forEach((c) => { if (c !== a.joint) c.position.y += armR; });
  const legR = round ? limbR * 1.12 : (torsoW / 4) * 0.98;
  const bare = spec.topStyle === "dress";
  const legLeft = makeLimb(legLen, legR, bare ? skin : spec.bottomColor, bare ? skin : spec.bottomColor, shoe(), true);
  const legRight = makeLimb(legLen, legR, bare ? skin : spec.bottomColor, bare ? skin : spec.bottomColor, shoe(), true);
  const hipX = round ? torsoW * 0.22 : torsoW / 4;
  hips.add(at(legLeft.pivot, -hipX, 0.04, 0), at(legRight.pivot, hipX, 0.04, 0));

  /* Head */
  const neck = at(new THREE.Group(), 0, torsoH, 0);
  hips.add(neck);
  if (round) neck.add(at(kit.mesh(kit.tube(0.19 * headScale, 0.24 * headScale, 0.4), skin, { metal }), 0, 0.06, 0));
  const head = at(new THREE.Group(), 0, hy + (round ? 0.12 : 0.05), 0);
  neck.add(head);
  const faceSkin = spec.mask ? (metal ? "#b8c4d2" : "#b9c3cf") : spec.skin;
  const face = faceController(look, spec);
  if (round) {
    const skull = kit.mesh(look === "lowpoly" ? new THREE.IcosahedronGeometry(1, 2) : new THREE.SphereGeometry(1, 64, 48), faceSkin, { metal: spec.mask });
    skull.scale.set(hx, hy, hz);
    head.add(skull);
    const patch = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 48, Math.PI / 2 - 0.98, 1.96, Math.PI / 2 - 0.86, 1.72), face.material);
    patch.scale.set(hx * 1.014, hy * 1.014, hz * 1.02).multiplyScalar(look === "lowpoly" ? 1.006 : 1);
    patch.receiveShadow = true;
    head.add(patch);
    if (!spec.mask) {
      const nose = kit.mesh(kit.ball(hx * 0.115), shade(spec.skin, -0.02));
      head.add(at(nose, 0, -hy * 0.14, hz * 1.02));
      for (const s of [-1, 1]) {
        const ear = kit.mesh(kit.ball(hx * 0.2), spec.skin);
        ear.scale.set(0.5, 1, 0.8);
        head.add(at(ear, s * hx * 1.0, -hy * 0.03, 0));
      }
    }
  } else if (look === "brick") {
    head.add(kit.mesh(new THREE.CylinderGeometry(hx, hx, hy * 1.8, 56), faceSkin, { metal: spec.mask }));
    head.add(at(kit.mesh(new THREE.CylinderGeometry(hx * 0.5, hx * 0.5, 0.2, 32), faceSkin), 0, hy, 0));
    head.add(new THREE.Mesh(new THREE.CylinderGeometry(hx * 1.008, hx * 1.008, hy * 1.8, 48, 1, true, -0.95, 1.9), face.material));
  } else {
    head.add(kit.mesh(look === "blocky" ? new RoundedBoxGeometry(hx * 2, hy * 2, hz * 2, 8, hx * 0.36) : kit.box(hx * 2, hy * 2, hz * 2), faceSkin, { metal: spec.mask }));
    head.add(at(new THREE.Mesh(new THREE.PlaneGeometry(hx * 1.86, hy * 1.86), face.material), 0, -0.02, hz + 0.008));
  }
  const swinging = spec.creature === "robot" ? [] : addHair(kit, head, spec, hx, hy, hz, round || look === "brick");
  addHeadwear(kit, head, spec, hx, hy, hz, round || look === "brick");
  if (metal) {
    head.add(at(kit.mesh(kit.tube(0.035, 0.035, 0.5), "#94a3b8", { metal: true }), 0, hy + 0.22, 0));
    head.add(at(kit.mesh(new THREE.SphereGeometry(0.1, 20, 16), spec.accessoryColor, { glow: 1.6 }), 0, hy + 0.5, 0));
  }

  /* Eyewear */
  if (spec.eyewear !== "none" && !spec.mask) {
    const zf = hz * (round || look === "brick" ? 0.99 : 1) + 0.07;
    const y = hy * 0.07;
    const dx = hx * 0.36;
    const rim = spec.eyewear === "sunglasses" ? "#d4a017" : "#27272a";
    for (const s of [-1, 1]) {
      const tilt = round || look === "brick" ? s * 0.33 : 0;
      const lensZ = zf - (tilt ? 0.05 : 0);
      if (spec.eyewear === "sunglasses") {
        const lens = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshPhysicalMaterial({ color: "#0b0b10", roughness: 0.06, clearcoat: 1, metalness: 0.3 }));
        lens.scale.set(hx * 0.31, hx * 0.235, 0.05);
        head.add(at(lens, s * dx, y, lensZ, 0, tilt));
      }
      const ring = kit.mesh(new THREE.TorusGeometry(hx * 0.3, 0.032, 10, 36), rim, { metal: true });
      ring.scale.y = spec.eyewear === "sunglasses" ? 0.74 : 1;
      head.add(at(ring, s * dx, y, lensZ + 0.01, 0, tilt));
      const from = new THREE.Vector3(s * (dx + hx * 0.27), y, lensZ - (tilt ? 0.09 : 0));
      const to = new THREE.Vector3(s * hx * 1.05, y, hz * (round || look === "brick" ? 0.1 : -0.1));
      const mid = !round && look !== "brick" ? new THREE.Vector3(s * hx * 1.05, y, lensZ) : from.clone().lerp(to, 0.5).setX(s * hx * 0.98).setZ(hz * 0.62);
      for (const [a, b] of [[from, mid], [mid, to]]) {
        const bar = kit.mesh(new THREE.CylinderGeometry(0.026, 0.026, a.distanceTo(b) + 0.03, 8), rim, { metal: true });
        bar.position.copy(a).lerp(b, 0.5);
        bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        head.add(bar);
      }
    }
    head.add(at(kit.mesh(kit.box(hx * 0.2, 0.045, 0.045), rim, { metal: true }), 0, y + 0.03, zf + 0.03));
  }

  if (spec.facialHair === "long-beard") {
    const beard = round
      ? kit.mesh(kit.ball(1), spec.hairColor, { fabric: true })
      : kit.mesh(kit.box(hx * 1.25, hy * 0.8, 0.26), spec.hairColor, { fabric: true });
    if (round) beard.scale.set(hx * 0.5, hy * 0.62, hx * 0.3);
    head.add(at(beard, 0, -hy * (round ? 1.02 : 1.12), round ? hx * 0.62 : hx * 0.86, round ? -0.12 : 0));
  }

  /* Accessories */
  const front = round ? torsoD * 0.5 : torsoD / 2;
  if (spec.accessories.includes("chain")) {
    const ring = kit.mesh(new THREE.TorusGeometry(torsoW * 0.27, 0.045, 12, 48, Math.PI), spec.accessoryColor, { metal: true });
    hips.add(at(ring, 0, torsoH * 0.9, front * (round ? 0.88 : 1) + 0.05, round ? -0.12 : 0, 0, Math.PI));
    hips.add(at(kit.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 28), spec.accessoryColor, { metal: true }), 0, torsoH * 0.9 - torsoW * 0.29, front * (round ? 0.98 : 1) + 0.09, Math.PI / 2));
  }
  let scarfTail: THREE.Object3D | null = null;
  if (spec.accessories.includes("scarf")) {
    const wrap = kit.mesh(new THREE.TorusGeometry(round ? 0.36 * headScale : hx * 0.86, 0.17, 14, 40), spec.accessoryColor, { fabric: true });
    hips.add(at(wrap, 0, torsoH + 0.05, 0.02, Math.PI / 2 + 0.1));
    scarfTail = at(new THREE.Group(), torsoW * 0.2, torsoH, front * 0.92 + 0.08);
    scarfTail.add(at(kit.mesh(kit.box(0.32, torsoH * 0.62, 0.09), spec.accessoryColor, { fabric: true }), 0, -torsoH * 0.31, 0));
    hips.add(scarfTail);
  }
  let cape: THREE.Mesh | null = null;
  if (spec.accessories.includes("cape")) {
    const g = new THREE.PlaneGeometry(torsoW * 1.45, legLen + torsoH * 0.94, 12, 18);
    g.translate(0, -(legLen + torsoH * 0.94) / 2, 0);
    const color = spec.headwear === "hood" ? spec.headwearColor : spec.accessoryColor;
    cape = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color, side: THREE.DoubleSide, roughness: 0.8, sheen: 0.6, sheenColor: new THREE.Color(shade(color, 0.2)), flatShading: look === "lowpoly" }));
    cape.castShadow = cape.receiveShadow = true;
    hips.add(at(cape, 0, torsoH * 0.97, -front - 0.1));
    for (const s of [-1, 1]) hips.add(at(kit.mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 24), "#cbd5e1", { metal: true }), s * torsoW * 0.36, torsoH * 0.9, front * 0.86 + 0.04, Math.PI / 2));
  }
  if (spec.accessories.includes("backpack")) {
    hips.add(at(kit.mesh(kit.box(torsoW * 0.72, torsoH * 0.72, 0.5), spec.accessoryColor, { fabric: true }), 0, torsoH * 0.52, -front - 0.24));
    for (const s of [-1, 1]) hips.add(at(kit.mesh(kit.box(0.13, torsoH * 0.62, 0.05), shade(spec.accessoryColor, -0.1)), s * torsoW * 0.27, torsoH * 0.64, front * (round ? 0.93 : 1) + 0.03));
  }
  if (spec.accessories.includes("earrings")) for (const s of [-1, 1]) head.add(at(kit.mesh(new THREE.SphereGeometry(0.07, 16, 12), spec.accessoryColor, { metal: true }), s * hx * 1.06, -hy * 0.36, 0.02));

  const hands = at(new THREE.Group(), 0, torsoH * 0.42, front + armLen * 0.62);
  hands.visible = false;
  hips.add(hands);
  // Things carried in one hand hang from a pivot in the palm that is kept level while the arm moves
  const palmY = round ? -armLen / 2 - limbR * 0.45 : -armLen * 0.97;
  let mug: THREE.Group | null = null;
  if (spec.accessories.includes("mug")) {
    mug = at(new THREE.Group(), 0, palmY, armR * (round ? 1.15 : 1.5));
    const cup = buildProp(kit, "cup", "#f8fafc", Math.random).group;
    cup.scale.setScalar(1.12);
    cup.rotation.y = Math.PI;
    mug.add(at(cup, 0, -0.26, 0.06));
    (round ? armL.joint : armL.pivot).add(mug);
  }
  const phone = at(new THREE.Group(), 0, palmY, armR * 0.9);
  phone.add(kit.mesh(kit.box(0.3, 0.62, 0.07), "#18181b"));
  phone.add(at(kit.mesh(kit.box(0.26, 0.54, 0.02), "#7dd3fc", { glow: 0.5 }), 0, 0, 0.04));
  phone.visible = false;
  (round ? armRt.joint : armRt.pivot).add(phone);
  root.scale.setScalar(build);

  const capeBase = cape ? (cape.geometry.attributes.position.array as Float32Array).slice() : null;
  return {
    root,
    height: (legLen + torsoH + hy * 2 + 0.2) * build,
    width: Math.max((shoulderX + armR) * 2 + 0.35, hx * 2.3) * build,
    headY: (legLen + torsoH + hy + 0.1) * build,
    hands,
    update(t, state, mouth, gaze) {
      const from = poseFor(state.previousAction, t, mouth, ph);
      const p = mixPose(from, poseFor(state.action, t, mouth, ph), state.blend);
      if (mug && state.action !== "cheer" && state.action !== "run") {
        // The mug hand stays bent in front of the chest whatever the other arm does
        p.armLx = 0.42 + p.armLx * 0.12;
        p.armLz = 0.14;
        p.elbowL = 1.22;
      }
      body.position.y = p.y;
      hips.rotation.set(p.lean, p.yaw, p.roll);
      armL.pivot.rotation.set(-p.armLx, 0, -p.armLz);
      armRt.pivot.rotation.set(-p.armRx, 0, p.armRz);
      armL.joint.rotation.x = -p.elbowL;
      armRt.joint.rotation.x = -p.elbowR;
      legLeft.pivot.rotation.x = -p.legL - p.lean;
      legRight.pivot.rotation.x = -p.legR - p.lean;
      legLeft.joint.rotation.x = p.kneeL;
      legRight.joint.rotation.x = p.kneeR;
      neck.rotation.set(p.headX, p.headY, p.headZ);
      hands.visible = state.action === "hold" && state.blend > 0.5;
      phone.visible = state.action === "phone-call";
      if (mug) mug.rotation.set(p.armLx + (round ? p.elbowL : 0) - p.lean, 0, p.armLz);
      const sway = Math.sin(t * 2.4 + ph) * 0.07 + p.roll * 1.5 - p.headZ * 0.6;
      swinging.forEach((o) => o.rotation.set(-p.headX * 0.7 + Math.abs(p.y) * 0.25, 0, sway));
      if (scarfTail) scarfTail.rotation.set(-0.06 - Math.abs(p.y) * 0.4, 0, sway * 0.7);
      if (cape && capeBase) {
        const pos = cape.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = capeBase[i * 3], y = capeBase[i * 3 + 1];
          const k = Math.min(1, -y / 2.6);
          pos.setZ(i, -k * 0.45 - k * (0.16 * Math.sin(t * 2.6 + x * 2 + y * 1.4) + 0.1 * Math.sin(x * 6)) - Math.abs(x) * -0.12);
        }
        pos.needsUpdate = true;
        cape.geometry.computeVertexNormals();
      }
      const laughing = state.action === "laugh";
      face.set({ emotion: state.emotion, mouth: laughing ? Math.max(mouth, 0.45 + 0.4 * Math.abs(Math.sin(t * 9.5 + ph))) : mouth, blink: laughing || blinkAt(t, ph), gaze });
    },
  };
}

function buildCreature(kit: Kit, spec: AvatarSpec, ph: number): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const face = faceController(kit.look, { ...spec, facialHair: "none", mask: false });
  const color = spec.topColor;
  const light = shade(color, 0.16);
  const addFace = (parent: THREE.Object3D, r: number, z: number) => {
    const boxy = kit.look === "voxel" || kit.look === "blocky";
    const m = new THREE.Mesh(boxy ? new THREE.PlaneGeometry(r * 1.6, r * 1.6) : new THREE.SphereGeometry(r * 1.015, 40, 40, Math.PI / 2 - 0.9, 1.8, Math.PI / 2 - 0.8, 1.6), face.material);
    parent.add(at(m, 0, 0, boxy ? r * (kit.look === "voxel" ? 0.86 : 0.885) + z : z));
  };
  const legs: THREE.Group[] = [];
  const wings: THREE.Group[] = [];
  const head = new THREE.Group();
  const fish = spec.creature === "fish";
  const flying = spec.creature === "flyer" || fish;

  if (fish) {
    const belly = kit.mesh(kit.ball(0.72), color, { fabric: true });
    belly.scale.set(0.92, 0.95, 1.25);
    body.add(at(belly, 0, 0, -0.18));
    addFace(body, 0.72, 0);
    const fin = (w: number, h: number, c: string) => {
      const m = kit.mesh(kit.ball(1), c);
      m.scale.set(w, h, 0.07);
      return m;
    };
    const edge = shade(color, -0.12);
    for (const s of [-1, 1]) {
      const w = at(new THREE.Group(), s * 0.6, -0.08, -0.05);
      w.add(at(fin(0.42, 0.24, edge), s * 0.36, -0.06, 0, 0, 0, s * -0.35));
      body.add(w);
      wings.push(w);
    }
    body.add(at(fin(0.5, 0.42, edge), 0, 0.72, -0.35, 0, Math.PI / 2, 0));
    // The tail is turned a little so it can be seen from the front
    for (const s of [-1, 1]) body.add(at(fin(0.62, 0.26, edge), 0.62, s * 0.3 + 0.1, -1.05, 0, -0.5, s * 0.65));
    body.position.y = 2.3;
  } else if (flying) {
    const glow = kit.mesh(kit.ball(0.5), spec.accessoryColor, { glow: 0.55 });
    body.add(glow);
    head.add(new THREE.Group());
    addFace(body, 0.5, 0);
    const lamp = new THREE.PointLight(spec.accessoryColor, 14, 8, 1.7);
    body.add(lamp);
    for (const s of [-1, 1]) {
      const w = at(new THREE.Group(), s * 0.34, 0.24, -0.16);
      const mat = new THREE.MeshPhysicalMaterial({ color: "#fff6d6", transparent: true, opacity: 0.62, roughness: 0.2, side: THREE.DoubleSide, emissive: new THREE.Color(spec.accessoryColor), emissiveIntensity: 0.35 });
      for (const [len, rz] of [[0.72, 0.5], [0.5, -0.35]] as const) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mat);
        m.scale.set(len * 0.62, len * 0.34, 0.03);
        w.add(at(m, s * len * 0.6, rz * 0.35, 0, 0, 0, s * rz));
      }
      body.add(w);
      wings.push(w);
      body.add(at(kit.mesh(kit.tube(0.02, 0.02, 0.42), shade(color, -0.3)), s * 0.16, 0.62, 0.1, 0.2, 0, -s * 0.35));
      body.add(at(kit.mesh(new THREE.SphereGeometry(0.06, 14, 10), spec.accessoryColor, { glow: 1 }), s * 0.24, 0.82, 0.15));
    }
    body.position.y = 2.6;
  } else if (spec.creature === "bird") {
    const chest = kit.mesh(kit.ball(0.9), color, { fabric: true });
    chest.scale.set(0.95, 1.08, 1);
    body.add(at(chest, 0, 1.35, 0));
    const belly = kit.mesh(kit.ball(0.7), light, { fabric: true });
    belly.scale.set(0.85, 1, 0.72);
    body.add(at(belly, 0, 1.22, 0.42));
    body.add(at(head, 0, 2.45, 0.12));
    head.add(kit.mesh(kit.ball(0.66), color, { fabric: true }));
    addFace(head, 0.66, 0);
    head.add(at(kit.mesh(new THREE.ConeGeometry(0.17, 0.44, 12), "#f59e0b"), 0, -0.1, 0.8, Math.PI / 2));
    for (let i = 0; i < 3; i++) head.add(at(kit.mesh(new THREE.ConeGeometry(0.08, 0.42, 8), shade(color, -0.1)), (i - 1) * 0.12, 0.74, -0.05, -0.3, 0, (1 - i) * 0.35));
    for (const s of [-1, 1]) {
      const w = at(new THREE.Group(), s * 0.8, 1.72, 0);
      const m = kit.mesh(kit.ball(0.62), shade(color, -0.08), { fabric: true });
      m.scale.set(0.26, 1.05, 0.72);
      w.add(at(m, s * 0.05, -0.48, -0.08));
      body.add(w);
      wings.push(w);
      const leg = at(new THREE.Group(), s * 0.3, 0.52, 0.05);
      leg.add(at(kit.mesh(kit.tube(0.05, 0.05, 0.5), "#f59e0b"), 0, -0.24, 0));
      leg.add(at(kit.mesh(kit.box(0.3, 0.08, 0.42), "#f59e0b"), 0, -0.49, 0.1));
      body.add(leg);
      legs.push(leg);
    }
    body.add(at(kit.mesh(kit.box(0.5, 0.12, 0.95), shade(color, -0.12)), 0, 1.15, -1.05, 0.45));
  } else {
    const trunk = kit.mesh(kit.limb(0.62, 2.1), color, { fabric: true });
    body.add(at(trunk, 0, 1.55, -0.45, Math.PI / 2));
    body.add(at(head, 0, 2.45, 0.85));
    head.add(kit.mesh(kit.ball(0.78), color, { fabric: true }));
    addFace(head, 0.78, 0);
    const snout = kit.mesh(kit.ball(0.34), light, { fabric: true });
    snout.scale.set(1.1, 0.72, 0.8);
    head.add(at(snout, 0, -0.24, 0.72));
    head.add(at(kit.mesh(kit.ball(0.11), "#1c1412"), 0, -0.1, 1.0));
    for (const s of [-1, 1]) {
      const ear = kit.mesh(new THREE.ConeGeometry(0.25, 0.55, kit.look === "voxel" ? 4 : 18), shade(color, -0.08), { fabric: true });
      head.add(at(ear, s * 0.46, 0.76, -0.05, 0, 0, -s * 0.25));
      for (const z of [0.35, -1.2]) {
        const leg = at(new THREE.Group(), s * 0.4, 1.25, z);
        leg.add(at(kit.mesh(kit.limb(0.2, 1.2), shade(color, -0.05), { fabric: true }), 0, -0.58, 0));
        leg.add(at(kit.mesh(kit.ball(0.24), light, { fabric: true }), 0, -1.08, 0.08));
        body.add(leg);
        legs.push(leg);
      }
    }
    const tail = at(new THREE.Group(), 0, 1.85, -1.5);
    tail.add(at(kit.mesh(kit.limb(0.13, 1.1), color, { fabric: true }), 0, 0.42, -0.24, -0.5));
    body.add(tail);
    wings.push(tail);
    if (spec.accessories.includes("scarf") || spec.accessories.includes("chain")) head.add(at(kit.mesh(new THREE.TorusGeometry(0.52, 0.1, 12, 36), spec.accessoryColor), 0, -0.68, -0.15, Math.PI / 2 - 0.35));
  }
  if (spec.headwear === "crown") {
    // Birds and beasts wear the crown on their head, a fish on its back
    const [top, r] = fish ? [0.78, 0.34] : spec.creature === "bird" ? [0.62, 0.36] : [0.8, 0.4];
    const holder = flying ? body : head;
    holder.add(at(kit.mesh(kit.tube(r, r * 0.94, 0.22), spec.headwearColor, { metal: true }), 0, top, 0));
    for (let i = 0; i < 6; i++) holder.add(at(kit.mesh(new THREE.ConeGeometry(0.09, 0.26, 8), spec.headwearColor, { metal: true }), Math.cos((i / 6) * 6.283) * r * 0.88, top + 0.22, Math.sin((i / 6) * 6.283) * r * 0.88));
  }
  const baseY = body.position.y;
  const small = flying ? 0.95 : 0.9;
  root.scale.setScalar(small);
  const hands = at(new THREE.Group(), 0, 1.2, 1.4);
  hands.visible = false;
  body.add(hands);
  return {
    root,
    height: (flying ? 3.5 : 3.4) * small,
    width: 2.9 * small,
    headY: (fish ? 2.3 : flying ? 2.6 : 2.45) * small,
    hands,
    update(t, state, mouth, gaze) {
      const moving = state.action === "walk" || state.action === "run";
      const lively = moving || ["dance", "cheer", "jump"].includes(state.action);
      const speed = state.action === "run" ? 13 : 8;
      const a = Math.sin(t * speed + ph);
      if (flying) {
        body.position.set(Math.sin(t * 1.3 + ph) * 0.22, baseY + Math.sin(t * 2.1 + ph) * 0.2 + (lively ? Math.abs(a) * 0.3 : 0), 0);
        body.rotation.z = Math.sin(t * 1.7) * 0.12;
        wings.forEach((w, i) => (w.rotation.y = (i ? 1 : -1) * (0.35 + Math.sin(t * (fish ? 7 : 46)) * 0.55)));
      } else {
        body.position.y = baseY + (lively ? Math.abs(a) * (state.action === "walk" ? 0.09 : 0.42) : Math.sin(t * 2.2 + ph) * 0.02);
        body.rotation.z = lively ? a * 0.05 : 0;
        legs.forEach((l, i) => (l.rotation.x = moving ? (i % 3 === 0 ? a : -a) * 0.7 : 0));
        if (spec.creature === "bird") wings.forEach((w, i) => (w.rotation.z = (i ? 1 : -1) * (lively ? 0.7 + a * 0.6 : 0.08 + Math.sin(t * 2) * 0.03)));
        else wings.forEach((w) => (w.rotation.z = Math.sin(t * (state.emotion === "happy" ? 11 : 4)) * 0.45));
        head.rotation.set((state.action === "look-up" ? -0.4 : 0) - mouth * 0.1 + Math.sin(t * 1.9 + ph) * 0.04, Math.sin(t * 0.9 + ph) * 0.18, Math.sin(t * 1.3 + ph) * 0.09);
      }
      hands.visible = state.action === "hold";
      face.set({ emotion: state.emotion, mouth, blink: blinkAt(t, ph), gaze });
    },
  };
}

function buildCharacter(kit: Kit, spec: AvatarSpec, ph: number): CharacterRig {
  return spec.creature === "human" || spec.creature === "robot" ? buildHuman(kit, spec, ph) : buildCreature(kit, spec, ph);
}

/* -------------------------------------------------------------------------- */
/* Sets, props and light                                                      */
/* -------------------------------------------------------------------------- */

const SKY = {
  dawn: { top: "#6f9fd8", mid: "#f3c6b0", low: "#ffe6c4", sun: "#ffd2a0", power: 2.5, ambient: 1.0, fog: "#f1cdb8" },
  day: { top: "#3f9df0", mid: "#8fcdf8", low: "#dff3ff", sun: "#fff4de", power: 3.2, ambient: 1.35, fog: "#cfe9fb" },
  sunset: { top: "#3d3f86", mid: "#ee7f5c", low: "#ffc67a", sun: "#ffab66", power: 3.0, ambient: 0.85, fog: "#e79a78" },
  night: { top: "#070c22", mid: "#17234e", low: "#33437a", sun: "#9fb8ff", power: 1.15, ambient: 0.6, fog: "#1a2650" },
} as const;

type Setting = ScenePlan["setting"];
const INDOOR = new Set<Setting["kind"]>(["office", "home", "school", "shop", "stage"]);

function buildTree(kit: Kit, rand: () => number, color: string): THREE.Group {
  const g = new THREE.Group();
  const h = 2.2 + rand() * 1.6;
  g.add(at(kit.mesh(kit.tube(0.22, 0.32, h), "#7a4e2a"), 0, h / 2, 0));
  const leaf = [color, shade(color, 0.05), shade(color, -0.05)];
  if (kit.look === "lowpoly") {
    for (let i = 0; i < 3; i++) g.add(at(kit.mesh(new THREE.ConeGeometry(1.6 - i * 0.38, 1.7, 7), leaf[i]), 0, h + i * 0.95, 0, 0, rand() * 3));
  } else if (isRound(kit.look)) {
    for (let i = 0; i < 9; i++) g.add(at(kit.mesh(kit.ball(0.75 + rand() * 0.45), leaf[i % 3], { fabric: true }), (rand() - 0.5) * 2, h + 0.5 + rand() * 1.5, (rand() - 0.5) * 2));
  } else {
    g.add(at(kit.mesh(kit.box(2.6, 1.3, 2.6), leaf[0]), 0, h + 0.4, 0));
    g.add(at(kit.mesh(kit.box(1.8, 1.1, 1.8), leaf[1]), 0.1, h + 1.5, 0));
    g.add(at(kit.mesh(kit.box(1, 0.7, 1), leaf[2]), 0, h + 2.3, 0));
  }
  return g;
}

function facadeTexture(base: string, lit: boolean, rand: () => number, pixel: boolean) {
  return canvasTexture(pixel ? 64 : 512, (ctx, s) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, s, s);
    ctx.globalAlpha = 0.1;
    for (let y = 0; y < s; y += s / 26) {
      ctx.fillStyle = rand() > 0.5 ? "#000" : "#fff";
      ctx.fillRect(0, y, s, s / 90);
    }
    ctx.globalAlpha = 1;
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) {
        const x = s * (0.1 + c * 0.3), y = s * (0.08 + r * 0.31), w = s * 0.2, h = s * 0.21;
        const on = lit && rand() > 0.35;
        ctx.fillStyle = shade(base, 0.14);
        ctx.fillRect(x - s * 0.018, y - s * 0.018, w + s * 0.036, h + s * 0.036);
        ctx.fillStyle = on ? "#ffd27a" : lit ? "#28324f" : "#9fcbe8";
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = shade(base, 0.1);
        ctx.fillRect(x + w * 0.46, y, w * 0.08, h);
        ctx.fillRect(x, y + h * 0.46, w, h * 0.08);
        ctx.fillStyle = shade(base, -0.13);
        ctx.fillRect(x - s * 0.03, y + h + s * 0.012, w + s * 0.06, s * 0.022);
      }
  }, pixel);
}

function buildProp(kit: Kit, type: ScenePlan["props"][number]["type"], color: string, rand: () => number): { group: THREE.Group; size: number } {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, c: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, opts: Parameters<Kit["mat"]>[1] = {}) => g.add(at(kit.mesh(geo, c, opts), x, y, z, rx, ry, rz));
  switch (type) {
    case "table":
      add(kit.box(3, 0.18, 1.5), color, 0, 1.75, 0);
      for (const x of [-1.3, 1.3]) for (const z of [-0.58, 0.58]) add(kit.box(0.16, 1.7, 0.16), shade(color, -0.1), x, 0.85, z);
      return { group: g, size: 3 };
    case "chair":
      add(kit.box(1.2, 0.16, 1.2), color, 0, 1.05, 0);
      add(kit.box(1.2, 1.4, 0.16), color, 0, 1.8, -0.55);
      for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) add(kit.box(0.13, 1, 0.13), shade(color, -0.12), x, 0.5, z);
      return { group: g, size: 1.3 };
    case "lamp": {
      add(kit.tube(0.35, 0.42, 0.14), "#334155", 0, 0.07, 0);
      add(kit.tube(0.06, 0.06, 3.3), "#334155", 0, 1.7, 0);
      add(kit.ball(0.34), "#ffe0a0", 0, 3.45, 0, 0, 0, 0, { glow: 1.6 });
      const l = new THREE.PointLight(color, 16, 9, 1.7);
      l.position.y = 3.45;
      g.add(l);
      return { group: g, size: 0.9 };
    }
    case "lantern": {
      add(kit.tube(0.2, 0.42, 0.24), shade(color, -0.2), 0, 0.98, 0, 0, 0, 0, { metal: true });
      add(kit.tube(0.36, 0.36, 0.7), color, 0, 0.52, 0, 0, 0, 0, { glow: 1.1 });
      add(kit.tube(0.42, 0.36, 0.14), shade(color, -0.2), 0, 0.1, 0, 0, 0, 0, { metal: true });
      for (let i = 0; i < 6; i++) add(kit.box(0.045, 0.72, 0.045), shade(color, -0.25), Math.cos((i / 6) * 6.283) * 0.37, 0.52, Math.sin((i / 6) * 6.283) * 0.37, 0, 0, 0, { metal: true });
      add(new THREE.TorusGeometry(0.19, 0.03, 8, 24), shade(color, -0.2), 0, 1.24, 0, 0, 0, 0, { metal: true });
      const l = new THREE.PointLight(color, 18, 8, 1.7);
      l.position.y = 0.55;
      g.add(l);
      return { group: g, size: 0.8 };
    }
    case "tree": g.add(buildTree(kit, rand, color)); return { group: g, size: 2.4 };
    case "rock":
      for (let i = 0; i < 3; i++) add(kit.look === "voxel" ? kit.box(1, 0.8, 1) : new THREE.DodecahedronGeometry(0.6 - i * 0.13, 0), i ? shade(color, -0.05 * i) : color, i * 0.6 - 0.4, 0.35 - i * 0.05, (rand() - 0.5) * 0.8, rand(), rand(), 0);
      return { group: g, size: 1.6 };
    case "car":
      add(kit.box(3.7, 0.85, 1.7), color, 0, 0.85, 0);
      add(kit.box(2, 0.8, 1.5), shade(color, 0.06), -0.15, 1.6, 0);
      add(kit.box(1.78, 0.56, 1.54), "#aee1f7", -0.15, 1.62, 0);
      for (const x of [-1.15, 1.15]) for (const z of [-0.84, 0.84]) {
        add(kit.tube(0.42, 0.42, 0.26), "#18181b", x, 0.42, z, Math.PI / 2);
        add(kit.tube(0.2, 0.2, 0.28), "#d4d4d8", x, 0.42, z, Math.PI / 2, 0, 0, { metal: true });
      }
      for (const z of [-0.58, 0.58]) add(kit.ball(0.15), "#fff3c4", 1.85, 0.92, z, 0, 0, 0, { glow: 1 });
      return { group: g, size: 3.8 };
    case "book":
      add(kit.box(0.8, 0.16, 1.05), color, 0, 0.1, 0);
      add(kit.box(0.74, 0.11, 1.07), "#fdf6e3", 0.045, 0.1, 0);
      return { group: g, size: 0.9 };
    case "cup":
      add(kit.tube(0.25, 0.19, 0.46), color, 0, 0.24, 0);
      add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 28), "#8a4b1f", 0, 0.46, 0);
      add(new THREE.TorusGeometry(0.14, 0.04, 10, 24), color, 0.26, 0.26, 0);
      return { group: g, size: 0.6 };
    case "ball": add(new THREE.SphereGeometry(0.42, 36, 24), color, 0, 0.42, 0); add(new THREE.TorusGeometry(0.42, 0.022, 8, 48), "#ffffff", 0, 0.42, 0, 0.4); return { group: g, size: 0.9 };
    case "flower":
      for (let k = 0; k < 4; k++) {
        const x = (rand() - 0.5) * 0.9, z = (rand() - 0.5) * 0.7, h = 0.5 + rand() * 0.4;
        add(kit.tube(0.03, 0.04, h), "#3f8a3a", x, h / 2, z);
        for (let i = 0; i < 6; i++) add(kit.ball(0.11), color, x + Math.cos(i * 1.047) * 0.13, h, z + Math.sin(i * 1.047) * 0.13);
        add(kit.ball(0.09), "#facc15", x, h + 0.05, z);
      }
      return { group: g, size: 1 };
    case "sign":
      add(kit.box(0.16, 2.2, 0.16), "#7a4e2a", 0, 1.1, 0);
      add(kit.box(1.9, 0.95, 0.14), color, 0, 2.05, 0.1);
      add(kit.box(1.7, 0.75, 0.04), shade(color, 0.12), 0, 2.05, 0.18);
      return { group: g, size: 1.9 };
    case "computer":
      add(kit.box(1.35, 0.9, 0.08), "#1f2937", 0, 0.72, -0.3, -0.16);
      add(kit.box(1.22, 0.76, 0.02), "#7dd3fc", 0, 0.72, -0.245, -0.16, 0, 0, { glow: 0.55 });
      add(kit.box(1.35, 0.08, 0.9), "#374151", 0, 0.26, 0.15);
      return { group: g, size: 1.4 };
    case "bench":
      add(kit.box(3, 0.14, 0.9), color, 0, 1.02, 0);
      add(kit.box(3, 0.62, 0.12), color, 0, 1.62, -0.42);
      for (const x of [-1.25, 1.25]) add(kit.box(0.16, 1, 0.84), "#374151", x, 0.5, 0);
      return { group: g, size: 3 };
    case "boat":
      add(kit.box(2.6, 0.5, 1.1), color, 0, 0.42, 0);
      for (const s of [-1, 1]) add(new THREE.ConeGeometry(0.62, 1.1, 4), color, s * 1.65, 0.46, 0, 0, Math.PI / 4, -s * Math.PI / 2);
      add(new THREE.ConeGeometry(0.8, 1.7, 4), shade(color, -0.03), 0, 1.45, 0, 0, Math.PI / 4);
      return { group: g, size: 3 };
    default:
      add(kit.box(1.1, 1.1, 1.1), color, 0, 0.55, 0);
      add(kit.box(1.13, 0.16, 1.13), shade(color, 0.12), 0, 0.85, 0);
      return { group: g, size: 1.2 };
  }
}

function buildSet(kit: Kit, scene: THREE.Scene, plan: ScenePlan, rand: () => number, halfStage: number): (t: number) => void {
  const { kind, time, primaryColor: main, accentColor: accent } = plan.setting;
  const sky = SKY[time];
  const night = time === "night";
  const indoor = INDOOR.has(kind);
  const pixel = kit.look === "voxel";
  const animated: Array<(t: number) => void> = [];

  const space = kind === "space";
  const backdrop = canvasTexture(1024, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    if (space) { g.addColorStop(0, "#050414"); g.addColorStop(0.6, "#1b1247"); g.addColorStop(1, "#4a1f6b"); }
    else { g.addColorStop(0, sky.top); g.addColorStop(0.55, sky.mid); g.addColorStop(0.8, sky.low); }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    if (night || space) for (let i = 0; i < 330; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.75})`;
      ctx.beginPath();
      ctx.arc(rand() * s, rand() * s * (space ? 1 : 0.66), 0.5 + rand() * 1.5, 0, 6.3);
      ctx.fill();
    }
  });
  scene.background = backdrop;
  if (!space) scene.fog = new THREE.Fog(sky.fog, 26, 82);

  /* Light */
  const insideDim = indoor ? 0.62 : 1;
  scene.add(new THREE.HemisphereLight(indoor ? "#fff6e8" : sky.mid, indoor ? shade(main, -0.12) : "#6d6250", sky.ambient * (indoor ? 1.35 : 1) * (kit.look === "toon" ? 1.35 : 1)));
  const sun = new THREE.DirectionalLight(indoor ? "#fff1d8" : sky.sun, (kind === "stage" ? 1.1 : sky.power) * insideDim);
  sun.position.set(-7, 12, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const range = Math.max(9, halfStage + 7);
  Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: 1, far: 45 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 5;
  scene.add(sun);
  const rim = new THREE.DirectionalLight(night ? "#8fb0ff" : accent, night ? 1.9 : 1.5);
  rim.position.set(6, 7, -9);
  scene.add(rim);
  const fill = new THREE.DirectionalLight("#ffffff", night ? 0.65 : 0.45);
  fill.position.set(6, 4, 12);
  scene.add(fill);

  /* Ground */
  const groundColor = { office: "#8b95a5", home: "#b98a58", school: "#b8945f", shop: "#a77b52", stage: "#5a3a2a", street: "#6e7178", village: "#b98d5b", rooftop: "#c07552", forest: "#5f9a45", beach: "#ecd49b", mountain: plan.particles === "snow" ? "#eef4fb" : "#7f9a6a", desert: "#e6bb7c", space: "#8c8ba3" }[kind];
  const groundTex = canvasTexture(pixel ? 64 : 1024, (ctx, s) => {
    ctx.fillStyle = groundColor;
    ctx.fillRect(0, 0, s, s);
    const planks = ["home", "school", "shop", "stage"].includes(kind);
    const tiles = ["office", "rooftop", "street"].includes(kind);
    if (pixel) {
      for (let x = 0; x < s; x++) for (let y = 0; y < s; y++) {
        ctx.fillStyle = shade(groundColor, (rand() - 0.5) * 0.11);
        ctx.fillRect(x, y, 1, 1);
      }
    } else if (planks) {
      const n = 8;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = shade(groundColor, (rand() - 0.5) * 0.07);
        ctx.fillRect(0, (i * s) / n, s, s / n - 3);
        ctx.strokeStyle = shade(groundColor, -0.12);
        ctx.lineWidth = 1;
        for (let k = 0; k < 6; k++) {
          const y = ((i + rand()) * s) / n;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.bezierCurveTo(s * 0.3, y + 6, s * 0.6, y - 6, s, y);
          ctx.stroke();
        }
      }
    } else if (tiles) {
      const n = 4;
      for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
        ctx.fillStyle = shade(groundColor, (rand() - 0.5) * 0.05);
        ctx.fillRect((x * s) / n + 3, (y * s) / n + 3, s / n - 6, s / n - 6);
      }
      for (let i = 0; i < 1500; i++) {
        ctx.fillStyle = `rgba(${rand() > 0.5 ? "255,255,255" : "0,0,0"},0.06)`;
        ctx.fillRect(rand() * s, rand() * s, 2 + rand() * 4, 2 + rand() * 4);
      }
    } else {
      for (let i = 0; i < 5200; i++) {
        ctx.fillStyle = shade(groundColor, (rand() - 0.5) * 0.15);
        ctx.globalAlpha = 0.55;
        ctx.fillRect(rand() * s, rand() * s, 2 + rand() * 3, 4 + rand() * 9);
      }
      ctx.globalAlpha = 1;
    }
  }, pixel);
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(pixel ? 6 : 14, pixel ? 6 : 14);
  const wet = plan.particles === "rain" && !indoor;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(130, 130), new THREE.MeshStandardMaterial({ map: groundTex, roughness: wet ? 0.28 : 0.93, metalness: wet ? 0.25 : 0 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  if (kit.look === "brick" || (kit.look === "blocky" && !indoor && kind !== "street")) {
    // Studs across the play area make the toy-world styles instantly readable
    const n = 34;
    const studs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.27, 0.27, 0.13, 20), kit.mat(shade(groundColor, 0.03)), n * n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n * n; i++) studs.setMatrixAt(i, m4.makeTranslation(((i % n) - n / 2) * 0.95 + 0.47, 0.06, Math.floor(i / n) * -0.95 + 9));
    studs.receiveShadow = studs.castShadow = true;
    scene.add(studs);
  }

  const side = halfStage + 3.2;
  if (indoor) {
    const wallZ = -5.2;
    const wall = canvasTexture(pixel ? 64 : 1024, (ctx, s) => {
      ctx.fillStyle = kind === "stage" ? shade(main, -0.12) : main;
      ctx.fillRect(0, 0, s, s);
      ctx.globalAlpha = 0.12;
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = i % 2 ? "#ffffff" : "#000000";
        if (kind === "stage") ctx.fillRect((i * s) / 24, 0, s / 40, s);
        else if (kind === "home" || kind === "shop") ctx.fillRect((i * s) / 24, 0, s / 48, s);
      }
      ctx.globalAlpha = 1;
      if (kind !== "stage") {
        ctx.fillStyle = shade(main, -0.13);
        ctx.fillRect(0, s * 0.7, s, s * 0.3);
        ctx.fillStyle = shade(main, 0.14);
        ctx.fillRect(0, s * 0.69, s, s * 0.018);
        ctx.fillRect(0, s * 0.955, s, s * 0.045);
      }
    }, pixel);
    wall.wrapS = THREE.RepeatWrapping;
    wall.repeat.x = 3;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(54, 15), new THREE.MeshStandardMaterial({ map: wall, roughness: 0.92 }));
    back.receiveShadow = true;
    scene.add(at(back, 0, 7.5, wallZ));
    // Tall frames see above the painted wall
    scene.add(at(new THREE.Mesh(new THREE.PlaneGeometry(54, 24), new THREE.MeshStandardMaterial({ color: kind === "stage" ? shade(main, -0.12) : main, roughness: 0.92 })), 0, 27, wallZ));

    if (kind === "stage") {
      for (const s of [-1, 1]) for (let i = 0; i < 6; i++) scene.add(at(kit.mesh(kit.limb(0.55, 13), i % 2 ? accent : shade(accent, -0.1), { fabric: true }), s * (side + 1.6 + i * 0.8), 6.5, -3.4 + (i % 2) * 0.4));
      for (const [x, c] of [[-4, "#ff5fa2"], [0, "#fff2cc"], [4, "#5fb6ff"]] as const) {
        const spot = new THREE.SpotLight(c, 260, 34, 0.36, 0.6, 1.5);
        spot.position.set(x * 1.4, 13, 7);
        spot.target.position.set(x * 0.3, 0, 0);
        animated.push((t) => spot.target.position.setX(x * 0.3 + Math.sin(t * 0.9 + x) * 1.6));
        scene.add(spot, spot.target);
      }
    } else {
      // Window with a real glowing sky behind it
      const win = at(new THREE.Group(), -side * 0.62, 5.4, wallZ + 0.06);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.3), new THREE.MeshBasicMaterial({ color: night ? "#1d2b5c" : sky.mid }));
      win.add(pane);
      win.add(at(new THREE.Mesh(new THREE.PlaneGeometry(3.5, 1.4), new THREE.MeshBasicMaterial({ color: night ? "#33437a" : sky.low })), 0, -0.95, 0.01));
      for (const x of [-1.75, 0, 1.75]) win.add(at(kit.mesh(kit.box(0.17, 3.6, 0.2), "#f4ede0"), x, 0, 0.08));
      for (const y of [-1.7, 0, 1.7]) win.add(at(kit.mesh(kit.box(3.7, 0.17, 0.2), "#f4ede0"), 0, y, 0.08));
      if (kind === "office") for (let i = 0; i < 8; i++) win.add(at(kit.mesh(kit.box(3.4, 0.09, 0.16), "#e5e7eb"), 0, 1.5 - i * 0.2, 0.22, 0.5));
      else for (const s of [-1, 1]) win.add(at(kit.mesh(kit.box(0.75, 4, 0.2), accent, { fabric: true }), s * 2.1, -0.1, 0.2));
      if (kind !== "school") scene.add(win);

      const shelf = at(new THREE.Group(), side * 0.66, 0, wallZ + 0.62);
      const wood = kind === "office" ? "#d6dae0" : "#8a5a33";
      for (const x of [-1.6, 1.6]) shelf.add(at(kit.mesh(kit.box(0.16, 6, 1), wood), x, 3, 0));
      const items = [accent, "#2563eb", "#dc2626", "#15803d", "#f5f0e1", "#7c3aed", "#d97706"];
      for (let r = 0; r < 4; r++) {
        shelf.add(at(kit.mesh(kit.box(3.3, 0.14, 1), wood), 0, 1 + r * 1.55, 0));
        let x = -1.4;
        while (x < 1.3) {
          const w = kind === "shop" ? 0.42 : 0.13 + rand() * 0.15;
          const h = kind === "shop" ? 0.6 + rand() * 0.3 : 0.75 + rand() * 0.45;
          shelf.add(at(kit.mesh(kind === "shop" ? kit.tube(0.2, 0.2, h) : kit.box(w, h, 0.65), items[Math.floor(rand() * items.length)]), x + w / 2, 1.07 + r * 1.55 + h / 2, 0.05));
          x += w + (kind === "shop" ? 0.12 : rand() > 0.82 ? 0.35 : 0.03);
        }
      }
      if (kind !== "school") scene.add(shelf);
      if (kind === "school") {
        scene.add(at(kit.mesh(kit.box(6, 3.1, 0.16), "#8a5a33"), 0.4, 5.6, wallZ + 0.1));
        scene.add(at(new THREE.Mesh(new THREE.PlaneGeometry(5.7, 2.8), new THREE.MeshStandardMaterial({ color: "#1f4d3d", roughness: 0.95 })), 0.4, 5.6, wallZ + 0.2));
      } else {
        const art = canvasTexture(256, (ctx, s) => {
          ctx.fillStyle = shade(accent, 0.12); ctx.fillRect(0, 0, s, s);
          for (let i = 0; i < 7; i++) { ctx.fillStyle = items[i]; ctx.beginPath(); ctx.arc(rand() * s, rand() * s, 18 + rand() * 50, 0, 6.3); ctx.fill(); }
        }, pixel);
        scene.add(at(kit.mesh(kit.box(2.4, 1.9, 0.12), "#3f2d20"), 0.6, 6.2, wallZ + 0.08));
        scene.add(at(new THREE.Mesh(new THREE.PlaneGeometry(2.15, 1.65), new THREE.MeshStandardMaterial({ map: art, roughness: 0.8 })), 0.6, 6.2, wallZ + 0.16));
      }
      if (kind === "home") {
        const rug = kit.mesh(kit.tube(3.6, 3.6, 0.05), shade(accent, -0.06), { fabric: true });
        scene.add(at(rug, 0, 0.03, 0.2));
        scene.add(at(kit.mesh(kit.tube(2.9, 2.9, 0.055), shade(accent, 0.14), { fabric: true }), 0, 0.035, 0.2));
      }
      if (kind === "office") {
        for (const s of [-1, 1]) {
          const desk = buildProp(kit, "table", "#eef1f5", rand).group;
          const pc = at(buildProp(kit, "computer", "#1e293b", rand).group, 0, 1.6, 0);
          desk.add(pc);
          scene.add(at(desk, s * (side * 0.92), 0, -2.3, 0, -s * 0.35));
        }
        for (const x of [-4, 4]) scene.add(at(kit.mesh(kit.box(3.4, 0.12, 0.7), "#ffffff", { glow: 1.1 }), x, 9.6, -1.5));
      }
      const warm = new THREE.PointLight(kind === "office" ? "#eaf3ff" : "#ffcf8a", night ? 95 : 48, 26, 1.7);
      warm.position.set(1.5, 8.4, 2.6);
      scene.add(warm);
    }
  } else {
    const leaf = plan.particles === "snow" ? "#dfe9f2" : kind === "desert" ? "#7f9a4a" : "#3f8f3f";
    const scatter = (n: number, near: number, far: number, make: (i: number) => THREE.Object3D) => {
      for (let i = 0; i < n; i++) {
        const z = -near - ((far - near) * i) / n - rand() * 2;
        const spread = side + 1 + -z * 0.62;
        const x = (i % 2 ? 1 : -1) * (side * 0.55 + rand() * spread);
        scene.add(at(make(i), x, 0, z, 0, rand() * 6.28));
      }
    };
    if (space) {
      scatter(9, 5, 26, () => { const r = 0.6 + rand() * 1.8; return at(kit.mesh(new THREE.DodecahedronGeometry(r, 0), "#77758f"), 0, r * 0.4, 0); });
      scene.add(at(kit.mesh(new THREE.SphereGeometry(6, 48, 32), accent), 12, 17, -46));
      const ring = kit.mesh(new THREE.TorusGeometry(9, 0.55, 2, 90), shade(accent, 0.2));
      scene.add(at(ring, 12, 17, -46, 1.25, 0.25));
    } else {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(night ? 2.6 : 3.4, 48), new THREE.MeshBasicMaterial({ color: night ? "#f4f1de" : time === "day" ? "#fffbe8" : "#ffd58a", fog: false, toneMapped: false }));
      scene.add(at(disc, -9, night ? 21 : time === "day" ? 25 : 11, -62));
      for (let i = 0; i < 7; i++) {
        const cloud = new THREE.Group();
        for (let k = 0; k < 5; k++) cloud.add(at(kit.mesh(kit.ball(1.3 + rand()), night ? "#3a4a80" : "#ffffff"), (k - 2) * 1.5, rand() * 0.9, rand()));
        cloud.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
        const x0 = -34 + i * 11 + rand() * 5;
        at(cloud, x0, 15 + rand() * 9, -40 - rand() * 14);
        cloud.scale.y = 0.62;
        animated.push((t) => cloud.position.setX(x0 + t * 0.22));
        scene.add(cloud);
      }
    }
    const building = (w: number, h: number, base: string) => {
      const g = new THREE.Group();
      const front = kit.mat("#ffffff", { map: facadeTexture(base, night || time === "sunset", rand, pixel) });
      const plain = kit.mat(base);
      const block = new THREE.Mesh(kit.box(w, h, 4), [front, front, plain, plain, front, front]);
      block.castShadow = block.receiveShadow = true;
      g.add(at(block, 0, h / 2, 0));
      g.add(at(kit.mesh(kit.box(w + 0.4, 0.45, 4.4), shade(base, 0.1)), 0, h + 0.1, 0));
      g.add(at(kit.mesh(kit.box(w * 0.8, 0.14, 1.5), accent, { fabric: true }), 0, 3.1, 2.6, 0.28));
      return g;
    };
    const walls = [main, shade(main, 0.08), "#d98f6a", "#e8c98a", "#8fb3b0", shade(main, -0.08)];
    if (kind === "street" || kind === "rooftop") {
      for (let i = 0; i < 9; i++) scene.add(at(building(4.4, 7 + rand() * 7, walls[i % walls.length]), -20 + i * 5, kind === "rooftop" ? -5 : 0, -9.5 - (i % 2) * 1.4));
    }
    if (kind === "street") {
      scene.add(at(kit.mesh(kit.box(90, 0.24, 3), "#a9a7a2"), 0, 0.06, -5.4));
      for (const s of [-1, 1]) {
        const post = buildProp(kit, "lamp", "#ffd58a", rand).group;
        post.scale.setScalar(1.6);
        scene.add(at(post, s * (side + 0.6), 0.1, -4.9));
      }
      scatter(4, 5, 7, () => buildTree(kit, rand, leaf));
    } else if (kind === "rooftop") {
      for (let i = 0; i < 26; i++) scene.add(at(kit.mesh(kit.tube(0.16, 0.22, 1.25), shade(main, 0.08)), -13 + i * 1.04, 0.72, -3.7));
      scene.add(at(kit.mesh(kit.box(28, 0.24, 0.62), shade(main, 0.12)), 0, 1.42, -3.7), at(kit.mesh(kit.box(28, 0.22, 0.62), shade(main, -0.04)), 0, 0.1, -3.7));
      for (const s of [-1, 1]) {
        const dome = at(new THREE.Group(), s * (side + 1.7), 0, -5.6);
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) dome.add(at(kit.mesh(kit.tube(0.17, 0.21, 3.6), shade(main, 0.06)), x, 1.8, z));
        dome.add(at(kit.mesh(kit.box(2.8, 0.3, 2.8), shade(main, 0.1)), 0, 3.75, 0));
        dome.add(at(kit.mesh(new THREE.SphereGeometry(1.35, 36, 20, 0, 6.2832, 0, 1.5708), main), 0, 3.9, 0));
        dome.add(at(kit.mesh(new THREE.ConeGeometry(0.12, 0.85, 12), "#f5b301", { metal: true }), 0, 5.6, 0));
        scene.add(dome);
      }
    } else if (kind === "village") {
      for (let i = 0; i < 5; i++) {
        const hut = new THREE.Group();
        hut.add(at(kit.mesh(kit.box(3.6, 2.8, 3.2), walls[i % walls.length]), 0, 1.4, 0));
        hut.add(at(kit.mesh(new THREE.ConeGeometry(3.2, 2.3, kit.look === "voxel" ? 4 : 28), "#b98a45", { fabric: true }), 0, 3.9, 0, 0, Math.PI / 4));
        hut.add(at(kit.mesh(kit.box(0.95, 1.8, 0.12), "#5b3a20"), 0, 0.9, 1.62));
        if (night || time === "sunset") hut.add(at(kit.mesh(kit.box(0.6, 0.6, 0.08), "#ffd27a", { glow: 1.4 }), 1.15, 1.6, 1.62));
        scene.add(at(hut, (i - 2) * 6.6 + (i % 2) * 1.5, 0, -8.5 - (i % 2) * 3.5, 0, (rand() - 0.5) * 0.5));
      }
      scatter(9, 6, 22, () => buildTree(kit, rand, leaf));
    } else if (kind === "forest") {
      scatter(30, 3.4, 26, () => buildTree(kit, rand, shade(leaf, (rand() - 0.5) * 0.08)));
      for (let i = 0; i < 16; i++) scene.add(at(buildProp(kit, i % 3 ? "flower" : "rock", i % 3 ? ["#f97316", "#f9a8d4", "#facc15"][i % 3] : "#8b8f94", rand).group, (rand() - 0.5) * side * 3.4, 0, -1.6 - rand() * 4.5));
    } else if (kind === "beach") {
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(130, 60, 80, 36), new THREE.MeshPhysicalMaterial({ color: night ? "#1c3f73" : "#2aa5c9", roughness: 0.16, metalness: 0.1, clearcoat: 0.8, flatShading: kit.look === "lowpoly" }));
      sea.receiveShadow = true;
      scene.add(at(sea, 0, 0.05, -36, -Math.PI / 2));
      const base = (sea.geometry.attributes.position.array as Float32Array).slice();
      animated.push((t) => {
        const p = sea.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) p.setZ(i, 0.16 * Math.sin(base[i * 3] * 0.5 + t * 1.6) + 0.13 * Math.sin(base[i * 3 + 1] * 0.8 - t * 2.1));
        p.needsUpdate = true;
        sea.geometry.computeVertexNormals();
      });
      for (const s of [-1, 1]) {
        const palm = at(new THREE.Group(), s * (side + 1.2), 0, -3.4);
        for (let i = 0; i < 7; i++) palm.add(at(kit.mesh(kit.tube(0.2, 0.26, 0.85), i % 2 ? "#9a6b3c" : "#8a5d32"), -s * i * i * 0.028, 0.4 + i * 0.8, 0));
        for (let i = 0; i < 9; i++) { const f = kit.mesh(kit.box(2.7, 0.08, 0.58), leaf); f.geometry.translate(1.35, 0, 0); palm.add(at(f, -s * 1.35, 6, 0, 0, i * 0.7, -0.4)); }
        scene.add(palm);
      }
    } else if (kind === "mountain" || kind === "desert") {
      for (let i = 0; i < 9; i++) {
        const h = kind === "desert" ? 5 + rand() * 4 : 13 + rand() * 13;
        const peak = kind === "desert" ? kit.mesh(new THREE.SphereGeometry(1, 40, 18, 0, 6.2832, 0, 1.5708), shade(main, (rand() - 0.5) * 0.08)) : kit.mesh(new THREE.ConeGeometry(1, 1, kit.look === "voxel" ? 4 : 7 + Math.floor(rand() * 4)), shade(main, (rand() - 0.5) * 0.09));
        peak.scale.set(h * (kind === "desert" ? 2 : 0.85), kind === "desert" ? h * 0.62 : h, h * 0.8);
        scene.add(at(peak, -36 + i * 9, kind === "desert" ? -0.4 : h / 2, -28 - rand() * 14, 0, rand() * 3));
        if (kind === "mountain") {
          const cap = kit.mesh(new THREE.ConeGeometry(0.3, 0.31, 9), "#f8fbff");
          cap.scale.set(h * 0.88, h, h * 0.83);
          scene.add(at(cap, peak.position.x, h * 0.85, peak.position.z, 0, peak.rotation.y));
        }
      }
      scatter(kind === "mountain" ? 14 : 5, 4, 20, () => (kind === "mountain" ? buildTree(kit, rand, leaf) : buildProp(kit, "rock", "#b98a5a", rand).group));
    }
  }

  /* Script props */
  for (const p of plan.props) {
    if (["cup", "book", "ball", "lantern", "flower"].includes(p.type) && plan.actors.some((a) => a.action === "hold") && p === plan.props[0]) continue;
    const { group, size } = buildProp(kit, p.type, p.color, rand);
    // Keep large items beside or behind the cast, never in front of a face
    const x = Math.sign(p.x || 1) * Math.max(Math.abs(p.x) * (halfStage + 1.6), size > 1.5 ? halfStage + size * 0.55 : halfStage * 0.4 + 0.9);
    scene.add(at(group, x, 0, size > 1.5 ? Math.min(-1, p.z * 2.4 - 0.6) : 0.7 + p.z * 0.6, 0, (rand() - 0.5) * 0.5));
  }
  return (t) => animated.forEach((fn) => fn(t));
}

/* -------------------------------------------------------------------------- */
/* Stage: camera, cast and frame drawing                                      */
/* -------------------------------------------------------------------------- */

function createRenderer(width: number, height: number): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Neutral mapping keeps clothing and skin at the exact colours the character was defined with
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.82;
  return renderer;
}

function applyEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, intensity: number) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = intensity;
  pmrem.dispose();
}

function disposeScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    mats.forEach((x) => {
      (x as THREE.MeshStandardMaterial).map?.dispose();
      x.dispose();
    });
  });
  scene.environment?.dispose();
  if (scene.background instanceof THREE.Texture) scene.background.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
}

export interface RigActor {
  name: string;
  avatar: AvatarSpec;
}

export interface RigStage {
  canvas: HTMLCanvasElement;
  draw: (t: number, mouth: number) => void;
  /** Where the main character's head sits in the frame, as 0..1 fractions */
  focus: () => { x: number; y: number };
  dispose: () => void;
}

/** Builds the whole 3D scene for one shot. Same plan and avatars in, same pictures out. */
export function createRigStage(options: {
  plan: ScenePlan;
  actors: RigActor[];
  speaker?: string;
  style: StyleMeta;
  width: number;
  height: number;
  durationSec: number;
  seed: string;
}): RigStage {
  const { plan, style, width, height, durationSec, speaker } = options;
  const look = style.look ?? "toon";
  const aspect = width / height;
  const kit = new Kit(look);
  const rand = seededRandom(options.seed);
  const renderer = createRenderer(width, height);
  const painter = createPainter(renderer, style.finish);
  const scene = new THREE.Scene();
  applyEnvironment(renderer, scene, plan.setting.time === "night" ? 0.22 : 0.42);

  const spread = aspect < 0.8 ? 1.9 : aspect < 1.2 ? 2.3 : 3;
  const cast = options.actors.slice(0, 4).map((a, i) => {
    const staged = plan.actors.find((p) => p.name === a.name);
    const rig = buildCharacter(kit, a.avatar, i * 1.9 + 0.4);
    const half = new THREE.Box3().setFromObject(rig.root).getSize(new THREE.Vector3()).x / 2;
    return { name: a.name, rig, half, x: (staged?.x ?? 0) * spread, z: 0, facing: staged?.facing ?? ("camera" as const) };
  });
  // Neighbours need at least one body width between them
  cast.sort((a, b) => a.x - b.x);
  // Three or more in a tall frame stand in two staggered rows, so the group still fills the picture
  const rows = aspect < 0.8 && cast.length > 2;
  const gap = (isRound(look) ? 2.45 : 2.9) * (rows ? 0.62 : aspect < 0.8 ? 0.86 : 1);
  if (rows) {
    const front = Math.max(0, cast.findIndex((c) => c.name === speaker)) % 2;
    cast.forEach((c, i) => (c.z = i % 2 === front ? 0 : -1.7));
  }
  for (let i = 1; i < cast.length; i++) cast[i].x = Math.max(cast[i].x, cast[i - 1].x + gap);
  // Centre on the outer edges of the group, so a broad character beside a child is not cut off
  const middle = cast.length ? (Math.min(...cast.map((c) => c.x - c.half)) + Math.max(...cast.map((c) => c.x + c.half))) / 2 : 0;
  cast.forEach((c) => (c.x -= middle));
  const halfStage = cast.length ? Math.max(...cast.map((c) => Math.abs(c.x))) : 0;
  const groupWidth = cast.length ? Math.max(...cast.map((c) => c.x + c.half)) * 2 : 3;

  // Walking covers real ground: distance is added up frame by frame, then centred on the mark
  const steps = Math.ceil(durationSec * 48) + 2;
  const travel = cast.map((c) => {
    const path = new Float32Array(steps);
    for (let i = 1; i < steps; i++) {
      const st = actorStateAt(plan, c.name, i / 48);
      const speed = st.action === "walk" ? 1.15 : st.action === "run" ? 2.5 : 0;
      path[i] = path[i - 1] + (speed * st.blend) / 48;
    }
    const total = path[steps - 1];
    const cap = c.facing === "camera" ? 5 : 4.2;
    const k = total > cap ? cap / total : 1;
    return { at: (t: number) => (path[Math.min(steps - 1, Math.round(t * 48))] - total * (c.facing === "camera" ? 1 : 0.5)) * k };
  });

  // Someone sitting indoors gets a chair, and the shot's computer goes on a desk in front of them
  const sits = (name: string) => plan.actors.some((a) => a.name === name && a.action === "sit") || plan.beats.some((b) => b.actor === name && b.action === "sit");
  const indoors = INDOOR.has(plan.setting.kind);
  const deskOwner = indoors && plan.props.some((p) => p.type === "computer") ? cast.find((c) => sits(c.name)) : undefined;
  const furniture: Array<{ item: THREE.Group; of: (typeof cast)[number]; ahead: number }> = [];

  // Seeded by the place, not the shot, so shelves and pictures stay put from one scene to the next
  const setRand = seededRandom(JSON.stringify([plan.setting.kind, plan.setting.primaryColor, plan.setting.accentColor]));
  const animateSet = buildSet(kit, scene, deskOwner ? { ...plan, props: plan.props.filter((p) => p.type !== "computer" && p.type !== "table") } : plan, setRand, halfStage);
  cast.forEach((c) => {
    c.rig.root.position.x = c.x;
    scene.add(c.rig.root);
    if (indoors && sits(c.name)) {
      const seat = buildProp(kit, "chair", "#334155", rand).group;
      seat.scale.setScalar(0.8 * c.rig.root.scale.x);
      furniture.push({ item: seat, of: c, ahead: -0.22 });
      if (c === deskOwner) {
        // Seen from the front, the desk is low and the screen faces its user
        const desk = buildProp(kit, "table", plan.props.find((p) => p.type === "table")?.color ?? "#e8ecf1", rand).group;
        desk.add(at(buildProp(kit, "computer", "#1e293b", rand).group, 0.95, 1.62, 0.1, 0, Math.PI - 0.5));
        furniture.push({ item: desk, of: c, ahead: 1.75 });
      }
    }
    const small = plan.props.find((p) => ["cup", "book", "ball", "lantern", "flower"].includes(p.type));
    if (small) {
      const item = buildProp(kit, small.type, small.color, rand).group;
      item.scale.setScalar(0.72);
      c.rig.hands.add(at(item, 0, -0.1, 0, small.type === "book" ? 0.6 : 0));
    }
  });

  for (const { item, of, ahead } of furniture) scene.add(at(item, of.x, 0, of.z + ahead));

  const lead = cast.find((c) => c.name === speaker) ?? cast[0];
  const tallest = Math.max(3.2, ...cast.map((c) => c.rig.height));
  const fov = 30;
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 160);
  const tan = Math.tan((fov * Math.PI) / 360);
  const headSize = lead ? (lead.rig.height - lead.rig.headY) * 2 : 1.5;
  const frame =
    plan.shot === "close" && lead
      ? { h: headSize * 2.3, w: headSize * (aspect < 0.8 ? 1.22 : 1.7), y: lead.rig.headY - headSize * 0.22, follow: 1 }
      : plan.shot === "wide"
        ? { h: tallest * 1.75, w: groupWidth + (aspect < 0.8 ? 0.3 : 3), y: tallest * 0.6, follow: 0.6 }
        : { h: tallest * 1.02, w: groupWidth + (aspect < 0.8 ? 0.35 : 0.7), y: tallest * 0.6, follow: 0.85 };
  const distance = Math.max(frame.h / 2 / tan, frame.w / 2 / (tan * aspect));

  const projected = new THREE.Vector3();

  const draw = (time: number, mouth: number) => {
    // Stop-motion styles hold each pose, while the camera keeps gliding
    const t = heldTime(time, style);
    animateSet(t);
    let groupX = 0;
    let leadX = 0;
    let leadZ = 0;
    cast.forEach((c, i) => {
      const st = actorStateAt(plan, c.name, t);
      const moving = st.action === "walk" || st.action === "run";
      const talking = c === lead ? mouth : 0;
      const dist = travel[i].at(t);
      const dir = c.facing === "left" ? -1 : 1;
      if (c.facing === "camera") {
        c.rig.root.position.set(c.x, 0, c.z + dist);
        c.rig.root.rotation.y = -c.x * 0.05;
      } else {
        c.rig.root.position.set(c.x + dist * dir, 0, c.z);
        const target = dir * (moving ? 1.15 : 0.5);
        const was = dir * (st.previousAction === "walk" || st.previousAction === "run" ? 1.15 : 0.5);
        c.rig.root.rotation.y = was + (target - was) * st.blend;
      }
      const gaze = c === lead || !lead ? Math.sin(t * 0.8 + i) * 0.35 : Math.sign(lead.x - c.x) * (c.facing === "camera" ? 0.9 : 0.2);
      c.rig.update(t, talking > 0.08 && st.action === "idle" ? { ...st, action: "talk" } : st, talking, gaze);
      groupX += (c.rig.root.position.x - c.x) / cast.length;
      if (c === lead) { leadX = c.rig.root.position.x; leadZ = c.rig.root.position.z; }
    });

    const p = Math.min(1, time / Math.max(0.1, durationSec));
    const e = p * p * (3 - 2 * p);
    let d = distance;
    let yaw = 0;
    let lift = 0;
    let slide = 0;
    let tiltY = 0;
    switch (plan.camera) {
      // The tight end of a zoom still keeps everyone's arms inside the frame
      case "zoom-in": d *= 1.17 - 0.2 * e; break;
      case "zoom-out": d *= 0.96 + 0.2 * e; break;
      case "pan-left": slide = (0.5 - e) * distance * 0.13; break;
      case "pan-right": slide = (e - 0.5) * distance * 0.13; break;
      case "tilt-up": lift = -0.28 * tallest * (1 - e); tiltY = (e - 0.5) * tallest * 0.16; break;
      case "tilt-down": lift = 0.42 * tallest * (1 - e); tiltY = (0.5 - e) * tallest * 0.14; break;
      case "orbit": yaw = (e - 0.5) * 0.85; break;
      case "drift": yaw = Math.sin(t * 0.45) * 0.09; slide = Math.sin(t * 0.32) * 0.25; break;
      default: break;
    }
    const focusX = plan.shot === "close" ? leadX : groupX * frame.follow;
    const focusZ = plan.shot === "close" ? leadZ : Math.min(0, leadZ) * 0.35;
    const breatheX = Math.sin(t * 0.9) * 0.018;
    const breatheY = Math.sin(t * 1.3) * 0.014;
    camera.position.set(focusX + slide + Math.sin(yaw) * d + breatheX, Math.max(0.5, frame.y + 0.35 + lift + breatheY), focusZ + Math.cos(yaw) * d);
    camera.lookAt(focusX + slide * 0.4, frame.y + tiltY, focusZ);
    painter.render(scene, camera, t);
  };

  return {
    canvas: renderer.domElement,
    draw,
    focus: () => {
      if (!lead) return { x: 0.5, y: 0.45 };
      projected.set(lead.rig.root.position.x, lead.rig.headY, lead.rig.root.position.z).project(camera);
      return { x: projected.x / 2 + 0.5, y: 0.5 - projected.y / 2 };
    },
    dispose: () => {
      painter.dispose();
      disposeScene(renderer, scene);
    },
  };
}

/**
 * Model sheet drawn from the locked look: front, three-quarter, back and close-up. It is the exact
 * character the $0 renderer animates, and a clean PNG reference for Omni.
 */
export async function renderCharacterSheet(spec: AvatarSpec, style: StyleMeta): Promise<Blob> {
  const H = 960;
  const look = style.look ?? "toon";
  const page = document.createElement("canvas");
  page.width = 2000;
  page.height = H;
  const ctx = page.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");
  const kit = new Kit(look);
  const renderer = createRenderer(440, H);
  // The page border of some finishes belongs on shots, not on a model sheet
  const finish = style.finish === "miniature" ? "ink" : style.finish;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#dfe3e8");
  applyEnvironment(renderer, scene, 0.55);
  scene.add(new THREE.HemisphereLight("#ffffff", "#9aa3ad", 1.2));
  const key = new THREE.DirectionalLight("#fff6ea", 2.4);
  key.position.set(-5, 9, 10);
  scene.add(key);
  const rim = new THREE.DirectionalLight("#cfe2ff", 1.6);
  rim.position.set(6, 6, -7);
  scene.add(rim);
  const rig = buildCharacter(kit, spec, 0.4);
  scene.add(rig.root);
  const neutral = { action: "idle", emotion: "happy", previousAction: "idle", blend: 1 } as const;
  rig.update(0.5, neutral, 0, 0);
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 100);
  const view = (x: number, w: number, yaw: number, close: boolean) => {
    renderer.setSize(w, H, false);
    const painter = createPainter(renderer, finish);
    camera.aspect = w / H;
    camera.updateProjectionMatrix();
    rig.root.rotation.y = yaw;
    const head = (rig.height - rig.headY) * 2;
    const y = close ? rig.headY - head * 0.12 : rig.height * 0.5;
    const needH = close ? head * 1.9 : rig.height * 1.16;
    const needW = close ? head * 1.5 : rig.width * 1.12;
    const t = Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(0, y + (close ? 0 : 0.4), Math.max(needH / 2 / t, needW / 2 / (t * camera.aspect)));
    camera.lookAt(0, y, 0);
    painter.render(scene, camera, 0);
    ctx.drawImage(renderer.domElement, x, 0);
    painter.dispose();
  };
  view(0, 440, 0, false);
  view(440, 440, 0.7, false);
  view(880, 440, Math.PI, false);
  view(1320, 680, 0.15, true);
  const blob = await new Promise<Blob | null>((resolve) => page.toBlob(resolve, "image/png"));
  disposeScene(renderer, scene);
  if (!blob) throw new Error("Could not draw the character sheet.");
  return blob;
}
