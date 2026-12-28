import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { projectMediaKeys } from "./cloudPaths";
import { createDemoProject, DEFAULT_PREFERENCES } from "./constants";
import {
  cloudIsOn,
  deleteCloudProject,
  mediaChanged,
  projectChanged,
  syncProjects,
  type CloudIndexEntry,
  type LocalStore,
} from "./cloudSync";
import type { GlobalCharacter, Project, StudioPreferences, WorldAsset } from "./schemas";

interface KissaGharDB extends DBSchema {
  projects: {
    key: string;
    value: Project;
    indexes: { "by-updated": number };
  };
  vault: {
    key: string;
    value: GlobalCharacter;
    indexes: { "by-updated": number };
  };
  blobs: {
    key: string;
    value: {
      blob: Blob;
      mimeType: string;
      updatedAt: number;
      /** Version in the online store, when this is a copy of it */
      etag?: string;
    };
  };
}

const DB_NAME = "kissa-ghar-studio";
const DB_VERSION = 2;
const PREFS_KEY = "kissa_ghar_prefs_v1";
const DEMO_SEEDED_KEY = "kissa_ghar_demo_seeded_v1";

function hasSeededDemo(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(DEMO_SEEDED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markDemoSeeded(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEMO_SEEDED_KEY, "1");
  } catch {
    // ignore storage quota errors
  }
}

let dbPromise: Promise<IDBPDatabase<KissaGharDB>> | null = null;
let diskAvailable: boolean | null = null;
let detectedStorageDir = "studio-data/";

function getDB(): Promise<IDBPDatabase<KissaGharDB>> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("IndexedDB is only available in the browser."));
  }
  if (!dbPromise) {
    dbPromise = openDB<KissaGharDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("projects")) {
          const store = db.createObjectStore("projects", { keyPath: "id" });
          store.createIndex("by-updated", "updatedAt");
        }
        if (!db.objectStoreNames.contains("vault")) {
          const vStore = db.createObjectStore("vault", { keyPath: "id" });
          vStore.createIndex("by-updated", "updatedAt");
        }
        if (!db.objectStoreNames.contains("blobs")) {
          db.createObjectStore("blobs");
        }
      },
    });
  }
  return dbPromise;
}

/** True while the server keeps files, on this computer or online. */
const serverKeepsFiles = () => cloudIsOn() || diskAvailable !== false;

/** The browser's own copy, used while syncing with the online store. */
const localStore: LocalStore = {
  putProject: async (project) => void (await (await getDB()).put("projects", project)),
  removeProject: async (id) => (await getDB()).delete("projects", id),
  getProject: async (id) => (await getDB()).get("projects", id),
  getMedia: async (key) => (await (await getDB()).get("blobs", key))?.blob,
  setMediaTag: async (key, etag) => {
    const db = await getDB();
    const record = await db.get("blobs", key);
    if (record) await db.put("blobs", { ...record, etag }, key);
  },
};

export function getStorageModeInfo(): { mode: "disk" | "cloud" | "browser"; location: string } {
  if (cloudIsOn()) {
    return { mode: "cloud", location: "Private online storage (Vercel Blob)" };
  }
  if (diskAvailable) {
    return { mode: "disk", location: detectedStorageDir };
  }
  return { mode: "browser", location: "Browser IndexedDB" };
}

/* -------------------------------------------------------------------------- */
/* Lightweight Preferences (localStorage only)                                */
/* -------------------------------------------------------------------------- */

export function loadPreferences(): StudioPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
    return { ...DEFAULT_PREFERENCES, ...parsed };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: StudioPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage restriction
  }
}

/* -------------------------------------------------------------------------- */
/* Media Blob Key Builders                                                    */
/* -------------------------------------------------------------------------- */

export const assetBlobKey = (assetId: string) => `asset:${assetId}`;
export const takeBlobKey = (takeId: string) => `take:${takeId}`;
export const vaultBlobKey = (charId: string) => `vault:${charId}`;
export const voBlobKey = (projectId: string) => `vo:${projectId}`;
export const bgmBlobKey = (projectId: string) => `bgm:${projectId}`;

/* -------------------------------------------------------------------------- */
/* Projects (studio-data/projects/*.json with IndexedDB fallback & migration) */
/* -------------------------------------------------------------------------- */

async function syncProjectToDisk(project: Project): Promise<boolean> {
  try {
    const res = await fetch("/api/storage/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function uploadBlobToDisk(key: string, blob: Blob, mimeType?: string): Promise<boolean> {
  try {
    const form = new FormData();
    form.append("key", key);
    form.append("mimeType", mimeType || blob.type || "application/octet-stream");
    form.append("file", blob, "media");
    const res = await fetch("/api/storage/media", { method: "POST", body: form });
    return res.ok;
  } catch {
    return false;
  }
}

export async function loadAllProjects(): Promise<Project[]> {
  const db = await getDB();
  const idbList = await db.getAllFromIndex("projects", "by-updated");

  // Try real on-disk folder `studio-data/` first
  try {
    const res = await fetch("/api/storage/projects", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as {
        ok: boolean;
        mode?: "disk" | "cloud";
        storageDir?: string;
        projects?: Project[];
        index?: CloudIndexEntry[];
      };
      if (json.ok && json.mode === "cloud") {
        diskAvailable = false;
        const synced = await syncProjects(json.index ?? [], idbList, localStore);
        if (synced.length === 0 && !hasSeededDemo()) {
          const demo = createDemoProject();
          markDemoSeeded();
          await saveProject(demo);
          return [demo];
        }
        markDemoSeeded();
        return synced.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      }
      if (json.ok) {
        diskAvailable = true;
        if (json.storageDir) detectedStorageDir = json.storageDir;
        const diskProjects = json.projects ?? [];

        // Auto-migrate any existing IndexedDB projects & blobs into studio-data/ once!
        const diskIds = new Set(diskProjects.map((p) => p.id));
        let migrated = false;
        for (const p of idbList) {
          if (!diskIds.has(p.id)) {
            await syncProjectToDisk(p);
            diskProjects.push(p);
            migrated = true;
            // Copy referenced blobs to disk folder too
            for (const a of p.assets ?? []) {
              if (a.hasBlob) {
                const rec = await db.get("blobs", assetBlobKey(a.id));
                if (rec?.blob) await uploadBlobToDisk(assetBlobKey(a.id), rec.blob, rec.mimeType);
              }
            }
            for (const s of p.scenes ?? []) {
              for (const t of s.takes ?? []) {
                if (t.hasVideoBlob) {
                  const rec = await db.get("blobs", takeBlobKey(t.id));
                  if (rec?.blob) await uploadBlobToDisk(takeBlobKey(t.id), rec.blob, rec.mimeType);
                }
              }
            }
            if (p.voiceoverTrack?.hasBlob) {
              const rec = await db.get("blobs", voBlobKey(p.id));
              if (rec?.blob) await uploadBlobToDisk(voBlobKey(p.id), rec.blob, rec.mimeType);
            }
            if (p.bgmTrack?.hasBlob) {
              const rec = await db.get("blobs", bgmBlobKey(p.id));
              if (rec?.blob) await uploadBlobToDisk(bgmBlobKey(p.id), rec.blob, rec.mimeType);
            }
          }
        }

        if (diskProjects.length === 0) {
          if (!hasSeededDemo()) {
            const demo = createDemoProject();
            markDemoSeeded();
            await syncProjectToDisk(demo);
            await db.put("projects", demo);
            return [demo];
          }
          return [];
        }

        markDemoSeeded();
        diskProjects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        if (migrated) {
          for (const p of diskProjects) await db.put("projects", p);
        }
        return diskProjects;
      }
    }
  } catch {
    diskAvailable = false;
  }

  // Fallback: IndexedDB (e.g., read-only Vercel serverless deployment)
  diskAvailable = false;
  idbList.sort((a, b) => b.updatedAt - a.updatedAt);
  if (idbList.length === 0) {
    if (!hasSeededDemo()) {
      const demo = createDemoProject();
      markDemoSeeded();
      await db.put("projects", demo);
      return [demo];
    }
    return [];
  }
  markDemoSeeded();
  return idbList;
}

export async function saveProject(project: Project): Promise<void> {
  const stamped = { ...project, updatedAt: Date.now() };
  // Write to IndexedDB cache
  const db = await getDB();
  await db.put("projects", stamped);
  projectChanged(stamped.id);
  // Write to local project folder `studio-data/projects/`
  if (diskAvailable !== false) {
    const ok = await syncProjectToDisk(stamped);
    if (ok) diskAvailable = true;
  }
}

export async function deleteProject(projectId: string): Promise<void> {
  const db = await getDB();
  const project = await db.get("projects", projectId);
  const others = (await db.getAll("projects")).filter((p) => p.id !== projectId);
  if (project && cloudIsOn()) {
    const inUse = new Set(others.flatMap(projectMediaKeys));
    for (const key of projectMediaKeys(project)) if (!inUse.has(key)) await db.delete("blobs", key);
    await db.delete("projects", projectId);
    markDemoSeeded();
    await deleteCloudProject(project, others);
    return;
  }
  if (project) {
    const tx = db.transaction("blobs", "readwrite");
    for (const asset of project.assets) {
      await tx.store.delete(assetBlobKey(asset.id));
    }
    for (const scene of project.scenes) {
      for (const take of scene.takes) {
        await tx.store.delete(takeBlobKey(take.id));
      }
    }
    await tx.store.delete(voBlobKey(projectId));
    await tx.store.delete(bgmBlobKey(projectId));
    await tx.done;
  }
  await db.delete("projects", projectId);
  markDemoSeeded();

  if (diskAvailable !== false) {
    await fetch(`/api/storage/projects?id=${encodeURIComponent(projectId)}`, {
      method: "DELETE",
    }).catch(() => {});
  }
}

/* -------------------------------------------------------------------------- */
/* Global Reusable Character Vault (studio-data/vault/ + IndexedDB)           */
/* -------------------------------------------------------------------------- */

export async function loadVaultCharacters(): Promise<GlobalCharacter[]> {
  try {
    const res = await fetch("/api/storage/vault", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { ok: boolean; characters?: GlobalCharacter[] };
      if (json.ok && Array.isArray(json.characters)) {
        const db = await getDB();
        for (const c of json.characters) {
          await db.put("vault", c);
        }
        return json.characters;
      }
    }
  } catch {
    // fallback to IDB
  }

  const db = await getDB();
  const list = await db.getAllFromIndex("vault", "by-updated");
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return list;
}

export async function saveVaultCharacter(character: GlobalCharacter): Promise<void> {
  const stamped = { ...character, updatedAt: Date.now() };
  const db = await getDB();
  await db.put("vault", stamped);

  if (serverKeepsFiles()) {
    await fetch("/api/storage/vault", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ character: stamped }),
    }).catch(() => {});
  }
}

export async function deleteVaultCharacter(charId: string): Promise<void> {
  const db = await getDB();
  await db.delete("vault", charId);
  await db.delete("blobs", vaultBlobKey(charId));

  if (serverKeepsFiles()) {
    await fetch(`/api/storage/vault?id=${encodeURIComponent(charId)}`, {
      method: "DELETE",
    }).catch(() => {});
  }
}

export function buildVaultCharacterDescription(c: GlobalCharacter): string {
  const parts = [
    c.role ? `Role: ${c.role}.` : "",
    c.appearance ? `Appearance: ${c.appearance}.` : "",
    c.outfit ? `Outfit: ${c.outfit}.` : "",
    c.personality ? `Personality: ${c.personality}.` : "",
    c.catchphrases ? `Catchphrases: ${c.catchphrases}.` : "",
  ].filter(Boolean);
  return parts.join(" ");
}

export function buildVaultExportJson(characters: GlobalCharacter[]): string {
  return JSON.stringify(
    {
      schema: "kissa-ghar-vault-v1",
      exportedAt: new Date().toISOString(),
      characters,
    },
    null,
    2
  );
}

export function parseImportedVaultJson(raw: string): GlobalCharacter[] {
  const parsed = JSON.parse(raw) as { characters?: GlobalCharacter[] } | GlobalCharacter[];
  const arr = Array.isArray(parsed) ? parsed : parsed.characters;
  if (!Array.isArray(arr)) throw new Error("Invalid Character Vault JSON file.");
  return arr
    .filter((c) => c?.id && c?.name)
    .map((c) => ({
      ...c,
      id: `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: Date.now(),
      createdAt: c.createdAt || Date.now(),
    }));
}

/* -------------------------------------------------------------------------- */
/* Binary Media Blobs (studio-data/media/ first, IndexedDB backup/fallback)   */
/* -------------------------------------------------------------------------- */

/** Files already compared with the online store since the page was opened. */
const checkedOnline = new Set<string>();

/** Clips and voices never change under the same name; pictures are checked once per visit. */
async function getCloudBlob(key: string): Promise<Blob | undefined> {
  const db = await getDB();
  const record = await db.get("blobs", key);
  if (record && (/^(take|scenevo):/.test(key) || checkedOnline.has(key))) return record.blob;
  try {
    const res = await fetch(`/api/storage/media?key=${encodeURIComponent(key)}`, {
      cache: "no-store",
      headers: record?.etag ? { "x-known-version": record.etag } : undefined,
    });
    if (res.status === 304 || res.status === 404) checkedOnline.add(key);
    if (res.ok) {
      const blob = await res.blob();
      checkedOnline.add(key);
      await db
        .put("blobs", { blob, mimeType: blob.type, updatedAt: Date.now(), etag: res.headers.get("ETag") ?? undefined }, key)
        .catch(() => {}); // the browser is full: use it without keeping a copy
      return blob;
    }
  } catch {
    // offline: use the browser's copy
  }
  return record?.blob;
}

export async function saveBlob(key: string, blob: Blob, mimeType?: string): Promise<void> {
  const finalMime = mimeType || blob.type || "application/octet-stream";
  const db = await getDB();
  await db.put("blobs", { blob, mimeType: finalMime, updatedAt: Date.now() }, key);
  checkedOnline.add(key);
  mediaChanged([key]);

  if (diskAvailable !== false) {
    await uploadBlobToDisk(key, blob, finalMime);
  }
}

export async function getBlob(key: string): Promise<Blob | undefined> {
  if (cloudIsOn()) return getCloudBlob(key);
  // Prefer disk copy so manually replaced files in studio-data/ show up live!
  if (diskAvailable !== false) {
    try {
      const res = await fetch(`/api/storage/media?key=${encodeURIComponent(key)}`, {
        cache: "no-store",
      });
      if (res.ok) {
        return await res.blob();
      }
    } catch {
      // fall back to IDB
    }
  }

  const db = await getDB();
  const record = await db.get("blobs", key);
  return record?.blob;
}

export async function deleteBlob(key: string): Promise<void> {
  const db = await getDB();
  await db.delete("blobs", key);

  if (serverKeepsFiles()) {
    await fetch(`/api/storage/media?key=${encodeURIComponent(key)}`, {
      method: "DELETE",
    }).catch(() => {});
  }
}

export async function getStorageEstimate(): Promise<{ usedMb: number; quotaMb: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      usedMb: Number(((est.usage ?? 0) / (1024 * 1024)).toFixed(1)),
      quotaMb: Number(((est.quota ?? 0) / (1024 * 1024)).toFixed(0)),
    };
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Project JSON Export / Import (never includes API key)                      */
/* -------------------------------------------------------------------------- */

export function buildProjectExportJson(project: Project): string {
  const sanitized: Project = {
    ...project,
    isDemo: false,
  };
  return JSON.stringify(
    {
      schema: "kissa-ghar-project-v2",
      exportedAt: new Date().toISOString(),
      project: sanitized,
    },
    null,
    2
  );
}

export function parseImportedProjectJson(raw: string): Project {
  const parsed = JSON.parse(raw) as { project?: Project } & Partial<Project>;
  const candidate = parsed.project ?? (parsed as Project);
  if (!candidate?.id || !candidate?.title || !Array.isArray(candidate?.scenes)) {
    throw new Error("Invalid Kissa Ghar project file.");
  }
  return {
    ...candidate,
    id: `${candidate.id}-imported-${Math.random().toString(36).slice(2, 7)}`,
    isDemo: false,
    updatedAt: Date.now(),
    assets: candidate.assets ?? [],
    spendLedger: candidate.spendLedger ?? [],
  };
}

/* -------------------------------------------------------------------------- */
/* Global Reusable World Bible (Locations, Props & Style Refs)                */
/* -------------------------------------------------------------------------- */

const WORLD_FALLBACK_KEY = "kissa_ghar_world_v1";

export function worldBlobKey(id: string) {
  return `world:${id}`;
}

export function buildWorldAssetDescription(item: Pick<WorldAsset, "kind" | "setting" | "atmosphere" | "lighting" | "palette" | "notes">): string {
  const parts = [
    item.setting && `Setting: ${item.setting}`,
    item.atmosphere && `Atmosphere: ${item.atmosphere}`,
    item.lighting && `Lighting: ${item.lighting}`,
    item.palette && `Palette: ${item.palette}`,
    item.notes && `Notes: ${item.notes}`,
  ].filter(Boolean);
  return parts.join(" | ") || `Reusable ${item.kind} reference`;
}

export async function loadWorldAssets(): Promise<WorldAsset[]> {
  try {
    const res = await fetch("/api/storage/world", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { ok: boolean; items?: WorldAsset[] };
      if (json.ok && Array.isArray(json.items)) {
        try {
          window.localStorage.setItem(WORLD_FALLBACK_KEY, JSON.stringify(json.items));
        } catch {
          // ignore
        }
        return json.items;
      }
    }
  } catch {
    // fall back to localStorage
  }
  try {
    const raw = window.localStorage.getItem(WORLD_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as WorldAsset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveWorldAsset(item: WorldAsset): Promise<void> {
  const stamped: WorldAsset = { ...item, updatedAt: Date.now() };
  try {
    const res = await fetch("/api/storage/world", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item: stamped }),
    });
    if (res.ok) return;
  } catch {
    // fall back
  }
  try {
    const list = await loadWorldAssets();
    const idx = list.findIndex((i) => i.id === stamped.id);
    if (idx >= 0) list[idx] = stamped;
    else list.unshift(stamped);
    window.localStorage.setItem(WORLD_FALLBACK_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function deleteWorldAsset(id: string): Promise<void> {
  try {
    await fetch(`/api/storage/world?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch {
    // ignore
  }
  try {
    const raw = window.localStorage.getItem(WORLD_FALLBACK_KEY);
    if (raw) {
      const list = (JSON.parse(raw) as WorldAsset[]).filter((i) => i.id !== id);
      window.localStorage.setItem(WORLD_FALLBACK_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
}

export function buildWorldExportJson(items: WorldAsset[]): string {
  return JSON.stringify(
    {
      schema: "kissa-ghar-world-v1",
      exportedAt: new Date().toISOString(),
      items,
    },
    null,
    2
  );
}

export function parseImportedWorldJson(raw: string): WorldAsset[] {
  const parsed = JSON.parse(raw) as { items?: WorldAsset[] } | WorldAsset[];
  const list = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(list)) {
    throw new Error("Invalid World Bible JSON file.");
  }
  const now = Date.now();
  return list
    .filter((i) => i?.name)
    .map((i) => ({
      ...i,
      id: `world-${Math.random().toString(36).slice(2, 9)}`,
      kind: i.kind === "prop" || i.kind === "style" ? i.kind : "location",
      setting: i.setting || "",
      atmosphere: i.atmosphere || "",
      lighting: i.lighting || "",
      palette: i.palette || "",
      notes: i.notes || "",
      mimeType: i.mimeType || "image/svg+xml",
      hasBlob: false,
      createdAt: i.createdAt || now,
      updatedAt: now,
    }));
}
