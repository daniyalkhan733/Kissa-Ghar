import { NextRequest, NextResponse } from "next/server";
import {
  connectGoogleUsage,
  disconnectGoogleUsage,
  getGoogleUsage,
  GoogleUsageError,
} from "@/lib/googleUsage";

export const maxDuration = 30;

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: NextRequest) {
  return NextResponse.json(
    await getGoogleUsage(req.nextUrl.searchParams.get("fresh") === "1"),
    noStore
  );
}

/** Body: the service account key file, as downloaded from Google Cloud. */
export async function POST(req: NextRequest) {
  // Only a JSON content type: other sites cannot send one here without permission.
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ connected: false, error: "Send the key file as JSON." }, { status: 415 });
  }
  try {
    return NextResponse.json(await connectGoogleUsage(await req.json().catch(() => null)), noStore);
  } catch (err) {
    const known = err instanceof GoogleUsageError;
    return NextResponse.json(
      { connected: false, error: known ? err.message : "The key file could not be saved." },
      { status: known ? 400 : 500 }
    );
  }
}

export async function DELETE() {
  try {
    await disconnectGoogleUsage();
    return NextResponse.json({ connected: false }, noStore);
  } catch {
    return NextResponse.json(
      { connected: true, error: "The saved key file could not be deleted." },
      { status: 500 }
    );
  }
}
