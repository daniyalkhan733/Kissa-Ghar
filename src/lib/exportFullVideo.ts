import type { Project, SceneItem } from "./schemas";
import { bgmBlobKey, getBlob, takeBlobKey, voBlobKey } from "./storage";

export type CaptionStyle = "karaoke" | "pill" | "outline" | "minimal";

export interface ExportFullVideoOptions {
  project: Project;
  format: "mp4" | "webm";
  includeCaptions: boolean;
  captionStyle: CaptionStyle;
  signal?: AbortSignal;
  onProgress?: (status: string, pct: number) => void;
}

function getExportDimensions(project: Project): [number, number] {
  if (project.aspectRatio === "9:16") return [720, 1280];
  if (project.aspectRatio === "1:1") return [960, 960];
  return [1280, 720];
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

  // Top comedic pill banner (emerald @lalajipromax style)
  if (scene.topBanner?.trim()) {
    const label = scene.topBanner.trim();
    const fontSize = Math.round(isVertical ? Math.max(18, width * 0.032) : Math.max(16, height * 0.03));
    ctx.save();
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const maxW = width * 0.88;
    const textW = Math.min(maxW - 36, ctx.measureText(label).width);
    const pillW = Math.min(maxW, textW + Math.round(fontSize * 1.4));
    const pillH = Math.round(fontSize * 1.9);
    const x = (width - pillW) / 2;
    const y = isVertical ? height * 0.065 : height * 0.05;

    ctx.fillStyle = "#16a34a";
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, width / 2, y + pillH / 2 + 1, pillW - 22);
    ctx.restore();
  }

  // Dark slate HUD gag card overlay (e.g., "FAKE BUSY METER | Work: 10%")
  if (scene.hudCard?.title?.trim() && scene.hudCard?.metric?.trim()) {
    const title = scene.hudCard.title.trim().toUpperCase();
    const metric = scene.hudCard.metric.trim();
    const badge = scene.hudCard.badge?.trim().toUpperCase();
    const cardW = Math.min(width * 0.82, 520);
    const cardH = Math.round(isVertical ? 88 : 74);
    const x = (width - cardW) / 2;
    const y = isVertical ? height * 0.56 : height * 0.6;

    ctx.save();
    ctx.fillStyle = "rgba(20, 26, 36, 0.9)";
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#38bdf8";
    ctx.font = `700 ${Math.round(isVertical ? 14 : 13)}px ui-monospace, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(title, x + 16, y + 14);

    if (badge) {
      ctx.font = `800 ${Math.round(isVertical ? 12 : 11)}px system-ui, sans-serif`;
      const bw = ctx.measureText(badge).width + 18;
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.roundRect(x + cardW - bw - 14, y + 11, bw, 22, 6);
      ctx.fill();
      ctx.fillStyle = "#09090b";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge, x + cardW - bw / 2 - 14, y + 22);
    }

    ctx.fillStyle = "#f8fafc";
    ctx.font = `700 ${Math.round(isVertical ? 20 : 18)}px system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(metric, x + 16, y + cardH - 15, cardW - 32);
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
  progress = 0
) {
  const clean = text.trim();
  if (!clean) return;

  const isVertical = aspectRatio === "9:16";
  const fontSize = Math.round(
    isVertical ? Math.max(26, width * 0.044) : Math.max(24, height * 0.042)
  );
  const maxWidth = width * 0.84;
  const lineHeight = Math.round(fontSize * 1.32);

  // Karaoke word-highlight style (@lalajipromax viral Hinglish look!)
  if (style === "karaoke") {
    const words = clean.split(/\s+/).filter(Boolean);
    const activeIdx = Math.min(words.length - 1, Math.floor(Math.max(0, Math.min(0.999, progress)) * words.length));
    // Show crisp 3–4 word window around active word
    const chunkSize = 4;
    const chunkStart = Math.floor(activeIdx / chunkSize) * chunkSize;
    const chunk = words.slice(chunkStart, chunkStart + chunkSize);

    ctx.save();
    ctx.font = `900 ${Math.round(fontSize * 1.22)}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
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
    ctx.lineWidth = Math.max(7, Math.round(fontSize * 0.28));
    ctx.shadowColor = "rgba(0,0,0,0.75)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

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
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    lines.forEach((line, i) => {
      ctx.fillText(line, width / 2, startY + i * lineHeight);
    });
  } else if (style === "outline") {
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.92)";
    ctx.lineWidth = Math.max(5, Math.round(fontSize * 0.22));
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;

    lines.forEach((line, i) => {
      const y = startY + i * lineHeight;
      ctx.strokeText(line, width / 2, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(line, width / 2, y);
    });
  } else {
    // minimal cinema subtitle
    ctx.shadowColor = "rgba(0, 0, 0, 0.92)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#f4f4f5";
    lines.forEach((line, i) => {
      ctx.fillText(line, width / 2, startY + i * lineHeight);
    });
  }

  ctx.restore();
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  alpha = 1
) {
  if (!srcW || !srcH) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  let dw = dstW;
  let dh = dstH;
  if (srcRatio > dstRatio) {
    dw = dstH * srcRatio;
  } else {
    dh = dstW / srcRatio;
  }
  ctx.drawImage(source, (dstW - dw) / 2, (dstH - dh) / 2, dw, dh);
  ctx.restore();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load scene image frame."));
    img.src = src;
  });
}

function pickRecorderMime(preferMp4: boolean): { mimeType: string; isNativeMp4: boolean } {
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "video/webm", isNativeMp4: false };
  }
  if (preferMp4) {
    // Chrome 126+, Edge, and Safari support fast hardware-accelerated MP4 recording directly!
    const mp4Candidates = [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=avc1,mp4a.40.2",
      "video/mp4;codecs=avc1",
      "video/mp4",
    ];
    for (const m of mp4Candidates) {
      if (MediaRecorder.isTypeSupported(m)) {
        return { mimeType: m, isNativeMp4: true };
      }
    }
  }
  const webmCandidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const m of webmCandidates) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, isNativeMp4: false };
    }
  }
  return { mimeType: "video/webm", isNativeMp4: false };
}

function getEffectiveSegment(scene: SceneItem): { start: number; end: number; duration: number } {
  const starred =
    scene.takes.find((t) => t.id === scene.starredTakeId) ??
    scene.takes.find((t) => t.status === "completed");
  const rawDur = starred?.durationSec ?? scene.durationSec;
  const start = Math.max(0, Math.min(scene.trimStartSec || 0, rawDur - 0.5));
  const end =
    scene.trimEndSec !== undefined
      ? Math.max(start + 0.5, Math.min(scene.trimEndSec, rawDur))
      : rawDur;
  return { start, end, duration: Math.max(0.5, end - start) };
}

async function transcodeWebmToMp4(
  webmBlob: Blob,
  onProgress?: (status: string, pct: number) => void
): Promise<Blob> {
  onProgress?.("Loading browser MP4 encoder (first time only)...", 72);

  const { FFmpeg } = await import("@ffmpeg/ffmpeg");
  const { fetchFile, toBlobURL } = await import("@ffmpeg/util");

  const ffmpeg = new FFmpeg();
  ffmpeg.on("progress", ({ progress }) => {
    const p = Math.min(99, Math.max(75, Math.round(75 + progress * 24)));
    onProgress?.(`Converting to MP4 (${Math.round(progress * 100)}%)...`, p);
  });

  // Single-threaded core (no COOP/COEP SharedArrayBuffer required!)
  const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
  });

  await ffmpeg.writeFile("input.webm", await fetchFile(webmBlob));
  onProgress?.("Encoding H.264 + AAC MP4...", 76);

  await ffmpeg.exec([
    "-i",
    "input.webm",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-tune",
    "zerolatency",
    "-crf",
    "26",
    "-r",
    "24",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "output.mp4",
  ]);

  const data = await ffmpeg.readFile("output.mp4");
  ffmpeg.terminate();
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new TextEncoder().encode(String(data));
  return new Blob([bytes], { type: "video/mp4" });
}

/**
 * Stitches every starred scene in order inside the browser (respecting trims, audio levels,
 * crossfade/cut transitions, optional BGM/VO tracks, and optional burned-in captions),
 * then converts to a standard H.264/AAC `.mp4` via single-threaded `ffmpeg.wasm`.
 */
export async function exportFullVideo(
  options: ExportFullVideoOptions
): Promise<{ blob: Blob; ext: "mp4" | "webm"; fellBackToWebm: boolean; nativeMp4?: boolean }> {
  const { project, includeCaptions, captionStyle, onProgress, signal } = options;
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);
  const playableScenes = ordered.filter((s) => {
    const starred =
      s.takes.find((t) => t.id === s.starredTakeId) ??
      s.takes.find((t) => t.status === "completed");
    return Boolean(starred && (starred.hasVideoBlob || starred.demoFrameUrl));
  });

  if (playableScenes.length === 0) {
    throw new Error("Generate at least one scene clip in Stage 3 before exporting.");
  }

  const [width, height] = getExportDimensions(project);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");

  // Audio bus mixing every scene's real audio + optional BGM/VO tracks
  const audioCtx = typeof AudioContext !== "undefined" ? new AudioContext() : null;
  if (audioCtx?.state === "suspended") {
    await audioCtx.resume().catch(() => {});
  }
  const audioDest = audioCtx ? audioCtx.createMediaStreamDestination() : null;

  const videoStream = canvas.captureStream(24);
  const combinedStream =
    audioDest && audioDest.stream.getAudioTracks().length > 0
      ? new MediaStream([...videoStream.getVideoTracks(), ...audioDest.stream.getAudioTracks()])
      : videoStream;

  const { mimeType, isNativeMp4 } = pickRecorderMime(options.format === "mp4");
  const progressCap = isNativeMp4 || options.format === "webm" ? 98 : 68;
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 2_800_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  const stoppedPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error("Browser video recorder failed."));
  });

  // Start optional project-wide BGM & VO tracks
  const extraAudioNodes: HTMLAudioElement[] = [];
  const tempUrls: string[] = [];
  const startTrack = async (blobKey: string, volume: number, loop: boolean) => {
    if (!audioCtx || !audioDest) return;
    const b = await getBlob(blobKey);
    if (!b) return;
    const u = URL.createObjectURL(b);
    tempUrls.push(u);
    const el = new Audio(u);
    el.loop = loop;
    el.crossOrigin = "anonymous";
    const src = audioCtx.createMediaElementSource(el);
    const g = audioCtx.createGain();
    g.gain.value = Math.max(0, Math.min(1, volume));
    src.connect(g).connect(audioDest);
    extraAudioNodes.push(el);
    el.play().catch(() => {});
  };

  try {
    recorder.start();

    if (project.bgmTrack?.hasBlob) {
      await startTrack(bgmBlobKey(project.id), project.bgmTrack.volume ?? 0.35, true);
    }
    if (project.voiceoverTrack?.hasBlob) {
      await startTrack(voBlobKey(project.id), project.voiceoverTrack.volume ?? 1, false);
    }

    const totalAllSec = playableScenes.reduce((acc, s) => acc + getEffectiveSegment(s).duration, 0);
    let elapsedAllSec = 0;

    for (let i = 0; i < playableScenes.length; i++) {
      const scene = playableScenes[i];
      const starred =
        scene.takes.find((t) => t.id === scene.starredTakeId) ??
        scene.takes.find((t) => t.status === "completed")!;
      const { start, end, duration } = getEffectiveSegment(scene);
      const doFadeIn = project.transition === "crossfade" && i > 0;
      const doFadeOut = project.transition === "crossfade" && i < playableScenes.length - 1;

      if (signal?.aborted) {
        throw new Error("Export cancelled.");
      }

      onProgress?.(
        `${isNativeMp4 ? "Exporting MP4" : "Stitching"} scene ${i + 1}/${playableScenes.length}: ${scene.title}...`,
        Math.round((elapsedAllSec / totalAllSec) * progressCap)
      );

      if (starred.hasVideoBlob) {
        const blob = await getBlob(takeBlobKey(starred.id));
        if (!blob) continue;
        const url = URL.createObjectURL(blob);
        tempUrls.push(url);

        const video = document.createElement("video");
        video.src = url;
        video.playsInline = true;
        video.crossOrigin = "anonymous";
        video.muted = false; // Must stay unmuted when routed into AudioContext so output records audio
        video.volume = 1;

        await new Promise<void>((resolve, reject) => {
          video.onloadedmetadata = () => resolve();
          video.onerror = () => reject(new Error(`Could not decode Scene ${i + 1} video.`));
        });

        // Route this scene's audio through Web Audio gain node respecting mute/volume
        if (audioCtx && audioDest) {
          try {
            const srcNode = audioCtx.createMediaElementSource(video);
            const gainNode = audioCtx.createGain();
            gainNode.gain.value = scene.nativeAudioMuted
              ? 0
              : Math.max(0, Math.min(1, scene.nativeAudioVolume ?? 1));
            srcNode.connect(gainNode).connect(audioDest);
          } catch {
            video.muted = scene.nativeAudioMuted;
          }
        }

        if (start > 0) {
          await new Promise<void>((resolve) => {
            const t = window.setTimeout(resolve, 1200);
            video.onseeked = () => {
              window.clearTimeout(t);
              resolve();
            };
            video.currentTime = Math.min(start, Math.max(0, (video.duration || start) - 0.1));
          });
        }

        await video.play().catch(() => {});

        await new Promise<void>((resolve) => {
          const startedAt = performance.now();
          const maxEnd = Math.min(end, video.duration || end);

          const drawTick = () => {
            const curSec = video.currentTime;
            const localElapsed = Math.max(0, (performance.now() - startedAt) / 1000);
            const fadeIn = doFadeIn ? Math.min(1, localElapsed / 0.35) : 1;
            const fadeOut = doFadeOut ? Math.min(1, (duration - localElapsed) / 0.35) : 1;
            const alpha = Math.max(0, Math.min(fadeIn, fadeOut));

            ctx.fillStyle = "#09090b";
            ctx.fillRect(0, 0, width, height);
            drawCover(ctx, video, video.videoWidth || width, video.videoHeight || height, width, height, alpha);

            if (project.styleBible.preset === "office-sitcom") {
              drawTopBannerAndHud(ctx, scene, width, height, project.aspectRatio);
            }

            if (includeCaptions && scene.voiceover.trim()) {
              drawCaption(
                ctx,
                scene.voiceover,
                width,
                height,
                project.aspectRatio,
                captionStyle,
                Math.min(1, localElapsed / Math.max(0.5, duration))
              );
            }

            const overallPct = Math.min(
              progressCap,
              Math.round(((elapsedAllSec + Math.min(duration, localElapsed)) / totalAllSec) * progressCap)
            );
            onProgress?.(
              `${isNativeMp4 ? "Exporting MP4" : "Stitching"} scene ${i + 1}/${playableScenes.length}: ${scene.title}...`,
              overallPct
            );

            if (signal?.aborted || video.ended || curSec >= maxEnd - 0.04 || localElapsed >= duration + 0.35) {
              video.pause();
              resolve();
            } else {
              requestAnimationFrame(drawTick);
            }
          };
          requestAnimationFrame(drawTick);
        });
      } else if (starred.demoFrameUrl) {
        const img = await loadImage(starred.demoFrameUrl);
        await new Promise<void>((resolve) => {
          const startedAt = performance.now();
          const totalMs = duration * 1000;
          const tick = () => {
            const ms = Math.min(totalMs, performance.now() - startedAt);
            const sec = ms / 1000;
            const fadeIn = doFadeIn ? Math.min(1, sec / 0.35) : 1;
            const fadeOut = doFadeOut ? Math.min(1, (duration - sec) / 0.35) : 1;
            ctx.fillStyle = "#09090b";
            ctx.fillRect(0, 0, width, height);
            drawCover(ctx, img, img.naturalWidth || width, img.naturalHeight || height, width, height, Math.min(fadeIn, fadeOut));
            if (project.styleBible.preset === "office-sitcom") {
              drawTopBannerAndHud(ctx, scene, width, height, project.aspectRatio);
            }

            if (includeCaptions && scene.voiceover.trim()) {
              drawCaption(
                ctx,
                scene.voiceover,
                width,
                height,
                project.aspectRatio,
                captionStyle,
                Math.min(1, sec / Math.max(0.5, duration))
              );
            }
            if (ms >= totalMs) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      }

      elapsedAllSec += duration;
    }

    extraAudioNodes.forEach((a) => a.pause());
    recorder.stop();
    const stitchedBlob = await stoppedPromise;

    if (signal?.aborted) {
      throw new Error("Export cancelled.");
    }

    // Fast path: native browser H.264/AAC MP4 (zero WASM wait!)
    if (options.format === "mp4" && isNativeMp4) {
      onProgress?.("MP4 ready!", 100);
      return {
        blob: new Blob([stitchedBlob], { type: "video/mp4" }),
        ext: "mp4",
        fellBackToWebm: false,
        nativeMp4: true,
      };
    }

    if (options.format === "webm") {
      onProgress?.("Done!", 100);
      return { blob: stitchedBlob, ext: "webm", fellBackToWebm: false };
    }

    try {
      const mp4Blob = await transcodeWebmToMp4(stitchedBlob, onProgress);
      onProgress?.("MP4 ready!", 100);
      return { blob: mp4Blob, ext: "mp4", fellBackToWebm: false, nativeMp4: false };
    } catch {
      onProgress?.("Downloaded stitched WebM (MP4 encoder unavailable)", 100);
      return { blob: stitchedBlob, ext: "webm", fellBackToWebm: true };
    }
  } finally {
    extraAudioNodes.forEach((a) => a.pause());
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  }
}
