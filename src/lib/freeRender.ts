import {
  buildMouthEnvelope,
  buildSilentMouth,
  buildWordTimings,
  decodeAudio,
  encodeClip,
  FPS,
  getFrameSize,
  renderAudioMix,
  VO_OFFSET_SEC,
} from "./clipEncoder";
import { createParticles, drawEffect, drawParticles, drawVignette, heldTime, seededRandom } from "./overlays";
import type { RigActor } from "./rig3d";
import { actorStateAt } from "./scenePlan";
import type { AspectRatio, Emotion, ScenePlan, VideoResolution } from "./schemas";
import { scheduleSoundBed } from "./soundBed";
import type { StyleMeta } from "./styles";

export interface FreeMotionConfig {
  camera: ScenePlan["camera"];
  particles: ScenePlan["particles"];
  accentColor: string;
}

export interface FreeClipOptions {
  style: StyleMeta;
  plan: ScenePlan;
  /** Characters exactly as locked in the asset library */
  actors: RigActor[];
  speaker?: string;
  voiceover: string;
  /** True when the speaker is seen talking, false for narration */
  speakerOnScreen: boolean;
  /** A finished picture (start frame or illustration) to animate instead of posed characters */
  artwork?: { svg?: string; imageUrl?: string };
  durationSec: number;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  voiceoverBlob?: Blob;
  enableAmbient?: boolean;
  /** Comic timing, music and reaction sounds. Defaults to what the style uses. */
  comedy?: boolean;
  /** Same seed, same picture */
  seed: string;
  onProgress?: (pct: number) => void;
}

export interface FreeClip {
  blob: Blob;
  mimeType: string;
  posterDataUrl: string;
  actualDurationSec: number;
  hasAudio: boolean;
  wordTimings: number[];
}

type DrawScene = (t: number, mouth: number) => { x: number; y: number };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not open the picture for this scene."));
    img.src = src;
  });
}

/** Camera moves over a finished picture. The picture always covers the frame. */
function createArtworkScene(ctx: CanvasRenderingContext2D, w: number, h: number, img: HTMLImageElement, plan: ScenePlan, durationSec: number): DrawScene {
  const imgAspect = (img.naturalWidth || w) / (img.naturalHeight || h);
  // Vector art is redrawn once at the largest size it is shown, so zooming never softens it
  const maxScale = 1.3;
  const coverW = Math.max(w, h * imgAspect);
  const buffer = document.createElement("canvas");
  buffer.width = Math.round(coverW * maxScale);
  buffer.height = Math.round((coverW / imgAspect) * maxScale);
  const bctx = buffer.getContext("2d");
  if (bctx) {
    bctx.imageSmoothingQuality = "high";
    bctx.drawImage(img, 0, 0, buffer.width, buffer.height);
  }
  return (t) => {
    const p = Math.min(1, t / durationSec);
    const e = 0.5 - Math.cos(p * Math.PI) * 0.5;
    let scale = 1.12;
    let x = 0;
    let y = 0;
    switch (plan.camera) {
      case "zoom-in": scale = 1.02 + e * 0.22; break;
      case "zoom-out": scale = 1.24 - e * 0.22; break;
      case "pan-left": x = (0.5 - e) * 0.1; break;
      case "pan-right": x = (e - 0.5) * 0.1; break;
      case "tilt-up": y = (0.5 - e) * -0.1; break;
      case "tilt-down": y = (e - 0.5) * -0.1; break;
      case "static": scale = 1; break;
      default: x = Math.sin(t * 0.8) * 0.025; y = Math.cos(t * 0.6) * 0.02;
    }
    const dw = coverW * scale;
    const dh = dw / imgAspect;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(buffer, (w - dw) / 2 + x * w, (h - dh) / 2 + y * h, dw, dh);
    return { x: 0.5, y: 0.45 };
  };
}

const REACTIONS: Record<Emotion, string> = { neutral: "💬", happy: "😄", sad: "🥲", angry: "😤", surprised: "😳", scared: "😰", smug: "😏", sleepy: "😴" };

/**
 * Makes one finished clip on this computer: posed characters or a moving picture, lip-sync,
 * weather, effects and sound. Every frame is drawn and encoded in turn, so none are dropped.
 */
export async function renderFreeClip(options: FreeClipOptions): Promise<FreeClip> {
  if (typeof window === "undefined") throw new Error("Free clips are made in the browser.");
  const { style, plan } = options;
  const comedy = options.comedy ?? Boolean(style.comedy);
  const [width, height] = getFrameSize(options.aspectRatio, options.resolution);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const voice = options.voiceoverBlob ? await decodeAudio(options.voiceoverBlob) : null;
  // A long line stretches the shot instead of being cut off
  const durationSec = Math.max(1.5, options.durationSec, voice ? Math.ceil((voice.duration + VO_OFFSET_SEC + 0.35) * 10) / 10 : 0);
  const totalFrames = Math.round(durationSec * FPS);
  const spokenMouth = voice ? buildMouthEnvelope(voice, totalFrames) : buildSilentMouth(options.voiceover, totalFrames);
  const mouth = options.speakerOnScreen ? spokenMouth : new Array<number>(totalFrames).fill(0);

  let artUrl: string | undefined;
  let drawScene: DrawScene;
  let release = () => {};
  if (options.artwork) {
    if (options.artwork.svg) artUrl = URL.createObjectURL(new Blob([options.artwork.svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = await loadImage(options.artwork.imageUrl ?? artUrl ?? "");
      drawScene = createArtworkScene(ctx, width, height, img, plan, durationSec);
    } finally {
      if (artUrl) URL.revokeObjectURL(artUrl);
    }
  } else {
    const { createRigStage } = await import("./rig3d");
    const shrink = style.pixelWidth ? style.pixelWidth / Math.min(width, height) : 1;
    const stage = createRigStage({
      plan,
      actors: options.actors,
      speaker: options.speaker,
      style,
      width: Math.round(width * shrink),
      height: Math.round(height * shrink),
      durationSec,
      seed: options.seed,
    });
    release = stage.dispose;
    drawScene = (t, open) => {
      stage.draw(t, open);
      ctx.imageSmoothingEnabled = shrink === 1;
      ctx.drawImage(stage.canvas, 0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      return stage.focus();
    };
  }

  try {
    const particles = createParticles(plan.particles, seededRandom(`${options.seed}weather`));
    const lead = plan.actors.find((a) => a.name === options.speaker) ?? plan.actors[0];

    const drawFrame = (frame: number, t: number) => {
      ctx.save();
      if (comedy && !options.artwork) {
        // Quick punch-in as the line lands
        const punch = 1 + 0.05 * Math.max(0, 1 - t / 0.25);
        const jolt = lead && t < 0.4 && ["angry", "surprised"].includes(actorStateAt(plan, lead.name, t).emotion) ? Math.sin(t * 52) * width * 0.008 * (1 - t / 0.4) : 0;
        ctx.translate(width / 2 + jolt, height / 2);
        ctx.scale(punch, punch);
        ctx.translate(-width / 2, -height / 2);
      }
      const focus = drawScene(t, mouth[Math.min(totalFrames - 1, frame)]);
      ctx.restore();

      const held = heldTime(t, style);
      drawEffect(ctx, width, height, held, plan.effect, plan.accentColor, focus.x * width, focus.y * height);
      drawParticles(ctx, width, height, held, plan.particles, particles, plan.accentColor);
      if (style.comedy && lead && !options.artwork) {
        const pop = Math.min(1, Math.max(0, (t - 0.2) / 0.2));
        const overshoot = pop < 1 ? pop * 1.15 : 1 + 0.03 * Math.sin(t * 5);
        const size = Math.min(width, height) * 0.13 * overshoot;
        if (size > 1) {
          ctx.font = `${size}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const side = focus.x < 0.5 ? -1 : 1;
          const x = Math.max(0.12, Math.min(0.88, focus.x + side * 0.2)) * width;
          ctx.fillText(REACTIONS[actorStateAt(plan, lead.name, t).emotion], x, Math.max(0.1, focus.y - 0.17) * height + Math.sin(t * 4) * height * 0.005);
        }
      }
      if (style.finish !== "watercolor" && style.finish !== "miniature" && style.finish !== "doodle") {
        drawVignette(ctx, width, height, plan.setting.time === "night" ? 0.36 : 0.2);
      }
    };

    const hasAudio = Boolean(voice) || Boolean(options.enableAmbient);
    const audio = hasAudio
      ? await renderAudioMix(durationSec, (actx, output) => {
          if (options.enableAmbient) {
            scheduleSoundBed(actx, output, plan, durationSec, { hasVoice: Boolean(voice), hasSpeech: Boolean(options.voiceover.trim()), comedy, seed: options.seed });
          }
          if (voice) {
            const src = actx.createBufferSource();
            src.buffer = voice;
            src.connect(output);
            src.start(VO_OFFSET_SEC);
          }
        })
      : null;

    const posterFrame = Math.floor(totalFrames * 0.45);
    let posterDataUrl = "";
    const encoded = await encodeClip({
      canvas,
      totalFrames,
      audio,
      drawFrame: (frame, t) => {
        drawFrame(frame, t);
        if (frame === posterFrame) posterDataUrl = makePoster(canvas);
      },
      onProgress: (fraction) => options.onProgress?.(Math.round(fraction * 100)),
    });
    return {
      blob: encoded.blob,
      mimeType: encoded.mimeType,
      posterDataUrl,
      actualDurationSec: Number((totalFrames / FPS).toFixed(3)),
      hasAudio,
      wordTimings: buildWordTimings(options.voiceover, spokenMouth),
    };
  } finally {
    release();
  }
}

/** Small preview stored inside the project file. */
function makePoster(source: HTMLCanvasElement): string {
  const k = Math.min(1, 720 / Math.max(source.width, source.height));
  const small = document.createElement("canvas");
  small.width = Math.round(source.width * k);
  small.height = Math.round(source.height * k);
  const ctx = small.getContext("2d");
  if (!ctx) return "";
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, small.width, small.height);
  return small.toDataURL("image/jpeg", 0.86);
}
