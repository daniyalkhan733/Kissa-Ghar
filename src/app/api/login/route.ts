import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  ACCESS_DAYS,
  accessConfigured,
  accessRequired,
  createAccessToken,
  hasAccess,
  MIN_PASSWORD_LENGTH,
  passwordMatches,
} from "@/lib/access";

export async function GET(req: NextRequest) {
  return NextResponse.json(
    {
      required: accessRequired(),
      configured: accessConfigured(),
      signedIn: hasAccess(req),
      minLength: MIN_PASSWORD_LENGTH,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

const cookie = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && Boolean(process.env.VERCEL),
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});

export async function POST(req: NextRequest) {
  if (!accessConfigured()) {
    return NextResponse.json({ ok: false, error: "No studio password has been set yet." }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  if (typeof body?.password !== "string" || !passwordMatches(body.password)) {
    // Slows down guessing
    await new Promise((r) => setTimeout(r, 1200));
    return NextResponse.json({ ok: false, error: "That password is not right." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ACCESS_COOKIE, createAccessToken(), cookie(ACCESS_DAYS * 86_400));
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ACCESS_COOKIE, "", cookie(0));
  return res;
}
