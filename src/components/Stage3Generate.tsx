"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Columns2,
  GitBranch,
  Loader2,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  Star,
  Wand2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { buildStyleSummary, RESOLUTION_META, resolveSpeakerVoice } from "@/lib/constants";
import { estimateBatchCost, estimateVideoCost, formatUsd } from "@/lib/cost";
import { renderFreeAnimatedClip, type FreeMotionConfig } from "@/lib/freeRender";
import { renderSitcomAnimatedClip } from "@/lib/sitcomRenderer";
import { base64ToBlob, blobToBase64, dataUrlToBlob, nowMs, uid } from "@/lib/media";
import type {
  GenerationMode,
  Project,
  SceneItem,
  StudioPreferences,
  VideoResolution,
  VideoTake,
} from "@/lib/schemas";
import { assetBlobKey, getBlob, saveBlob, takeBlobKey } from "@/lib/storage";
import { ABCompareModal } from "./ABCompareModal";
import { useToast } from "./ToastProvider";

interface Stage3GenerateProps {
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onNextStage: () => void;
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
}: Stage3GenerateProps) {
  const { pushToast } = useToast();
  const prefMode: GenerationMode = prefs.generationMode || "free";
  const [modeOverride, setModeOverride] = useState<{
    prefMode: GenerationMode;
    value: GenerationMode;
  } | null>(null);
  const mode: GenerationMode =
    modeOverride?.prefMode === prefMode ? modeOverride.value : prefMode;
  const setMode = (next: GenerationMode) => setModeOverride({ prefMode, value: next });
  const [resolution, setResolution] = useState<VideoResolution>(prefs.defaultResolution);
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
  const missingEstimate = estimateBatchCost(
    missingScenes.map((s) => s.durationSec),
    resolution
  );

  const resolveAssetInline = async (assetId: string, role: "reference" | "start_frame" | "end_frame") => {
    const asset = project.assets.find((a) => a.id === assetId);
    if (!asset) return undefined;
    let blob: Blob | undefined;
    if (asset.hasBlob) {
      blob = await getBlob(assetBlobKey(asset.id));
    } else if (asset.previewUrl) {
      blob = dataUrlToBlob(asset.previewUrl);
    }
    if (!blob) return undefined;
    const base64 = await blobToBase64(blob);
    return {
      name: asset.name,
      role,
      mimeType: blob.type || asset.mimeType || "image/png",
      base64,
    };
  };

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
            starredTakeId: s.starredTakeId || takeId,
            takes: s.takes.map((t) =>
              t.id === takeId
                ? {
                    ...t,
                    status: "completed",
                    interactionId,
                    hasVideoBlob,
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

  const runFreeSceneGeneration = async (
    scene: SceneItem,
    opts: {
      kind?: "generate" | "edit" | "extend";
      parentTake?: VideoTake;
      editInstruction?: string;
      durationOverride?: number;
    } = {}
  ) => {
    const kind = opts.kind ?? "generate";
    const durationSec = opts.durationOverride ?? scene.durationSec;
    const takeId = uid("take");
    const version = scene.takes.length + 1;
    const promptUsed =
      opts.editInstruction && opts.parentTake
        ? `${opts.parentTake.promptUsed}\n→ [${kind.toUpperCase()}] ${opts.editInstruction}`
        : scene.refinedPrompt ||
          `${buildStyleSummary(project)}\n\n${scene.visualDescription} Camera: ${scene.cameraPrompt} Audio: ${scene.audioPrompt}`;

    const pendingTake: VideoTake = {
      id: takeId,
      sceneId: scene.id,
      version,
      status: "generating",
      parentTakeId: opts.parentTake?.id,
      kind,
      editInstruction: opts.editInstruction,
      promptUsed,
      durationSec,
      resolution,
      aspectRatio: project.aspectRatio,
      model: `${prefs.textModel} + Canvas`,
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
      // 1. Check if scene has a raster reference/start-frame image uploaded by user
      let uploadedImageUrl: string | undefined;
      const startAsset = scene.startFrameAssetId
        ? project.assets.find((a) => a.id === scene.startFrameAssetId)
        : undefined;
      if (startAsset?.hasBlob && !startAsset.mimeType.includes("svg")) {
        const b = await getBlob(assetBlobKey(startAsset.id));
        if (b) uploadedImageUrl = URL.createObjectURL(b);
      }

      // Only use the 2D Office Sitcom Rig Engine when the project style is explicitly "office-sitcom"
      const useSitcomRig =
        !uploadedImageUrl && project.styleBible.preset === "office-sitcom";

      // 2. Load pre-generated per-scene VO if attached (0 API calls!),
      // otherwise synthesize AI Voiceover narration via Gemini TTS ($0 Free Tier)
      let voiceoverBlob: Blob | undefined;
      let usedVoiceName: string | undefined;
      let ttsWarning: string | undefined;
      const hasMasterVoTrack = Boolean(project.voiceoverTrack?.hasBlob);

      if (scene.voiceoverAudioKey) {
        try {
          const voRes = await fetch(
            `/api/storage/media?key=${encodeURIComponent(scene.voiceoverAudioKey)}`,
            { cache: "no-store" }
          );
          if (voRes.ok) {
            voiceoverBlob = await voRes.blob();
            usedVoiceName = scene.voiceName || prefs.ttsVoice || "Saved VO";
          }
        } catch {
          // fall back to TTS / ambient
        }
      }

      if (!voiceoverBlob && !hasMasterVoTrack && (prefs.enableFreeVoiceover ?? true) && scene.voiceover.trim()) {
        const speakerVoice =
          scene.voiceName || resolveSpeakerVoice(scene.speaker, prefs.ttsVoice || "Kore");
        const speakerHint = scene.speaker
          ? `${scene.speaker} character voice, ${project.styleBible.tone}`
          : project.styleBible.tone;

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const ttsRes = await apiFetch<{
              base64: string;
              mimeType: string;
              voiceName: string;
            }>("/api/audio/tts", {
              apiKey: prefs.apiKey,
              body: {
                text: scene.voiceover.trim(),
                voiceName: speakerVoice,
                styleHint: speakerHint,
              },
            });
            if (ttsRes.ok && ttsRes.data?.base64) {
              voiceoverBlob = base64ToBlob(ttsRes.data.base64, ttsRes.data.mimeType || "audio/wav");
              usedVoiceName = ttsRes.data.voiceName;
              ttsWarning = undefined;
              break;
            }
            const errCode = ttsRes.error?.code;
            const errMsg = ttsRes.error?.message || "TTS unavailable";
            // Fail fast on DAILY quota exhaustion — don't waste 42s retrying!
            if (ttsRes.quota?.isDaily || /per day|daily/i.test(errMsg)) {
              ttsWarning = errMsg;
              break;
            }
            const isRateLimited =
              errCode === "RATE_LIMIT" || /429|rate|quota|exhaust/i.test(errMsg);
            if (isRateLimited && attempt < 2) {
              const waitMs = 21000;
              pushToast({
                kind: "info",
                title: `Scene ${scene.order + 1}: voiceover cooling down`,
                message: `Free TTS per-minute limit hit — waiting ${waitMs / 1000}s before retry ${attempt + 2}/3...`,
              });
              await new Promise((r) => setTimeout(r, waitMs));
              continue;
            }
            ttsWarning = errMsg;
            break;
          } catch (ttsErr) {
            ttsWarning = ttsErr instanceof Error ? ttsErr.message : "TTS request failed";
            break;
          }
        }
      }

      if (useSitcomRig) {
        setRenderProgress((p) => ({ ...p, [takeId]: 0 }));
        const rendered = await renderSitcomAnimatedClip({
          scene,
          durationSec,
          aspectRatio: project.aspectRatio,
          resolution,
          voiceoverBlob,
          enableAmbient: prefs.enableAmbientAudio ?? true,
          onProgress: (pct) => setRenderProgress((p) => ({ ...p, [takeId]: pct })),
        });

        await saveBlob(takeBlobKey(takeId), rendered.blob, rendered.mimeType);

        onUpdateProject((prev) => ({
          ...prev,
          isDemo: false,
          scenes: prev.scenes.map((s) =>
            s.id === scene.id
              ? {
                  ...s,
                  starredTakeId: s.starredTakeId || takeId,
                  takes: s.takes.map((t) =>
                    t.id === takeId
                      ? {
                          ...t,
                          status: "completed",
                          hasVideoBlob: true,
                          videoMimeType: rendered.mimeType,
                          durationSec: rendered.actualDurationSec,
                          hasAudio: rendered.hasAudio,
                          voiceName: usedVoiceName,
                          model: "Sitcom Rig 2D + Lip-Sync",
                          freeMotion: {
                            camera: "zoom-in",
                            particles: "dust",
                            accentColor: "#facc15",
                          },
                          demoFrameUrl: rendered.posterDataUrl,
                          completedAt: Date.now(),
                        }
                      : t
                  ),
                }
              : s
          ),
        }));

        pushToast({
          kind: "success",
          title: `Scene ${scene.order + 1} v${version} animated ($0.00)`,
          message: `2D Sitcom Rig • Lip-Sync${usedVoiceName ? ` (${usedVoiceName})` : ""} • Spotlight`,
        });
        return;
      }

      // 3. Fallback Free Mode: use smart motion when raster 3D frame is attached (zero API calls!),
      // otherwise ask Gemini Flash to design SVG art + motion config
      let svg: string | undefined = opts.kind === "extend" ? opts.parentTake?.freeSceneSvg : undefined;
      let motion: FreeMotionConfig = opts.parentTake?.freeMotion ?? {
        camera: "zoom-in",
        particles: "fireflies",
        accentColor: "#f59e0b",
      };

      if (uploadedImageUrl) {
        const hint = `${scene.title} ${scene.visualDescription} ${scene.cameraPrompt} ${scene.audioPrompt}`.toLowerCase();
        const camera: FreeMotionConfig["camera"] =
          /pull[- ]?back|zoom[- ]?out/.test(hint)
            ? "zoom-out"
            : /pan[- ]?left/.test(hint)
              ? "pan-left"
              : /pan[- ]?right|rack[- ]?focus/.test(hint)
                ? "pan-right"
                : /tilt[- ]?up/.test(hint)
                  ? "tilt-up"
                  : /crane|drift/.test(hint)
                    ? "drift"
                    : "zoom-in";
        const particles: FreeMotionConfig["particles"] =
          /rain|baarish|wet|puddle|drenched/.test(hint)
            ? "rain"
            : /firefl|lantern|hope|siren|safe/.test(hint)
              ? "fireflies"
              : /ember|fire|flame|citadel/.test(hint)
                ? "embers"
                : "dust";
        const accentColor =
          particles === "rain"
            ? "#60a5fa"
            : particles === "fireflies"
              ? "#fcac20"
              : particles === "embers"
                ? "#10b981"
                : "#f59e0b";
        svg = undefined;
        motion = { camera, particles, accentColor };
      } else if (!(kind === "extend" && svg)) {
        const res = await apiFetch<{
          svg: string;
          camera: FreeMotionConfig["camera"];
          particles: FreeMotionConfig["particles"];
          accentColor: string;
        }>("/api/video/free-scene", {
          apiKey: prefs.apiKey,
          body: {
            title: scene.title,
            prompt: promptUsed,
            cameraHint: scene.cameraPrompt,
            moodHint: scene.audioPrompt,
            styleSummary: buildStyleSummary(project),
            aspectRatio: project.aspectRatio,
            editInstruction: opts.editInstruction,
            previousSvg: opts.parentTake?.freeSceneSvg,
            textModel: prefs.textModel,
          },
        });

        if (!res.ok || !res.data?.svg) {
          throw new Error(res.error?.message || "Could not design free-tier scene illustration.");
        }
        svg = res.data.svg;
        motion = {
          camera: res.data.camera,
          particles: res.data.particles,
          accentColor: res.data.accentColor,
        };
      }

      // 4. Render a REAL playable WebM animated video clip locally with VO + Ambient Audio!
      setRenderProgress((p) => ({ ...p, [takeId]: 0 }));
      const rendered = await renderFreeAnimatedClip({
        svg: uploadedImageUrl ? undefined : svg,
        imageUrl: uploadedImageUrl,
        durationSec,
        aspectRatio: project.aspectRatio,
        resolution,
        motion,
        caption: scene.voiceover,
        voiceoverBlob,
        enableAmbient: prefs.enableAmbientAudio ?? true,
        onProgress: (pct) => setRenderProgress((p) => ({ ...p, [takeId]: pct })),
      });
      if (uploadedImageUrl) URL.revokeObjectURL(uploadedImageUrl);

      await saveBlob(takeBlobKey(takeId), rendered.blob, rendered.mimeType);

      onUpdateProject((prev) => ({
        ...prev,
        isDemo: false,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                starredTakeId: s.starredTakeId || takeId,
                takes: s.takes.map((t) =>
                  t.id === takeId
                    ? {
                        ...t,
                        status: "completed",
                        hasVideoBlob: true,
                        videoMimeType: rendered.mimeType,
                        durationSec: rendered.actualDurationSec,
                        hasAudio: rendered.hasAudio,
                        voiceName: usedVoiceName,
                        freeSceneSvg: svg,
                        freeMotion: motion,
                        demoFrameUrl: rendered.posterDataUrl,
                        completedAt: Date.now(),
                      }
                    : t
                ),
              }
            : s
        ),
      }));

      const audioNote = usedVoiceName
        ? `VO (${usedVoiceName}) + ambient`
        : hasMasterVoTrack
          ? "master 60s VO track + ambient"
          : rendered.hasAudio
            ? "music only (no VO)"
            : "silent";
      if (ttsWarning) {
        pushToast({
          kind: "info",
          title: `Scene ${scene.order + 1} v${version}: music only (no VO)`,
          message: `Voiceover skipped: ${ttsWarning}. Wait ~1 min and click Generate again for voice.`,
        });
      } else {
        pushToast({
          kind: "success",
          title: `Scene ${scene.order + 1} v${version} rendered ($0.00)`,
          message: `${motion.camera} • ${motion.particles} • ${audioNote}`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Free-tier render failed.";
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                takes: s.takes.map((t) =>
                  t.id === takeId ? { ...t, status: "failed", error: message } : t
                ),
              }
            : s
        ),
      }));
      pushToast({ kind: "error", title: `Scene ${scene.order + 1} failed`, message });
    } finally {
      setRenderProgress((p) => {
        const next = { ...p };
        delete next[takeId];
        return next;
      });
    }
  };

  const runSceneGeneration = async (scene: SceneItem) => {
    if (mode === "free") {
      return runFreeSceneGeneration(scene);
    }

    const takeId = uid("take");
    const version = scene.takes.length + 1;
    const promptUsed =
      scene.refinedPrompt ||
      `${buildStyleSummary(project)}\n\n${scene.visualDescription} Camera: ${scene.cameraPrompt} Audio: ${scene.audioPrompt}`;
    const estCost = estimateVideoCost(scene.durationSec, resolution);

    const pendingTake: VideoTake = {
      id: takeId,
      sceneId: scene.id,
      version,
      status: "generating",
      kind: "generate",
      promptUsed,
      durationSec: scene.durationSec,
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
      const refs = (
        await Promise.all(scene.referenceAssetIds.slice(0, 6).map((id) => resolveAssetInline(id, "reference")))
      ).filter(Boolean);
      const startFrame = scene.startFrameAssetId
        ? await resolveAssetInline(scene.startFrameAssetId, "start_frame")
        : undefined;
      const endFrame = scene.endFrameAssetId
        ? await resolveAssetInline(scene.endFrameAssetId, "end_frame")
        : undefined;

      // Retry at most once on transient retryable 429 throttles (never loop on quota/billing 429s)
      let res;
      for (let retry = 0; retry < 2; retry++) {
        res = await apiFetch<{
          interactionId: string;
          status: string;
          videoBase64?: string;
          mimeType?: string;
        }>("/api/video/generate", {
          apiKey: prefs.apiKey,
          body: {
            prompt: promptUsed,
            durationSec: scene.durationSec,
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
            durationSec: scene.durationSec,
            amountUsd: estCost,
            createdAt: Date.now(),
          },
        ],
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                takes: s.takes.map((t) =>
                  t.id === takeId ? { ...t, interactionId: res!.data!.interactionId } : t
                ),
              }
            : s
        ),
      }));

      await pollInteraction(
        scene.id,
        takeId,
        res.data.interactionId,
        res.data.status === "completed" ? res.data.videoBase64 : undefined,
        res.data.mimeType
      );

      pushToast({
        kind: "success",
        title: `Scene ${scene.order + 1} v${version} ready`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Generation failed.";
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                takes: s.takes.map((t) =>
                  t.id === takeId ? { ...t, status: "failed", error: message } : t
                ),
              }
            : s
        ),
      }));
      pushToast({
        kind: "error",
        title: `Scene ${scene.order + 1} failed`,
        message,
      });
    }
  };

  const handleEditOrExtend = async (
    scene: SceneItem,
    parentTake: VideoTake,
    editMode: "edit" | "extend"
  ) => {
    const instruction = (editInputs[scene.id] || "").trim();

    // Free Tier ($0) multi-turn edit / extend
    if (mode === "free" || parentTake.freeSceneSvg) {
      if (!instruction && editMode === "edit") {
        pushToast({ kind: "error", title: "Enter an edit tweak first" });
        return;
      }
      const extSec =
        editMode === "extend" ? Math.min(10, Math.max(3, extendSeconds[scene.id] ?? 5)) : undefined;
      setEditInputs((prev) => ({ ...prev, [scene.id]: "" }));
      return runFreeSceneGeneration(scene, {
        kind: editMode,
        parentTake,
        editInstruction:
          editMode === "extend"
            ? `Extend +${extSec}s${instruction ? `: ${instruction}` : ""}`
            : instruction,
        durationOverride:
          editMode === "extend"
            ? Math.min(30, parentTake.durationSec + (extSec || 5))
            : parentTake.durationSec,
      });
    }

    if (!parentTake.interactionId) {
      pushToast({
        kind: "info",
        title: "No live interaction ID on this take",
        message: "Generate a clip first (or switch to Free Tier $0 mode) to enable editing and extension.",
      });
      return;
    }
    if (!instruction && editMode === "edit") {
      pushToast({ kind: "error", title: "Enter an edit tweak first" });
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
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id
            ? {
                ...s,
                takes: s.takes.map((t) =>
                  t.id === takeId ? { ...t, status: "failed", error: message } : t
                ),
              }
            : s
        ),
      }));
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
        await runSceneGeneration(missingScenes[idx]);
        if (useTtsPacing && idx < missingScenes.length - 1 && !missingScenes[idx + 1]?.voiceoverAudioKey && missingScenes[idx + 1]?.voiceover.trim()) {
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
                  <span className="text-emerald-400 font-medium">Free Tier ($0)</span> •{" "}
                  <code className="text-zinc-300">{prefs.textModel}</code> SVG Art + Animated WebM
                </>
              ) : (
                <>
                  Model: <code className="text-amber-300">{prefs.videoModel}</code> • Draft low-res,
                  upscale starred takes later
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
                        {scene.durationSec}s • {scene.referenceAssetIds.length} refs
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
                                  : "Generating artwork..."
                                : take.status === "queued"
                                  ? "Queued"
                                  : take.status === "failed"
                                    ? "Generation failed"
                                    : take.model.includes("Sitcom Rig")
                                      ? `Sitcom Rig 2D • Lip-Sync${take.voiceName ? ` • 🔊 ${take.voiceName}` : " • ⚠️ No VO"}`
                                      : take.freeSceneSvg || take.hasAudio
                                        ? `${take.freeSceneSvg ? `Free SVG • ${take.freeMotion?.camera || "motion"}` : `3D Motion • ${take.freeMotion?.camera || "zoom-in"}`}${take.hasAudio ? (take.voiceName ? ` • 🔊 ${take.voiceName}` : project.voiceoverTrack?.hasBlob ? " • 🔊 Master VO" : " • ⚠️ Music only (no VO)") : ""}`
                                        : take.interactionId
                                        ? "Multi-turn ready"
                                        : "Demo / local preview"}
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
