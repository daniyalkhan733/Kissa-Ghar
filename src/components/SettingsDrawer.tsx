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
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  IMAGE_MODEL_OPTIONS,
  RESOLUTION_META,
  TEXT_MODEL_OPTIONS,
  TTS_VOICE_OPTIONS,
} from "@/lib/constants";
import type { StudioPreferences, VideoResolution } from "@/lib/schemas";
import { getStorageEstimate, getStorageModeInfo } from "@/lib/storage";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  prefs: StudioPreferences;
  onChangePrefs: (next: StudioPreferences) => void;
  hasEnvKey: boolean;
}

export function SettingsDrawer({
  open,
  onClose,
  prefs,
  onChangePrefs,
  hasEnvKey,
}: SettingsDrawerProps) {
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{ usedMb: number; quotaMb: number } | null>(null);
  const [draft, setDraft] = useState<StudioPreferences>(prefs);

  useEffect(() => {
    if (open) {
      getStorageEstimate().then(setStorageInfo);
    }
  }, [open]);

  if (!open) return null;

  const handleSave = () => {
    onChangePrefs(draft);
    onClose();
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

      if (res.ok) {
        const next: StudioPreferences = {
          ...draft,
          validationStatus: res.source === "env" ? "env" : "valid",
          validationMessage:
            res.message ||
            (res.source === "env"
              ? `Connected via .env.local (${draft.textModel})`
              : "Gemini API key validated"),
          lastValidatedAt: Date.now(),
        };
        setDraft(next);
        onChangePrefs(next);
      } else {
        const next: StudioPreferences = {
          ...draft,
          validationStatus: "invalid",
          validationMessage: res.error?.message || "Could not validate API key.",
          lastValidatedAt: Date.now(),
        };
        setDraft(next);
        onChangePrefs(next);
      }
    } finally {
      setValidating(false);
    }
  };

  const statusBadge = () => {
    if (draft.validationStatus === "valid" || draft.validationStatus === "env") {
      return (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>{draft.validationMessage || "API key verified and ready."}</span>
        </div>
      );
    }
    if (draft.validationStatus === "invalid") {
      return (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{draft.validationMessage || "Invalid API key."}</span>
        </div>
      );
    }
    if (hasEnvKey && !draft.apiKey) {
      return (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>Server fallback detected (`GEMINI_API_KEY` in `.env.local`).</span>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-indigo-200/10 bg-[#0e0c21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-indigo-200/10 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Studio Settings</h2>
            <p className="text-xs text-zinc-400">API key, models & generation defaults</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Studio Mode: Free Tier ($0) vs Paid Omni */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Studio Mode
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDraft({ ...draft, generationMode: "free" })}
                className={`rounded-xl border p-3 text-left transition ${
                  draft.generationMode === "free"
                    ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-100"
                    : "border-white/10 bg-zinc-950 text-zinc-400 hover:border-white/20"
                }`}
              >
                <p className="text-xs font-semibold">Free Tier ($0)</p>
                <p className="mt-1 text-[10px] leading-snug text-zinc-400">
                  Gemini Flash writes and directs, and your computer draws the clips. No billing required.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setDraft({ ...draft, generationMode: "omni" })}
                className={`rounded-xl border p-3 text-left transition ${
                  draft.generationMode === "omni"
                    ? "border-amber-500/60 bg-amber-500/10 text-amber-100"
                    : "border-white/10 bg-zinc-950 text-zinc-400 hover:border-white/20"
                }`}
              >
                <p className="text-xs font-semibold">Paid Omni ($)</p>
                <p className="mt-1 text-[10px] leading-snug text-zinc-400">
                  Direct <code className="text-zinc-300">gemini-omni-1.2-flash</code> + Nano Banana 3 (requires billing).
                </p>
              </button>
            </div>
          </section>

          {/* API Key */}
          <section className="space-y-3 border-t border-white/10 pt-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              Gemini API Key
            </div>
            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                value={draft.apiKey}
                onChange={(e) =>
                  setDraft({ ...draft, apiKey: e.target.value, validationStatus: "idle" })
                }
                placeholder={
                  hasEnvKey ? "Using server .env.local key (optional override)" : "AIza..."
                }
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2.5 pr-10 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2.5 top-2.5 text-zinc-500 hover:text-zinc-200"
                aria-label="Toggle API key visibility"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleValidate}
                disabled={validating || (!draft.apiKey.trim() && !hasEnvKey)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {validating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Validate Key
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
                  className="text-xs text-zinc-500 hover:text-zinc-300"
                >
                  Clear key
                </button>
              )}
            </div>

            {statusBadge()}

            <p className="text-[11px] leading-relaxed text-zinc-500">
              Your key stays strictly in your browser&apos;s local preferences and is sent per request
              via <code className="text-zinc-300">x-gemini-api-key</code> to server-side Next.js API
              routes. It is never included in project JSON/ZIP exports.
            </p>
          </section>

          {/* Active Models */}
          <section className="space-y-3 border-t border-white/10 pt-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Cpu className="h-3.5 w-3.5 text-amber-400" />
              Model Pipeline
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">
                Script, Critique & Prompt Architect
              </span>
              <select
                value={draft.textModel}
                onChange={(e) => setDraft({ ...draft, textModel: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {TEXT_MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} — {m.id}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">
                Video Generation, Editing & Upscaling
              </span>
              <input
                type="text"
                value={draft.videoModel}
                onChange={(e) => setDraft({ ...draft, videoModel: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs text-amber-300 focus:border-amber-500/60 focus:outline-none"
              />
              <span className="block text-[11px] text-zinc-500">
                Default: <code className="text-zinc-300">gemini-omni-1.2-flash</code> (3–15s clips,
                24 FPS, native audio, multi-turn Interactions API).
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">
                Character Sheet & Asset Generator
              </span>
              <select
                value={draft.imageModel}
                onChange={(e) => setDraft({ ...draft, imageModel: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {IMAGE_MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} — {m.id}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {/* Queue & Resolution Defaults */}
          <section className="space-y-3 border-t border-white/10 pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Generation Defaults
            </h3>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">Default Video Resolution</span>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(RESOLUTION_META) as VideoResolution[]).map((res) => {
                  const active = draft.defaultResolution === res;
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setDraft({ ...draft, defaultResolution: res })}
                      className={`rounded-lg border px-3 py-2 text-left transition ${
                        active
                          ? "border-amber-500/60 bg-amber-500/10 text-amber-100"
                          : "border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/20"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">{RESOLUTION_META[res].label}</span>
                        <span className="text-[10px] uppercase text-zinc-400">
                          {RESOLUTION_META[res].tag}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-zinc-500">
                        {RESOLUTION_META[res].desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">Queue Concurrency</span>
              <div className="flex gap-2">
                {[1, 2].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDraft({ ...draft, concurrency: c as 1 | 2 })}
                    className={`flex-1 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                      draft.concurrency === c
                        ? "border-amber-500/60 bg-amber-500/10 text-amber-200"
                        : "border-white/10 bg-zinc-950 text-zinc-400 hover:border-white/20"
                    }`}
                  >
                    {c === 1 ? "1 job (Safest vs 429)" : "2 parallel jobs"}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Audio (Voiceover & Ambient SFX) */}
          <section className="space-y-3 border-t border-white/10 pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Free-Tier Audio & Voiceover
            </h3>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">
                Narrator Voice (Gemini TTS)
              </span>
              <select
                value={draft.ttsVoice || "Kore"}
                onChange={(e) => setDraft({ ...draft, ttsVoice: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {TTS_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={draft.enableFreeVoiceover ?? true}
                onChange={(e) => setDraft({ ...draft, enableFreeVoiceover: e.target.checked })}
                className="rounded border-white/20 bg-zinc-900 accent-emerald-500"
              />
              Auto-generate AI voiceover from each scene&apos;s caption line
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={draft.enableAmbientAudio ?? true}
                onChange={(e) => setDraft({ ...draft, enableAmbientAudio: e.target.checked })}
                className="rounded border-white/20 bg-zinc-900 accent-emerald-500"
              />
              Mix mood-matched ambient SFX (rain / pad / firefly chimes)
            </label>
          </section>

          {/* Local Storage Info */}
          <section className="rounded-lg border border-white/10 bg-zinc-950/70 p-3 text-xs text-zinc-400">
            <div className="flex items-center gap-2 font-medium text-zinc-300">
              <HardDrive className="h-3.5 w-3.5 text-amber-400" />
              Project & Media Storage ({{ disk: "Local Folder", cloud: "Online", browser: "This Browser" }[getStorageModeInfo().mode]})
            </div>
            <p className="mt-1 break-all font-mono text-[10px] text-emerald-300">
              {getStorageModeInfo().location}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {
                {
                  disk: "All projects, Character Vault portraits, assets, clips and audio tracks are saved directly to your project folder (studio-data/, gitignored).",
                  cloud: "All projects, Character Vault portraits, assets, clips and audio tracks are saved to your private online storage.",
                  browser: "All projects, portraits, assets, clips and audio tracks are saved in this browser only.",
                }[getStorageModeInfo().mode]
              }
              {storageInfo ? ` Browser cache: ${storageInfo.usedMb} MB.` : ""}
            </p>
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-3.5">
          <button
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-xs font-medium text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            Save Settings
          </button>
        </div>
      </aside>
    </div>
  );
}
