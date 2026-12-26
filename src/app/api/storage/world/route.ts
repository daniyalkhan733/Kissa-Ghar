import { promises as fs } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import {
  ensureStudioDirs,
  removeMediaFile,
  WORLD_FILE,
} from "@/lib/diskStore";
import { WorldAssetSchema, type WorldAsset } from "@/lib/schemas";

async function readWorld(): Promise<WorldAsset[]> {
  await ensureStudioDirs();
  try {
    const raw = await fs.readFile(WORLD_FILE, "utf8");
    const parsed = JSON.parse(raw) as WorldAsset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeWorld(list: WorldAsset[]): Promise<void> {
  await ensureStudioDirs();
  await fs.writeFile(WORLD_FILE, JSON.stringify(list, null, 2), "utf8");
}

export async function GET() {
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
  try {
    const body = await req.json();
    const parsed = WorldAssetSchema.safeParse(body?.item);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || "Invalid world asset payload" },
        { status: 400 }
      );
    }

    const list = await readWorld();
    const updated: WorldAsset = { ...parsed.data, updatedAt: Date.now() };
    const idx = list.findIndex((i) => i.id === updated.id);
    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.unshift(updated);
    }
    await writeWorld(list);
    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "World vault write failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing world asset id" }, { status: 400 });
    }
    const list = await readWorld();
    const next = list.filter((i) => i.id !== id);
    await writeWorld(next);
    await removeMediaFile(`world:${id}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "World vault delete failed" },
      { status: 500 }
    );
  }
}
