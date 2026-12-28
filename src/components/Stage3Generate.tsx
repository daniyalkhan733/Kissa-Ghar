"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Columns2,
  GitBranch,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  Star,
  Wand2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { toInlineImage, type InlineImage } from "@/lib/cast";
import { auditConsistency, composeVideoPrompt, getReferenceAssets, getSceneCast } from "@/lib/consistency";
import { getStyle, RESOLUTION_META } from "@/lib/constants";
import { estimateBatchCost, estimateVideoCost, formatUsd } from "@/lib/cost";
import { makeFreeScene } from "@/lib/freeScene";
import { base64ToBlob, nowMs, uid } from "@/lib/media";
import type {
  GenerationMode,
  Project,
  SceneItem,
  StudioPreferences,
  VideoResolution,
  VideoTake,
} from "@/lib/schemas";
import { getBlob, saveBlob, takeBlobKey } from "@/lib/storage";
import { ABCompareModal } from "./ABCompareModal";
import { useToast } from "./ToastProvider";

interface Stage3GenerateProps {
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onNextStage: () => void;
  /** Start making every missing $0 clip as soon as the page opens */
  autoStart?: boolean;
  onAutoStarted?: () => void;
  onAutoFinished?: () => void;
}

export function TakePreviewMedia({ take }: { take: VideoTake }) {
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | undefined>(undefined);

  useEffect(() => {
    if (!take.hasVideoBlob) return;
    let active = true;
    let objUrl: string | undefined;

    getBlob(takeBlobKey(take.id)).then((blob) => {
      if (!active || !blob) return;
      objUrl = URL.createObjectURL(blob);
      setBlobEntry({ id: take.id, url: objUrl });
    });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [take.id, take.hasVideoBlob]);

  const url = take.hasVideoBlob
    ? blobEntry?.id === take.id
      ? blobEntry.url
      : undefined
    : take.demoFrameUrl;

  if (take.status === "queued" || take.status === "generating") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-zinc-950 text-xs text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
        <span className="capitalize">{take.status}...</span>
      </div>
    );
  }
  if (take.status === "failed") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-rose-950/20 p-3 text-center text-[11px] text-rose-300">
        <AlertCircle className="h-4 w-4" />
        <span className="line-clamp-3">{take.error || "Failed"}</span>
      </div>
    );
  }
  if (take.hasVideoBlob && url) {
    return (
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="h-full w-full bg-black object-cover"
      />
    );
  }
  if (url) {
    return <img src={url} alt={`Take v${take.version}`} className="h-full w-full object-cover" />;
  }
  return <div className="h-full w-full bg-zinc-950" />;
}

export function Stage3Generate({
  project,
  prefs,
  onUpdateProject,
  onNextStage,
  autoStart = false,
  onAutoStarted,
  onAutoFinished,
}: Stage3GenerateProps) {
  const { pushToast } = useToast();
  const prefMode: GenerationMode = prefs.generationMode || "free";
  const [modeOverride, setModeOverride] = useState<{
    prefMode: GenerationMode;
    value: GenerationMode;
  } | null>(null);
  const mode: GenerationMode =
    modeOverride?.prefMode === prefMode ? modeOverride.value : prefMode;
  // Sharpness is free when clips are drawn here, so only paid clips start at the saved draft size
  const startResolution = (m: GenerationMode): VideoResolution =>
    m === "free" && prefs.defaultResolution !== "4k" ? "1080p" : prefs.defaultResolution;
  const [resolution, setResolution] = useState<VideoResolution>(startResolution(mode));
  const setMode = (next: GenerationMode) => {
    setModeOverride({ prefMode, value: next });
    setResolution(startResolution(next));
  };
  const [renderProgress, setRenderProgress] = useState<Record<string, number>>({});
  const [queueRunning, setQueueRunning] = useState(false);
  const [queuePaused, setQueuePaused] = useState(false);
  const pausedRef = useRef(false);
  const [editInputs, setEditInputs] = useState<Record<string, string>>({});
  const [extendSeconds, setExtendSeconds] = useState<Record<string, number>>({});
  const [compareState, setCompareState] = useState<{
    sceneTitle: string;
    takeA: VideoTake;
    takeB: VideoTake;
    starredTakeId?: string;
    sceneId: string;
  } | null>(null);

  const orderedScenes = [...project.scenes].sort((a, b) => a.order - b.order);
  const missingScenes = orderedScenes.filter(
    (s) => !s.takes.some((t) => t.status === "completed")
  );
  // Finished $0 clips whose line has not been spoken yet, for example because they were made before a key was added
  const silentScenes =
    mode === "free" && (prefs.enableFreeVoiceover ?? true) && !project.voiceoverTrack?.hasBlob
      ? orderedScenes.filter((s) => {
          const take = s.takes.find((t) => t.id === s.starredTakeId) ?? s.takes.findLast((t) => t.status === "completed");
          return Boolean(s.voiceover.trim() && take?.hasVideoBlob && take.scenePlan && !take.voiceName);
        })
      : [];
  const fixes = auditConsistency(project, mode).filter((i) => i.level === "fix");
  const missingEstimate = estimateBatchCost(
    missingScenes.map((s) => s.durationSec),
    resolution
  );

  const pollInteraction = async (
    sceneId: string,
    takeId: string,
    interactionId: string,
    initialBase64?: string,
    mimeType = "video/mp4"
  ) => {
    const saveCompleted = async (base64?: string, type = mimeType) => {
      let hasVideoBlob = false;
      if (base64) {
        const blob = base64ToBlob(base64, type);
        await saveBlob(takeBlobKey(takeId), blob, type);
        hasVideoBlob = true;
      }
      onUpdateProject((prev) => ({
        ...prev,
        isDemo: false,
        scenes: prev.scenes.map((s) => {
          if (s.id !== sceneId) return s;
          return {
            ...s,
            starredTakeId: s.takes.some((t) => t.id === s.starredTakeId && t.hasVideoBlob)
              ? s.starredTakeId
              : takeId,
            takes: s.takes.map((t) =>
              t.id === takeId
                ? {
                    ...t,
                    status: "completed",
                    interactionId,
                    hasVideoBlob,
                    videoMimeType: type,
                    hasAudio: true,
                    completedAt: Date.now(),
                  }
                : t
            ),
          };
        }),
      }));
    };

    if (initialBase64) {
      await saveCompleted(initialBase64, mimeType);
      return true;
    }

    // Non-blocking polling loop (max ~6 mins at 4s intervals)
    for (let attempt = 0; attempt < 90; attempt++) {
      await new Promise((r) => setTimeout(r, attempt < 5 ? 3500 : 5000));
      const res = await apiFetch<{
        interactionId: string;
        status: string;
        videoBase64?: string;
        mimeType?: string;
      }>("/api/video/status", {
        apiKey: prefs.apiKey,
        body: { interactionId, includeVideo: true },
      });

      if (!res.ok) {
        if (res.error?.retryable && attempt < 85) {
          await new Promise((r) => setTimeout(r, 3000 * Math.min(4, attempt + 1)));
          continue;
        }
        throw new Error(res.error?.message || "Failed while polling video job.");
      }

      const st = res.data?.status;
      if (st === "completed") {
        await saveCompleted(res.data?.videoBase64, res.data?.mimeType || "video/mp4");
        return true;
      }
      if (st === "failed" || st === "cancelled" || st === "budget_exceeded") {
        throw new Error(`Video generation ended with status: ${st}`);
      }
    }
    throw new Error("Polling timed out after 6 minutes. The job may still finish on Gemini.");
  };

  const failTake = (sceneId: string, takeId: string, message: string) =>
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === sceneId
          ? { ...s, takes: s.takes.map((t) => (t.id === takeId ? { ...t, status: "failed" as const, error: message } : t)) }
          : s
      ),
    }));

  const runFreeSceneGeneration = async (
    scene: SceneItem,
    opts: {
      kind?: "generate" | "edit" | "extend";
      parentTake?: VideoTake;
      instruction?: string;
      editLabel?: string;
      durationOverride?: number;
      /** Makes the new clip the chosen one if it has a voice */
      chooseIfVoiced?: boolean;
    } = {}
  ): Promise<{ usedLiveVoice: boolean; voiced?: boolean }> => {
    const kind = opts.kind ?? "generate";
    const durationSec = opts.durationOverride ?? scene.durationSec;
    const takeId = uid("take");
    const version = scene.takes.length + 1;

    const pendingTake: VideoTake = {
      id: takeId,
      sceneId: scene.id,
      version,
      status: "generating",
      parentTakeId: opts.parentTake?.id,
      kind,
      editInstruction: opts.editLabel,
      promptUsed: opts.parentTake
        ? `${opts.parentTake.promptUsed}\n→ [${kind.toUpperCase()}] ${opts.editLabel ?? ""}`
        : composeVideoPrompt(project, scene),
      durationSec,
      resolution,
      aspectRatio: project.aspectRatio,
      model: getStyle(project.styleBible.preset).label,
      estimatedCostUsd: 0,
      hasVideoBlob: false,
      createdAt: nowMs(),
    };

    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, takes: [...s.takes, pendingTake] } : s
      ),
    }));

    try {
      const result = await makeFreeScene({
        project,
        scene,
        prefs,
        durationSec,
        resolution,
        kind,
        parentTake: opts.parentTake,
        instruction: opts.instruction,
        onProgress: (pct) => setRenderProgress((p) => ({ ...p, [takeId]: pct })),
        onWait: (message) =>
          pushToast({ kind: "info", title: `Scene ${scene.order + 1}: waiting for the voice`, message }),
      });
      const { clip, plan } = result;
      await saveBlob(takeBlobKey(takeId), clip.blob, clip.mimeType);

      onUpdateProject((prev) => ({
        ...prev,
        isDemo: false,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                starredTakeId:
                  !(opts.chooseIfVoiced && result.voiceName) &&
                  s.takes.some((t) => t.id === s.starredTakeId && t.hasVideoBlob)
                    ? s.starredTakeId
                    : takeId,
                takes: s.takes.map((t) =>
                  t.id === takeId
                    ? {
                        ...t,
                        status: "completed" as const,
                        hasVideoBlob: true,
                        videoMimeType: clip.mimeType,
                        durationSec: clip.actualDurationSec,
                        hasAudio: clip.hasAudio,
                        voiceName: result.voiceName,
                        model: result.engineLabel,
                        scenePlan: plan,
                        wordTimings: result.voiceName ? clip.wordTimings : undefined,
                        freeSceneSvg: result.svg,
                        freeMotion: { camera: plan.camera, particles: plan.particles, accentColor: plan.accentColor },
                        demoFrameUrl: clip.posterDataUrl,
                        completedAt: nowMs(),
                      }
                    : t
                ),
              }
            : s
        ),
      }));

      pushToast({
        kind: result.notices.length ? "info" : "success",
        title: `Scene ${scene.order + 1} v${version} is ready ($0.00)`,
        message: result.notices.join(" ") || result.engineLabel,
      });
      return { usedLiveVoice: result.usedLiveVoice, voiced: Boolean(result.voiceName) };
    } catch (err) {
      const message = err instanceof Error ? err.message : "The clip could not be made.";
      failTake(scene.id, takeId, message);
      pushToast({ kind: "error", title: `Scene ${scene.order + 1} failed`, message });
      return { usedLiveVoice: false };
    } finally {
      setRenderProgress((p) => {
        const next = { ...p };
        delete next[takeId];
        return next;
      });
    }
  };

  const runSceneGeneration = async (scene: SceneItem): Promise<{ usedLiveVoice: boolean }> => {
    if (mode === "free") {
      return runFreeSceneGeneration(scene);
    }

    const takeId = uid("take");
    const version = scene.takes.length + 1;
    // Style, character definitions and rules are always attached, even to an edited prompt
    const promptUsed = composeVideoPrompt(project, scene);
    // The paid model only makes whole seconds, from 3 up
    const wholeSec = Math.max(3, Math.round(scene.durationSec));
    const durationSec = scene.startFrameAssetId && scene.endFrameAssetId ? Math.min(10, wholeSec) : wholeSec;
    const estCost = estimateVideoCost(durationSec, resolution);

    const pendingTake: VideoTake = {
      id: takeId,
      sceneId: scene.id,
      version,
      status: "generating",
      kind: "generate",
      promptUsed,
      durationSec,
      resolution,
      aspectRatio: project.aspectRatio,
      model: prefs.videoModel,
      estimatedCostUsd: estCost,
      hasVideoBlob: false,
      createdAt: nowMs(),
    };

    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, takes: [...s.takes, pendingTake] } : s
      ),
    }));

    try {
      const wanted = getReferenceAssets(project, scene);
      const refs = (await Promise.all(wanted.map((a) => toInlineImage(a, "reference")))).filter(
        (r): r is InlineImage => Boolean(r)
      );
      const frameAsset = (id?: string) => project.assets.find((a) => a.id === id);
      const startAsset = frameAsset(scene.startFrameAssetId);
      const endAsset = frameAsset(scene.endFrameAssetId);
      const startFrame = startAsset ? await toInlineImage(startAsset, "start_frame") : undefined;
      const endFrame = endAsset ? await toInlineImage(endAsset, "end_frame") : undefined;

      // Retry at most once on transient retryable 429 throttles (never loop on quota/billing 429s)
      let res;
      for (let retry = 0; retry < 2; retry++) {
        res = await apiFetch<{
          interactionId: string;
          status: string;
          videoBase64?: string;
          mimeType?: string;
          droppedReferences?: string[];
        }>("/api/video/generate", {
          apiKey: prefs.apiKey,
          body: {
            prompt: promptUsed,
            durationSec,
            resolution,
            aspectRatio: project.aspectRatio,
            videoModel: prefs.videoModel,
            references: refs,
            startFrame,
            endFrame,
          },
        });
        if (res.ok || res.error?.code !== "RATE_LIMIT" || !res.error?.retryable) break;
        await new Promise((r) => setTimeout(r, 3000));
      }

      if (!res?.ok || !res.data?.interactionId) {
        throw new Error(res?.error?.message || "Could not start video generation.");
      }

      // Persist interactionId immediately for safe multi-turn editing
      const interactionId = res.data.interactionId;
      onUpdateProject((prev) => ({
        ...prev,
        spendLedger: [
          ...prev.spendLedger,
          {
            id: uid("spend"),
            sceneId: scene.id,
            takeId,
            label: `Scene ${scene.order + 1} v${version} (${resolution})`,
            model: prefs.videoModel,
            resolution,
            durationSec,
            amountUsd: estCost,
            createdAt: Date.now(),
          },
        ],
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? { ...s, takes: s.takes.map((t) => (t.id === takeId ? { ...t, interactionId } : t)) }
            : s
        ),
      }));

      // Say so when a character could not be shown to the model, instead of letting it guess
      const withoutPicture = [
        ...wanted.filter((a) => !refs.some((r) => r.name === a.name)).map((a) => a.name),
        ...(res.data.droppedReferences ?? []),
      ];
      if (withoutPicture.length) {
        pushToast({
          kind: "info",
          title: `Scene ${scene.order + 1}: described in words only`,
          message: `No picture was sent for ${[...new Set(withoutPicture)].join(", ")}. Create their sheets in Stage 2 for an exact match.`,
        });
      }

      await pollInteraction(
        scene.id,
        takeId,
        interactionId,
        res.data.status === "completed" ? res.data.videoBase64 : undefined,
        res.data.mimeType
      );

      pushToast({ kind: "success", title: `Scene ${scene.order + 1} v${version} ready` });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Generation failed.";
      failTake(scene.id, takeId, message);
      pushToast({ kind: "error", title: `Scene ${scene.order + 1} failed`, message });
    }
    return { usedLiveVoice: false };
  };

  const handleEditOrExtend = async (
    scene: SceneItem,
    parentTake: VideoTake,
    editMode: "edit" | "extend"
  ) => {
    const instruction = (editInputs[scene.id] || "").trim();
    if (!instruction && editMode === "edit") {
      pushToast({ kind: "error", title: "Enter an edit tweak first" });
      return;
    }

    // A take is edited by whatever made it. Only Omni takes have an interaction id.
    if (!parentTake.interactionId) {
      const extSec = Math.min(10, Math.max(3, extendSeconds[scene.id] ?? 5));
      setEditInputs((prev) => ({ ...prev, [scene.id]: "" }));
      await runFreeSceneGeneration(scene, {
        kind: editMode,
        parentTake,
        instruction: instruction || undefined,
        editLabel:
          editMode === "extend" ? `Extend +${extSec}s${instruction ? `: ${instruction}` : ""}` : instruction,
        durationOverride:
          editMode === "extend" ? Math.min(30, parentTake.durationSec + extSec) : parentTake.durationSec,
      });
      return;
    }
    if (mode === "free") {
      pushToast({
        kind: "info",
        title: "This take was made with Paid Omni",
        message: "Switch to Paid Omni to edit it, or generate a new $0 clip instead.",
      });
      return;
    }

    const extSec = editMode === "extend" ? Math.min(10, Math.max(3, extendSeconds[scene.id] ?? 5)) : undefined;
    const nextDuration = editMode === "extend" ? Math.min(30, parentTake.durationSec + (extSec || 5)) : parentTake.durationSec;
    const takeId = uid("take");
    const version = scene.takes.length + 1;
    const estCost = estimateVideoCost(extSec ?? parentTake.durationSec, parentTake.resolution);

    const pendingTake: VideoTake = {
      id: takeId,
      sceneId: scene.id,
      version,
      status: "generating",
      parentTakeId: parentTake.id,
      kind: editMode,
      editInstruction:
        editMode === "extend"
          ? `Extend +${extSec}s${instruction ? `: ${instruction}` : ""}`
          : instruction,
      promptUsed: `${parentTake.promptUsed}\n→ [${editMode.toUpperCase()}] ${instruction || `Continue smoothly for +${extSec}s`}`,
      durationSec: nextDuration,
      resolution: parentTake.resolution,
      aspectRatio: parentTake.aspectRatio,
      model: prefs.videoModel,
      estimatedCostUsd: estCost,
      hasVideoBlob: false,
      createdAt: nowMs(),
    };

    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, takes: [...s.takes, pendingTake] } : s
      ),
    }));
    setEditInputs((prev) => ({ ...prev, [scene.id]: "" }));

    try {
      const res = await apiFetch<{
        interactionId: string;
        status: string;
        videoBase64?: string;
        mimeType?: string;
      }>("/api/video/edit", {
        apiKey: prefs.apiKey,
        body: {
          previousInteractionId: parentTake.interactionId,
          mode: editMode,
          instruction: instruction || "Continue the motion, lighting, and ambience seamlessly.",
          durationSec: extSec,
          resolution: parentTake.resolution,
          aspectRatio: parentTake.aspectRatio,
          videoModel: prefs.videoModel,
        },
      });

      if (!res.ok || !res.data?.interactionId) {
        throw new Error(res.error?.message || "Could not start edit/extend job.");
      }

      onUpdateProject((prev) => ({
        ...prev,
        spendLedger: [
          ...prev.spendLedger,
          {
            id: uid("spend"),
            sceneId: scene.id,
            takeId,
            label: `Scene ${scene.order + 1} v${version} (${editMode})`,
            model: prefs.videoModel,
            resolution: parentTake.resolution,
            durationSec: extSec ?? parentTake.durationSec,
            amountUsd: estCost,
            createdAt: Date.now(),
          },
        ],
      }));

      await pollInteraction(
        scene.id,
        takeId,
        res.data.interactionId,
        res.data.status === "completed" ? res.data.videoBase64 : undefined,
        res.data.mimeType
      );
      pushToast({ kind: "success", title: `Scene ${scene.order + 1} v${version} (${editMode}) ready` });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Edit failed.";
      failTake(scene.id, takeId, message);
      pushToast({ kind: "error", title: `Scene ${scene.order + 1} ${editMode} failed`, message });
    }
  };

  const handleGenerateAllMissing = async () => {
    if (missingScenes.length === 0) return;
    setQueueRunning(true);
    setQueuePaused(false);
    pausedRef.current = false;

    // Free-tier Gemini TTS allows ~3 req/min, so pace batch runs sequentially only when live TTS will run
    const needsLiveTts = missingScenes.some((s) => !s.voiceoverAudioKey && s.voiceover.trim());
    const useTtsPacing =
      mode === "free" &&
      !project.voiceoverTrack?.hasBlob &&
      (prefs.enableFreeVoiceover ?? true) &&
      needsLiveTts &&
      missingScenes.length > 1;
    const concurrency = useTtsPacing ? 1 : prefs.concurrency || 1;
    let cursor = 0;

    const worker = async () => {
      while (cursor < missingScenes.length) {
        while (pausedRef.current) {
          await new Promise((r) => setTimeout(r, 400));
        }
        const idx = cursor++;
        if (idx >= missingScenes.length) break;
        const { usedLiveVoice } = await runSceneGeneration(missingScenes[idx]);
        const next = missingScenes[idx + 1];
        // Only wait when a voice was really made and the next scene needs one too
        if (useTtsPacing && usedLiveVoice && next && !next.voiceoverAudioKey && next.voiceover.trim()) {
          await new Promise((r) => setTimeout(r, 20000));
        }
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(concurrency, missingScenes.length) }, () => worker())
      );
    } finally {
      setQueueRunning(false);
      setQueuePaused(false);
    }
  };

  // A project from the story box starts drawing by itself. Paid clips always wait for a click.
  const autoRef = useRef(false);
  useEffect(() => {
    if (!autoStart || autoRef.current || prefMode !== "free") return;
    autoRef.current = true;
    onAutoStarted?.();
    void handleGenerateAllMissing().then(() => onAutoFinished?.());
    // Runs once for a new project, with the scenes it arrived with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  const handleAddVoices = async () => {
    setQueueRunning(true);
    setQueuePaused(false);
    pausedRef.current = false;
    try {
      for (const [i, scene] of silentScenes.entries()) {
        while (pausedRef.current) await new Promise((r) => setTimeout(r, 400));
        const { usedLiveVoice, voiced } = await runFreeSceneGeneration(scene, { chooseIfVoiced: true });
        if (!voiced) {
          // Without a key, or with the daily limit used up, every remaining scene would fail the same way
          pushToast({
            kind: "error",
            title: "Voices stopped",
            message: `Scene ${scene.order + 1} came out without a voice, so the rest were left as they are. Check your Gemini key and today's voice limit, then press the button again.`,
          });
          break;
        }
        // The free voice allows about 3 lines a minute
        if (usedLiveVoice && i < silentScenes.length - 1) await new Promise((r) => setTimeout(r, 20000));
      }
    } finally {
      setQueueRunning(false);
      setQueuePaused(false);
    }
  };

  const starTake = (sceneId: string, takeId: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === sceneId ? { ...s, starredTakeId: takeId } : s
      ),
    }));
  };

  return (
    <div className="space-y-6">
      {/* Queue Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#101014] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Generate, Refine & Iterate</h2>
            <p className="text-xs text-zinc-400">
              {mode === "free" ? (
                <>
                  <span className="text-emerald-400 font-medium">Free ($0)</span> •{" "}
                  {getStyle(project.styleBible.preset).label} style, 24 fps, drawn on this computer
                </>
              ) : (
                <>
                  Model: <code className="text-amber-300">{prefs.videoModel}</code> •{" "}
                  {getStyle(project.styleBible.preset).label} style. Draft low-res, upscale starred takes later
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setMode("free")}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                mode === "free"
                  ? "bg-emerald-500 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              Free ($0)
            </button>
            <button
              type="button"
              onClick={() => setMode("omni")}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                mode === "omni"
                  ? "bg-amber-500 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              Paid Omni
            </button>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-950 p-1">
            {(["360p", "720p", "1080p", "4k"] as VideoResolution[]).map((res) => (
              <button
                key={res}
                type="button"
                onClick={() => setResolution(res)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  resolution === res
                    ? "bg-amber-500 text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
                title={RESOLUTION_META[res].desc}
              >
                {RESOLUTION_META[res].label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {missingScenes.length > 0 && (
            <span className="rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-400">
              Est. {missingScenes.length} missing:{" "}
              <strong className={mode === "free" ? "text-emerald-400" : "text-amber-300"}>
                {mode === "free" ? "$0.00" : formatUsd(missingEstimate)}
              </strong>
            </span>
          )}

          {queueRunning && (
            <button
              type="button"
              onClick={() => {
                pausedRef.current = !pausedRef.current;
                setQueuePaused(pausedRef.current);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              {queuePaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {queuePaused ? "Resume" : "Pause"}
            </button>
          )}

          {silentScenes.length > 0 && missingScenes.length === 0 && (
            <button
              type="button"
              onClick={handleAddVoices}
              disabled={queueRunning}
              title="Remakes these clips with a free Gemini voice for each character. The current clips are kept as earlier takes."
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {queueRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              Add Voices ({silentScenes.length})
            </button>
          )}

          <button
            type="button"
            onClick={handleGenerateAllMissing}
            disabled={queueRunning || missingScenes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {queueRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Generate All Missing ({missingScenes.length})
          </button>

          <button
            type="button"
            onClick={onNextStage}
            className="rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white"
          >
            Next: Preview & Export →
          </button>
        </div>
      </section>

      {fixes.length > 0 && orderedScenes.length > 0 && (
        <section className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.05] px-4 py-3">
          <p className="text-xs font-semibold text-amber-300">
            Fix these in Stage 2 for characters that match in every shot
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-zinc-300">
            {fixes.slice(0, 5).map((issue) => (
              <li key={issue.message}>{issue.message}</li>
            ))}
            {fixes.length > 5 && <li>and {fixes.length - 5} more</li>}
          </ul>
        </section>
      )}

      {/* Scene Cards */}
      {orderedScenes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 py-16 text-center text-sm text-zinc-500">
          Add scenes in Stage 1 first to generate clips.
        </div>
      ) : (
        <div className="space-y-4">
          {orderedScenes.map((scene, idx) => {
            const starredTake =
              scene.takes.find((t) => t.id === scene.starredTakeId) ??
              scene.takes.find((t) => t.status === "completed");
            const completedTakes = scene.takes.filter((t) => t.status === "completed");
            const sceneEst = estimateVideoCost(scene.durationSec, resolution);

            return (
              <article
                key={scene.id}
                className="rounded-2xl border border-white/10 bg-[#101014] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-400">
                        S{idx + 1}
                      </span>
                      <h3 className="text-sm font-semibold text-zinc-100">{scene.title}</h3>
                      <span className="text-xs text-zinc-500">
                        {scene.durationSec}s •{" "}
                        {getSceneCast(project, scene)
                          .characters.map((c) => c.name)
                          .join(", ") || "no characters"}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 max-w-2xl text-xs text-zinc-400">
                      {scene.refinedPrompt || scene.visualDescription}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {completedTakes.length >= 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setCompareState({
                            sceneId: scene.id,
                            sceneTitle: `Scene ${idx + 1}: ${scene.title}`,
                            takeA: completedTakes[completedTakes.length - 2],
                            takeB: completedTakes[completedTakes.length - 1],
                            starredTakeId: scene.starredTakeId,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10"
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                        A/B Compare
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => runSceneGeneration(scene)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        mode === "free"
                          ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500 hover:text-zinc-950"
                          : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30 hover:bg-amber-500 hover:text-zinc-950"
                      }`}
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Generate Clip ({mode === "free" ? "$0" : formatUsd(sceneEst)})
                    </button>
                  </div>
                </div>

                {/* Takes Grid (Version history / edit tree) */}
                {scene.takes.length > 0 && (
                  <div className="mt-4 flex gap-3 overflow-x-auto pb-1">
                    {scene.takes.map((take) => {
                      const isStarred = scene.starredTakeId === take.id;
                      const parent = take.parentTakeId
                        ? scene.takes.find((t) => t.id === take.parentTakeId)
                        : undefined;

                      return (
                        <div
                          key={take.id}
                          className={`w-52 shrink-0 overflow-hidden rounded-xl border bg-zinc-950 transition ${
                            isStarred
                              ? "border-amber-500/70 shadow-lg shadow-amber-500/10"
                              : "border-white/10"
                          }`}
                        >
                          <div className="relative h-36 w-full overflow-hidden bg-black">
                            <TakePreviewMedia take={take} />
                            <div className="absolute left-2 top-2 flex items-center gap-1">
                              <span className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-100 backdrop-blur">
                                v{take.version}
                              </span>
                              <span className="rounded bg-black/75 px-1.5 py-0.5 text-[9px] uppercase text-amber-300 backdrop-blur">
                                {take.resolution}
                              </span>
                            </div>
                            {take.status === "completed" && (
                              <button
                                onClick={() => starTake(scene.id, take.id)}
                                className={`absolute right-2 top-2 rounded-md p-1 backdrop-blur transition ${
                                  isStarred
                                    ? "bg-amber-500 text-zinc-950"
                                    : "bg-black/70 text-zinc-300 hover:text-amber-300"
                                }`}
                                title={isStarred ? "Starred take" : "Star as active take"}
                              >
                                <Star className={`h-3.5 w-3.5 ${isStarred ? "fill-zinc-950" : ""}`} />
                              </button>
                            )}
                          </div>

                          <div className="space-y-1 p-2.5 text-[11px]">
                            <div className="flex items-center justify-between text-zinc-300">
                              <span className="flex items-center gap-1 font-medium capitalize">
                                {parent && <GitBranch className="h-3 w-3 text-amber-400" />}
                                {take.kind}
                                {parent ? ` ← v${parent.version}` : ""}
                              </span>
                              <span className="font-mono text-zinc-500">{take.durationSec}s</span>
                            </div>
                            {take.editInstruction && (
                              <p className="line-clamp-2 text-[10px] text-amber-300/90">
                                &ldquo;{take.editInstruction}&rdquo;
                              </p>
                            )}
                            <p className="text-[10px] text-zinc-500">
                              {take.status === "generating"
                                ? renderProgress[take.id] !== undefined
                                  ? `Rendering video... ${renderProgress[take.id]}%`
                                  : mode === "free"
                                    ? "Staging the shot..."
                                    : "Filming with Omni..."
                                : take.status === "queued"
                                  ? "Queued"
                                  : take.status === "failed"
                                    ? "Generation failed"
                                    : take.interactionId
                                      ? "Omni • can be edited and extended"
                                      : take.hasVideoBlob
                                        ? `${take.model}${take.voiceName ? ` • 🔊 ${take.voiceName}` : project.voiceoverTrack?.hasBlob ? " • 🔊 Master VO" : take.hasAudio ? " • music only" : ""}`
                                        : "Demo picture"}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Multi-turn Refine & Extend bar */}
                {starredTake && starredTake.status === "completed" && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                    <input
                      type="text"
                      value={editInputs[scene.id] || ""}
                      onChange={(e) =>
                        setEditInputs((prev) => ({ ...prev, [scene.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleEditOrExtend(scene, starredTake, "edit");
                        }
                      }}
                      placeholder={`Refine v${starredTake.version} (e.g., "slower camera zoom, warmer sunset lighting")...`}
                      className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => handleEditOrExtend(scene, starredTake, "edit")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
                    >
                      <Send className="h-3.5 w-3.5 text-amber-400" />
                      Refine v{starredTake.version}
                    </button>

                    <div className="flex items-center rounded-lg border border-white/15 bg-zinc-950">
                      <select
                        value={extendSeconds[scene.id] ?? 5}
                        onChange={(e) =>
                          setExtendSeconds((prev) => ({
                            ...prev,
                            [scene.id]: Number(e.target.value),
                          }))
                        }
                        className="bg-transparent px-2 py-1.5 font-mono text-[11px] text-zinc-300 focus:outline-none"
                      >
                        {[3, 5, 8, 10].map((sec) => (
                          <option key={sec} value={sec} className="bg-zinc-950">
                            +{sec}s
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleEditOrExtend(scene, starredTake, "extend")}
                        className="inline-flex items-center gap-1 border-l border-white/10 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/10"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Extend
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ABCompareModal
        open={Boolean(compareState)}
        sceneTitle={compareState?.sceneTitle || ""}
        takeA={compareState?.takeA}
        takeB={compareState?.takeB}
        starredTakeId={compareState?.starredTakeId}
        onStar={(takeId) => {
          if (!compareState) return;
          starTake(compareState.sceneId, takeId);
          setCompareState((prev) => (prev ? { ...prev, starredTakeId: takeId } : null));
        }}
        onClose={() => setCompareState(null)}
      />
    </div>
  );
}
