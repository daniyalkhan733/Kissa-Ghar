import { promises as fs } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  findMediaFile,
  mimeForExt,
  removeMediaFile,
  writeMediaFile,
} from "@/lib/diskStore";
import { hasAccess } from "@/lib/access";
import { cloudPath } from "@/lib/cloudPaths";
import { removeCloudFiles, sendCloudFile, storageMode } from "@/lib/cloudStore";

/** This route is not behind the proxy (see src/proxy.ts), so it checks access itself. */
function refuse(req: NextRequest, needsDisk = false) {
  if (!hasAccess(req)) return NextResponse.json({ ok: false, error: "Please sign in again" }, { status: 401 });
  const mode = storageMode();
  if (mode === "none" || (needsDisk && mode !== "disk")) {
    return NextResponse.json({ ok: false, error: "No storage here" }, { status: 501 });
  }
  return null;
}

export async function GET(req: NextRequest) {
  const refused = refuse(req);
  if (refused) return refused;
  try {
    const key = req.nextUrl.searchParams.get("key");
    if (!key) {
      return NextResponse.json({ ok: false, error: "Missing key" }, { status: 400 });
    }
    if (storageMode() === "cloud") {
      return await sendCloudFile(cloudPath(key), req.headers.get("x-known-version"));
    }
    const filePath = await findMediaFile(key);
    if (!filePath) {
      return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    }
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": mimeForExt(ext),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk read failed" },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  const refused = refuse(req, true);
  if (refused) return refused;
  try {
    const form = await req.formData();
    const key = String(form.get("key") || "");
    const file = form.get("file");
    const mimeType = String(form.get("mimeType") || "");

    if (!key || !(file instanceof Blob)) {
      return NextResponse.json({ ok: false, error: "Missing key or file" }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const finalMime = mimeType || file.type || "application/octet-stream";
    const filePath = await writeMediaFile(key, bytes, finalMime);
    return NextResponse.json({ ok: true, path: filePath, size: bytes.length });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk write failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const refused = refuse(req);
  if (refused) return refused;
  try {
    const key = req.nextUrl.searchParams.get("key");
    if (!key) {
      return NextResponse.json({ ok: false, error: "Missing key" }, { status: 400 });
    }
    if (storageMode() === "cloud") await removeCloudFiles([cloudPath(key)]);
    else await removeMediaFile(key);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk delete failed" },
      { status: 400 }
    );
  }
}
