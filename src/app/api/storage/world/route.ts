import { promises as fs } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import {
  ensureStudioDirs,
  removeMediaFile,
  WORLD_FILE,
} from "@/lib/diskStore";
import { cloudPath } from "@/lib/cloudPaths";
import {
  readCloudList,
  removeCloudFiles,
  storageMode,
  updateCloudList,
  WORLD_LIST,
} from "@/lib/cloudStore";
import { WorldAssetSchema, type WorldAsset } from "@/lib/schemas";

const noStore = () => NextResponse.json({ ok: false, mode: "none" }, { status: 501 });

async function readWorld(): Promise<WorldAsset[]> {
  if (storageMode() === "cloud") return readCloudList<WorldAsset>(WORLD_LIST);
  await ensureStudioDirs();
  try {
    const raw = await fs.readFile(WORLD_FILE, "utf8");
    const parsed = JSON.parse(raw) as WorldAsset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function changeWorld(change: (list: WorldAsset[]) => WorldAsset[]): Promise<void> {
  if (storageMode() === "cloud") return updateCloudList(WORLD_LIST, change);
  const next = change(await readWorld());
  await fs.writeFile(WORLD_FILE, JSON.stringify(next, null, 2), "utf8");
}

export async function GET() {
  if (storageMode() === "none") return noStore();
  try {
    const items = await readWorld();
    items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return NextResponse.json({ ok: true, items });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "World vault read failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (storageMode() === "none") return noStore();
  try {
    const body = await req.json();
    const parsed = WorldAssetSchema.safeParse(body?.item);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || "Invalid world asset payload" },
        { status: 400 }
      );
    }

    const updated: WorldAsset = { ...parsed.data, updatedAt: Date.now() };
    await changeWorld((list) =>
      list.some((i) => i.id === updated.id)
        ? list.map((i) => (i.id === updated.id ? updated : i))
        : [updated, ...list]
    );
    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "World vault write failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (storageMode() === "none") return noStore();
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing world asset id" }, { status: 400 });
    }
    await changeWorld((list) => list.filter((i) => i.id !== id));
    if (storageMode() === "cloud") await removeCloudFiles([cloudPath(`world:${id}`)]);
    else await removeMediaFile(`world:${id}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "World vault delete failed" },
      { status: 500 }
    );
  }
}
