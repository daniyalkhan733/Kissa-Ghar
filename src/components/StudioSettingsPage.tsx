"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  Save,
  ShieldCheck,
  Volume2,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  IMAGE_MODEL_OPTIONS,
  RESOLUTION_META,
  TEXT_MODEL_OPTIONS,
  TTS_VOICE_OPTIONS,
} from "@/lib/constants";
import { nowMs } from "@/lib/media";
import type { StudioPreferences, VideoResolution } from "@/lib/schemas";
import { getStorageEstimate, getStorageModeInfo } from "@/lib/storage";
import { useToast } from "./ToastProvider";

interface StudioSettingsPageProps {
  prefs: StudioPreferences;
  onChangePrefs: (next: StudioPreferences) => void;
  hasEnvKey: boolean;
}

export function StudioSettingsPage({
  prefs,
  onChangePrefs,
  hasEnvKey,
}: StudioSettingsPageProps) {
  const { pushToast } = useToast();
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{ usedMb: number; quotaMb: number } | null>(null);
  const [draft, setDraft] = useState<StudioPreferences>(prefs);

  useEffect(() => {
    getStorageEstimate().then(setStorageInfo);
  }, []);

  const handleSave = () => {
    onChangePrefs(draft);
    pushToast({ kind: "success", title: "Studio settings saved" });
  };

  const handleValidate = async () => {
    setValidating(true);
    try {
      const res = await apiFetch<{ message?: string; source?: "header" | "env"; model?: string }>(
        "/api/validate",
        {
          apiKey: draft.apiKey,
          body: { textModel: draft.textModel },
        }
      );

      const next: StudioPreferences = res.ok
        ? {
            ...draft,
            validationStatus: res.source === "env" ? "env" : "valid",
            validationMessage:
              res.message ||
              (res.source === "env"
                ? `Connected via .env (${draft.textModel})`
                : "Gemini API key validated"),
            lastValidatedAt: nowMs(),
          }
        : {
            ...draft,
            validationStatus: "invalid",
            validationMessage: res.error?.message || "Invalid API key.",
            lastValidatedAt: nowMs(),
          };

      setDraft(next);
      onChangePrefs(next);
      pushToast({
        kind: res.ok ? "success" : "error",
        title: res.ok ? "API connection verified" : "Validation failed",
        message: next.validationMessage,
      });
    } finally {
      setValidating(false);
    }
  };

  const storageMode = getStorageModeInfo();

  return (
    <div className="space-y-6 pb-8">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Generation Engine & API Key */}
        <section className="space-y-5 rounded-2xl border border-indigo-200/10 bg-[#100e24] p-5">
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/60">
              Generation Engine
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setDraft({ ...draft, generationMode: "free" })}
                className={`rounded-xl border p-3.5 text-left transition ${
                  draft.generationMode === "free"
                    ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-100"
                    : "border-indigo-200/10 bg-[#0b091a] text-indigo-200/65 hover:border-indigo-200/25"
                }`}
              >
                <p className="text-xs font-bold">Free Tier ($0)</p>
                <p className="mt-1 text-[10.5px] leading-snug text-indigo-200/60">
                  Gemini Flash writes and directs, your computer draws the clips, free voices. No billing required.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setDraft({ ...draft, generationMode: "omni" })}
                className={`rounded-xl border p-3.5 text-left transition ${
                  draft.generationMode === "omni"
                    ? "border-[#fcac20]/60 bg-[#fcac20]/10 text-amber-100"
                    : "border-indigo-200/10 bg-[#0b091a] text-indigo-200/65 hover:border-indigo-200/25"
                }`}
              >
                <p className="text-xs font-bold">Paid Omni / HD ($)</p>
                <p className="mt-1 text-[10.5px] leading-snug text-indigo-200/60">
                  Native AI video & raster image generation (requires AI Studio billing).
                </p>
              </button>
            </div>
          </div>

          <div className="space-y-3 border-t border-indigo-200/10 pt-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-200/60">
              <KeyRound className="h-3.5 w-3.5 text-[#fcac20]" />
              Gemini API Key
            </div>
            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                value={draft.apiKey}
                onChange={(e) =>
                  setDraft({ ...draft, apiKey: e.target.value, validationStatus: "idle" })
                }
                placeholder={hasEnvKey ? "Using server .env key (optional override)" : "AIza..."}
                className="w-full rounded-xl border border-indigo-200/10 bg-[#0b091a] px-3 py-2.5 pr-10 font-mono text-xs text-white placeholder:text-indigo-200/35 focus:border-[#fcac20]/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2.5 top-2.5 text-indigo-200/45 hover:text-white"
                aria-label="Toggle API key visibility"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleValidate}
                disabled={validating || (!draft.apiKey.trim() && !hasEnvKey)}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-200/15 bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {validating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Test Connection
              </button>
              {draft.apiKey && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      apiKey: "",
                      validationStatus: hasEnvKey ? "env" : "idle",
                      validationMessage: undefined,
                    })
                  }
                  className="text-xs text-indigo-200/60 hover:text-rose-300"
                >
                  Clear custom key
                </button>
              )}
            </div>

            {draft.validationStatus === "valid" || draft.validationStatus === "env" ? (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{draft.validationMessage || "API key verified and ready."}</span>
              </div>
            ) : draft.validationStatus === "invalid" ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{draft.validationMessage || "Invalid API key."}</span>
              </div>
            ) : hasEnvKey && !draft.apiKey ? (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>Server fallback key detected in `.env` (`GEMINI_API_KEY`).</span>
              </div>
            ) : null}
          </div>
        </section>

        {/* Future-Proof Model Selection + Custom Overrides */}
        <section className="space-y-4 rounded-2xl border border-indigo-200/10 bg-[#100e24] p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-200/60">
              <Cpu className="h-3.5 w-3.5 text-[#fcac20]" />
              Models & Custom Overrides (Future-Proof)
            </div>
            <span className="rounded-full bg-[#fcac20]/10 px-2 py-0.5 text-[10px] font-medium text-[#fcac20]">
              Any Model ID
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-indigo-200/55">
            Pick a preset or type any new Gemini model ID directly — when Google releases a newer
            model, just paste its ID here without editing code.
          </p>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-indigo-100">
              Text / Script / Directing Model
            </span>
            <select
              value={TEXT_MODEL_OPTIONS.some((m) => m.id === draft.textModel) ? draft.textModel : "__custom__"}
              onChange={(e) => {
                if (e.target.value !== "__custom__") {
                  setDraft({ ...draft, textModel: e.target.value });
                }
              }}
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-3 py-2 text-xs text-white focus:border-[#fcac20]/60 focus:outline-none"
            >
              {TEXT_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
              <option value="__custom__">Custom Model ID (below)</option>
            </select>
            <input
              type="text"
              value={draft.textModel}
              onChange={(e) => setDraft({ ...draft, textModel: e.target.value.trim() })}
              placeholder="e.g., gemini-2.5-flash"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a]/70 px-3 py-1.5 font-mono text-[11px] text-indigo-100 placeholder:text-indigo-200/30 focus:border-[#fcac20]/60 focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-indigo-100">Video Model (Paid Omni)</span>
            <input
              type="text"
              value={draft.videoModel}
              onChange={(e) => setDraft({ ...draft, videoModel: e.target.value.trim() })}
              placeholder="e.g., gemini-omni-1.2-flash"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-3 py-2 font-mono text-xs text-white placeholder:text-indigo-200/30 focus:border-[#fcac20]/60 focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-indigo-100">Image Model (Paid Sheet)</span>
            <select
              value={IMAGE_MODEL_OPTIONS.some((m) => m.id === draft.imageModel) ? draft.imageModel : "__custom__"}
              onChange={(e) => {
                if (e.target.value !== "__custom__") {
                  setDraft({ ...draft, imageModel: e.target.value });
                }
              }}
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-3 py-2 text-xs text-white focus:border-[#fcac20]/60 focus:outline-none"
            >
              {IMAGE_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
              <option value="__custom__">Custom Model ID (below)</option>
            </select>
            <input
              type="text"
              value={draft.imageModel}
              onChange={(e) => setDraft({ ...draft, imageModel: e.target.value.trim() })}
              placeholder="e.g., gemini-nano-banana-3"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a]/70 px-3 py-1.5 font-mono text-[11px] text-indigo-100 placeholder:text-indigo-200/30 focus:border-[#fcac20]/60 focus:outline-none"
            />
          </label>
        </section>

        {/* Render Defaults & Concurrency */}
        <section className="space-y-4 rounded-2xl border border-indigo-200/10 bg-[#100e24] p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/60">
            Render Quality & Queue Defaults
          </h3>

          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(RESOLUTION_META) as VideoResolution[]).map((res) => {
              const active = draft.defaultResolution === res;
              return (
                <button
                  key={res}
                  type="button"
                  onClick={() => setDraft({ ...draft, defaultResolution: res })}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? "border-[#fcac20]/60 bg-[#fcac20]/10 text-amber-100"
                      : "border-indigo-200/10 bg-[#0b091a] text-indigo-200/65 hover:border-indigo-200/25"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold">{RESOLUTION_META[res].label}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] uppercase">
                      {RESOLUTION_META[res].tag}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-indigo-200/50">{RESOLUTION_META[res].desc}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-indigo-100">Queue Concurrency</span>
            <div className="flex gap-2">
              {[1, 2].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDraft({ ...draft, concurrency: c as 1 | 2 })}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                    draft.concurrency === c
                      ? "border-[#fcac20]/60 bg-[#fcac20]/10 text-[#fcac20]"
                      : "border-indigo-200/10 bg-[#0b091a] text-indigo-200/60 hover:border-indigo-200/25"
                  }`}
                >
                  {c === 1 ? "1 job (Safest vs 429)" : "2 parallel jobs"}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Audio Defaults & Storage Diagnostics */}
        <section className="space-y-5 rounded-2xl border border-indigo-200/10 bg-[#100e24] p-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-200/60">
              <Volume2 className="h-3.5 w-3.5 text-[#fcac20]" />
              Voiceover & Audio Defaults
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-indigo-100">
                Default Narrator Voice (Gemini TTS)
              </span>
              <select
                value={draft.ttsVoice || "Kore"}
                onChange={(e) => setDraft({ ...draft, ttsVoice: e.target.value })}
                className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-3 py-2 text-xs text-white focus:border-[#fcac20]/60 focus:outline-none"
              >
                {TTS_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-indigo-100/85">
              <input
                type="checkbox"
                checked={draft.enableFreeVoiceover ?? true}
                onChange={(e) => setDraft({ ...draft, enableFreeVoiceover: e.target.checked })}
                className="rounded border-white/20 bg-zinc-900 accent-emerald-500"
              />
              Auto-generate AI voiceover from each scene&apos;s dialogue line
            </label>

            <label className="flex items-center gap-2.5 text-xs text-indigo-100/85">
              <input
                type="checkbox"
                checked={draft.enableAmbientAudio ?? true}
                onChange={(e) => setDraft({ ...draft, enableAmbientAudio: e.target.checked })}
                className="rounded border-white/20 bg-zinc-900 accent-emerald-500"
              />
              Mix mood-matched ambient SFX bed under clips
            </label>
          </div>

          <div className="rounded-xl border border-indigo-200/10 bg-[#0b091a] p-3.5 text-xs text-indigo-200/65">
            <div className="flex items-center gap-2 font-semibold text-white">
              <HardDrive className="h-3.5 w-3.5 text-[#fcac20]" />
              Workspace Storage ({{ disk: "Disk Folder", cloud: "Online", browser: "This Browser" }[storageMode.mode]})
            </div>
            <p className="mt-1 break-all font-mono text-[10px] text-emerald-300">
              {storageMode.location}
            </p>
            <p className="mt-1 text-[11px] text-indigo-200/50">
              Projects, Character Vault, World Bible (Locations/Props), media clips, and audio save locally.
              {storageInfo ? ` Browser cache: ${storageInfo.usedMb} MB.` : ""}
            </p>
          </div>
        </section>
      </div>

      {/* Save Bar */}
      <div className="flex items-center justify-end gap-2.5 rounded-2xl border border-indigo-200/10 bg-[#100e24] px-5 py-3.5">
        <button
          type="button"
          onClick={() => setDraft(prefs)}
          className="rounded-xl px-4 py-2 text-xs font-medium text-indigo-200/70 transition hover:bg-white/5 hover:text-white"
        >
          Revert Changes
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#fcac20] px-5 py-2 text-xs font-bold text-[#141130] shadow shadow-[#fcac20]/20 transition hover:brightness-105"
        >
          <Save className="h-3.5 w-3.5" />
          Save Settings
        </button>
      </div>
    </div>
  );
}
