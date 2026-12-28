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
import { cloudPath } from "@/lib/cloudPaths";
import { listCloud, removeCloudFiles, sendCloudFile, storageMode } from "@/lib/cloudStore";
import type { Project } from "@/lib/schemas";

/** Online without a store: the app keeps its work in the browser instead. */
const noStore = () => NextResponse.json({ ok: false, mode: "none" }, { status: 501 });

export async function GET(req: NextRequest) {
  const mode = storageMode();
  if (mode === "none") return noStore();
  if (mode === "cloud") {
    try {
      const id = req.nextUrl.searchParams.get("id");
      if (id) return await sendCloudFile(cloudPath(`project:${id}`));
      const files = await listCloud("projects/");
      return NextResponse.json({
        ok: true,
        mode,
        index: files
          .filter((f) => f.path.endsWith(".json"))
          .map((f) => ({ id: f.path.slice("projects/".length, -".json".length), etag: f.etag })),
      });
    } catch (err) {
      console.error("[projects]", err instanceof Error ? err.message : err);
      return NextResponse.json({ ok: false, error: "The online storage could not be read." }, { status: 502 });
    }
  }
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
      mode,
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
  // Online, projects are uploaded straight to the store
  if (storageMode() !== "disk") return noStore();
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
  const mode = storageMode();
  if (mode === "none") return noStore();
  if (mode === "cloud") {
    try {
      const id = req.nextUrl.searchParams.get("id");
      if (!id) return NextResponse.json({ ok: false, error: "Missing project id" }, { status: 400 });
      // The browser lists the files, because it knows which ones another project still uses
      const { keys = [] } = (await req.json().catch(() => ({}))) as { keys?: string[] };
      await removeCloudFiles([cloudPath(`project:${id}`), ...keys.map(cloudPath)]);
      return NextResponse.json({ ok: true });
    } catch (err) {
      console.error("[projects]", err instanceof Error ? err.message : err);
      return NextResponse.json({ ok: false, error: "The project could not be deleted online." }, { status: 502 });
    }
  }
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
