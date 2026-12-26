"use client";

import React, { useEffect, useState } from "react";
import {
  Clock,
  ExternalLink,
  Gauge,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { nowMs } from "@/lib/media";
import {
  createEmptyUsageSnapshot,
  formatCountdown,
  getNextPacificResetTimestamp,
  getTtsAggregate,
  loadUsageSnapshot,
  resetUsageSnapshot,
  TTS_MODEL_IDS,
  USAGE_EVENT,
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
  const { snap, tick } = useUsageTracker();
  const ready = tick > 0;
  const tts = getTtsAggregate(snap, ready ? tick : 0);
  const resetText = ready ? formatCountdown(tts.resetAtMs, tick) : "—";

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border border-indigo-200/10 bg-[#110f26] px-3 py-2.5 text-left transition hover:border-[#fcac20]/40"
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
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColorClass(tts.pctUsed, tts.exhausted)}`}
          style={{ width: `${ready ? Math.max(tts.pctUsed, tts.used > 0 ? 6 : 0) : 0}%` }}
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[9.5px] text-indigo-200/50">
        <span>
          {ready && tts.exhausted
            ? "VO exhausted"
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
  const { snap, tick } = useUsageTracker();
  const currentMs = tick > 0 ? tick : 0;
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
            Text / Art
          </p>
          <p className={`mt-1 font-mono text-xl font-bold ${textStatusClass(textPct, textExhausted)}`}>
            {textRemaining}
            <span className="text-xs font-normal text-indigo-200/45">/{snap.text.limit}</span>
          </p>
        </div>
        <div className="rounded-xl border border-indigo-200/10 bg-[#121028] p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-indigo-200/50">
            Resets In
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-white">
            {currentMs > 0 ? formatCountdown(tts.resetAtMs, currentMs) : "—"}
          </p>
        </div>
      </div>

      <div className="space-y-2.5 rounded-xl border border-indigo-200/10 bg-[#110f26] p-4">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
            <Volume2 className="h-3.5 w-3.5 text-[#fcac20]" />
            Voiceover Models (Free Tier: 10/day each)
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
                    {isExhausted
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

      <div className="space-y-2.5 rounded-xl border border-indigo-200/10 bg-[#110f26] p-4">
        <div className="flex items-center justify-between text-xs">
          <h3 className="inline-flex items-center gap-1.5 font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5 text-[#fcac20]" />
            Scripts, Critiques & SVG Art (Est. Daily Pool)
          </h3>
          <span className={`font-mono text-[11px] font-semibold ${textStatusClass(textPct, textExhausted)}`}>
            {textExhausted ? "Exhausted" : `${snap.text.used} / ${snap.text.limit}`}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColorClass(textPct, textExhausted)}`}
            style={{ width: `${Math.max(textPct, snap.text.used > 0 ? 3 : 0)}%` }}
          />
        </div>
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
        Counters track every API call sent from Kissa Ghar in this browser (resets midnight PT /{" "}
        {resetLocalLabel} local) and lock to <strong className="text-rose-300">Exhausted</strong>{" "}
        with the exact reset countdown whenever Google returns a daily <code>429</code> limit.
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
