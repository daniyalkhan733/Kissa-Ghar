import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { decodeAudio, encodeClip, FPS, getFrameSize, renderAudioMix } from "./clipEncoder";
import { getActiveTake, getEffectiveSegment } from "./ffmpeg";
import type { Project, SceneItem, VideoResolution, VideoTake } from "./schemas";
import { bgmBlobKey, getBlob, takeBlobKey, voBlobKey } from "./storage";

const DISSOLVE_SEC = 0.4;

export type CaptionStyle = "karaoke" | "pill" | "outline" | "minimal";

export interface ExportFullVideoOptions {
  project: Project;
  format: "mp4" | "webm";
  includeCaptions: boolean;
  captionStyle: CaptionStyle;
  signal?: AbortSignal;
  onProgress?: (status: string, pct: number) => void;
}

/** Never below 1080p, and as large as the sharpest clip in the film. */
export function getExportSize(project: Project): [number, number] {
  const uses4k = project.scenes.some((s) => getActiveTake(s)?.resolution === "4k");
  const resolution: VideoResolution = uses4k ? "4k" : "1080p";
  return getFrameSize(project.aspectRatio, resolution);
}

/** Which word is being spoken. Uses the timing measured from the voice, or word length when there is none. */
export function getActiveWordIndex(text: string, timings: number[] | undefined, timeSec: number, durationSec: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  if (timings?.length === words.length) {
    let index = 0;
    timings.forEach((start, i) => {
      if (timeSec >= start) index = i;
    });
    return index;
  }
  const weights = words.map((w) => Math.max(2, w.length) + (/[,.!?।—–]$/.test(w) ? 2 : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  let left = Math.max(0, Math.min(0.999, timeSec / Math.max(0.5, durationSec))) * total;
  for (let i = 0; i < words.length; i++) {
    left -= weights[i];
    if (left < 0) return i;
  }
  return words.length - 1;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.slice(-3); // Keep clean lower-third readability (max 3 lines)
}

function drawTopBannerAndHud(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  width: number,
  height: number,
  aspectRatio: Project["aspectRatio"]
) {
  const isVertical = aspectRatio === "9:16";
  // Sizes below are designed for a 720-pixel short side and scale with the export
  const u = Math.min(width, height) / 720;

  // Top comedic pill banner (emerald @lalajipromax style)
  if (scene.topBanner?.trim()) {
    const label = scene.topBanner.trim();
    const fontSize = Math.round((isVertical ? 25 : 22) * u);
    ctx.save();
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const maxW = width * 0.88;
    const textW = Math.min(maxW - 36 * u, ctx.measureText(label).width);
    const pillW = Math.min(maxW, textW + Math.round(fontSize * 1.4));
    const pillH = Math.round(fontSize * 1.9);
    const x = (width - pillW) / 2;
    const y = isVertical ? height * 0.065 : height * 0.05;

    ctx.fillStyle = "#16a34a";
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2.5 * u;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, width / 2, y + pillH / 2 + u, pillW - 22 * u);
    ctx.restore();
  }

  // Dark slate HUD gag card overlay (e.g., "FAKE BUSY METER | Work: 10%")
  if (scene.hudCard?.title?.trim() && scene.hudCard?.metric?.trim()) {
    const title = scene.hudCard.title.trim().toUpperCase();
    const metric = scene.hudCard.metric.trim();
    const badge = scene.hudCard.badge?.trim().toUpperCase();
    const cardW = Math.min(width * 0.82, 560 * u);
    const cardH = Math.round((isVertical ? 96 : 80) * u);
    const x = (width - cardW) / 2;
    const y = isVertical ? height * 0.56 : height * 0.6;

    ctx.save();
    ctx.fillStyle = "rgba(20, 26, 36, 0.9)";
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 16 * u);
    ctx.fill();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
    ctx.lineWidth = 2 * u;
    ctx.stroke();

    ctx.fillStyle = "#38bdf8";
    ctx.font = `700 ${Math.round((isVertical ? 17 : 15) * u)}px ui-monospace, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(title, x + 18 * u, y + 15 * u);

    if (badge) {
      ctx.font = `800 ${Math.round((isVertical ? 14 : 13) * u)}px system-ui, sans-serif`;
      const bw = ctx.measureText(badge).width + 18 * u;
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.roundRect(x + cardW - bw - 14 * u, y + 11 * u, bw, 25 * u, 6 * u);
      ctx.fill();
      ctx.fillStyle = "#09090b";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, x + cardW - bw / 2 - 14 * u, y + 24 * u);
    }

    ctx.fillStyle = "#f8fafc";
    ctx.font = `700 ${Math.round((isVertical ? 25 : 21) * u)}px system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(metric, x + 18 * u, y + cardH - 14 * u, cardW - 36 * u);
    ctx.restore();
  }
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  height: number,
  aspectRatio: Project["aspectRatio"],
  style: CaptionStyle,
  activeWord = 0
) {
  const clean = text.trim();
  if (!clean) return;

  const isVertical = aspectRatio === "9:16";
  const u = Math.min(width, height) / 720;
  const fontSize = Math.round((isVertical ? 34 : 31) * u);
  const maxWidth = width * 0.84;
  const lineHeight = Math.round(fontSize * 1.32);

  // Karaoke word-highlight style (@lalajipromax viral Hinglish look!)
  if (style === "karaoke") {
    const words = clean.split(/\s+/).filter(Boolean);
    const activeIdx = Math.min(words.length - 1, activeWord);
    // Show a short window around the word being spoken
    const chunkSize = isVertical ? 3 : 4;
    const chunkStart = Math.floor(activeIdx / chunkSize) * chunkSize;
    const chunk = words.slice(chunkStart, chunkStart + chunkSize);

    ctx.save();
    const setFont = (px: number) => {
      ctx.font = `900 ${Math.round(px)}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    };
    setFont(fontSize * 1.45);
    const natural = ctx.measureText(chunk.join(" ")).width * 1.03;
    if (natural > width * 0.9) setFont((fontSize * 1.45 * width * 0.9) / natural);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;

    const spaceW = ctx.measureText(" ").width * 1.15;
    const widths = chunk.map((w) => ctx.measureText(w).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, chunk.length - 1);
    let cursorX = (width - totalW) / 2;
    const y = isVertical ? height * 0.72 : height * 0.84;

    ctx.strokeStyle = "rgba(0,0,0,0.96)";
    ctx.lineWidth = fontSize * 0.34;
    ctx.shadowColor = "rgba(0,0,0,0.75)";
    ctx.shadowBlur = 10 * u;
    ctx.shadowOffsetY = 4 * u;

    chunk.forEach((word, idx) => {
      const isActive = chunkStart + idx === activeIdx;
      ctx.strokeText(word, cursorX, y);
      ctx.fillStyle = isActive ? "#FFD000" : "#FFFFFF";
      ctx.fillText(word, cursorX, y);
      cursorX += widths[idx] + spaceW;
    });

    ctx.restore();
    return;
  }

  ctx.save();
  ctx.font =
    style === "outline"
      ? `800 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
      : style === "pill"
        ? `600 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
        : `500 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapLines(ctx, clean, maxWidth);
  if (!lines.length) {
    ctx.restore();
    return;
  }

  // Safe bottom margin (higher on 9:16 Shorts/Reels so platform UI never covers text)
  const bottomMargin = isVertical ? height * 0.14 : height * 0.08;
  const blockHeight = lines.length * lineHeight;
  const startY = height - bottomMargin - blockHeight + lineHeight / 2;

  if (style === "pill") {
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = Math.round(fontSize * 0.7);
    const padY = Math.round(fontSize * 0.42);
    const boxW = Math.min(width * 0.92, widest + padX * 2);
    const boxH = blockHeight + padY * 2 - (lineHeight - fontSize) * 0.5;
    const boxX = (width - boxW) / 2;
    const boxY = startY - lineHeight / 2 - padY + (lineHeight - fontSize) * 0.25;
    const radius = Math.round(fontSize * 0.42);

    ctx.fillStyle = "rgba(9, 9, 11, 0.76)";
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 1.5 * u;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    lines.forEach((line, i) => {
      ctx.fillText(line, width / 2, startY + i * lineHeight);
    });
  } else if (style === "outline") {
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.92)";
    ctx.lineWidth = fontSize * 0.22;
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 10 * u;
    ctx.shadowOffsetY = 3 * u;

    lines.forEach((line, i) => {
      const y = startY + i * lineHeight;
      ctx.strokeText(line, width / 2, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(line, width / 2, y);
    });
  } else {
    // minimal cinema subtitle
    ctx.shadowColor = "rgba(0, 0, 0, 0.92)";
    ctx.shadowBlur = 8 * u;
    ctx.shadowOffsetY = 2 * u;
    ctx.fillStyle = "#f4f4f5";
    lines.forEach((line, i) => {
      ctx.fillText(line, width / 2, startY + i * lineHeight);
    });
  }

  ctx.restore();
}

interface TimelineItem {
  scene: SceneItem;
  take: VideoTake;
  start: number;
  firstFrame: number;
  frames: number;
  blob?: Blob;
}

type FrameReader = { frameAt: (timeSec: number) => Promise<HTMLCanvasElement | OffscreenCanvas | null>; close: () => void };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not open a scene picture."));
    img.src = src;
  });
}

/** Reads exact frames in order from a finished clip, already cropped to fill the export frame. */
async function openClip(item: TimelineItem, width: number, height: number): Promise<FrameReader> {
  if (!item.blob) {
    const img = await loadImage(item.take.demoFrameUrl ?? "");
    const still = document.createElement("canvas");
    still.width = width;
    still.height = height;
    const ctx = still.getContext("2d");
    const k = Math.max(width / (img.naturalWidth || width), height / (img.naturalHeight || height));
    const dw = (img.naturalWidth || width) * k;
    const dh = (img.naturalHeight || height) * k;
    if (ctx) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
    }
    return { frameAt: async () => still, close: () => {} };
  }
  const input = new Input({ source: new BlobSource(item.blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) {
    input.dispose();
    throw new Error(`Scene ${item.scene.order + 1}: this browser cannot read the clip.`);
  }
  const offset = item.start + Math.max(0, await track.getFirstTimestamp());
  const sink = new CanvasSink(track, { width, height, fit: "cover", poolSize: 2 });
  const times = Array.from({ length: item.frames }, (_, i) => offset + i / FPS + 0.001);
  const frames = sink.canvasesAtTimestamps(times);
  let last: HTMLCanvasElement | OffscreenCanvas | null = null;
  return {
    frameAt: async () => {
      const next = await frames.next();
      if (!next.done && next.value) last = next.value.canvas;
      return last;
    },
    close: () => {
      void frames.return(undefined);
      input.dispose();
    },
  };
}

/**
 * Builds the finished film frame by frame: every starred take in order with trims, real dissolves,
 * exact word-timed captions and an offline sound mix. Nothing is recorded live, so quality does not
 * depend on how fast this computer is.
 */
export async function exportFullVideo(
  options: ExportFullVideoOptions
): Promise<{ blob: Blob; ext: "mp4" | "webm"; width: number; height: number; durationSec: number }> {
  const { project, includeCaptions, captionStyle, onProgress, signal } = options;
  const stopIfCancelled = () => {
    if (signal?.aborted) throw new Error("Export cancelled.");
  };
  onProgress?.("Loading clips...", 1);

  const timeline: TimelineItem[] = [];
  let cursor = 0;
  for (const scene of [...project.scenes].sort((a, b) => a.order - b.order)) {
    const take = getActiveTake(scene);
    if (!take) continue;
    const blob = take.hasVideoBlob ? await getBlob(takeBlobKey(take.id)) : undefined;
    if (!blob && !take.demoFrameUrl) continue;
    const { start, duration } = getEffectiveSegment(scene);
    const frames = Math.max(1, Math.round(duration * FPS));
    timeline.push({ scene, take, start, frames, firstFrame: cursor, blob });
    cursor += frames;
  }
  if (!timeline.length) throw new Error("Generate at least one scene clip in Stage 3 before exporting.");
  const totalFrames = cursor;
  const durationSec = totalFrames / FPS;
  stopIfCancelled();

  onProgress?.("Mixing sound...", 3);
  let hasSound = false;
  const audio = await renderAudioMix(durationSec, async (ctx, output) => {
    const place = (buffer: AudioBuffer, volume: number, at: number, offset: number, length: number, loop = false) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      const gain = ctx.createGain();
      // Tiny ramps stop clicks where clips meet
      const v = Math.max(0, Math.min(1, volume));
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(v, at + 0.01);
      gain.gain.setValueAtTime(v, Math.max(at + 0.01, at + length - 0.015));
      gain.gain.linearRampToValueAtTime(0, at + length);
      src.connect(gain).connect(output);
      src.start(at, offset);
      src.stop(at + length);
      hasSound = true;
    };
    for (const item of timeline) {
      if (!item.blob || item.scene.nativeAudioMuted) continue;
      // Clips without a sound track are normal here
      const buffer = await decodeAudio(item.blob).catch(() => null);
      if (buffer) place(buffer, item.scene.nativeAudioVolume ?? 1, item.firstFrame / FPS, item.start, item.frames / FPS);
    }
    const lane = async (key: string, volume: number, loop: boolean) => {
      const blob = await getBlob(key);
      if (blob) place(await decodeAudio(blob), volume, 0, 0, durationSec, loop);
    };
    if (project.bgmTrack?.hasBlob) await lane(bgmBlobKey(project.id), project.bgmTrack.volume ?? 0.35, true);
    if (project.voiceoverTrack?.hasBlob) await lane(voBlobKey(project.id), project.voiceoverTrack.volume ?? 1, false);
  });
  stopIfCancelled();

  const [width, height] = getExportSize(project);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const held = document.createElement("canvas");
  held.width = width;
  held.height = height;
  const heldCtx = held.getContext("2d", { alpha: false });
  if (!ctx || !heldCtx) throw new Error("Canvas 2D context unavailable.");

  const dissolve = project.transition === "crossfade" ? Math.round(DISSOLVE_SEC * FPS) : 0;
  let index = -1;
  let reader: FrameReader | null = null;
  try {
    const result = await encodeClip({
      canvas,
      totalFrames,
      audio: hasSound ? audio : null,
      prefer: options.format,
      signal,
      onProgress: (fraction) => {
        const scene = timeline[Math.max(0, index)].scene;
        onProgress?.(`Scene ${Math.max(0, index) + 1} of ${timeline.length}: ${scene.title}`, Math.min(99, 5 + Math.round(fraction * 94)));
      },
      drawFrame: async (frame) => {
        if (index + 1 < timeline.length && frame >= timeline[index + 1].firstFrame) {
          reader?.close();
          index += 1;
          reader = await openClip(timeline[index], width, height);
        }
        const item = timeline[index];
        const local = frame - item.firstFrame;
        const picture = await reader?.frameAt(local / FPS);
        ctx.fillStyle = "#09090b";
        ctx.fillRect(0, 0, width, height);
        if (picture) ctx.drawImage(picture, 0, 0, width, height);
        if (index > 0 && local < dissolve) {
          // The last picture of the previous shot melts into this one
          ctx.globalAlpha = 1 - (local + 1) / (dissolve + 1);
          ctx.drawImage(held, 0, 0);
          ctx.globalAlpha = 1;
        }
        if (dissolve && local === item.frames - 1) heldCtx.drawImage(canvas, 0, 0);

        drawTopBannerAndHud(ctx, item.scene, width, height, project.aspectRatio);
        const line = item.scene.voiceover;
        if (includeCaptions && line.trim()) {
          const word = getActiveWordIndex(line, item.take.wordTimings, item.start + local / FPS, item.take.durationSec);
          drawCaption(ctx, line, width, height, project.aspectRatio, captionStyle, word);
        }
      },
    });
    onProgress?.("Done", 100);
    return { blob: result.blob, ext: result.ext, width, height, durationSec };
  } finally {
    (reader as FrameReader | null)?.close();
  }
}
