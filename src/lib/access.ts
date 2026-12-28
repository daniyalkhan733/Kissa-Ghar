import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * One shared password for the online studio (server only).
 *
 * On this computer the app stays open unless STUDIO_PASSWORD is set. Online it
 * is always locked: without a password nobody gets in, so the Gemini key and
 * the stored projects are never public by accident.
 */

export const ACCESS_COOKIE = "kissa_ghar_access";
export const ACCESS_DAYS = 30;
export const MIN_PASSWORD_LENGTH = 10;

const password = () => process.env.STUDIO_PASSWORD?.trim() ?? "";

export const isOnline = () => Boolean(process.env.VERCEL);
export const accessRequired = () => isOnline() || password().length > 0;
export const accessConfigured = () => password().length >= MIN_PASSWORD_LENGTH;

const sign = (expires: string) =>
  createHmac("sha256", `kissa-ghar-access:${password()}`).update(expires).digest("base64url");

function same(a: string, b: string): boolean {
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export const passwordMatches = (attempt: string) => accessConfigured() && same(attempt.trim(), password());

export function createAccessToken(nowMs = Date.now()): string {
  const expires = String(nowMs + ACCESS_DAYS * 86_400_000);
  return `${expires}.${sign(expires)}`;
}

export function tokenIsValid(token: string | undefined, nowMs = Date.now()): boolean {
  const [expires, signature, extra] = (token ?? "").split(".");
  if (!expires || !signature || extra !== undefined || !accessConfigured()) return false;
  return same(signature, sign(expires)) && Number(expires) > nowMs;
}

export function hasAccess(req: { cookies: { get(name: string): { value: string } | undefined } }): boolean {
  return !accessRequired() || tokenIsValid(req.cookies.get(ACCESS_COOKIE)?.value);
}
