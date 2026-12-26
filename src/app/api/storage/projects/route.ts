import { promises as fs } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  ensureStudioDirs,
  PROJECTS_DIR,
  removeMediaFile,
  sanitizeId,
  STUDIO_DATA_DIR,
} from "@/lib/diskStore";
import type { Project } from "@/lib/schemas";

export async function GET() {
  try {
    await ensureStudioDirs();
    const files = (await fs.readdir(PROJECTS_DIR)).filter((f) => f.endsWith(".json"));
    const projects: Project[] = [];
    for (const file of files) {
      try {
        const raw = await fs.readFile(path.join(PROJECTS_DIR, file), "utf8");
        const parsed = JSON.parse(raw) as Project;
        if (parsed?.id && parsed?.title) projects.push(parsed);
      } catch {
        // skip corrupted file
      }
    }
    projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return NextResponse.json({
      ok: true,
      storageDir: STUDIO_DATA_DIR,
      projects,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk read failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureStudioDirs();
    const body = (await req.json()) as { project?: Project };
    const project = body?.project;
    if (!project?.id || !project?.title) {
      return NextResponse.json({ ok: false, error: "Invalid project payload" }, { status: 400 });
    }
    const safeId = sanitizeId(project.id);
    const outPath = path.join(PROJECTS_DIR, `${safeId}.json`);
    await fs.writeFile(outPath, JSON.stringify({ ...project, updatedAt: Date.now() }, null, 2), "utf8");
    return NextResponse.json({ ok: true, path: outPath });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk write failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await ensureStudioDirs();
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "Missing project id" }, { status: 400 });
    }
    const safeId = sanitizeId(id);
    const filePath = path.join(PROJECTS_DIR, `${safeId}.json`);
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const proj = JSON.parse(raw) as Project;
      for (const a of proj.assets ?? []) {
        await removeMediaFile(`asset:${a.id}`);
      }
      for (const s of proj.scenes ?? []) {
        for (const t of s.takes ?? []) {
          await removeMediaFile(`take:${t.id}`);
        }
      }
      await removeMediaFile(`vo:${safeId}`);
      await removeMediaFile(`bgm:${safeId}`);
      await fs.unlink(filePath).catch(() => {});
    } catch {
      // file already gone
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk delete failed" },
      { status: 500 }
    );
  }
}
