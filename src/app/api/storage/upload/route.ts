import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { NextRequest, NextResponse } from "next/server";
import { hasAccess } from "@/lib/access";
import { cloudPath } from "@/lib/cloudPaths";
import { listCloud, storageMode } from "@/lib/cloudStore";

const MAX_BYTES = 200 * 1024 * 1024;

/** Everything already stored, so the copy script can skip it. */
export async function GET(req: NextRequest) {
  if (!hasAccess(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const mode = storageMode();
  if (mode !== "cloud") return NextResponse.json({ ok: false, mode }, { status: 501 });
  try {
    return NextResponse.json({ ok: true, mode, files: await listCloud("") });
  } catch {
    return NextResponse.json({ ok: false, mode, error: "The online storage could not be read." }, { status: 502 });
  }
}

/** Gives the browser permission to upload one named file straight to the store. */
export async function POST(req: NextRequest) {
  if (!hasAccess(req)) return NextResponse.json({ ok: false }, { status: 401 });
  if (storageMode() !== "cloud") return NextResponse.json({ ok: false }, { status: 501 });
  try {
    const body = (await req.json()) as HandleUploadPresignedBody;
    if (body?.type !== "blob.generate-presigned-url") throw new Error("Unexpected request");
    const result = await handleUploadPresigned({
      request: req,
      body,
      // Only needed for "upload finished" calls, which this app does not use, yet it may not be missing
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || "not-used",
      getSignedToken: async (pathname, clientPayload) => {
        const { key, ifMatch } = JSON.parse(clientPayload || "{}") as { key?: string; ifMatch?: string };
        if (!key || cloudPath(key) !== pathname) throw new Error("Unexpected file name");
        const validUntil = Date.now() + 10 * 60_000;
        return {
          token: await issueSignedToken({
            pathname,
            operations: ["put"],
            maximumSizeInBytes: MAX_BYTES,
            validUntil,
          }),
          urlOptions: {
            addRandomSuffix: false,
            allowOverwrite: true,
            cacheControlMaxAge: 60,
            validUntil,
            ...(ifMatch ? { ifMatch } : {}),
          },
        };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("[upload]", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "The upload was not accepted." }, { status: 400 });
  }
}
