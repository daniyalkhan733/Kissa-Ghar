import { BlobPreconditionFailedError, del, get, list, put } from "@vercel/blob";
import { isOnline } from "./access";

/**
 * The private online store, Vercel Blob (server only). It keeps the same folders
 * as `studio-data/`. Uploads go straight from the browser to the store, see
 * /api/storage/upload, because a Vercel function accepts 4.5 MB at most.
 */

export type StorageMode = "disk" | "cloud" | "none";

export function storageMode(): StorageMode {
  if (!isOnline()) return "disk";
  return process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN ? "cloud" : "none";
}

export const VAULT_LIST = "vault/characters.json";
export const WORLD_LIST = "vault/world.json";

export interface CloudFile {
  path: string;
  size: number;
  etag: string;
}

export async function listCloud(prefix: string): Promise<CloudFile[]> {
  const files: CloudFile[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    files.push(...page.blobs.map((b) => ({ path: b.pathname, size: b.size, etag: b.etag })));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files;
}

/** Sends a stored file on to the browser, or 304 when its copy is still current. */
export async function sendCloudFile(path: string, ifNoneMatch?: string | null): Promise<Response> {
  const file = await get(path, {
    access: "private",
    useCache: false,
    ifNoneMatch: ifNoneMatch || undefined,
  });
  if (!file) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  const headers = { ETag: file.blob.etag, "Cache-Control": "private, no-store" };
  if (file.statusCode === 304) return new Response(null, { status: 304, headers });
  return new Response(file.stream, {
    headers: { ...headers, "Content-Type": file.blob.contentType || "application/octet-stream" },
  });
}

async function readList<T>(path: string): Promise<{ items: T[]; etag?: string }> {
  const file = await get(path, { access: "private", useCache: false });
  if (!file || file.statusCode !== 200) return { items: [] };
  const parsed = (await new Response(file.stream).json()) as unknown;
  if (!Array.isArray(parsed)) throw new Error(`${path} is damaged`);
  return { items: parsed as T[], etag: file.blob.etag };
}

export const readCloudList = async <T>(path: string) => (await readList<T>(path)).items;

/** Changes a shared list without losing an edit made on another device at the same moment. */
export async function updateCloudList<T>(path: string, change: (items: T[]) => T[]): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const { items, etag } = await readList<T>(path);
    try {
      await put(path, JSON.stringify(change(items), null, 2), {
        access: "private",
        contentType: "application/json",
        cacheControlMaxAge: 60,
        // Without a previous version the file must still be missing when we write
        ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }),
      });
      return;
    } catch (err) {
      if (attempt >= 3 || (etag && !(err instanceof BlobPreconditionFailedError))) throw err;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
}

export async function removeCloudFiles(paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 100) await del(paths.slice(i, i + 100));
}
