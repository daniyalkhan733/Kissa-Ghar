"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Clock,
  ExternalLink,
  Gauge,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Unplug,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { nowMs } from "@/lib/media";
import {
  createEmptyUsageSnapshot,
  formatCountdown,
  getNextPacificResetTimestamp,
  getPacificDayKey,
  getTtsAggregate,
  isSameModel,
  loadUsageSnapshot,
  resetUsageSnapshot,
  TTS_MODEL_IDS,
  USAGE_EVENT,
  withGoogleCounts,
  type GoogleUsageStatus,
  type UsageSnapshot,
} from "@/lib/usage";

function useUsageTracker() {
  const [state, setState] = useState<{ snap: UsageSnapshot; tick: number }>(() => ({
    snap: createEmptyUsageSnapshot(0),
    tick: 0,
  }));

  useEffect(() => {
    const refresh = () => {
      const t = nowMs();
      setState({ snap: loadUsageSnapshot(t), tick: t });
    };
    const onUsage = (e: Event) => {
      const detail = (e as CustomEvent<UsageSnapshot>).detail;
      const t = nowMs();
      setState({ snap: detail || loadUsageSnapshot(t), tick: t });
    };
    const initTimer = window.setTimeout(refresh, 0);
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener(USAGE_EVENT, onUsage);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      window.removeEventListener(USAGE_EVENT, onUsage);
    };
  }, []);

  return state;
}

const GOOGLE_EVENT = "kissa-ghar-google-usage";
const GOOGLE_POLL_MS = 180_000;

async function callUsageApi(init?: RequestInit, query = ""): Promise<GoogleUsageStatus> {
  let status: GoogleUsageStatus;
  try {
    const res = await fetch(`/api/usage${query}`, init);
    status = (await res.json()) as GoogleUsageStatus;
  } catch {
    return { connected: false, error: "The app's server could not be reached." };
  }
  // The sidebar meter and the full page show the same numbers.
  window.dispatchEvent(new CustomEvent(GOOGLE_EVENT, { detail: status }));
  return status;
}

/** Google's own counts, refreshed every few minutes while the tab is visible. */
function useGoogleUsage(): GoogleUsageStatus | null {
  const [status, setStatus] = useState<GoogleUsageStatus | null>(null);
  useEffect(() => {
    const onStatus = (e: Event) => setStatus((e as CustomEvent<GoogleUsageStatus>).detail);
    const load = () => {
      if (!document.hidden) void callUsageApi();
    };
    window.addEventListener(GOOGLE_EVENT, onStatus);
    const first = window.setTimeout(load, 0);
    const interval = window.setInterval(load, GOOGLE_POLL_MS);
    return () => {
      window.removeEventListener(GOOGLE_EVENT, onStatus);
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, []);
  return status;
}

/** The report, unless the Pacific day has changed since it was read. */
function todaysReport(status: GoogleUsageStatus | null, tick: number) {
  const report = status?.report;
  if (!report || tick === 0) return undefined;
  return getPacificDayKey(new Date(report.fetchedAt)) === getPacificDayKey(new Date(tick))
    ? report
    : undefined;
}

const smallButton =
  "inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-indigo-100/80 transition hover:bg-white/10 disabled:opacity-50";

const SETUP_STEPS: Array<{ text: string; link: string; href: string }> = [
  {
    text: "Pick the project your Gemini key belongs to, then press Enable on",
    link: "Cloud Monitoring API",
    href: "https://console.cloud.google.com/apis/library/monitoring.googleapis.com",
  },
  {
    text: 'In the same project, create an account with only the "Monitoring Viewer" role in',
    link: "Service Accounts",
    href: "https://console.cloud.google.com/iam-admin/serviceaccounts",
  },
];

function GoogleConnection({ status, live }: { status: GoogleUsageStatus | null; live: boolean }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const run = useCallback(async (init?: RequestInit, query?: string) => {
    setBusy(true);
    setProblem("");
    const result = await callUsageApi(init, query);
    if (!result.connected && result.error) setProblem(result.error);
    setBusy(false);
  }, []);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    await run({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await file.text(),
    });
  };

  const handleDisconnect = () => {
    if (!window.confirm("Stop reading usage from Google and delete the saved key file from this computer?")) {
      return;
    }
    void run({ method: "DELETE" });
  };

  const connected = Boolean(status?.connected);
  const message = problem || (connected ? status?.error : "");

  return (
    <div
      data-testid="google-usage"
      className={`rounded-xl border p-4 ${
        live ? "border-emerald-400/25 bg-emerald-400/[0.05]" : "border-indigo-200/10 bg-[#110f26]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p
            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
              live ? "text-emerald-300" : "text-white"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            {live ? "Live from Google" : "Estimated: counted in this browser"}
          </p>
          <p className="mt-0.5 break-words text-[11px] text-indigo-200/60">
            {live && status?.report
              ? `Project ${status.report.projectId}, read at ${new Date(
                  status.report.fetchedAt
                ).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Google can be about 3 minutes behind.`
              : connected
                ? `Connected${status?.projectId ? ` to ${status.projectId}` : ""}, but Google's numbers are not available.`
                : status?.unavailable
                  ? "Google's real numbers can be connected in the app on your own computer."
                  : "Connect Google once to see the real numbers for your whole project."}
          </p>
        </div>
        {connected && (
          <div className="flex gap-1.5">
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              onClick={() => void run(undefined, "?fresh=1")}
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              Refresh
            </button>
            <button type="button" className={smallButton} disabled={busy} onClick={handleDisconnect}>
              <Unplug className="h-3 w-3" />
              Disconnect
            </button>
          </div>
        )}
      </div>

      {message && (
        <p role="alert" className="mt-2.5 text-[11px] leading-relaxed text-rose-300">
          {message}
        </p>
      )}

      {status && !live && !status.unavailable && (
        <details className="mt-3 text-[11px] text-indigo-100/80" open={connected || undefined}>
          <summary className="cursor-pointer font-semibold text-[#fcac20]">
            How to connect (about 5 minutes, once)
          </summary>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4 leading-relaxed">
            {SETUP_STEPS.map((s) => (
              <li key={s.href}>
                {s.text}{" "}
                <a
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#fcac20] underline underline-offset-2"
                >
                  {s.link}
                </a>
                .
              </li>
            ))}
            <li>Open that account, then Keys, Add key, Create new key, JSON. A file downloads.</li>
            <li>Choose that file here.</li>
          </ol>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void handleFile(file);
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#fcac20] px-3 py-1.5 text-xs font-bold text-[#141130] transition hover:brightness-105 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {busy ? "Checking with Google..." : "Choose key file"}
          </button>
          <p className="mt-2 text-indigo-200/50">
            The key can only read usage. It is kept in your user folder on this computer
            (.kissa-ghar), outside the project.
          </p>
        </details>
      )}
    </div>
  );
}

function barColorClass(pctUsed: number, exhausted: boolean): string {
  if (exhausted || pctUsed >= 100) return "bg-rose-500";
  if (pctUsed >= 70) return "bg-[#fcac20]";
  return "bg-emerald-400";
}

function textStatusClass(pctUsed: number, exhausted: boolean): string {
  if (exhausted || pctUsed >= 100) return "text-rose-400";
  if (pctUsed >= 70) return "text-[#fcac20]";
  return "text-emerald-400";
}

export function UsageMeterCard({ onClick }: { onClick: () => void }) {
  const { snap: ownSnap, tick } = useUsageTracker();
  const ready = tick > 0;
  const report = todaysReport(useGoogleUsage(), tick);
  const snap = report ? withGoogleCounts(ownSnap, report) : ownSnap;
  const tts = getTtsAggregate(snap, ready ? tick : 0);
  const resetText = ready ? formatCountdown(tts.resetAtMs, tick) : "—";

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border border-indigo-200/10 bg-[#110f26] px-3 py-2.5 text-left transition hover:border-[#fcac20]/40 short:py-1.5"
      title="View API usage & daily quota limits (Alt+U)"
    >
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-100/90">
          <Gauge className="h-3.5 w-3.5 text-[#fcac20]" />
          Usage Meter
        </span>
        <span className={`font-mono font-semibold ${textStatusClass(tts.pctUsed, tts.exhausted)}`}>
          {ready ? `${tts.remaining}/${tts.limit} VO` : "..."}
        </span>
      </div>

      {/* Voiceover Quota Bar */}
      <div className="mt-2 h-1.5 w-full overflow-hidden short:mt-1 short:h-1 rounded-full bg-white/[0.08]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColorClass(tts.pctUsed, tts.exhausted)}`}
          style={{ width: `${ready ? Math.max(tts.pctUsed, tts.used > 0 ? 6 : 0) : 0}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[9.5px] text-indigo-200/50 short:mt-1 short:leading-tight">
        <span>
          {ready && tts.exhausted
            ? "VO exhausted"
            : report
              ? `${report.models.reduce((n, m) => n + m.used, 0)} requests today (live)`
              : `${snap.text.used} text/art today`}
        </span>
        <span className="inline-flex items-center gap-0.5 font-mono">
          <Clock className="h-2.5 w-2.5" />
          {resetText}
        </span>
      </div>
    </button>
  );
}

export function UsagePanelBody() {
  const { snap: ownSnap, tick } = useUsageTracker();
  const google = useGoogleUsage();
  const currentMs = tick > 0 ? tick : 0;
  const report = todaysReport(google, currentMs);
  const snap = report ? withGoogleCounts(ownSnap, report) : ownSnap;
  const liveTotal = report?.models.reduce((n, m) => n + m.used, 0) ?? 0;
  // Every other model that was used or refused today, plus the one that writes scripts.
  const otherModels = (report?.models ?? []).filter(
    (m) =>
      !TTS_MODEL_IDS.some((id) => isSameModel(id, m.model)) &&
      (m.used > 0 || m.refused > 0 || m.model === report?.textModel)
  );
  const tts = getTtsAggregate(snap, currentMs);
  const textRemaining = Math.max(0, snap.text.limit - snap.text.used);
  const textPct =
    snap.text.limit > 0 ? Math.min(100, Math.round((snap.text.used / snap.text.limit) * 100)) : 0;
  const textExhausted =
    Boolean(snap.text.exhaustedUntil && snap.text.exhaustedUntil > currentMs) ||
    textRemaining === 0;
  const dailyResetMs = currentMs > 0 ? getNextPacificResetTimestamp(currentMs) : 0;
  const resetLocalLabel =
    dailyResetMs > 0
      ? new Date(dailyResetMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : "—";

  const handleReset = () => {
    if (!window.confirm("Reset local usage counters? (Useful if you switched to a new API key.)")) {
      return;
    }
    resetUsageSnapshot();
  };

  return (
    <div className="space-y-5">
      <GoogleConnection status={google} live={Boolean(report)} />

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-indigo-200/10 bg-[#121028] p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-indigo-200/50">
            VO Left
          </p>
          <p className={`mt-1 font-mono text-xl font-bold ${textStatusClass(tts.pctUsed, tts.exhausted)}`}>
            {tts.remaining}
            <span className="text-xs font-normal text-indigo-200/45">/{tts.limit}</span>
          </p>
        </div>
        <div className="rounded-xl border border-indigo-200/10 bg-[#121028] p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-indigo-200/50">
            {report ? "Requests Today" : "Text / Art"}
          </p>
          {report ? (
            <p className="mt-1 font-mono text-xl font-bold text-white">{liveTotal}</p>
          ) : (
            <p className={`mt-1 font-mono text-xl font-bold ${textStatusClass(textPct, textExhausted)}`}>
              {textRemaining}
              <span className="text-xs font-normal text-indigo-200/45">/{snap.text.limit}</span>
            </p>
          )}
        </div>
        <div className="rounded-xl border border-indigo-200/10 bg-[#121028] p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-indigo-200/50">
            Resets In
          </p>
          <p className="mt-1 whitespace-nowrap font-mono text-sm font-bold text-white sm:text-lg">
            {currentMs > 0 ? formatCountdown(tts.resetAtMs, currentMs) : "—"}
          </p>
        </div>
      </div>

      <div className="space-y-2.5 rounded-xl border border-indigo-200/10 bg-[#110f26] p-4">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
            <Volume2 className="h-3.5 w-3.5 text-[#fcac20]" />
            {report ? "Voiceover Models" : "Voiceover Models (Free Tier: 10/day each)"}
          </h3>
          <span className="font-mono text-[10px] text-indigo-200/55">{tts.used} used</span>
        </div>

        <div className="space-y-3 pt-1">
          {TTS_MODEL_IDS.map((modelId) => {
            const b = snap.ttsModels[modelId] ?? { used: 0, limit: 10 };
            const isExhausted =
              Boolean(b.exhaustedUntil && b.exhaustedUntil > currentMs) || b.used >= b.limit;
            const rem = isExhausted ? 0 : Math.max(0, b.limit - b.used);
            const pct =
              b.limit > 0
                ? Math.min(100, Math.round((Math.min(b.limit, b.used) / b.limit) * 100))
                : 0;
            return (
              <div key={modelId} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono text-indigo-100/90">{modelId}</span>
                  <span className={`font-mono font-semibold ${textStatusClass(pct, isExhausted)}`}>
                    {b.limit === 0
                      ? "Not on this plan"
                      : isExhausted
                      ? `Exhausted${b.exhaustedUntil ? ` (${formatCountdown(b.exhaustedUntil, currentMs)})` : ""}`
                      : `${rem} / ${b.limit} left`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColorClass(pct, isExhausted)}`}
                    style={{ width: `${Math.max(pct, b.used > 0 ? 6 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {report && (
        <div className="space-y-3 rounded-xl border border-indigo-200/10 bg-[#110f26] p-4">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5 text-[#fcac20]" />
            Other Models Today
          </h3>
          {otherModels.length === 0 && (
            <p className="text-[11px] text-indigo-200/55">Nothing used yet today.</p>
          )}
          {otherModels.map((m) => {
            const full = m.limit !== undefined && m.used >= m.limit;
            const pct = m.limit ? Math.min(100, Math.round((m.used / m.limit) * 100)) : 0;
            return (
              <div key={m.model} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="min-w-0 break-all font-mono text-indigo-100/90">{m.model}</span>
                  <span className={`shrink-0 font-mono font-semibold ${textStatusClass(pct, full)}`}>
                    {m.limit === 0
                      ? "Not on this plan"
                      : m.limit === undefined
                        ? `${m.used} used`
                        : `${Math.max(0, m.limit - m.used)} / ${m.limit} left`}
                  </span>
                </div>
                {Boolean(m.limit) && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColorClass(pct, full)}`}
                      style={{ width: `${Math.max(pct, m.used > 0 ? 3 : 0)}%` }}
                    />
                  </div>
                )}
                {m.refused > 0 && (
                  <p className="text-[10px] text-rose-300/90">
                    {m.refused} refused today for going over a limit
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-2.5 rounded-xl border border-indigo-200/10 bg-[#110f26] p-4">
        <div className="flex items-center justify-between text-xs">
          <h3 className="inline-flex items-center gap-1.5 font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5 text-[#fcac20]" />
            {report
              ? "Made in Kissa Ghar Today (this browser)"
              : "Scripts, Critiques & SVG Art (Est. Daily Pool)"}
          </h3>
          {!report && (
            <span className={`font-mono text-[11px] font-semibold ${textStatusClass(textPct, textExhausted)}`}>
              {textExhausted ? "Exhausted" : `${snap.text.used} / ${snap.text.limit}`}
            </span>
          )}
        </div>
        {!report && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barColorClass(textPct, textExhausted)}`}
              style={{ width: `${Math.max(textPct, snap.text.used > 0 ? 3 : 0)}%` }}
            />
          </div>
        )}
        <div className="grid grid-cols-5 gap-1.5 pt-2 text-center">
          {[
            { label: "Scripts", val: snap.breakdown.scripts },
            { label: "Scenes", val: snap.breakdown.scenes },
            { label: "Assets", val: snap.breakdown.assets },
            { label: "Refines", val: snap.breakdown.refines },
            { label: "Critiques", val: snap.breakdown.critiques },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-indigo-200/10 bg-[#0b091a] py-2">
              <p className="font-mono text-sm font-bold text-white">{item.val}</p>
              <p className="text-[9px] uppercase tracking-wider text-indigo-200/45">{item.label}</p>
            </div>
          ))}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-indigo-200/50">
        {report
          ? "These numbers cover everything that uses this Google project, including AI Studio, other apps and other computers."
          : "These numbers count successful requests from Kissa Ghar in this browser. Use of the same key anywhere else is not included."}{" "}
        They start again at midnight Pacific time ({resetLocalLabel} for you).
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200/10 pt-3">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-indigo-100/80 transition hover:bg-white/10"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Local Counter
        </button>
        <a
          href="https://aistudio.google.com/rate-limit"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#fcac20] px-3.5 py-1.5 text-xs font-bold text-[#141130] transition hover:brightness-105"
        >
          <span>Google AI Studio Limits</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </div>
  );
}

interface UsageModalProps {
  open: boolean;
  onClose: () => void;
}

export function UsageModal({ open, onClose }: UsageModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-indigo-200/15 bg-[#0e0c21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-indigo-200/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#fcac20]/15 text-[#fcac20]">
              <Gauge className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">API Usage & Quota Meter</h2>
              <p className="text-[11px] text-indigo-200/55">Daily free-tier limits & reset timers</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close usage meter"
            className="rounded-lg p-1.5 text-indigo-200/60 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">
          <UsagePanelBody />
        </div>
      </div>
    </div>
  );
}
