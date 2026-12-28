"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clapperboard,
  Copy,
  Info,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { prepareCastArt } from "@/lib/cast";
import { buildNewCastAssets, findCharacter, findMentionedAssets, voiceForScene } from "@/lib/consistency";
import {
  buildStyleSummary,
  resolveSpeakerVoice,
  SITCOM_SPEAKER_VOICES,
  TONE_PRESETS,
  TTS_VOICE_OPTIONS,
} from "@/lib/constants";
import { uid } from "@/lib/media";
import type {
  ActionBeat,
  DirectorCritique,
  Project,
  SceneItem,
  StudioPreferences,
} from "@/lib/schemas";
import { useToast } from "./ToastProvider";

interface Stage1ScriptProps {
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onNextStage: () => void;
}

function ActionBeatsEditor({
  beats,
  durationSec,
  onChange,
}: {
  beats: ActionBeat[];
  durationSec: number;
  onChange: (next: ActionBeat[]) => void;
}) {
  const update = (index: number, patch: Partial<ActionBeat>) =>
    onChange(beats.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  const clamp = (value: string) => Math.min(durationSec, Math.max(0, Number(value) || 0));
  const field =
    "rounded-lg border border-white/10 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-zinc-400">Timed Actions (who does what, and when)</span>
        <button
          type="button"
          disabled={beats.length >= 8}
          onClick={() => {
            const startSec = Math.min(durationSec, beats[beats.length - 1]?.endSec ?? 0);
            onChange([...beats, { startSec, endSec: Math.min(durationSec, startSec + 2), action: "" }]);
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
        >
          <Plus className="h-3 w-3" />
          Add action
        </button>
      </div>
      {beats.map((beat, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input
            type="number"
            aria-label="Starts at second"
            min={0}
            max={durationSec}
            step={0.5}
            value={beat.startSec}
            onChange={(e) => update(i, { startSec: clamp(e.target.value) })}
            className={`w-14 font-mono ${field}`}
          />
          <span className="text-[11px] text-zinc-500">to</span>
          <input
            type="number"
            aria-label="Ends at second"
            min={0}
            max={durationSec}
            step={0.5}
            value={beat.endSec}
            onChange={(e) => update(i, { endSec: clamp(e.target.value) })}
            className={`w-14 font-mono ${field}`}
          />
          <input
            type="text"
            aria-label="Action"
            value={beat.action}
            onChange={(e) => update(i, { action: e.target.value })}
            placeholder="Meera gasps and steps back, eyes wide"
            className={`min-w-0 flex-1 ${field}`}
          />
          <button
            type="button"
            aria-label="Remove action"
            onClick={() => onChange(beats.filter((_, n) => n !== i))}
            className="rounded p-1.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Stage1Script({
  project,
  prefs,
  onUpdateProject,
  onNextStage,
}: Stage1ScriptProps) {
  const { pushToast } = useToast();
  const [idea, setIdea] = useState(project.idea || "");
  const [targetDuration, setTargetDuration] = useState(project.targetDurationSec || 35);
  const [tone, setTone] = useState(project.styleBible.tone || TONE_PRESETS[0]);
  const [sitcomMode, setSitcomMode] = useState(project.styleBible.preset === "office-sitcom");
  const [generating, setGenerating] = useState(false);
  const [critiquing, setCritiquing] = useState(false);
  const [expandedSceneId, setExpandedSceneId] = useState<string | null>(
    project.scenes[0]?.id ?? null
  );

  const orderedScenes = [...project.scenes].sort((a, b) => a.order - b.order);
  const totalSec = orderedScenes.reduce((sum, s) => sum + s.durationSec, 0);

  const handleGenerateScript = async () => {
    if (idea.trim().length < 5) {
      pushToast({
        kind: "error",
        title: "Add a short story idea",
        message: "Write 1–2 sentences describing what happens in your animated short.",
      });
      return;
    }

    setGenerating(true);
    try {
      const res = await apiFetch<{
        title: string;
        logline: string;
        cast: Array<{ name: string; description: string }>;
        scenes: Array<{
          title: string;
          durationSec: number;
          visualDescription: string;
          cameraPrompt: string;
          audioPrompt: string;
          voiceover: string;
          speaker?: string;
          actionBeats?: ActionBeat[];
          topBanner?: string;
          hudCard?: { title: string; metric: string; badge?: string };
          suggestedCharacters: string[];
        }>;
      }>("/api/script", {
        apiKey: prefs.apiKey,
        body: {
          idea: idea.trim(),
          targetDurationSec: targetDuration,
          tone: tone.trim(),
          platform: project.platform,
          aspectRatio: project.aspectRatio,
          styleSummary: buildStyleSummary(project),
          sitcomMode,
          characters: project.assets
            .filter((a) => a.category !== "frame" && a.category !== "style")
            .map((a) => ({ name: a.name, description: a.description })),
          textModel: prefs.textModel,
        },
      });

      if (!res.ok || !res.data) {
        pushToast({
          kind: "error",
          title: res.error?.title || "Script generation failed",
          message: res.error?.message,
        });
        return;
      }

      // Characters the script introduced join the library first, so every scene shares one definition
      const newCast = buildNewCastAssets(res.data.cast ?? [], project.assets);
      const library = [...newCast, ...project.assets];

      const newScenes: SceneItem[] = res.data.scenes.map((s, idx) => {
        const beats = (s.actionBeats ?? []).filter((b) => b.action.trim());
        const matchedIds = findMentionedAssets(
          library,
          [s.visualDescription, s.speaker ?? "", ...(s.suggestedCharacters ?? []), ...beats.map((b) => b.action)].join(" . ")
        )
          .slice(0, 6)
          .map((a) => a.id);
        const speaker = findCharacter(library, s.speaker);

        return {
          id: uid("scene"),
          order: idx,
          title: s.title,
          durationSec: Math.min(15, Math.max(3, s.durationSec)),
          visualDescription: s.visualDescription,
          cameraPrompt: s.cameraPrompt,
          audioPrompt: s.audioPrompt,
          voiceover: s.voiceover || "",
          actionBeats: beats,
          speaker: speaker?.name ?? s.speaker,
          voiceName:
            speaker?.defaultVoice ?? (s.speaker ? resolveSpeakerVoice(s.speaker, prefs.ttsVoice) : undefined),
          topBanner: s.topBanner,
          hudCard: s.hudCard,
          referenceAssetIds: matchedIds,
          trimStartSec: 0,
          nativeAudioMuted: false,
          nativeAudioVolume: 1,
          takes: [],
        };
      });

      onUpdateProject((prev) => ({
        ...prev,
        idea: idea.trim(),
        targetDurationSec: targetDuration,
        description: prev.description || res.data!.logline,
        styleBible: { ...prev.styleBible, tone: tone.trim() },
        assets: [...newCast, ...prev.assets],
        scenes: newScenes,
        critique: undefined,
        isDemo: false,
      }));

      setExpandedSceneId(newScenes[0]?.id ?? null);
      pushToast({
        kind: "success",
        title: `Generated ${newScenes.length} scenes`,
        message: newCast.length
          ? `New characters added to your library: ${newCast.map((c) => c.name).join(", ")}.`
          : "Uses the characters already in your library.",
      });

      const patches = await prepareCastArt({ ...project, assets: library }, prefs);
      if (Object.keys(patches).length) {
        onUpdateProject((prev) => ({
          ...prev,
          assets: prev.assets.map((a) => ({ ...a, ...patches[a.id] })),
        }));
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleCritique = async () => {
    if (orderedScenes.length === 0) return;
    setCritiquing(true);
    try {
      const res = await apiFetch<DirectorCritique>("/api/critique", {
        apiKey: prefs.apiKey,
        body: {
          projectTitle: project.title,
          platform: project.platform,
          targetDurationSec: targetDuration,
          styleSummary: buildStyleSummary(project),
          scenes: orderedScenes.map((s) => ({
            order: s.order,
            title: s.title,
            durationSec: s.durationSec,
            visualDescription: s.visualDescription,
            cameraPrompt: s.cameraPrompt,
            audioPrompt: s.audioPrompt,
            voiceover: s.voiceover,
          })),
          textModel: prefs.textModel,
        },
      });

      if (!res.ok || !res.data) {
        pushToast({
          kind: "error",
          title: res.error?.title || "Critique failed",
          message: res.error?.message,
        });
        return;
      }

      onUpdateProject((prev) => ({ ...prev, critique: res.data }));
      pushToast({
        kind: "success",
        title: `Director Score: ${res.data.overallScore}/100`,
        message: "Review hook, pacing, and continuity notes below.",
      });
    } finally {
      setCritiquing(false);
    }
  };

  const updateScene = (sceneId: string, patch: Partial<SceneItem>) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
    }));
  };

  /** A character keeps one voice everywhere, so changing it here changes it for every scene. */
  const setVoice = (scene: SceneItem, voiceName: string) => {
    const speaker = findCharacter(project.assets, scene.speaker);
    onUpdateProject((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === speaker?.id ? { ...a, defaultVoice: voiceName } : a)),
      scenes: prev.scenes.map((s) => (s.id === scene.id ? { ...s, voiceName } : s)),
    }));
  };

  const castNames = project.assets.filter((a) => a.category === "character").map((a) => a.name);
  const speakerOptions = castNames.length
    ? [...castNames, "Narrator"]
    : project.styleBible.preset === "office-sitcom"
      ? Object.keys(SITCOM_SPEAKER_VOICES)
      : ["Narrator"];

  const moveScene = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= orderedScenes.length) return;
    const copy = [...orderedScenes];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onUpdateProject((prev) => ({
      ...prev,
      scenes: copy.map((s, idx) => ({ ...s, order: idx })),
    }));
  };

  const duplicateScene = (scene: SceneItem) => {
    const copy: SceneItem = {
      ...scene,
      id: uid("scene"),
      title: `${scene.title} (Copy)`,
      order: scene.order + 1,
      takes: [],
      starredTakeId: undefined,
    };
    const next = [...orderedScenes];
    next.splice(scene.order + 1, 0, copy);
    onUpdateProject((prev) => ({
      ...prev,
      scenes: next.map((s, idx) => ({ ...s, order: idx })),
    }));
    setExpandedSceneId(copy.id);
  };

  const deleteScene = (sceneId: string) => {
    const remaining = orderedScenes.filter((s) => s.id !== sceneId);
    onUpdateProject((prev) => ({
      ...prev,
      scenes: remaining.map((s, idx) => ({ ...s, order: idx })),
    }));
  };

  const addManualScene = () => {
    const newScene: SceneItem = {
      id: uid("scene"),
      order: orderedScenes.length,
      title: `Scene ${orderedScenes.length + 1}`,
      durationSec: 6,
      visualDescription: "Describe what happens visually in this shot...",
      cameraPrompt: "Medium tracking shot, gentle depth of field, warm key light.",
      audioPrompt: "Soft ambient atmosphere and subtle foley cue.",
      voiceover: "",
      referenceAssetIds: [],
      trimStartSec: 0,
      nativeAudioMuted: false,
      nativeAudioVolume: 1,
      takes: [],
    };
    onUpdateProject((prev) => ({
      ...prev,
      scenes: [...prev.scenes, newScene],
    }));
    setExpandedSceneId(newScene.id);
  };

  return (
    <div className="space-y-6">
      {/* AI Director Composer */}
      <section className="rounded-2xl border border-white/10 bg-[#101014] p-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Clapperboard className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">AI Director — Script & Shot List</h2>
              <p className="text-xs text-zinc-400">
                Structured JSON breakdown via <code className="text-amber-300">{prefs.textModel}</code>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {orderedScenes.length > 0 && (
              <button
                type="button"
                onClick={handleCritique}
                disabled={critiquing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-50"
              >
                {critiquing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 text-amber-400" />
                )}
                Director Critique
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <textarea
            rows={2}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="Pitch your 1–2 sentence animated short idea (e.g., A lonely paper boat travels through monsoon gutters in Mumbai to deliver a grandmother's handwritten postcard)..."
            className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSitcomMode((m) => !m)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                sitcomMode
                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                  : "border-white/10 bg-zinc-950 text-zinc-400 hover:border-white/25 hover:text-zinc-200"
              }`}
              title="Generate Hinglish multi-speaker Indian office comedy Shorts with top pill banners & HUD gag cards"
            >
              <span>{sitcomMode ? "✓" : "+"}</span>
              Office Sitcom Mode (Hinglish)
            </button>

            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
              <span className="text-zinc-500">Duration</span>
              <select
                value={targetDuration}
                onChange={(e) => setTargetDuration(Number(e.target.value))}
                className="bg-transparent font-medium text-zinc-100 focus:outline-none"
              >
                {[18, 24, 30, 35, 45, 60, 90].map((d) => (
                  <option key={d} value={d} className="bg-zinc-950">
                    ~{d}s
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-w-[210px] flex-1 items-center gap-2 rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
              <span className="text-zinc-500">Tone</span>
              <input
                type="text"
                list="kissa-tone-presets"
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="w-full bg-transparent text-zinc-100 focus:outline-none"
              />
              <datalist id="kissa-tone-presets">
                {TONE_PRESETS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>

            <button
              type="button"
              onClick={handleGenerateScript}
              disabled={generating}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {orderedScenes.length > 0 ? "Regenerate Shot List" : "Generate Shot List"}
            </button>
          </div>
        </div>
      </section>

      {/* Director Critique Banner */}
      {project.critique && (
        <section className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.04] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Director Critique
              </p>
              <p className="mt-1 text-sm text-zinc-200">{project.critique.summary}</p>
            </div>
            <div className="flex h-12 w-12 flex-col items-center justify-center rounded-xl border border-amber-500/40 bg-zinc-950">
              <span className="text-lg font-bold text-amber-400 leading-none">
                {project.critique.overallScore}
              </span>
              <span className="text-[9px] uppercase text-zinc-500">score</span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {project.critique.items.map((item, idx) => {
              const Icon =
                item.severity === "strong"
                  ? CheckCircle2
                  : item.severity === "warn"
                    ? AlertTriangle
                    : Info;
              const toneCls =
                item.severity === "strong"
                  ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-300"
                  : item.severity === "warn"
                    ? "border-amber-500/30 bg-amber-500/5 text-amber-300"
                    : "border-sky-500/25 bg-sky-500/5 text-sky-300";

              return (
                <div key={idx} className={`rounded-xl border p-3 ${toneCls}`}>
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide">
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{item.category}</span>
                    {item.sceneNumber && (
                      <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px]">
                        Scene {item.sceneNumber}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-200">{item.note}</p>
                  <p className="mt-1 text-[11px] text-zinc-400">Tip: {item.suggestion}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Shot List Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-semibold text-zinc-100">
            Storyboard Scenes ({orderedScenes.length})
          </h3>
          <span className="rounded-full border border-white/10 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-400">
            Total: <strong className="text-zinc-200">{totalSec}s</strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addManualScene}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Scene
          </button>
          {orderedScenes.length > 0 && (
            <button
              type="button"
              onClick={onNextStage}
              className="rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white"
            >
              Next: Assets & Refs →
            </button>
          )}
        </div>
      </div>

      {/* Scene Cards */}
      {orderedScenes.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-zinc-950/40 py-16 text-center">
          <Clapperboard className="h-9 w-9 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-300">Your storyboard is empty</p>
          <p className="mt-1 max-w-sm text-xs text-zinc-500">
            Pitch a story idea above to let Gemini architect 4–10 scenes, or add your first scene manually.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orderedScenes.map((scene, idx) => {
            const expanded = expandedSceneId === scene.id;
            return (
              <article
                key={scene.id}
                className="overflow-hidden rounded-xl border border-white/10 bg-[#101014] transition hover:border-white/20"
              >
                <div
                  className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3"
                  onClick={() => setExpandedSceneId(expanded ? null : scene.id)}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 font-mono text-xs font-bold text-amber-400">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-zinc-100">{scene.title}</p>
                        {scene.speaker && (
                          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            {scene.speaker}
                          </span>
                        )}
                        <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {scene.durationSec}s
                        </span>
                      </div>
                      <p className="truncate text-xs text-zinc-500">{scene.visualDescription}</p>
                    </div>
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => moveScene(idx, -1)}
                      disabled={idx === 0}
                      className="rounded p-1.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200 disabled:opacity-30"
                      title="Move up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => moveScene(idx, 1)}
                      disabled={idx === orderedScenes.length - 1}
                      className="rounded p-1.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200 disabled:opacity-30"
                      title="Move down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => duplicateScene(scene)}
                      className="rounded p-1.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                      title="Duplicate scene"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deleteScene(scene.id)}
                      className="rounded p-1.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
                      title="Delete scene"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="space-y-3 border-t border-white/10 bg-zinc-950/50 p-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <label className="sm:col-span-3 space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">Scene Title</span>
                        <input
                          type="text"
                          value={scene.title}
                          onChange={(e) => updateScene(scene.id, { title: e.target.value })}
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">Duration (1.5–15s)</span>
                        <input
                          type="number"
                          min={1.5}
                          max={15}
                          step={0.5}
                          title="Paid Omni clips are at least 3 seconds"
                          value={scene.durationSec}
                          onChange={(e) =>
                            updateScene(scene.id, {
                              durationSec: Math.min(15, Math.max(1.5, Number(e.target.value) || 3)),
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-zinc-400">Visual Description</span>
                      <textarea
                        rows={2}
                        value={scene.visualDescription}
                        onChange={(e) =>
                          updateScene(scene.id, { visualDescription: e.target.value })
                        }
                        className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">
                          Motion & Camera Prompt
                        </span>
                        <textarea
                          rows={2}
                          value={scene.cameraPrompt}
                          onChange={(e) => updateScene(scene.id, { cameraPrompt: e.target.value })}
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">
                          Native Audio / SFX Prompt
                        </span>
                        <textarea
                          rows={2}
                          value={scene.audioPrompt}
                          onChange={(e) => updateScene(scene.id, { audioPrompt: e.target.value })}
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                        />
                      </label>
                    </div>

                    <ActionBeatsEditor
                      beats={scene.actionBeats ?? []}
                      durationSec={scene.durationSec}
                      onChange={(actionBeats) => updateScene(scene.id, { actionBeats })}
                    />

                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-zinc-400">
                        Voiceover / Caption Line
                      </span>
                      <input
                        type="text"
                        value={scene.voiceover}
                        onChange={(e) => updateScene(scene.id, { voiceover: e.target.value })}
                        placeholder="Optional narration or Hinglish dialogue line..."
                        className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-3 sm:grid-cols-3">
                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">Speaker (Optional)</span>
                        <input
                          type="text"
                          list="kissa-speakers"
                          value={scene.speaker || ""}
                          onChange={(e) =>
                            updateScene(scene.id, {
                              speaker: e.target.value || undefined,
                              voiceName: e.target.value
                                ? findCharacter(project.assets, e.target.value)?.defaultVoice ??
                                  resolveSpeakerVoice(e.target.value, prefs.ttsVoice)
                                : undefined,
                            })
                          }
                          placeholder="Choose a character or Narrator"
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                        />
                        <datalist id="kissa-speakers">
                          {speakerOptions.map((sp) => (
                            <option key={sp} value={sp} />
                          ))}
                        </datalist>
                      </label>

                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">
                          {findCharacter(project.assets, scene.speaker)
                            ? `Voice of ${findCharacter(project.assets, scene.speaker)!.name} (all scenes)`
                            : "TTS Voice"}
                        </span>
                        <select
                          value={voiceForScene(project, scene, prefs.ttsVoice)}
                          onChange={(e) => setVoice(scene, e.target.value)}
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                        >
                          {TTS_VOICE_OPTIONS.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-zinc-400">Top Pill Banner</span>
                        <input
                          type="text"
                          value={scene.topBanner || ""}
                          onChange={(e) =>
                            updateScene(scene.id, { topBanner: e.target.value || undefined })
                          }
                          placeholder="e.g., BIG EXCEL + SERIOUS FACE"
                          className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
