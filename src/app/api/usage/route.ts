import { NextRequest, NextResponse } from "next/server";
import { isOnline } from "@/lib/access";
import {
  connectGoogleUsage,
  disconnectGoogleUsage,
  getGoogleUsage,
  GoogleUsageError,
} from "@/lib/googleUsage";

export const maxDuration = 30;

/** The Google key file is kept in a user folder, which the online version does not have. */
const notOnline = () => NextResponse.json({ connected: false, unavailable: true });

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: NextRequest) {
  if (isOnline()) return notOnline();
  return NextResponse.json(
    await getGoogleUsage(req.nextUrl.searchParams.get("fresh") === "1"),
    noStore
  );
}

/** Body: the service account key file, as downloaded from Google Cloud. */
export async function POST(req: NextRequest) {
  if (isOnline()) return notOnline();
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
