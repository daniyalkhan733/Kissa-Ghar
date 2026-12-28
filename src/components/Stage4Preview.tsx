"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  FileText,
  Loader2,
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { estimateVideoCost, formatUsd, getProjectDurationSec } from "@/lib/cost";
import { exportFullVideo, getActiveWordIndex, getExportSize, type CaptionStyle } from "@/lib/exportFullVideo";
import {
  buildFfmpegOneLiner,
  buildProjectZipBundle,
  buildScriptMarkdown,
  buildSrt,
  buildVtt,
  clipFilename,
} from "@/lib/ffmpeg";
import { base64ToBlob, formatTimecode, safeFilename, triggerDownload, uid } from "@/lib/media";
import type {
  Project,
  SceneItem,
  StudioPreferences,
  VideoResolution,
  VideoTake,
} from "@/lib/schemas";
import {
  bgmBlobKey,
  getBlob,
  saveBlob,
  takeBlobKey,
  voBlobKey,
} from "@/lib/storage";
import { useToast } from "./ToastProvider";

interface Stage4PreviewProps {
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
}

export function Stage4Preview({
  project,
  prefs,
  onUpdateProject,
}: Stage4PreviewProps) {
  const { pushToast } = useToast();
  const orderedScenes = useMemo(
    () => [...project.scenes].sort((a, b) => a.order - b.order),
    [project.scenes]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [zipLabel, setZipLabel] = useState("");
  const [burnSubs, setBurnSubs] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>("pill");
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const [exportPct, setExportPct] = useState(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const [upscaling, setUpscaling] = useState(false);
  const [upscaleTarget, setUpscaleTarget] = useState<VideoResolution>("1080p");
  const videoRef = useRef<HTMLVideoElement>(null);
  const voInputRef = useRef<HTMLInputElement>(null);
  const bgmInputRef = useRef<HTMLInputElement>(null);

  const activeScene = orderedScenes[activeIndex];
  const activeTake: VideoTake | undefined = activeScene
    ? activeScene.takes.find((t) => t.id === activeScene.starredTakeId) ??
      activeScene.takes.find((t) => t.status === "completed")
    : undefined;

  const totalDuration = getProjectDurationSec(project);
  const [exportWidth, exportHeight] = getExportSize(project);

  // Caption preview follows the same word timing as the export
  const [clock, setClock] = useState({ takeId: "", sec: 0 });
  const captionWords = (activeScene?.voiceover ?? "").trim().split(/\s+/).filter(Boolean);
  const activeWord = activeTake
    ? getActiveWordIndex(
        activeScene?.voiceover ?? "",
        activeTake.wordTimings,
        clock.takeId === activeTake.id ? clock.sec : 0,
        activeTake.durationSec
      )
    : 0;
  const captionWindow = project.aspectRatio === "9:16" ? 3 : 4;
  const captionStart = Math.floor(activeWord / captionWindow) * captionWindow;

  const activeTakeId = activeTake?.id;
  const activeTakeHasBlob = Boolean(activeTake?.hasVideoBlob);
  const [blobMediaEntry, setBlobMediaEntry] = useState<{ id: string; url: string } | undefined>(
    undefined
  );

  // Load current scene's blob URL cleanly
  useEffect(() => {
    if (!activeTakeId || !activeTakeHasBlob) return;
    let mounted = true;
    let objUrl: string | undefined;

    getBlob(takeBlobKey(activeTakeId)).then((blob) => {
      if (!mounted || !blob) return;
      objUrl = URL.createObjectURL(blob);
      setBlobMediaEntry({ id: activeTakeId, url: objUrl });
    });

    return () => {
      mounted = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [activeTakeId, activeTakeHasBlob]);

  const activeMediaUrl = !activeTake
    ? undefined
    : activeTake.hasVideoBlob
      ? blobMediaEntry?.id === activeTake.id
        ? blobMediaEntry.url
        : undefined
      : activeTake.demoFrameUrl;

  const activeSceneId = activeScene?.id;
  const activeSceneMuted = activeScene?.nativeAudioMuted ?? false;
  const activeSceneVolume = activeScene?.nativeAudioVolume ?? 1;

  // Apply native audio mute/volume to preview player
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeSceneId) return;
    v.muted = activeSceneMuted;
    v.volume = Math.max(0, Math.min(1, activeSceneVolume));
  }, [activeSceneId, activeSceneMuted, activeSceneVolume, activeMediaUrl]);

  // Auto-advance timer for demo storyboard frames (or scenes without video blobs)
  useEffect(() => {
    if (!playing || !activeScene) return;
    if (activeTake?.hasVideoBlob && activeMediaUrl) {
      videoRef.current?.play().catch(() => {});
      return;
    }
    const base = activeTake?.durationSec ?? activeScene.durationSec;
    const end = activeScene.trimEndSec ?? base;
    const effMs = Math.max(800, (end - (activeScene.trimStartSec || 0)) * 1000);
    const timer = window.setTimeout(() => {
      if (activeIndex < orderedScenes.length - 1) {
        setActiveIndex((i) => i + 1);
      } else {
        setPlaying(false);
        setActiveIndex(0);
      }
    }, Math.min(effMs, 4000));
    return () => window.clearTimeout(timer);
  }, [playing, activeIndex, activeScene, activeTake, activeMediaUrl, orderedScenes.length]);

  const handleVideoEnded = () => {
    if (!playing) return;
    if (activeIndex < orderedScenes.length - 1) {
      setActiveIndex((i) => i + 1);
    } else {
      setPlaying(false);
      setActiveIndex(0);
    }
  };

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v || !activeScene || !activeTake) return;
    setClock({ takeId: activeTake.id, sec: v.currentTime });
    const maxEnd = activeScene.trimEndSec ?? activeTake.durationSec;
    if (v.currentTime >= maxEnd) {
      v.pause();
      handleVideoEnded();
    }
  };

  const togglePlay = () => {
    if (!orderedScenes.length) return;
    if (playing) {
      videoRef.current?.pause();
      setPlaying(false);
    } else {
      const v = videoRef.current;
      if (v && activeScene) {
        if (v.currentTime < (activeScene.trimStartSec || 0)) {
          v.currentTime = activeScene.trimStartSec || 0;
        }
        v.play().catch(() => {});
      }
      setPlaying(true);
    }
  };

  const updateScene = (sceneId: string, patch: Partial<SceneItem>) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
    }));
  };

  const handleDownloadClip = async (scene: SceneItem, idx: number) => {
    const take = scene.takes.find((t) => t.id === scene.starredTakeId);
    if (!take?.hasVideoBlob) {
      pushToast({
        kind: "info",
        title: "No MP4 generated yet",
        message: "Demo storyboard frames can be exported inside the script or ZIP bundle.",
      });
      return;
    }
    const blob = await getBlob(takeBlobKey(take.id));
    if (blob) triggerDownload(blob, clipFilename(idx, scene));
  };

  const handleCopyFfmpeg = async () => {
    await navigator.clipboard.writeText(buildFfmpegOneLiner(project));
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2500);
    pushToast({ kind: "success", title: "FFmpeg concat command copied" });
  };

  const handleExportFullVideo = async (format: "mp4" | "webm") => {
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setExportPct(2);
    setExportStatus("Preparing timeline...");
    try {
      const result = await exportFullVideo({
        project,
        format,
        includeCaptions: burnSubs,
        captionStyle,
        signal: controller.signal,
        onProgress: (status, pct) => {
          setExportStatus(status);
          setExportPct(pct);
        },
      });
      triggerDownload(result.blob, `${safeFilename(project.title)}-final.${result.ext}`);
      pushToast({
        kind: result.ext === format ? "success" : "info",
        title: `Full video exported (.${result.ext.toUpperCase()})`,
        message:
          result.ext === format
            ? `${result.width}×${result.height}, ${result.durationSec.toFixed(1)}s${burnSubs ? ", captions included" : ""}.`
            : `This browser cannot make .${format.toUpperCase()}, so a .${result.ext.toUpperCase()} was saved instead.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not stitch video.";
      if (!msg.toLowerCase().includes("cancelled")) {
        pushToast({
          kind: "error",
          title: "Full video export failed",
          message: msg,
        });
      } else {
        pushToast({ kind: "info", title: "Export cancelled" });
      }
    } finally {
      exportAbortRef.current = null;
      setExporting(false);
      setExportStatus("");
      setExportPct(0);
    }
  };

  const handleZipExport = async () => {
    setZipping(true);
    setZipLabel("Preparing bundle...");
    try {
      const zipBlob = await buildProjectZipBundle(project, {
        burnSubtitles: burnSubs,
        onProgress: setZipLabel,
      });
      triggerDownload(zipBlob, `${safeFilename(project.title)}-kissa-ghar-bundle.zip`);
      pushToast({
        kind: "success",
        title: "Export bundle downloaded",
        message: "Includes clips, script.md, captions.srt, stitch.sh, and stitch.ps1.",
      });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "ZIP export failed",
        message: err instanceof Error ? err.message : "Could not build ZIP.",
      });
    } finally {
      setZipping(false);
      setZipLabel("");
    }
  };

  const handleAudioUpload = async (
    kind: "vo" | "bgm",
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await saveBlob(kind === "vo" ? voBlobKey(project.id) : bgmBlobKey(project.id), file, file.type);
    onUpdateProject((prev) => ({
      ...prev,
      [kind === "vo" ? "voiceoverTrack" : "bgmTrack"]: {
        name: file.name,
        mimeType: file.type || "audio/mpeg",
        volume: kind === "vo" ? 1 : 0.35,
        hasBlob: true,
      },
    }));
    e.target.value = "";
    pushToast({ kind: "success", title: `Attached ${kind === "vo" ? "VO narration" : "background music"} track` });
  };

  const upscaleCandidates = orderedScenes.filter((scene) => {
    const starred = scene.takes.find((t) => t.id === scene.starredTakeId);
    return starred?.interactionId && starred.resolution !== upscaleTarget;
  });

  const handleUpscaleBatch = async () => {
    if (upscaleCandidates.length === 0) {
      pushToast({
        kind: "info",
        title: "No eligible takes to upscale",
        message: "Generate live clips in Stage 3 at a lower resolution (360p/720p) first.",
      });
      return;
    }

    const failTake = (sceneId: string, takeId: string, error: string) =>
      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === sceneId
            ? { ...s, takes: s.takes.map((t) => (t.id === takeId ? { ...t, status: "failed" as const, error } : t)) }
            : s
        ),
      }));
    let finished = 0;

    setUpscaling(true);
    try {
      for (const scene of upscaleCandidates) {
        const parent = scene.takes.find((t) => t.id === scene.starredTakeId)!;
        const estCost = estimateVideoCost(parent.durationSec, upscaleTarget);
        const takeId = uid("take");
        const version = scene.takes.length + 1;

        onUpdateProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === scene.id
              ? {
                  ...s,
                  takes: [
                    ...s.takes,
                    {
                      id: takeId,
                      sceneId: scene.id,
                      version,
                      status: "generating",
                      parentTakeId: parent.id,
                      kind: "upscale",
                      editInstruction: `Upscaled to ${upscaleTarget}`,
                      promptUsed: parent.promptUsed,
                      durationSec: parent.durationSec,
                      resolution: upscaleTarget,
                      aspectRatio: parent.aspectRatio,
                      model: prefs.videoModel,
                      estimatedCostUsd: estCost,
                      hasVideoBlob: false,
                      createdAt: Date.now(),
                    },
                  ],
                }
              : s
          ),
        }));

        const res = await apiFetch<{
          interactionId: string;
          status: string;
          videoBase64?: string;
          mimeType?: string;
        }>("/api/video/edit", {
          apiKey: prefs.apiKey,
          body: {
            previousInteractionId: parent.interactionId,
            mode: "upscale",
            instruction: `Clean high-resolution master render at ${upscaleTarget}.`,
            resolution: upscaleTarget,
            aspectRatio: parent.aspectRatio,
            videoModel: prefs.videoModel,
          },
        });

        if (res.ok && res.data?.interactionId) {
          let videoBase64 = res.data.status === "completed" ? res.data.videoBase64 : undefined;
          let mimeType = res.data.mimeType || "video/mp4";

          if (!videoBase64) {
            for (let i = 0; i < 60; i++) {
              await new Promise((r) => setTimeout(r, 4000));
              const st = await apiFetch<{
                status: string;
                videoBase64?: string;
                mimeType?: string;
              }>("/api/video/status", {
                apiKey: prefs.apiKey,
                body: { interactionId: res.data.interactionId, includeVideo: true },
              });
              if (st.data?.status === "completed") {
                videoBase64 = st.data.videoBase64;
                mimeType = st.data.mimeType || mimeType;
                break;
              }
              if (st.data?.status === "failed") break;
            }
          }

          if (!videoBase64) {
            failTake(scene.id, takeId, "The upscale did not return a video. The original take is still selected.");
          } else {
            const blob = base64ToBlob(videoBase64, mimeType);
            await saveBlob(takeBlobKey(takeId), blob, mimeType);
            onUpdateProject((prev) => ({
              ...prev,
              spendLedger: [
                ...prev.spendLedger,
                {
                  id: uid("spend"),
                  sceneId: scene.id,
                  takeId,
                  label: `Upscale S${scene.order + 1} → ${upscaleTarget}`,
                  model: prefs.videoModel,
                  resolution: upscaleTarget,
                  durationSec: parent.durationSec,
                  amountUsd: estCost,
                  createdAt: Date.now(),
                },
              ],
              scenes: prev.scenes.map((s) =>
                s.id === scene.id
                  ? {
                      ...s,
                      starredTakeId: takeId,
                      takes: s.takes.map((t) =>
                        t.id === takeId
                          ? {
                              ...t,
                              status: "completed",
                              interactionId: res.data!.interactionId,
                              hasVideoBlob: true,
                              completedAt: Date.now(),
                            }
                          : t
                      ),
                    }
                  : s
              ),
            }));
            finished += 1;
          }
        } else {
          failTake(scene.id, takeId, res.error?.message || "Upscale request failed.");
        }
      }
      pushToast({
        kind: finished === upscaleCandidates.length ? "success" : "error",
        title: `${finished} of ${upscaleCandidates.length} takes upscaled to ${upscaleTarget}`,
      });
    } finally {
      setUpscaling(false);
    }
  };

  // As big as the window allows while the play buttons stay in view
  const previewShape = { "9:16": 9 / 16, "1:1": 1, "16:9": 16 / 9 }[project.aspectRatio];

  return (
    <div className="space-y-6">
      <input
        ref={voInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => handleAudioUpload("vo", e)}
        className="hidden"
      />
      <input
        ref={bgmInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => handleAudioUpload("bgm", e)}
        className="hidden"
      />

      {/* Preview Stage */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:max-xl:gap-4 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col items-center rounded-2xl border border-white/10 bg-[#0c0c10] p-4 sm:p-5 lg:sticky lg:top-0 lg:self-start">
          <div
            className="relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl"
            style={{
              aspectRatio: previewShape,
              maxWidth: `calc(clamp(18rem, 100dvh - 16rem, 40rem) * ${previewShape})`,
            }}
          >
            {activeTake?.hasVideoBlob && activeMediaUrl ? (
              <video
                ref={videoRef}
                key={activeTake.id}
                src={activeMediaUrl}
                onEnded={handleVideoEnded}
                onTimeUpdate={handleVideoTimeUpdate}
                playsInline
                className="h-full w-full object-contain"
              />
            ) : activeMediaUrl ? (
              <img
                src={activeMediaUrl}
                alt={activeScene?.title || "Scene preview"}
                className="h-full w-full object-cover"
              />
            ) : (
              <p className="px-6 text-center text-xs text-zinc-600">
                Select or generate a scene clip to preview your short.
              </p>
            )}

            {/* Top pill banner */}
            {activeScene?.topBanner && (
              <div className="pointer-events-none absolute inset-x-4 top-10 flex justify-center">
                <span className="rounded-full border-2 border-white/85 bg-emerald-600 px-3.5 py-1 text-[11px] font-extrabold tracking-wide text-white shadow-lg">
                  {activeScene.topBanner}
                </span>
              </div>
            )}

            {/* On-screen card, such as a phone or computer message */}
            {activeScene?.hudCard?.title && (
              <div className="pointer-events-none absolute inset-x-5 bottom-24 rounded-xl border border-sky-400/50 bg-[#141a24]/90 px-3 py-2 shadow-xl backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9px] font-bold uppercase text-sky-400">
                    {activeScene.hudCard.title}
                  </span>
                  {activeScene.hudCard.badge && (
                    <span className="rounded bg-yellow-400 px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-zinc-950">
                      {activeScene.hudCard.badge}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs font-bold text-zinc-100">
                  {activeScene.hudCard.metric}
                </p>
              </div>
            )}

            {/* Live caption overlay (matches exported style 1:1) */}
            {burnSubs && activeScene?.voiceover && (
              <div
                className={`pointer-events-none absolute inset-x-4 bottom-6 text-center leading-snug ${
                  captionStyle === "karaoke"
                    ? "text-sm font-black tracking-tight text-white [text-shadow:_-2px_-2px_0_#000,_2px_-2px_0_#000,_-2px_2px_0_#000,_2px_2px_0_#000,_0_3px_10px_rgba(0,0,0,0.9)]"
                    : captionStyle === "pill"
                      ? "mx-auto max-w-[90%] rounded-xl border border-white/15 bg-black/75 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md"
                      : captionStyle === "outline"
                        ? "text-sm font-extrabold text-white [text-shadow:_-1px_-1px_0_#000,_1px_-1px_0_#000,_-1px_1px_0_#000,_1px_1px_0_#000,_0_2px_8px_rgba(0,0,0,0.85)]"
                        : "text-xs font-medium text-zinc-100 [text-shadow:0_2px_6px_rgba(0,0,0,0.95)]"
                }`}
              >
                {captionStyle === "karaoke" ? (
                  <>
                    {captionWords.slice(captionStart, captionStart + captionWindow).map((w, idx) => (
                      <span
                        key={captionStart + idx}
                        className={captionStart + idx === activeWord ? "mx-0.5 text-[#FFD000]" : "mx-0.5 text-white"}
                      >
                        {w}
                      </span>
                    ))}
                  </>
                ) : (
                  activeScene.voiceover
                )}
              </div>
            )}

            {activeScene && (
              <div className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-1.5rem)] truncate rounded-full bg-black/70 px-2.5 py-0.5 font-mono text-[10px] text-amber-300 backdrop-blur">
                Scene {activeIndex + 1}/{orderedScenes.length} • {activeScene.title}
              </div>
            )}
          </div>

          {/* Transport Controls */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              disabled={activeIndex === 0}
              className="rounded-lg border border-white/10 p-2 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
              aria-label="Previous scene"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              onClick={togglePlay}
              className="inline-flex items-center gap-2 rounded-full bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? "Pause Sequence" : "Play Full Sequence"}
            </button>
            <button
              onClick={() => setActiveIndex((i) => Math.min(orderedScenes.length - 1, i + 1))}
              disabled={activeIndex >= orderedScenes.length - 1}
              className="rounded-lg border border-white/10 p-2 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
              aria-label="Next scene"
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <span className="font-mono text-xs text-zinc-400">
              Total {formatTimecode(totalDuration)}
            </span>
          </div>
        </div>

        {/* Export & Polish Column */}
        <aside className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#101014] p-5">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Export & Master Polish</h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Bundle clips, subtitles, and OS-ready FFmpeg scripts.
            </p>
          </div>

          {/* Transition toggle */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-zinc-400">Transition Style</span>
            <div className="grid grid-cols-2 gap-2">
              {(["cut", "crossfade"] as const).map((tr) => (
                <button
                  key={tr}
                  onClick={() => onUpdateProject((p) => ({ ...p, transition: tr }))}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium capitalize transition ${
                    project.transition === tr
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                      : "border-white/10 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {tr}
                </button>
              ))}
            </div>
          </div>

          {/* Upscale starred takes */}
          <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-zinc-300">Upscale Starred Takes</span>
              <select
                value={upscaleTarget}
                onChange={(e) => setUpscaleTarget(e.target.value as VideoResolution)}
                className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] text-amber-300 focus:outline-none"
              >
                <option value="1080p">1080p HD</option>
                <option value="4k">4K Cinema</option>
              </select>
            </div>
            <button
              onClick={handleUpscaleBatch}
              disabled={upscaling || upscaleCandidates.length === 0}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30 transition hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-40"
            >
              {upscaling ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Re-render {upscaleCandidates.length} Take(s) at {upscaleTarget}
            </button>
          </div>

          {/* Optional audio lanes */}
          <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-950/70 p-3 text-xs">
            <p className="text-[11px] font-medium text-zinc-300">Extra Audio Lanes</p>
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => voInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-amber-300"
              >
                <Music className="h-3.5 w-3.5" />
                {project.voiceoverTrack?.name || "Attach VO track (optional)"}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => bgmInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-amber-300"
              >
                <Music className="h-3.5 w-3.5" />
                {project.bgmTrack?.name || "Attach BGM track (optional)"}
              </button>
            </div>
          </div>

          {/* Optional Burned-In Captions Controls */}
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <label className="flex items-center justify-between gap-2 text-xs text-zinc-200">
              <span className="flex items-center gap-2 font-medium">
                <Subtitles className="h-3.5 w-3.5 text-amber-400" />
                Include Captions
              </span>
              <input
                type="checkbox"
                checked={burnSubs}
                onChange={(e) => setBurnSubs(e.target.checked)}
                className="rounded border-white/20 bg-zinc-900 accent-amber-500"
              />
            </label>

            {burnSubs && (
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: "karaoke", label: "Karaoke" },
                    { id: "pill", label: "Pill" },
                    { id: "outline", label: "Bold" },
                    { id: "minimal", label: "Cinema" },
                  ] as Array<{ id: CaptionStyle; label: string }>
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setCaptionStyle(st.id)}
                    className={`rounded-md border px-1 py-1 text-[11px] font-medium transition ${
                      captionStyle === st.id
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                        : "border-white/10 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Primary 1-Click Full Video Export (.MP4) */}
          <div className="space-y-2">
            <button
              onClick={() => handleExportFullVideo("mp4")}
              disabled={exporting || zipping}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-500/15 transition hover:bg-amber-400 disabled:opacity-60"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting ? `${exportPct}% — Working...` : "Export Full Video (.MP4)"}
            </button>

            {exporting && (
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full bg-amber-400 transition-all duration-300"
                    style={{ width: `${exportPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[10px] text-amber-300/90">{exportStatus}</p>
                  <button
                    type="button"
                    onClick={() => exportAbortRef.current?.abort()}
                    className="shrink-0 text-[10px] font-medium text-rose-400 hover:text-rose-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleExportFullVideo("webm")}
                disabled={exporting || zipping}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-[11px] font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" />
                Full Video .WebM
              </button>
              <button
                onClick={handleZipExport}
                disabled={zipping || exporting}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-[11px] font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
              >
                {zipping ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileArchive className="h-3.5 w-3.5 text-sky-400" />
                )}
                {zipping ? zipLabel : "ZIP Bundle"}
              </button>
            </div>
          </div>

          {/* Secondary downloads */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() =>
                triggerDownload(
                  new Blob([buildScriptMarkdown(project)], { type: "text/markdown" }),
                  `${safeFilename(project.title)}-script.md`
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300 hover:bg-white/5"
            >
              <FileText className="h-3.5 w-3.5" />
              Script (.md)
            </button>
            <button
              onClick={() =>
                triggerDownload(
                  new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }),
                  `${safeFilename(project.title)}-project.json`
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300 hover:bg-white/5"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              JSON
            </button>
            <button
              onClick={() =>
                triggerDownload(
                  new Blob([buildSrt(project)], { type: "text/plain" }),
                  `${safeFilename(project.title)}.srt`
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300 hover:bg-white/5"
            >
              <Subtitles className="h-3.5 w-3.5" />
              Captions .srt
            </button>
            <button
              onClick={() =>
                triggerDownload(
                  new Blob([buildVtt(project)], { type: "text/vtt" }),
                  `${safeFilename(project.title)}.vtt`
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300 hover:bg-white/5"
            >
              <Subtitles className="h-3.5 w-3.5" />
              Captions .vtt
            </button>
          </div>

          <button
            onClick={handleCopyFfmpeg}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            {copiedCmd ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedCmd ? "Copied FFmpeg Command" : "Copy FFmpeg Merge Command"}
          </button>

          <p className="text-[10px] leading-relaxed text-zinc-500">
            ZIP includes ready-to-run <code>stitch.sh</code> (macOS/Linux) and{" "}
            <code>stitch.ps1</code> (Windows PowerShell) honoring trims and audio volumes.
            Export size: {exportWidth}×{exportHeight}, 24 fps.
          </p>
        </aside>
      </section>

      {/* Horizontal Timeline Strip */}
      <section className="rounded-2xl border border-white/10 bg-[#101014] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Timeline Sequence ({orderedScenes.length} shots • {formatTimecode(totalDuration)})
          </h3>
          <span className="text-[11px] text-zinc-500">
            Click a clip to jump • Adjust non-destructive trim & audio levels
          </span>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-2">
          {orderedScenes.map((scene, idx) => {
            const starred =
              scene.takes.find((t) => t.id === scene.starredTakeId) ??
              scene.takes.find((t) => t.status === "completed");
            const rawDur = starred?.durationSec ?? scene.durationSec;
            const end = scene.trimEndSec ?? rawDur;
            const isSelected = idx === activeIndex;

            return (
              <div
                key={scene.id}
                onClick={() => setActiveIndex(idx)}
                className={`w-60 shrink-0 cursor-pointer rounded-xl border p-3 transition ${
                  isSelected
                    ? "border-amber-500/80 bg-amber-500/[0.08]"
                    : "border-white/10 bg-zinc-950 hover:border-white/25"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-amber-400">
                    S{idx + 1} • {(end - (scene.trimStartSec || 0)).toFixed(1)}s
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        updateScene(scene.id, { nativeAudioMuted: !scene.nativeAudioMuted });
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                      title={scene.nativeAudioMuted ? "Unmute native audio" : "Mute native audio"}
                    >
                      {scene.nativeAudioMuted ? (
                        <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadClip(scene, idx);
                      }}
                      disabled={!starred?.hasVideoBlob}
                      className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
                      title={
                        starred?.hasVideoBlob
                          ? `Download clip (${starred.videoMimeType?.includes("webm") ? ".webm" : ".mp4"})`
                          : "No rendered clip yet"
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className="mt-1 truncate text-xs font-semibold text-zinc-100">{scene.title}</p>
                <p className="text-[10px] text-zinc-500">
                  {starred ? `v${starred.version} • ${starred.resolution}` : "No take yet"}
                </p>

                {/* Non-destructive Trim & Volume */}
                <div
                  className="mt-3 space-y-2 border-t border-white/10 pt-2 text-[10px] text-zinc-400"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>Trim in/out</span>
                    <span className="font-mono text-zinc-300">
                      {(scene.trimStartSec || 0).toFixed(1)}–{end.toFixed(1)}s
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, end - 0.5)}
                      step={0.5}
                      value={scene.trimStartSec || 0}
                      onChange={(e) =>
                        updateScene(scene.id, {
                          trimStartSec: Math.max(0, Math.min(end - 0.5, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                    />
                    <input
                      type="number"
                      min={Number(((scene.trimStartSec || 0) + 0.5).toFixed(1))}
                      max={Number(rawDur.toFixed(1))}
                      step={0.1}
                      value={Number(end.toFixed(1))}
                      onChange={(e) =>
                        updateScene(scene.id, {
                          trimEndSec: Math.max(
                            (scene.trimStartSec || 0) + 0.5,
                            Math.min(rawDur, Number(e.target.value) || rawDur)
                          ),
                        })
                      }
                      className="w-full rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                    />
                  </div>
                  {!scene.nativeAudioMuted && (
                    <div className="flex items-center gap-2">
                      <span>Audio</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={scene.nativeAudioVolume ?? 1}
                        onChange={(e) =>
                          updateScene(scene.id, { nativeAudioVolume: Number(e.target.value) })
                        }
                        className="h-1 flex-1"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Spend note */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-zinc-500">
          <span>
            Project Spend Ledger:{" "}
            <strong className="text-zinc-200">
              {formatUsd(project.spendLedger.reduce((a, b) => a + b.amountUsd, 0))}
            </strong>{" "}
            ({project.spendLedger.length} billed operations)
          </span>
          <span className="font-mono text-[10px]">
            {prefs.generationMode === "free"
              ? `Mode: Free $0 (${prefs.textModel} + WebM)`
              : `Model: ${prefs.videoModel}`}
          </span>
        </div>
      </section>
    </div>
  );
}
