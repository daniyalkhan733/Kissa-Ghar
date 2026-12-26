import { promises as fs } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  findMediaFile,
  mimeForExt,
  removeMediaFile,
  writeMediaFile,
} from "@/lib/diskStore";

export async function GET(req: NextRequest) {
  try {
    const key = req.nextUrl.searchParams.get("key");
    if (!key) {
      return NextResponse.json({ ok: false, error: "Missing key" }, { status: 400 });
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
  try {
    const key = req.nextUrl.searchParams.get("key");
    if (!key) {
      return NextResponse.json({ ok: false, error: "Missing key" }, { status: 400 });
    }
    await removeMediaFile(key);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disk delete failed" },
      { status: 400 }
    );
  }
}
