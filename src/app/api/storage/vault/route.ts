import { promises as fs } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import {
  ensureStudioDirs,
  removeMediaFile,
  VAULT_FILE,
} from "@/lib/diskStore";
import { GlobalCharacterSchema, type GlobalCharacter } from "@/lib/schemas";

async function readVault(): Promise<GlobalCharacter[]> {
  await ensureStudioDirs();
  try {
    const raw = await fs.readFile(VAULT_FILE, "utf8");
    const parsed = JSON.parse(raw) as GlobalCharacter[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeVault(list: GlobalCharacter[]): Promise<void> {
  await ensureStudioDirs();
  await fs.writeFile(VAULT_FILE, JSON.stringify(list, null, 2), "utf8");
}

export async function GET() {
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
  try {
    const body = await req.json();
    const parsed = GlobalCharacterSchema.safeParse(body?.character);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || "Invalid character profile" },
        { status: 400 }
      );
    }

    const list = await readVault();
    const updatedChar: GlobalCharacter = { ...parsed.data, updatedAt: Date.now() };
    const idx = list.findIndex((c) => c.id === updatedChar.id);
    if (idx >= 0) {
      list[idx] = updatedChar;
    } else {
      list.unshift(updatedChar);
    }
    await writeVault(list);
    return NextResponse.json({ ok: true, character: updatedChar });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Vault write failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing character id" }, { status: 400 });
    }
    const list = await readVault();
    const next = list.filter((c) => c.id !== id);
    await writeVault(next);
    await removeMediaFile(`vault:${id}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Vault delete failed" },
      { status: 500 }
    );
  }
}
