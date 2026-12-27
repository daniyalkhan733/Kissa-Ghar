import { promises as fs } from "node:fs";
import path from "node:path";

export const STUDIO_DATA_DIR = path.join(process.cwd(), "studio-data");
export const PROJECTS_DIR = path.join(STUDIO_DATA_DIR, "projects");
export const VAULT_DIR = path.join(STUDIO_DATA_DIR, "vault");
export const VAULT_FILE = path.join(VAULT_DIR, "characters.json");
export const WORLD_FILE = path.join(VAULT_DIR, "world.json");
export const MEDIA_DIR = path.join(STUDIO_DATA_DIR, "media");

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleaned) throw new Error("Invalid storage ID");
  return cleaned;
}

export async function ensureStudioDirs() {
  await Promise.all([
    fs.mkdir(PROJECTS_DIR, { recursive: true }),
    fs.mkdir(path.join(VAULT_DIR, "images"), { recursive: true }),
    fs.mkdir(path.join(VAULT_DIR, "world"), { recursive: true }),
    fs.mkdir(path.join(MEDIA_DIR, "assets"), { recursive: true }),
    fs.mkdir(path.join(MEDIA_DIR, "takes"), { recursive: true }),
    fs.mkdir(path.join(MEDIA_DIR, "audio"), { recursive: true }),
  ]);
}

export function extForMime(mimeType: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("webm")) return "webm";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("svg")) return "svg";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("webp")) return "webp";
  if (m.includes("wav")) return "wav";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("png")) return "png";
  return "bin";
}

export function mimeForExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case ".webm": return "video/webm";
    case ".mp4": return "video/mp4";
    case ".svg": return "image/svg+xml";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".png": return "image/png";
    case ".wav": return "audio/wav";
    case ".mp3": return "audio/mpeg";
    case ".ogg": return "audio/ogg";
    default: return "application/octet-stream";
  }
}

/** Maps logical blob key (`asset:<id>`, `take:<id>`, `vault:<id>`, `vo:<id>`, `bgm:<id>`) to its folder + base filename. */
export function resolveMediaLocation(key: string): { dir: string; baseName: string } {
  const idx = key.indexOf(":");
  if (idx <= 0) throw new Error("Invalid media key format");
  const prefix = key.slice(0, idx);
  const id = sanitizeId(key.slice(idx + 1));

  switch (prefix) {
    case "asset":
      return { dir: path.join(MEDIA_DIR, "assets"), baseName: id };
    case "take":
      return { dir: path.join(MEDIA_DIR, "takes"), baseName: id };
    case "vault":
      return { dir: path.join(VAULT_DIR, "images"), baseName: id };
    case "world":
      return { dir: path.join(VAULT_DIR, "world"), baseName: id };
    case "vo":
      return { dir: path.join(MEDIA_DIR, "audio"), baseName: `vo-${id}` };
    case "scenevo":
      return { dir: path.join(MEDIA_DIR, "audio"), baseName: id };
    case "bgm":
      return { dir: path.join(MEDIA_DIR, "audio"), baseName: `bgm-${id}` };
    default:
      throw new Error("Unsupported media key prefix");
  }
}

export async function findMediaFile(key: string): Promise<string | null> {
  const { dir, baseName } = resolveMediaLocation(key);
  try {
    const entries = await fs.readdir(/*turbopackIgnore: true*/ dir);
    const match = entries.find((name) => path.parse(name).name === baseName);
    return match ? path.join(/*turbopackIgnore: true*/ dir, match) : null;
  } catch {
    return null;
  }
}

export async function writeMediaFile(key: string, data: Buffer, mimeType: string): Promise<string> {
  await ensureStudioDirs();
  const existing = await findMediaFile(key);
  if (existing) {
    await fs.unlink(existing).catch(() => {});
  }
  const { dir, baseName } = resolveMediaLocation(key);
  const filePath = path.join(dir, `${baseName}.${extForMime(mimeType)}`);
  await fs.writeFile(filePath, data);
  return filePath;
}

export async function removeMediaFile(key: string): Promise<void> {
  const existing = await findMediaFile(key);
  if (existing) {
    await fs.unlink(existing).catch(() => {});
  }
}
