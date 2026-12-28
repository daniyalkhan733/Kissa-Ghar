import { cloudPath, projectMediaKeys } from "./cloudPaths";
import type { Project } from "./schemas";

/**
 * Keeps this browser and the online store in step (browser only).
 *
 * Every change is saved in the browser first, then sent online a little later:
 * the free Vercel plan allows about 2,000 writes a month, so edits are grouped.
 * Work that could not be sent is remembered and sent the next time.
 */

const STATE_KEY = "kissa_ghar_cloud_v1";
const CLOUD_EVENT = "kissa-ghar-cloud";
const QUIET_MS = 10_000;
const MAX_WAIT_MS = 60_000;
const RETRY_MS = 30_000;

export interface CloudIndexEntry {
  id: string;
  etag: string;
}

/** What was last sent or received for a project; `dirty` means newer work is waiting here. */
interface SyncedProject {
  etag?: string;
  dirty?: boolean;
  /** `updatedAt` of versions sent without an answer yet, e.g. because the page was reloaded meanwhile */
  sending?: number[];
}
interface SyncState {
  projects: Record<string, SyncedProject>;
  media: string[];
}

/** The browser's own copy, supplied by storage.ts. */
export interface LocalStore {
  putProject(project: Project): Promise<void>;
  removeProject(id: string): Promise<void>;
  getProject(id: string): Promise<Project | undefined>;
  getMedia(key: string): Promise<Blob | undefined>;
  setMediaTag(key: string, etag: string): Promise<void>;
}

export type CloudStatus = "off" | "saved" | "saving" | "waiting" | "conflict" | "signed-out";

let local: LocalStore | null = null;
let status: CloudStatus = "off";
let timer: number | undefined;
let firstChangeAt = 0;
let running = false;

function readState(): SyncState {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STATE_KEY) || "{}") as Partial<SyncState>;
    return { projects: raw.projects ?? {}, media: raw.media ?? [] };
  } catch {
    return { projects: {}, media: [] };
  }
}

function changeState(change: (state: SyncState) => void): void {
  const state = readState();
  change(state);
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // storage is full or blocked: this visit still syncs
  }
}

export const cloudIsOn = () => status !== "off";
export const getCloudStatus = () => status;

function setStatus(next: CloudStatus): void {
  if (status === next) return;
  status = next;
  window.dispatchEvent(new Event(CLOUD_EVENT));
}

export function subscribeCloudStatus(onChange: () => void): () => void {
  window.addEventListener(CLOUD_EVENT, onChange);
  return () => window.removeEventListener(CLOUD_EVENT, onChange);
}

/** HTTP versions of a tag may carry quotes or a weak mark that listings leave out. */
const sameTag = (a?: string, b?: string) => {
  const plain = (v?: string) => v?.replace(/^W\//, "").replace(/"/g, "");
  return Boolean(a && b) && plain(a) === plain(b);
};

/** With `ifMatch` the upload is refused when the online version has changed since. */
async function upload(key: string, body: Blob, ifMatch?: string): Promise<string> {
  const { uploadPresigned } = await import("@vercel/blob/client");
  const result = await uploadPresigned(cloudPath(key), body, {
    access: "private",
    handleUploadUrl: "/api/storage/upload",
    contentType: body.type || "application/octet-stream",
    clientPayload: JSON.stringify({ key, ifMatch }),
  });
  return result.etag;
}

const pendingCount = () => {
  const state = readState();
  return state.media.length + Object.values(state.projects).filter((p) => p.dirty).length;
};

function schedule(delay: number): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flushCloud(), delay);
}

function changed(): void {
  if (!cloudIsOn()) return;
  if (status !== "conflict" && status !== "signed-out") setStatus("saving");
  firstChangeAt ||= Date.now();
  schedule(Math.max(0, Math.min(QUIET_MS, firstChangeAt + MAX_WAIT_MS - Date.now())));
}

/** Call after a project was saved in this browser. */
export function projectChanged(id: string): void {
  // Offline edits count too, once this browser has synced before
  if (!cloudIsOn() && !readState().projects[id]) return;
  changeState((s) => {
    s.projects[id] = { ...s.projects[id], dirty: true };
  });
  changed();
}

/** Call after a picture, clip or sound was saved in this browser. */
export function mediaChanged(keys: string[]): void {
  if (!keys.length || (!cloudIsOn() && !window.localStorage.getItem(STATE_KEY))) return;
  changeState((s) => {
    s.media = [...new Set([...s.media, ...keys])];
  });
  changed();
}

async function sendMedia(store: LocalStore, key: string): Promise<void> {
  const blob = await store.getMedia(key);
  if (blob) await store.setMediaTag(key, await upload(key, blob));
  changeState((s) => {
    s.media = s.media.filter((k) => k !== key);
  });
}

/** Returns false when another device saved this project first. */
async function sendProject(store: LocalStore, id: string): Promise<boolean> {
  const project = await store.getProject(id);
  if (!project) {
    changeState((s) => {
      delete s.projects[id];
    });
    return true;
  }
  const etag = readState().projects[id]?.etag;
  const body = new Blob([JSON.stringify(project)], { type: "application/json" });
  changeState((s) => {
    const p = s.projects[id];
    if (p) p.sending = [...new Set([...(p.sending ?? []), project.updatedAt])].slice(-20);
  });
  let next: string;
  try {
    next = await upload(`project:${id}`, body, etag);
  } catch (err) {
    if (/precondition/i.test(err instanceof Error ? err.message : "")) return false;
    throw err;
  }
  const now = await store.getProject(id);
  changeState((s) => {
    // Deleted while it was being sent: the delete call takes care of it
    if (s.projects[id]) s.projects[id] = { etag: next, dirty: now?.updatedAt !== project.updatedAt };
  });
  return true;
}

/** Sends everything that is waiting. */
export async function flushCloud(): Promise<void> {
  if (!local || !cloudIsOn() || running) return;
  const store = local;
  running = true;
  firstChangeAt = 0;
  window.clearTimeout(timer);
  let conflict = false;
  try {
    if (pendingCount()) setStatus("saving");
    // Pictures and clips go first, so a project never points at files that are not there yet
    const queue = [...readState().media];
    const failures: unknown[] = [];
    await Promise.all(
      [0, 1].map(async () => {
        for (let key = queue.shift(); key; key = queue.shift()) {
          try {
            await sendMedia(store, key);
          } catch (err) {
            failures.push(err);
            if (failures.length >= 3) return;
          }
        }
      })
    );
    for (const [id, p] of Object.entries(readState().projects)) {
      if (p.dirty && !(await sendProject(store, id))) conflict = true;
    }
    if (failures.length) throw failures[0];
    setStatus(conflict ? "conflict" : "saved");
    // Something changed while the upload was running
    if (!conflict && pendingCount()) changed();
  } catch {
    const signedIn = await fetch("/api/login", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { signedIn?: boolean }) => j.signedIn !== false)
      .catch(() => true);
    setStatus(signedIn ? "waiting" : "signed-out");
    if (signedIn) schedule(RETRY_MS);
  } finally {
    running = false;
  }
}

function watchPage(): void {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void flushCloud();
  });
  window.addEventListener("online", () => void flushCloud());
  window.addEventListener("beforeunload", (e) => {
    if (cloudIsOn() && status !== "conflict" && pendingCount()) {
      void flushCloud();
      e.preventDefault();
    }
  });
}

async function fetchProject(id: string): Promise<Project> {
  const res = await fetch(`/api/storage/projects?id=${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Project could not be read");
  return (await res.json()) as Project;
}

let syncing: Promise<Project[]> | null = null;

/** Brings this browser up to date with the online store and returns every project. */
export function syncProjects(index: CloudIndexEntry[], mine: Project[], store: LocalStore): Promise<Project[]> {
  // Two calls at once would make two copies of the same conflict
  syncing ??= runSync(index, mine, store).finally(() => {
    syncing = null;
  });
  return syncing;
}

async function runSync(index: CloudIndexEntry[], mine: Project[], store: LocalStore): Promise<Project[]> {
  if (!local) watchPage();
  local = store;
  setStatus("saved");

  const known = readState().projects;
  const here = new Map(mine.map((p) => [p.id, p]));
  const result: Project[] = [];
  const waiting: string[] = [];

  const queue = [...index];
  const receive = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const { id, etag } = entry;
      const own = here.get(id);
      const last = known[id];
      if (own && last && sameTag(last.etag, etag)) {
        result.push(own);
        if (last.dirty) waiting.push(id);
        continue;
      }
      let online: Project;
      try {
        online = await fetchProject(id);
      } catch {
        if (own) result.push(own);
        continue;
      }
      if (own && last?.sending?.includes(online.updatedAt)) {
        // Our own save arrived, but the answer never reached this page: not a conflict
        const dirty = own.updatedAt !== online.updatedAt;
        changeState((s) => {
          s.projects[id] = { etag, dirty };
        });
        result.push(own);
        if (dirty) waiting.push(id);
        continue;
      }
      if (own && last?.dirty) {
        // Changed here and on another device: keep both, lose nothing
        const copy: Project = {
          ...own,
          id: `${id}-copy-${Math.random().toString(36).slice(2, 7)}`,
          title: `${own.title} (from this device)`,
        };
        await store.putProject(copy);
        result.push(copy);
        waiting.push(copy.id);
      }
      await store.putProject(online);
      changeState((s) => {
        s.projects[id] = { etag };
      });
      result.push(online);
    }
  };
  await Promise.all([receive(), receive(), receive(), receive()]);

  const online = new Set(index.map((e) => e.id));
  for (const p of mine) {
    if (online.has(p.id)) continue;
    const last = known[p.id];
    // An empty store more likely means a new or wrong store than "everything was deleted"
    if (last?.etag && !last.dirty && index.length) {
      await store.removeProject(p.id);
      changeState((s) => {
        delete s.projects[p.id];
      });
      continue;
    }
    result.push(p);
    waiting.push(p.id);
    changeState((s) => {
      s.projects[p.id] = { dirty: true };
    });
    mediaChanged(projectMediaKeys(p));
  }

  if (waiting.length) {
    changeState((s) => {
      for (const id of waiting) s.projects[id] = { ...s.projects[id], dirty: true };
    });
  }
  if (pendingCount()) {
    setStatus("saving");
    schedule(1500);
  }
  return result;
}

/** Removes a project online, but keeps files that another project still uses. */
export async function deleteCloudProject(project: Project, others: Project[]): Promise<void> {
  const inUse = new Set(others.flatMap(projectMediaKeys));
  const keys = projectMediaKeys(project).filter((k) => !inUse.has(k));
  changeState((s) => {
    delete s.projects[project.id];
    s.media = s.media.filter((k) => !keys.includes(k));
  });
  await fetch(`/api/storage/projects?id=${encodeURIComponent(project.id)}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keys }),
  }).catch(() => {});
}

export async function signOut(): Promise<void> {
  await flushCloud();
  await fetch("/api/login", { method: "DELETE" }).catch(() => {});
  window.location.replace("/login");
}
