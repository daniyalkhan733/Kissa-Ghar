import { promises as fs } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import {
  ensureStudioDirs,
  removeMediaFile,
  VAULT_FILE,
} from "@/lib/diskStore";
import { cloudPath } from "@/lib/cloudPaths";
import {
  readCloudList,
  removeCloudFiles,
  storageMode,
  updateCloudList,
  VAULT_LIST,
} from "@/lib/cloudStore";
import { GlobalCharacterSchema, type GlobalCharacter } from "@/lib/schemas";

const noStore = () => NextResponse.json({ ok: false, mode: "none" }, { status: 501 });

async function readVault(): Promise<GlobalCharacter[]> {
  if (storageMode() === "cloud") return readCloudList<GlobalCharacter>(VAULT_LIST);
  await ensureStudioDirs();
  try {
    const raw = await fs.readFile(VAULT_FILE, "utf8");
    const parsed = JSON.parse(raw) as GlobalCharacter[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function changeVault(change: (list: GlobalCharacter[]) => GlobalCharacter[]): Promise<void> {
  if (storageMode() === "cloud") return updateCloudList(VAULT_LIST, change);
  const next = change(await readVault());
  await fs.writeFile(VAULT_FILE, JSON.stringify(next, null, 2), "utf8");
}

export async function GET() {
  if (storageMode() === "none") return noStore();
  try {
    const characters = await readVault();
    characters.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return NextResponse.json({ ok: true, characters });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Vault read failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (storageMode() === "none") return noStore();
  try {
    const body = await req.json();
    const parsed = GlobalCharacterSchema.safeParse(body?.character);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || "Invalid character profile" },
        { status: 400 }
      );
    }

    const updatedChar: GlobalCharacter = { ...parsed.data, updatedAt: Date.now() };
    await changeVault((list) =>
      list.some((c) => c.id === updatedChar.id)
        ? list.map((c) => (c.id === updatedChar.id ? updatedChar : c))
        : [updatedChar, ...list]
    );
    return NextResponse.json({ ok: true, character: updatedChar });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Vault write failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (storageMode() === "none") return noStore();
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing character id" }, { status: 400 });
    }
    await changeVault((list) => list.filter((c) => c.id !== id));
    if (storageMode() === "cloud") await removeCloudFiles([cloudPath(`vault:${id}`)]);
    else await removeMediaFile(`vault:${id}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Vault delete failed" },
      { status: 500 }
    );
  }
}
