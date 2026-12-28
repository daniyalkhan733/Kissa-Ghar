import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";
import type { AspectRatio, VideoResolution } from "./schemas";

export const FPS = 24;
export const VO_OFFSET_SEC = 0.2;
const SAMPLE_RATE = 48000;

/** True pixel size: "1080p" means a 1080-pixel short side. */
export function getFrameSize(aspectRatio: AspectRatio, resolution: VideoResolution): [number, number] {
  const short = { "360p": 360, "720p": 720, "1080p": 1080, "4k": 2160 }[resolution];
  const long = Math.round((short * 16) / 9 / 2) * 2;
  return aspectRatio === "9:16" ? [short, long] : aspectRatio === "1:1" ? [short, short] : [long, short];
}

/** Bitrates high enough that fine line work and texture survive a platform re-encode. */
export function bitrateFor(width: number, height: number): number {
  const short = Math.min(width, height);
  return short >= 2160 ? 45_000_000 : short >= 1440 ? 24_000_000 : short >= 1080 ? 14_000_000 : short >= 720 ? 8_000_000 : 3_000_000;
}

/** Mixes sound offline, so audio is sample-exact no matter how slow the computer is. */
export async function renderAudioMix(
  durationSec: number,
  schedule: (ctx: OfflineAudioContext, output: AudioNode) => void | Promise<void>
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(durationSec * SAMPLE_RATE)), SAMPLE_RATE);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 3;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  limiter.connect(ctx.destination);
  await schedule(ctx, limiter);
  return ctx.startRendering();
}

export async function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  return ctx.decodeAudioData(await blob.arrayBuffer());
}

// A message-channel yield keeps the page responsive and, unlike timers, is not slowed in background tabs.
const yieldToPage = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });

export interface EncodeOptions {
  canvas: HTMLCanvasElement;
  totalFrames: number;
  fps?: number;
  prefer?: "mp4" | "webm";
  audio?: AudioBuffer | null;
  drawFrame: (frame: number, timeSec: number) => void | Promise<void>;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface EncodedClip {
  blob: Blob;
  mimeType: string;
  ext: "mp4" | "webm";
}

/** Draws and encodes every frame one by one. Nothing is recorded live, so no frame can be dropped. */
export async function encodeClip(options: EncodeOptions): Promise<EncodedClip> {
  const { canvas, totalFrames, audio, drawFrame, onProgress, signal } = options;
  const fps = options.fps ?? FPS;
  if (typeof VideoEncoder === "undefined") {
    throw new Error("This browser cannot encode video. Please use an up-to-date Chrome or Edge.");
  }
  const { width, height } = canvas;
  const bitrate = bitrateFor(width, height);
  const audioInfo = audio ? { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate, bitrate: 192_000 } : undefined;

  const tryFormat = async (ext: "mp4" | "webm") => {
    const video = await getFirstEncodableVideoCodec(ext === "mp4" ? ["avc"] : ["vp9", "vp8"], { width, height, bitrate, frameRate: fps });
    if (!video) return null;
    const sound = audioInfo ? await getFirstEncodableAudioCodec(ext === "mp4" ? ["aac", "opus"] : ["opus"], audioInfo) : null;
    return audioInfo && !sound ? null : { ext, video, sound };
  };
  const order: Array<"mp4" | "webm"> = options.prefer === "webm" ? ["webm", "mp4"] : ["mp4", "webm"];
  const chosen = (await tryFormat(order[0])) ?? (await tryFormat(order[1]));
  if (!chosen) throw new Error(`This browser cannot encode ${width}×${height} video. Try a lower resolution.`);

  const target = new BufferTarget();
  const format = chosen.ext === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat();
  const output = new Output({ format, target });
  const videoSource = new CanvasSource(canvas, { codec: chosen.video, bitrate, keyFrameInterval: 2, latencyMode: "quality" });
  output.addVideoTrack(videoSource, { frameRate: fps });
  const audioSource = audio && chosen.sound ? new AudioBufferSource({ codec: chosen.sound, bitrate: 192_000 }) : null;
  if (audioSource) output.addAudioTrack(audioSource);

  try {
    await output.start();
    if (audioSource && audio) {
      await audioSource.add(audio);
      audioSource.close();
    }
    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) throw new Error("Export cancelled.");
      await drawFrame(f, f / fps);
      await videoSource.add(f / fps, 1 / fps);
      onProgress?.((f + 1) / totalFrames);
      if (f % 3 === 0) await yieldToPage();
    }
    await output.finalize();
  } catch (err) {
    if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    throw err;
  }
  if (!target.buffer) throw new Error("The encoder returned no video data.");
  const mimeType = chosen.ext === "mp4" ? "video/mp4" : "video/webm";
  return { blob: new Blob([target.buffer], { type: mimeType }), mimeType, ext: chosen.ext };
}

/** Loudness per video frame (0..1), used to open and close mouths in time with the voice. */
export function buildMouthEnvelope(voice: AudioBuffer | null, totalFrames: number, fps = FPS): number[] {
  const env = new Array<number>(totalFrames).fill(0);
  if (!voice) return env;
  const data = voice.getChannelData(0);
  const offset = Math.round(VO_OFFSET_SEC * fps);
  const raw = new Array<number>(totalFrames).fill(0);
  let peak = 0.01;
  for (let f = offset; f < totalFrames; f++) {
    const start = Math.floor(((f - offset) / fps) * voice.sampleRate);
    const end = Math.min(data.length, start + Math.floor(voice.sampleRate / fps));
    if (start >= data.length) break;
    let sum = 0;
    for (let i = start; i < end; i++) sum += data[i] * data[i];
    raw[f] = Math.sqrt(sum / Math.max(1, end - start));
    peak = Math.max(peak, raw[f]);
  }
  for (let f = 0; f < totalFrames; f++) {
    const norm = Math.min(1, (raw[f] / peak) * 1.45);
    const prev = f > 0 ? env[f - 1] : 0;
    env[f] = norm > 0.14 ? prev * 0.35 + norm * 0.65 : prev * 0.4;
  }
  return env;
}

/** Natural mouth movement for a line that has no recorded voice, so characters never talk with a shut mouth. */
export function buildSilentMouth(text: string, totalFrames: number, fps = FPS): number[] {
  const spoken = Math.min(totalFrames / fps - 0.3, Math.max(0.8, text.trim().split(/\s+/).length * 0.36));
  return Array.from({ length: totalFrames }, (_, f) => {
    const t = f / fps - VO_OFFSET_SEC;
    if (!text.trim() || t < 0 || t > spoken) return 0;
    const pause = Math.sin(t * 1.9) > 0.93 ? 0 : 1;
    return pause * (0.15 + 0.75 * Math.abs(Math.sin(t * 9.3) * Math.cos(t * 3.7 + 0.6)));
  });
}

/** Estimates when each word starts by spreading the words over the parts of the clip that contain speech. */
export function buildWordTimings(text: string, envelope: number[], fps = FPS): number[] {
  const list = text.trim().split(/\s+/).filter(Boolean);
  const voiced = envelope.map((v, f) => ({ v, f })).filter((e) => e.v > 0.1).map((e) => e.f);
  if (!list.length || voiced.length < list.length) return [];
  const weights = list.map((w) => Math.max(2, w.length) + (/[,.!?।—–]$/.test(w) ? 2 : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  let used = 0;
  return weights.map((w) => {
    const frame = voiced[Math.min(voiced.length - 1, Math.floor((used / total) * voiced.length))];
    used += w;
    return Number((frame / fps).toFixed(3));
  });
}
