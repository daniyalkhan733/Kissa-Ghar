import { NextResponse, type NextRequest } from "next/server";
import { hasAccess } from "@/lib/access";

/** Nothing in the online studio opens without the password. */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname === "/api/login" || hasAccess(req)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "SIGNED_OUT",
          title: "Please sign in again",
          message: "Your sign-in has ended. Reload the page and enter the studio password.",
          httpStatus: 401,
          retryable: false,
        },
      },
      { status: 401 }
    );
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  // Left out: files the sign-in page needs, and /api/storage/media, which checks
  // access itself because clips can be larger than the 10 MB a proxied body allows.
  matcher: [
    "/((?!_next/static|_next/image|brand/|icon.png|apple-icon.png|favicon.ico|manifest.webmanifest|api/storage/media$).*)",
  ],
};
