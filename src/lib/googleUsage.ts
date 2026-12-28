import { createSign } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getTextModel } from "./gemini";
import {
  getPacificDayStart,
  isSameModel,
  type GoogleModelUsage,
  type GoogleUsageReport,
  type GoogleUsageStatus,
} from "./usage";

/**
 * Reads the real Gemini request counts from Google Cloud Monitoring (server only).
 *
 * A Gemini API key cannot ask how much it has used, so this signs in with a
 * read-only service account ("Monitoring Viewer"). Its key file is kept in the
 * user's home folder, never in the repo or the browser.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/monitoring.read";
const METRIC_BASE = "generativelanguage.googleapis.com/quota/";
const DAY_MS = 86_400_000;
const CACHE_MS = 60_000;
const MIN_REFRESH_MS = 10_000;
const TIMEOUT_MS = 12_000;

/** Google counts requests separately for each plan. */
const TIERS = [
  { id: "free", metric: "generate_content_free_tier_requests" },
  { id: "free-plus", metric: "generate_content_free_plus_tier_request_count" },
  { id: "paid", metric: "generate_requests_per_model" },
] as const;

export interface ServiceKey {
  clientEmail: string;
  privateKey: string;
  projectId: string;
}

export class GoogleUsageError extends Error {
  constructor(
    message: string,
    /** True when the key file itself is unusable, so it should not be saved. */
    readonly badKey = false
  ) {
    super(message);
  }
}

function keyFilePath(): string {
  return path.join(os.homedir(), ".kissa-ghar", "google-usage.json");
}

export function parseServiceKey(raw: unknown): ServiceKey {
  const k = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (
    k.type !== "service_account" ||
    typeof k.client_email !== "string" ||
    typeof k.private_key !== "string" ||
    typeof k.project_id !== "string" ||
    !/^[a-z0-9.:-]+$/i.test(k.project_id)
  ) {
    throw new GoogleUsageError(
      "This is not a service account key file. In Google Cloud, open the service account, then Keys, Add key, Create new key, JSON.",
      true
    );
  }
  return { clientEmail: k.client_email, privateKey: k.private_key, projectId: k.project_id };
}

async function loadKey(): Promise<ServiceKey | null> {
  let text: string;
  try {
    text = await fs.readFile(keyFilePath(), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new GoogleUsageError("The saved key file could not be read.");
  }
  try {
    return parseServiceKey(JSON.parse(text));
  } catch {
    throw new GoogleUsageError("The saved key file is damaged. Disconnect, then add it again.", true);
  }
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GoogleUsageError("Google could not be reached. Check your internet connection.");
  }
}

let token: { email: string; value: string; expiresAt: number } | null = null;

async function getToken(key: ServiceKey): Promise<string> {
  if (token && token.email === key.clientEmail && token.expiresAt > Date.now() + 60_000) {
    return token.value;
  }
  const iat = Math.floor(Date.now() / 1000);
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({
    iss: key.clientEmail,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat,
    exp: iat + 3600,
  })}`;
  let signature: string;
  try {
    signature = createSign("RSA-SHA256").update(unsigned).sign(key.privateKey, "base64url");
  } catch {
    throw new GoogleUsageError("The private key inside this file is damaged. Create a new key.", true);
  }
  const res = await request(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    if (res.status >= 500) throw new GoogleUsageError("Google sign-in is not responding right now.");
    throw new GoogleUsageError(
      /iat|exp|timeframe|short-lived/i.test(json.error_description ?? "")
        ? "Google refused the sign-in because this computer's clock is wrong. Correct the time, then refresh."
        : "Google did not accept this key. It may have been deleted. Create a new one.",
      true
    );
  }
  token = {
    email: key.clientEmail,
    value: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
  return token.value;
}

interface TimeSeries {
  metric?: { labels?: Record<string, string> };
  points?: Array<{ value?: { int64Value?: string; doubleValue?: number } }>;
}

function describeRefusal(status: number, body: string, projectId: string): string {
  if (status === 429) return "Google asked us to slow down. The numbers will refresh in a few minutes.";
  if (/SERVICE_DISABLED|has not been used in project|is disabled/i.test(body)) {
    return `The Cloud Monitoring API is off in ${projectId}. Turn it on (step 1), wait a minute, then refresh.`;
  }
  if (status === 403) {
    return `This account may not read usage in ${projectId}. Give it the "Monitoring Viewer" role (step 2), then refresh.`;
  }
  return `Google returned an error (${status}) while reading usage.`;
}

async function readSeries(
  key: ServiceKey,
  accessToken: string,
  metric: string,
  query: Record<string, string>
): Promise<TimeSeries[]> {
  const all: TimeSeries[] = [];
  let pageToken = "";
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({
      filter: `metric.type="${METRIC_BASE}${metric}"`,
      pageSize: "10000",
      ...query,
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await request(
      `https://monitoring.googleapis.com/v3/projects/${key.projectId}/timeSeries?${params}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const body = await res.text();
    if (!res.ok) {
      // A plan this project has never used has no such metric yet.
      if (res.status === 404 && /metric/i.test(body)) return all;
      if (res.status === 401) token = null;
      throw new GoogleUsageError(describeRefusal(res.status, body, key.projectId));
    }
    let json: { timeSeries?: TimeSeries[]; nextPageToken?: string };
    try {
      json = JSON.parse(body);
    } catch {
      throw new GoogleUsageError("Google sent an answer that could not be read.");
    }
    all.push(...(json.timeSeries ?? []));
    pageToken = json.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return all;
}

const pointValue = (p?: { value?: { int64Value?: string; doubleValue?: number } }) =>
  Number(p?.value?.int64Value ?? p?.value?.doubleValue ?? 0) || 0;

const isDaily = (limitName: string) => /per_?day/i.test(limitName);

/**
 * One request is counted once under every limit it touches (per minute, per
 * day), so limits are never added together: the daily one wins.
 */
function countByModel(series: TimeSeries[]): Map<string, number> {
  const byModel = new Map<string, Map<string, number>>();
  for (const s of series) {
    const model = s.metric?.labels?.model;
    if (!model) continue;
    const limitName = s.metric?.labels?.limit_name ?? "";
    const sum = (s.points ?? []).reduce((n, p) => n + pointValue(p), 0);
    const limits = byModel.get(model) ?? new Map<string, number>();
    limits.set(limitName, (limits.get(limitName) ?? 0) + sum);
    byModel.set(model, limits);
  }
  const out = new Map<string, number>();
  for (const [model, limits] of byModel) {
    const daily = [...limits].filter(([name]) => isDaily(name));
    out.set(model, Math.max(0, ...(daily.length ? daily : [...limits]).map(([, n]) => n)));
  }
  return out;
}

function dailyLimits(series: TimeSeries[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of series) {
    const { model, limit_name: name = "" } = s.metric?.labels ?? {};
    if (!model || !isDaily(name) || !s.points?.length) continue;
    const value = pointValue(s.points[0]); // newest first
    if (value < 0 || value > 1e9) continue; // Google's way of saying "no limit"
    out.set(model, Math.min(value, out.get(model) ?? Infinity));
  }
  return out;
}

let running: { key: string; report: Promise<GoogleUsageReport> } | null = null;

/** The sidebar and the page often ask together; one trip to Google serves both. */
function readReport(key: ServiceKey): Promise<GoogleUsageReport> {
  if (running?.key === key.privateKey) return running.report;
  const report = fetchReport(key).finally(() => {
    if (running?.report === report) running = null;
  });
  running = { key: key.privateKey, report };
  return report;
}

async function fetchReport(key: ServiceKey): Promise<GoogleUsageReport> {
  const accessToken = await getToken(key);
  const now = Date.now();
  const end = new Date(now).toISOString();
  const today = {
    "interval.startTime": new Date(getPacificDayStart(now)).toISOString(),
    "interval.endTime": end,
  };
  const latest = {
    "interval.startTime": new Date(now - DAY_MS).toISOString(),
    "interval.endTime": end,
    "aggregation.alignmentPeriod": "86400s",
    "aggregation.perSeriesAligner": "ALIGN_NEXT_OLDER",
  };
  const tiers = await Promise.all(
    TIERS.map(async ({ id, metric }) => {
      const [usage, limit, exceeded] = await Promise.all([
        readSeries(key, accessToken, `${metric}/usage`, today),
        readSeries(key, accessToken, `${metric}/limit`, latest),
        readSeries(key, accessToken, `${metric}/exceeded`, today),
      ]);
      const used = countByModel(usage);
      return {
        id,
        used,
        limits: dailyLimits(limit),
        refused: countByModel(exceeded),
        total: [...used.values()].reduce((a, b) => a + b, 0),
      };
    })
  );

  // Limits come from the plan in use today; the free plan when nothing was used.
  const plan = tiers.reduce((best, t) => (t.total > best.total ? t : best));
  const names = new Set([
    ...plan.limits.keys(),
    ...tiers.flatMap((t) => [...t.used.keys(), ...t.refused.keys()]),
  ]);
  const models: GoogleModelUsage[] = [...names]
    .map((model) => ({
      model,
      used: tiers.reduce((n, t) => n + (t.used.get(model) ?? 0), 0),
      limit: plan.limits.get(model),
      refused: tiers.reduce((n, t) => n + (t.refused.get(model) ?? 0), 0),
    }))
    .sort((a, b) => b.used - a.used || a.model.localeCompare(b.model));

  const textModel = getTextModel();
  return {
    projectId: key.projectId,
    plan: plan.id,
    fetchedAt: now,
    textModel: models.find((m) => isSameModel(m.model, textModel))?.model ?? textModel,
    models,
  };
}

let cached: { at: number; id: string; status: GoogleUsageStatus } | null = null;

const failure = (err: unknown) =>
  err instanceof GoogleUsageError ? err.message : "Google usage could not be read.";

export async function getGoogleUsage(fresh = false): Promise<GoogleUsageStatus> {
  try {
    const key = await loadKey();
    if (!key) return { connected: false };
    const id = `${key.projectId}/${key.clientEmail}`;
    if (cached?.id === id && Date.now() - cached.at < (fresh ? MIN_REFRESH_MS : CACHE_MS)) {
      return cached.status;
    }
    let status: GoogleUsageStatus;
    try {
      status = { connected: true, projectId: key.projectId, report: await readReport(key) };
    } catch (err) {
      status = { connected: true, projectId: key.projectId, error: failure(err) };
    }
    cached = { at: Date.now(), id, status };
    return status;
  } catch (err) {
    return { connected: true, error: failure(err) };
  }
}

/** Checks a key with Google, then keeps it in the user's home folder. */
export async function connectGoogleUsage(raw: unknown): Promise<GoogleUsageStatus> {
  const key = parseServiceKey(raw);
  token = null;
  cached = null;
  let status: GoogleUsageStatus;
  try {
    status = { connected: true, projectId: key.projectId, report: await readReport(key) };
  } catch (err) {
    // A missing role or a switched-off API can be fixed afterwards; a bad key cannot.
    if (!(err instanceof GoogleUsageError) || err.badKey) throw err;
    status = { connected: true, projectId: key.projectId, error: err.message };
  }
  const file = keyFilePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(raw, null, 2), { mode: 0o600 });
  return status;
}

export async function disconnectGoogleUsage(): Promise<void> {
  token = null;
  cached = null;
  await fs.rm(keyFilePath(), { force: true });
}
