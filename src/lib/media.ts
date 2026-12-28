export function uid(prefix = "id"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function nowMs(): number {
  return Date.now();
}

export function safeFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "kissa-ghar"
  );
}

export function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await fileToDataUrl(blob);
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const cleaned = base64.includes(",") ? base64.split(",")[1] : base64;
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(",");
  const mimeMatch = header.match(/data:(.*?)(;base64)?$/);
  const mimeType = mimeMatch?.[1] || "image/png";
  if (header.includes(";base64")) {
    return base64ToBlob(data, mimeType);
  }
  return new Blob([decodeURIComponent(data ?? "")], { type: mimeType });
}

const SENDABLE_IMAGE = /^image\/(png|jpe?g|webp)$/i;

/**
 * Turns any picture the browser can open (SVG, GIF, HEIC, very large photos) into a PNG or JPEG the
 * video and image models accept, so a character reference is never lost on the way.
 */
export async function toRasterBlob(blob: Blob, maxSide = 1536): Promise<Blob> {
  const isSvg = blob.type.includes("svg");
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("This picture could not be opened."));
      img.src = url;
    });
    const w = img.naturalWidth || 1024;
    const h = img.naturalHeight || 1024;
    const longest = Math.max(w, h);
    if (!isSvg && longest <= maxSide && SENDABLE_IMAGE.test(blob.type)) return blob;
    const scale = isSvg ? maxSide / longest : Math.min(1, maxSide / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.93));
    if (!out) throw new Error("This picture could not be converted.");
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Extracts the final frame of a video Blob using an offscreen <video> + <canvas>.
 */
export async function extractLastFrameFromVideo(
  videoBlob: Blob
): Promise<{ blob: Blob; dataUrl: string }> {
  const url = URL.createObjectURL(videoBlob);
  try {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = "anonymous";

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Could not decode video clip."));
    });

    const targetTime = Math.max(0, (video.duration || 0.2) - 0.08);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(), 2500);
      video.onseeked = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Could not seek to the last frame."));
      };
      video.currentTime = targetTime;
    });

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 720;
    canvas.height = video.videoHeight || 1280;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const blob = dataUrlToBlob(dataUrl);
    return { blob, dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface DiffToken {
  text: string;
  kind: "same" | "added" | "removed";
}

/**
 * Lightweight word-level diff for comparing prompts between two video takes.
 */
export function computeWordDiff(a: string, b: string): DiffToken[] {
  const aw = a.trim().split(/\s+/).filter(Boolean);
  const bw = b.trim().split(/\s+/).filter(Boolean);
  const bSet = new Set(bw.map((w) => w.toLowerCase()));
  const aSet = new Set(aw.map((w) => w.toLowerCase()));
  const out: DiffToken[] = [];

  for (const w of aw) {
    if (!bSet.has(w.toLowerCase())) {
      out.push({ text: w, kind: "removed" });
    }
  }
  for (const w of bw) {
    if (aSet.has(w.toLowerCase())) {
      out.push({ text: w, kind: "same" });
    } else {
      out.push({ text: w, kind: "added" });
    }
  }
  return out;
}

export function formatTimecode(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped % 1) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}
