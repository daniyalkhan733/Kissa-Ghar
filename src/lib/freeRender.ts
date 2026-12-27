import type { AspectRatio, VideoResolution } from "./schemas";

export interface FreeMotionConfig {
  camera: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "tilt-up" | "tilt-down" | "drift";
  particles: "fireflies" | "rain" | "embers" | "snow" | "dust" | "none";
  accentColor: string;
}

function getDimensions(aspectRatio: AspectRatio, resolution: VideoResolution): [number, number] {
  const shortSide =
    resolution === "4k" ? 1080 : resolution === "1080p" ? 720 : resolution === "720p" ? 540 : 360;
  if (aspectRatio === "9:16") {
    return [shortSide, Math.round((shortSide * 16) / 9 / 2) * 2];
  }
  if (aspectRatio === "1:1") {
    return [shortSide, shortSide];
  }
  return [Math.round((shortSide * 16) / 9 / 2) * 2, shortSide];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode scene illustration."));
    img.src = src;
  });
}

function pickMimeType(withAudio: boolean): string {
  const candidates = withAudio
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return "video/webm";
}

function buildNoiseBuffer(ctx: AudioContext, seconds: number, soft = true): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    if (soft) {
      // Gentle pink-ish smoothing for rain/wind
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.1;
    } else {
      data[i] = white * 0.6;
    }
  }
  return buffer;
}

function scheduleAmbientBed(
  ctx: AudioContext,
  dest: AudioNode,
  kind: FreeMotionConfig["particles"],
  durationSec: number,
  duckedForVo: boolean
) {
  const master = ctx.createGain();
  const baseVol = duckedForVo ? 0.14 : 0.28;
  master.gain.setValueAtTime(0.0001, ctx.currentTime);
  master.gain.linearRampToValueAtTime(baseVol, ctx.currentTime + 0.45);
  master.gain.setValueAtTime(baseVol, ctx.currentTime + Math.max(0.5, durationSec - 0.55));
  master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
  master.connect(dest);

  if (kind === "rain") {
    const src = ctx.createBufferSource();
    src.buffer = buildNoiseBuffer(ctx, Math.max(2, Math.ceil(durationSec)), true);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1400;
    filter.Q.value = 0.6;

    const gain = ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(filter).connect(gain).connect(master);
    src.start(ctx.currentTime);
    src.stop(ctx.currentTime + durationSec);
  } else if (kind === "snow") {
    const src = ctx.createBufferSource();
    src.buffer = buildNoiseBuffer(ctx, Math.max(2, Math.ceil(durationSec)), true);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    src.connect(filter).connect(master);
    src.start(ctx.currentTime);
    src.stop(ctx.currentTime + durationSec);
  }

  // Warm subtle cinematic drone pad for every mood
  const freqs =
    kind === "embers"
      ? [110, 164.81, 220] // Warm A minor/open fifth
      : kind === "rain"
        ? [130.81, 196.0, 246.94] // Moody C maj7-ish
        : [146.83, 220.0, 293.66]; // Dreamy D open pad

  for (const f of freqs) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 480;
    const g = ctx.createGain();
    g.gain.value = kind === "rain" ? 0.14 : 0.22;
    osc.connect(lp).connect(g).connect(master);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + durationSec);
  }

  // Soft twinkling chimes for fireflies / dust / magic
  if (kind === "fireflies" || kind === "dust") {
    const notes = [587.33, 659.25, 880, 783.99, 523.25];
    const step = Math.max(1.2, durationSec / 4);
    for (let t = 0.4; t < durationSec - 0.6; t += step) {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = notes[Math.floor(Math.random() * notes.length)];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.linearRampToValueAtTime(0.16, ctx.currentTime + t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 1.1);
      osc.connect(g).connect(master);
      osc.start(ctx.currentTime + t);
      osc.stop(ctx.currentTime + t + 1.15);
    }
  }
}

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
}

/**
 * Renders a real playable WebM animated video clip directly in the browser using
 * HTML5 Canvas + Web Audio API (optional TTS Voiceover + Ambient SFX) + MediaRecorder.
 */
export async function renderFreeAnimatedClip(options: {
  svg?: string;
  imageUrl?: string;
  durationSec: number;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  motion: FreeMotionConfig;
  caption?: string;
  voiceoverBlob?: Blob;
  enableAmbient?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<{
  blob: Blob;
  mimeType: string;
  posterDataUrl: string;
  actualDurationSec: number;
  hasAudio: boolean;
}> {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("In-browser video rendering requires a modern desktop browser.");
  }

  const [width, height] = getDimensions(options.aspectRatio, options.resolution);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  let imgSrc = options.imageUrl;
  let tempSvgUrl: string | undefined;
  if (!imgSrc && options.svg) {
    const svgBlob = new Blob([options.svg], { type: "image/svg+xml;charset=utf-8" });
    tempSvgUrl = URL.createObjectURL(svgBlob);
    imgSrc = tempSvgUrl;
  }

  let baseImage: HTMLImageElement | null = null;
  let audioCtx: AudioContext | null = null;

  try {
    if (imgSrc) {
      baseImage = await loadImage(imgSrc);
    }

    // Prepare optional Web Audio mix (TTS Voiceover + Ambient soundscape)
    let voBuffer: AudioBuffer | null = null;
    let audioDest: MediaStreamAudioDestinationNode | null = null;
    const wantAudio = Boolean(options.voiceoverBlob) || Boolean(options.enableAmbient);

    if (wantAudio && typeof AudioContext !== "undefined") {
      try {
        audioCtx = new AudioContext();
        if (audioCtx.state === "suspended") {
          await audioCtx.resume().catch(() => {});
        }
        audioDest = audioCtx.createMediaStreamDestination();
        if (options.voiceoverBlob) {
          const ab = await options.voiceoverBlob.arrayBuffer();
          voBuffer = await audioCtx.decodeAudioData(ab);
        }
      } catch {
        // Fallback gracefully to video-only if AudioContext decoding fails
        audioDest = null;
      }
    }

    // Auto-extend duration slightly if narration exceeds scene duration so it never clips
    const actualDurationSec = voBuffer
      ? Math.max(options.durationSec, Number((voBuffer.duration + 0.7).toFixed(1)))
      : options.durationSec;

    // Seed atmospheric particles
    const count =
      options.motion.particles === "rain"
        ? 75
        : options.motion.particles === "none"
          ? 0
          : 34;

    const particles: Particle[] = Array.from({ length: count }, () => {
      const rand = () => Math.random();
      if (options.motion.particles === "rain") {
        return {
          x: rand() * width,
          y: rand() * height,
          r: 1 + rand() * 1.4,
          vx: -28 - rand() * 20,
          vy: 280 + rand() * 220,
          phase: rand() * Math.PI * 2,
          alpha: 0.25 + rand() * 0.45,
        };
      }
      if (options.motion.particles === "embers") {
        return {
          x: rand() * width,
          y: rand() * height,
          r: 1.5 + rand() * 3,
          vx: (rand() - 0.5) * 28,
          vy: -35 - rand() * 45,
          phase: rand() * Math.PI * 2,
          alpha: 0.45 + rand() * 0.5,
        };
      }
      if (options.motion.particles === "snow") {
        return {
          x: rand() * width,
          y: rand() * height,
          r: 1.5 + rand() * 3.5,
          vx: (rand() - 0.5) * 22,
          vy: 26 + rand() * 40,
          phase: rand() * Math.PI * 2,
          alpha: 0.45 + rand() * 0.45,
        };
      }
      return {
        x: rand() * width,
        y: rand() * height,
        r: options.motion.particles === "fireflies" ? 2 + rand() * 3.2 : 1.2 + rand() * 2.2,
        vx: (rand() - 0.5) * 24,
        vy: (rand() - 0.5) * 20,
        phase: rand() * Math.PI * 2,
        alpha: 0.3 + rand() * 0.6,
      };
    });

    const fps = 24;
    const videoStream = canvas.captureStream(fps);
    const hasAudio = Boolean(audioCtx && audioDest && (voBuffer || options.enableAmbient));
    const combinedStream = hasAudio && audioDest
      ? new MediaStream([...videoStream.getVideoTracks(), ...audioDest.stream.getAudioTracks()])
      : videoStream;

    const mimeType = pickMimeType(hasAudio);
    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: options.resolution === "360p" ? 900_000 : 2_000_000,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      recorder.onerror = () => reject(new Error("MediaRecorder failed while encoding video clip."));
    });

    const drawFrame = (progress: number, elapsedSec: number) => {
      const ease = 0.5 - Math.cos(progress * Math.PI) * 0.5;
      let scale = 1.08;
      let offsetX = 0;
      let offsetY = 0;

      switch (options.motion.camera) {
        case "zoom-in":
          scale = 1.02 + ease * 0.24;
          offsetY = -ease * height * 0.02;
          break;
        case "zoom-out":
          scale = 1.26 - ease * 0.24;
          offsetY = (1 - ease) * height * 0.02;
          break;
        case "pan-left":
          scale = 1.16;
          offsetX = (0.5 - ease) * width * 0.1;
          break;
        case "pan-right":
          scale = 1.16;
          offsetX = (ease - 0.5) * width * 0.1;
          break;
        case "tilt-up":
          scale = 1.16;
          offsetY = (0.5 - ease) * height * 0.1;
          break;
        case "tilt-down":
          scale = 1.16;
          offsetY = (ease - 0.5) * height * 0.1;
          break;
        default:
          scale = 1.08 + Math.sin(progress * Math.PI) * 0.05;
          offsetX = Math.sin(elapsedSec * 0.8) * width * 0.025;
          offsetY = Math.cos(elapsedSec * 0.6) * height * 0.02;
          break;
      }

      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, width, height);

      if (baseImage) {
        const imgAspect = (baseImage.naturalWidth || width) / (baseImage.naturalHeight || height);
        const canvasAspect = width / height;
        let dw = width * scale;
        let dh = height * scale;
        if (imgAspect > canvasAspect) {
          dw = dh * imgAspect;
        } else {
          dh = dw / imgAspect;
        }
        const dx = (width - dw) / 2 + offsetX;
        const dy = (height - dh) / 2 + offsetY;
        ctx.drawImage(baseImage, dx, dy, dw, dh);
      } else {
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, "#101528");
        grad.addColorStop(1, "#2a1622");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      if (particles.length > 0) {
        ctx.save();
        for (const p of particles) {
          const px = ((p.x + p.vx * elapsedSec) % width + width) % width;
          const py = ((p.y + p.vy * elapsedSec) % height + height) % height;
          const twinkle = 0.6 + 0.4 * Math.sin(elapsedSec * 3.1 + p.phase);

          if (options.motion.particles === "rain") {
            ctx.strokeStyle = `rgba(220, 235, 255, ${p.alpha})`;
            ctx.lineWidth = p.r;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + p.vx * 0.045, py + p.vy * 0.045);
            ctx.stroke();
          } else if (options.motion.particles === "snow") {
            ctx.fillStyle = `rgba(255,255,255,${p.alpha * twinkle})`;
            ctx.beginPath();
            ctx.arc(px, py, p.r, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const glowR = p.r * (options.motion.particles === "fireflies" ? 4.2 : 2.6);
            const g = ctx.createRadialGradient(px, py, 0, px, py, glowR);
            g.addColorStop(0, options.motion.accentColor || "#fbbf24");
            g.addColorStop(1, "rgba(0,0,0,0)");
            ctx.globalAlpha = p.alpha * twinkle;
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, glowR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Cinematic vignette
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.32,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.42)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);

      // Fade in / out
      const fadeIn = Math.min(1, elapsedSec / 0.35);
      const fadeOut = Math.min(1, (actualDurationSec - elapsedSec) / 0.4);
      const fadeAlpha = Math.max(0, 1 - Math.min(fadeIn, fadeOut));
      if (fadeAlpha > 0.01) {
        ctx.fillStyle = `rgba(9,9,11,${fadeAlpha})`;
        ctx.fillRect(0, 0, width, height);
      }
    };

    // Capture mid-frame poster before starting recorder
    drawFrame(0.5, actualDurationSec * 0.5);
    const posterDataUrl = canvas.toDataURL("image/jpeg", 0.88);

    // Start recording + schedule Web Audio tracks synchronized at t = 0
    recorder.start();
    if (audioCtx && audioDest) {
      if (options.enableAmbient) {
        scheduleAmbientBed(
          audioCtx,
          audioDest,
          options.motion.particles,
          actualDurationSec,
          Boolean(voBuffer)
        );
      }
      if (voBuffer) {
        const voSrc = audioCtx.createBufferSource();
        voSrc.buffer = voBuffer;
        const voGain = audioCtx.createGain();
        voGain.gain.value = 1.0;
        voSrc.connect(voGain).connect(audioDest);
        voSrc.start(audioCtx.currentTime + 0.25);
      }
    }

    const totalMs = Math.max(1500, actualDurationSec * 1000);
    const startTs = performance.now();

    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const elapsedMs = Math.min(totalMs, now - startTs);
        const progress = elapsedMs / totalMs;
        drawFrame(progress, elapsedMs / 1000);
        options.onProgress?.(Math.round(progress * 100));
        if (elapsedMs < totalMs) {
          requestAnimationFrame(tick);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(tick);
    });

    recorder.stop();
    const blob = await donePromise;
    return { blob, mimeType, posterDataUrl, actualDurationSec, hasAudio };
  } finally {
    if (tempSvgUrl) URL.revokeObjectURL(tempSvgUrl);
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  }
}
