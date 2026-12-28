export interface ModelUsageBucket {
  used: number;
  limit: number;
  exhaustedUntil?: number;
}

export interface ApiQuotaMeta {
  isDaily?: boolean;
  retryAfterSec?: number;
  quotaLimit?: number;
  exhaustedModels?: Array<{
    model: string;
    isDaily: boolean;
    retryAfterSec?: number;
    quotaLimit?: number;
  }>;
}

export interface UsageSnapshot {
  /** Pacific calendar date (YYYY-MM-DD) matching Google AI Studio daily reset */
  dayKey: string;
  ttsModels: Record<string, ModelUsageBucket>;
  text: ModelUsageBucket;
  breakdown: {
    scripts: number;
    scenes: number;
    assets: number;
    refines: number;
    critiques: number;
    tts: number;
    paidMedia: number;
  };
  lastUpdatedAt: number;
}

/** One model's requests today, as counted by Google for the whole project. */
export interface GoogleModelUsage {
  model: string;
  used: number;
  /** Requests allowed per day; missing when Google reports no daily limit. */
  limit?: number;
  /** Requests Google turned away for being over a limit. */
  refused: number;
}

export interface GoogleUsageReport {
  projectId: string;
  plan: "free" | "free-plus" | "paid";
  fetchedAt: number;
  /** The model this app writes scripts with, named the way Google reports it. */
  textModel: string;
  models: GoogleModelUsage[];
}

export interface GoogleUsageStatus {
  connected: boolean;
  /** True in the online version, which cannot keep the key file. */
  unavailable?: boolean;
  projectId?: string;
  report?: GoogleUsageReport;
  error?: string;
}

export const TTS_MODEL_IDS = [
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-2.5-flash-preview-tts",
] as const;

export const TTS_DEFAULT_DAILY_LIMIT = 10;
export const TEXT_DEFAULT_DAILY_LIMIT = 250;

const STORAGE_KEY = "kissa_ghar_usage_v1";
export const USAGE_EVENT = "kissa-ghar-usage";

/** Returns current date YYYY-MM-DD in America/Los_Angeles (Google AI Studio reset timezone). */
export function getPacificDayKey(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Estimates ms until the next midnight in America/Los_Angeles (when Google free tier resets). */
export function getNextPacificResetTimestamp(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || "0");
  const laHour = get("hour") % 24;
  const laMin = get("minute");
  const laSec = get("second");
  const elapsedSecToday = laHour * 3600 + laMin * 60 + laSec;
  const remainingSec = Math.max(60, 86400 - elapsedSecToday);
  return nowMs + remainingSec * 1000;
}

/** The moment today began in America/Los_Angeles, also right on clock-change days. */
export function getPacificDayStart(nowMs = Date.now()): number {
  const today = getPacificDayKey(new Date(nowMs));
  const HOUR = 3_600_000;
  // Pacific midnight is always on a whole UTC hour.
  let start = Math.floor(nowMs / HOUR) * HOUR;
  while (getPacificDayKey(new Date(start - 1)) === today) start -= HOUR;
  return start;
}

/** Google's reports drop "-preview" and the like from some model names. */
export function isSameModel(a: string, b: string): boolean {
  const plain = (id: string) => 
    id
      .replace(/^models\//, "")
      .replace(/-(preview|latest)\b/, "")
      .replace(/-\d{2}-\d{4}$/, "");
  return plain(a) === plain(b);
}

/** Swaps this browser's own voiceover counts for the ones Google reported. */
export function withGoogleCounts(snap: UsageSnapshot, report: GoogleUsageReport): UsageSnapshot {
  const ttsModels = { ...snap.ttsModels };
  for (const id of TTS_MODEL_IDS) {
    const live = report.models.find((m) => isSameModel(m.model, id));
    const own = ttsModels[id] ?? { used: 0, limit: TTS_DEFAULT_DAILY_LIMIT };
    ttsModels[id] = { ...own, used: live?.used ?? 0, limit: live?.limit ?? own.limit };
  }
  return { ...snap, ttsModels };
}

export function formatCountdown(targetMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.round((targetMs - nowMs) / 1000));
  if (diffSec <= 0) return "Resetting now";
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function createEmptyUsageSnapshot(nowMs = Date.now()): UsageSnapshot {
  const ttsModels: Record<string, ModelUsageBucket> = {};
  for (const id of TTS_MODEL_IDS) {
    ttsModels[id] = { used: 0, limit: TTS_DEFAULT_DAILY_LIMIT };
  }
  return {
    dayKey: getPacificDayKey(new Date(nowMs)),
    ttsModels,
    text: { used: 0, limit: TEXT_DEFAULT_DAILY_LIMIT },
    breakdown: {
      scripts: 0,
      scenes: 0,
      assets: 0,
      refines: 0,
      critiques: 0,
      tts: 0,
      paidMedia: 0,
    },
    lastUpdatedAt: nowMs,
  };
}

function saveUsageSnapshot(snap: UsageSnapshot): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    window.dispatchEvent(new CustomEvent(USAGE_EVENT, { detail: snap }));
  } catch {
    // ignore quota errors
  }
}

export function loadUsageSnapshot(nowMs = Date.now()): UsageSnapshot {
  if (typeof window === "undefined") return createEmptyUsageSnapshot(nowMs);
  const currentDay = getPacificDayKey(new Date(nowMs));
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyUsageSnapshot(nowMs);
    const parsed = JSON.parse(raw) as Partial<UsageSnapshot>;
    if (!parsed || parsed.dayKey !== currentDay) {
      const fresh = createEmptyUsageSnapshot(nowMs);
      saveUsageSnapshot(fresh);
      return fresh;
    }
    const base = createEmptyUsageSnapshot(nowMs);
    for (const id of TTS_MODEL_IDS) {
      const prev = parsed.ttsModels?.[id];
      if (prev) {
        const stillExhausted = prev.exhaustedUntil && prev.exhaustedUntil > nowMs;
        base.ttsModels[id] = {
          used: Math.max(0, prev.used || 0),
          limit: prev.limit || TTS_DEFAULT_DAILY_LIMIT,
          exhaustedUntil: stillExhausted ? prev.exhaustedUntil : undefined,
        };
      }
    }
    if (parsed.text) {
      const stillExhausted = parsed.text.exhaustedUntil && parsed.text.exhaustedUntil > nowMs;
      base.text = {
        used: Math.max(0, parsed.text.used || 0),
        limit: parsed.text.limit || TEXT_DEFAULT_DAILY_LIMIT,
        exhaustedUntil: stillExhausted ? parsed.text.exhaustedUntil : undefined,
      };
    }
    base.breakdown = { ...base.breakdown, ...(parsed.breakdown ?? {}) };
    base.lastUpdatedAt = parsed.lastUpdatedAt || nowMs;
    return base;
  } catch {
    return createEmptyUsageSnapshot(nowMs);
  }
}

export function resetUsageSnapshot(): UsageSnapshot {
  const fresh = createEmptyUsageSnapshot();
  saveUsageSnapshot(fresh);
  return fresh;
}

export function recordApiUsage(
  endpointPath: string,
  ok: boolean,
  modelUsed?: string,
  quota?: ApiQuotaMeta,
  httpStatus?: number
): void {
  if (typeof window === "undefined") return;
  const nowMs = Date.now();
  const snap = loadUsageSnapshot(nowMs);

  // Skip health-check ping from counting heavily (still allow 429 sync)
  if (endpointPath.includes("/api/validate") && httpStatus !== 429) return;

  if (endpointPath.includes("/api/audio/tts")) {
    // Sync any exhausted models reported by server fallback loop
    if (quota?.exhaustedModels?.length) {
      for (const em of quota.exhaustedModels) {
        const bucket = snap.ttsModels[em.model] ?? {
          used: 0,
          limit: em.quotaLimit || TTS_DEFAULT_DAILY_LIMIT,
        };
        if (em.quotaLimit) bucket.limit = em.quotaLimit;
        if (em.isDaily) {
          bucket.used = Math.max(bucket.used, bucket.limit);
          bucket.exhaustedUntil = em.retryAfterSec
            ? nowMs + em.retryAfterSec * 1000
            : getNextPacificResetTimestamp(nowMs);
        }
        snap.ttsModels[em.model] = bucket;
      }
    }

    if (ok && modelUsed) {
      const cleanModel = modelUsed.split(" ")[0];
      const bucket = snap.ttsModels[cleanModel] ?? {
        used: 0,
        limit: TTS_DEFAULT_DAILY_LIMIT,
      };
      bucket.used += 1;
      snap.ttsModels[cleanModel] = bucket;
      snap.breakdown.tts += 1;
    } else if (!ok && httpStatus === 429 && quota?.isDaily && !quota?.exhaustedModels?.length) {
      for (const id of TTS_MODEL_IDS) {
        const bucket = snap.ttsModels[id];
        bucket.used = bucket.limit;
        bucket.exhaustedUntil = quota.retryAfterSec
          ? nowMs + quota.retryAfterSec * 1000
          : getNextPacificResetTimestamp(nowMs);
      }
    }
  } else if (
    endpointPath.includes("/api/script") ||
    endpointPath.includes("/api/story") ||
    endpointPath.includes("/api/critique") ||
    endpointPath.includes("/api/refine") ||
    endpointPath.includes("/api/video/free-scene") ||
    endpointPath.includes("/api/assets/generate") ||
    endpointPath.includes("/api/assets/enhance")
  ) {
    if (ok) {
      snap.text.used += 1;
      if (endpointPath.includes("/api/script") || endpointPath.includes("/api/story")) snap.breakdown.scripts += 1;
      else if (endpointPath.includes("/api/video/free-scene")) snap.breakdown.scenes += 1;
      else if (endpointPath.includes("/api/assets/generate")) snap.breakdown.assets += 1;
      else if (endpointPath.includes("/api/refine")) snap.breakdown.refines += 1;
      else if (endpointPath.includes("/api/critique")) snap.breakdown.critiques += 1;
      else if (endpointPath.includes("/api/assets/enhance")) snap.breakdown.refines += 1;
    } else if (httpStatus === 429 && quota?.isDaily) {
      snap.text.used = Math.max(snap.text.used, snap.text.limit);
      snap.text.exhaustedUntil = quota.retryAfterSec
        ? nowMs + quota.retryAfterSec * 1000
        : getNextPacificResetTimestamp(nowMs);
    }
  } else if (
    endpointPath.includes("/api/video/generate") ||
    endpointPath.includes("/api/video/edit")
  ) {
    if (ok) snap.breakdown.paidMedia += 1;
  }

  snap.lastUpdatedAt = nowMs;
  saveUsageSnapshot(snap);
}

/** Computes aggregate Voiceover (TTS) totals across all 3 free-tier TTS models. */
export function getTtsAggregate(snap: UsageSnapshot, nowMs = Date.now()) {
  let used = 0;
  let limit = 0;
  let remaining = 0;
  let earliestResetMs: number | undefined;

  for (const id of TTS_MODEL_IDS) {
    const b = snap.ttsModels[id] ?? { used: 0, limit: TTS_DEFAULT_DAILY_LIMIT };
    const isExhausted = Boolean(b.exhaustedUntil && b.exhaustedUntil > nowMs) || b.used >= b.limit;
    limit += b.limit;
    used += Math.min(b.limit, b.used);
    if (!isExhausted) {
      remaining += Math.max(0, b.limit - b.used);
    } else if (b.exhaustedUntil && b.exhaustedUntil > nowMs) {
      earliestResetMs = earliestResetMs
        ? Math.min(earliestResetMs, b.exhaustedUntil)
        : b.exhaustedUntil;
    }
  }

  const resetAtMs = earliestResetMs ?? getNextPacificResetTimestamp(nowMs);
  return {
    used,
    limit,
    remaining,
    exhausted: remaining === 0,
    pctUsed: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0,
    resetAtMs,
  };
}
