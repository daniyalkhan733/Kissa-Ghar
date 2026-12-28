import type { Project } from "./schemas";

/** Where everything lives in the online store. Used by the browser, the server and the copy script. */

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleaned) throw new Error("Invalid storage ID");
  return cleaned;
}

const FOLDERS: Record<string, (id: string) => string> = {
  project: (id) => `projects/${id}.json`,
  asset: (id) => `media/assets/${id}`,
  take: (id) => `media/takes/${id}`,
  scenevo: (id) => `media/audio/${id}`,
  vo: (id) => `media/audio/vo-${id}`,
  bgm: (id) => `media/audio/bgm-${id}`,
  vault: (id) => `vault/images/${id}`,
  world: (id) => `vault/world/${id}`,
};

/** `take:abc` → `media/takes/abc`. No file extension, so a file is found without listing the folder. */
export function cloudPath(key: string): string {
  const idx = key.indexOf(":");
  const folder = FOLDERS[key.slice(0, Math.max(0, idx))];
  if (!folder) throw new Error("Unsupported media key");
  return folder(sanitizeId(key.slice(idx + 1)));
}

/** Every picture, clip and sound a project uses. */
export function projectMediaKeys(p: Project): string[] {
  const keys = new Set<string>();
  for (const a of p.assets ?? []) if (a.hasBlob) keys.add(`asset:${a.id}`);
  for (const s of p.scenes ?? []) {
    if (s.voiceoverAudioKey) keys.add(s.voiceoverAudioKey);
    for (const t of s.takes ?? []) if (t.hasVideoBlob) keys.add(`take:${t.id}`);
  }
  if (p.voiceoverTrack?.hasBlob) keys.add(`vo:${p.id}`);
  if (p.bgmTrack?.hasBlob) keys.add(`bgm:${p.id}`);
  return [...keys];
}
