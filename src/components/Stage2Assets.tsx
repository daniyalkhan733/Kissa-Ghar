"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { toInlineImage } from "@/lib/cast";
import {
  composeKeyframePrompt,
  composeVideoPrompt,
  getReferenceAssets,
  getSceneCast,
  MAX_REFERENCES,
} from "@/lib/consistency";
import { buildStyleSummary } from "@/lib/constants";
import { base64ToBlob, extractLastFrameFromVideo, fileToDataUrl, nowMs, uid } from "@/lib/media";
import type {
  Project,
  ProjectAsset,
  SceneItem,
  StudioPreferences,
} from "@/lib/schemas";
import { assetBlobKey, getBlob, saveBlob, takeBlobKey } from "@/lib/storage";
import { AssetThumb } from "./AssetLibraryDrawer";
import { CastPanel } from "./CastPanel";
import { useToast } from "./ToastProvider";

interface Stage2AssetsProps {
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onOpenAssetLibrary: () => void;
  onNextStage: () => void;
}

export function Stage2Assets({
  project,
  prefs,
  onUpdateProject,
  onOpenAssetLibrary,
  onNextStage,
}: Stage2AssetsProps) {
  const { pushToast } = useToast();
  const [refiningId, setRefiningId] = useState<string | null>(null);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [paintingFrame, setPaintingFrame] = useState<string | null>(null);
  const uploadSceneIdRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const orderedScenes = [...project.scenes].sort((a, b) => a.order - b.order);

  const toggleRefAsset = (scene: SceneItem, assetId: string) => {
    const exists = scene.referenceAssetIds.includes(assetId);
    if (!exists && scene.referenceAssetIds.length >= 6) {
      pushToast({
        kind: "info",
        title: "Maximum 6 reference images",
        message: "Gemini Omni 1.2 Flash supports up to 6 references per shot.",
      });
      return;
    }

    const nextIds = exists
      ? scene.referenceAssetIds.filter((id) => id !== assetId)
      : [...scene.referenceAssetIds, assetId];

    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === scene.id ? { ...s, referenceAssetIds: nextIds } : s
      ),
    }));
  };

  const setKeyframe = (
    sceneId: string,
    slot: "startFrameAssetId" | "endFrameAssetId",
    assetId?: string
  ) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, [slot]: assetId } : s)),
    }));
  };

  const handleUploadForScene = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const sceneId = uploadSceneIdRef.current;
    if (!file || !sceneId) return;

    const id = uid("asset");
    await saveBlob(assetBlobKey(id), file, file.type || "image/png");
    const previewUrl = await fileToDataUrl(file);
    const newAsset: ProjectAsset = {
      id,
      name: file.name.replace(/\.[^.]+$/, ""),
      category: "frame",
      description: "Uploaded scene reference image",
      mimeType: file.type || "image/png",
      hasBlob: true,
      previewUrl: previewUrl.length < 120000 ? previewUrl : undefined,
      createdAt: Date.now(),
    };

    onUpdateProject((prev) => ({
      ...prev,
      assets: [newAsset, ...prev.assets],
      scenes: prev.scenes.map((s) =>
        s.id === sceneId && s.referenceAssetIds.length < 6
          ? { ...s, referenceAssetIds: [...s.referenceAssetIds, id] }
          : s
      ),
    }));
    e.target.value = "";
    pushToast({ kind: "success", title: "Reference image attached" });
  };

  const handleExtractPrevLastFrame = async (scene: SceneItem, prevScene?: SceneItem) => {
    if (!prevScene) return;
    const prevTake = prevScene.takes.find((t) => t.id === prevScene.starredTakeId);
    if (!prevTake?.hasVideoBlob) {
      pushToast({
        kind: "info",
        title: "No rendered video in previous shot yet",
        message: "Generate Scene " + (prevScene.order + 1) + " in Stage 3 first to extract its real last frame.",
      });
      return;
    }

    setExtractingId(scene.id);
    try {
      const videoBlob = await getBlob(takeBlobKey(prevTake.id));
      if (!videoBlob) throw new Error("Previous video clip not found in IndexedDB.");
      const { blob, dataUrl } = await extractLastFrameFromVideo(videoBlob);
      const id = uid("frame");
      await saveBlob(assetBlobKey(id), blob, "image/jpeg");

      const frameAsset: ProjectAsset = {
        id,
        name: `S${prevScene.order + 1} Last Frame`,
        category: "frame",
        description: `Continuity frame extracted from Scene ${prevScene.order + 1}: ${prevScene.title}`,
        mimeType: "image/jpeg",
        hasBlob: true,
        previewUrl: dataUrl.length < 140000 ? dataUrl : undefined,
        createdAt: nowMs(),
      };

      onUpdateProject((prev) => ({
        ...prev,
        assets: [frameAsset, ...prev.assets],
        scenes: prev.scenes.map((s) =>
          s.id === scene.id ? { ...s, startFrameAssetId: id } : s
        ),
      }));
      pushToast({
        kind: "success",
        title: "Continuity frame attached",
        message: `Scene ${scene.order + 1} will start from Scene ${prevScene.order + 1}'s final frame.`,
      });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Frame extraction failed",
        message: err instanceof Error ? err.message : "Could not read video frame.",
      });
    } finally {
      setExtractingId(null);
    }
  };

  /** Paid: paints the exact opening or closing picture from the locked character sheets. */
  const handlePaintFrame = async (scene: SceneItem, position: "start" | "end") => {
    setPaintingFrame(`${scene.id}:${position}`);
    try {
      const startAsset = project.assets.find((a) => a.id === scene.startFrameAssetId);
      const openingFrame =
        position === "end" && startAsset ? await toInlineImage(startAsset, "start_frame") : undefined;
      const sheets = await Promise.all(getReferenceAssets(project, scene).map((a) => toInlineImage(a, "reference")));
      const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/keyframe", {
        apiKey: prefs.apiKey,
        body: {
          prompt: composeKeyframePrompt(project, scene, position),
          position,
          aspectRatio: project.aspectRatio,
          references: [openingFrame, ...sheets].filter(Boolean).slice(0, MAX_REFERENCES),
          imageModel: prefs.imageModel,
        },
      });
      if (!res.ok || !res.data?.base64) throw new Error(res.error?.message || "The frame could not be created.");
      const id = uid("asset");
      const { base64, mimeType } = res.data;
      await saveBlob(assetBlobKey(id), base64ToBlob(base64, mimeType), mimeType);
      const frame: ProjectAsset = {
        id,
        name: `S${scene.order + 1} ${position === "start" ? "Opening" : "Closing"} Frame`,
        category: "frame",
        description: `${position === "start" ? "Opening" : "Closing"} frame of Scene ${scene.order + 1}: ${scene.title}`,
        mimeType,
        hasBlob: true,
        artStyle: project.styleBible.preset,
        artSource: "ai",
        createdAt: nowMs(),
      };
      onUpdateProject((prev) => ({
        ...prev,
        assets: [frame, ...prev.assets],
        scenes: prev.scenes.map((s) =>
          s.id === scene.id ? { ...s, [position === "start" ? "startFrameAssetId" : "endFrameAssetId"]: id } : s
        ),
      }));
      pushToast({ kind: "success", title: `${frame.name} created` });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Frame not created",
        message: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setPaintingFrame(null);
    }
  };

  const handleRefinePrompt = async (scene: SceneItem) => {
    setRefiningId(scene.id);
    try {
      const { characters, others } = getSceneCast(project, scene);
      const linkedAssets = [...characters, ...others];

      const res = await apiFetch<{ refinedPrompt: string }>("/api/refine", {
        apiKey: prefs.apiKey,
        body: {
          scene: {
            title: scene.title,
            durationSec: scene.durationSec,
            visualDescription: scene.visualDescription,
            cameraPrompt: scene.cameraPrompt,
            audioPrompt: scene.audioPrompt,
            voiceover: scene.voiceover,
            speaker: scene.speaker,
            actionBeats: scene.actionBeats ?? [],
          },
          styleSummary: buildStyleSummary(project),
          characters: linkedAssets.map((a) => ({
            name: a.name,
            category: a.category,
            description: a.description,
          })),
          aspectRatio: project.aspectRatio,
          textModel: prefs.textModel,
        },
      });

      if (!res.ok || !res.data?.refinedPrompt) {
        pushToast({
          kind: "error",
          title: res.error?.title || "Prompt refinement failed",
          message: res.error?.message,
        });
        return;
      }

      onUpdateProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) =>
          s.id === scene.id ? { ...s, refinedPrompt: res.data!.refinedPrompt } : s
        ),
      }));
      pushToast({ kind: "success", title: `Refined Scene ${scene.order + 1} prompt` });
    } finally {
      setRefiningId(null);
    }
  };

  return (
    <div className="space-y-6">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        onChange={handleUploadForScene}
        className="hidden"
      />

      {/* Top info bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#101014] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Cast, References & Shot Continuity
            </h2>
            <p className="text-xs text-zinc-400">
              Characters named in a scene are attached automatically with their exact definition.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenAssetLibrary}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-white/10"
          >
            <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
            Asset Library ({project.assets.length})
          </button>
          <button
            onClick={onNextStage}
            className="rounded-lg bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white"
          >
            Next: Generate Video →
          </button>
        </div>
      </section>

      <CastPanel
        project={project}
        prefs={prefs}
        onUpdateProject={onUpdateProject}
        onOpenAssetLibrary={onOpenAssetLibrary}
      />

      {orderedScenes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 py-16 text-center text-sm text-zinc-500">
          Add or generate scenes in Stage 1 first to assign references and refine prompts.
        </div>
      ) : (
        <div className="space-y-4">
          {orderedScenes.map((scene, idx) => {
            const prevScene = idx > 0 ? orderedScenes[idx - 1] : undefined;
            const startAsset = project.assets.find((a) => a.id === scene.startFrameAssetId);
            const endAsset = project.assets.find((a) => a.id === scene.endFrameAssetId);
            const cast = getSceneCast(project, scene);
            const inShot = [...cast.characters, ...cast.others].map((a) => a.id);
            const frameButton = (position: "start" | "end") =>
              prefs.generationMode === "omni" && (
                <button
                  type="button"
                  onClick={() => handlePaintFrame(scene, position)}
                  disabled={paintingFrame !== null}
                  title="Paid: paints this exact frame from your character sheets"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                >
                  {paintingFrame === `${scene.id}:${position}` ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3 text-amber-400" />
                  )}
                  Create
                </button>
              );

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
                      <span className="text-xs text-zinc-500">{scene.durationSec}s</span>
                    </div>
                    <p className="mt-1 max-w-3xl text-xs text-zinc-400">
                      {scene.visualDescription}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        uploadSceneIdRef.current = scene.id;
                        fileRef.current?.click();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload Ref
                    </button>

                    {prevScene && (
                      <button
                        type="button"
                        onClick={() => handleExtractPrevLastFrame(scene, prevScene)}
                        disabled={extractingId === scene.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                        title="Extract final frame from previous shot's starred clip as this shot's starting frame"
                      >
                        {extractingId === scene.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Film className="h-3.5 w-3.5 text-sky-400" />
                        )}
                        Use S{idx} Last Frame
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleRefinePrompt(scene)}
                      disabled={refiningId === scene.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
                    >
                      {refiningId === scene.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Refine Prompt
                    </button>
                  </div>
                </div>

                {/* Reference picker (up to 6) */}
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-zinc-400">
                      In this shot ({inShot.length})
                    </span>
                    <span className="text-zinc-500">
                      &ldquo;Auto&rdquo; means the scene text names it. Click to add others.
                    </span>
                  </div>

                  {project.assets.length === 0 ? (
                    <button
                      onClick={onOpenAssetLibrary}
                      className="w-full rounded-lg border border-dashed border-white/15 py-4 text-xs text-zinc-500 hover:border-amber-500/40 hover:text-amber-300"
                    >
                      + Add characters, locations, or style frames in the Asset Library
                    </button>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {project.assets.map((asset) => {
                        const linked = scene.referenceAssetIds.includes(asset.id);
                        const selected = linked || inShot.includes(asset.id);
                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => toggleRefAsset(scene, asset.id)}
                            className={`group relative flex items-center gap-2 overflow-hidden rounded-lg border pr-2.5 text-left transition ${
                              selected
                                ? "border-amber-500 bg-amber-500/15 text-amber-100"
                                : "border-white/10 bg-zinc-950 text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                            }`}
                          >
                            <div className="h-10 w-10 shrink-0 overflow-hidden bg-zinc-900">
                              <AssetThumb asset={asset} className="h-full w-full object-cover" />
                            </div>
                            <div className="min-w-0 py-1">
                              <p className="max-w-[110px] truncate text-[11px] font-medium">
                                {asset.name}
                              </p>
                              <p className="text-[10px] text-zinc-500">
                                {selected && !linked ? "Auto" : asset.category}
                              </p>
                            </div>
                            {selected && (
                              <span className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-zinc-950">
                                <Check className="h-2.5 w-2.5 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* First / Last Frame interpolation */}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-950/70 px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {startAsset ? (
                        <div className="h-8 w-8 shrink-0 overflow-hidden rounded">
                          <AssetThumb asset={startAsset} className="h-full w-full object-cover" />
                        </div>
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-zinc-900 text-[10px] text-zinc-600">
                          0s
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-zinc-300">Start Frame (Optional)</p>
                        <select
                          value={scene.startFrameAssetId || ""}
                          onChange={(e) =>
                            setKeyframe(scene.id, "startFrameAssetId", e.target.value || undefined)
                          }
                          className="max-w-[170px] bg-transparent text-[11px] text-zinc-400 focus:outline-none"
                        >
                          <option value="" className="bg-zinc-950">
                            None (free generation)
                          </option>
                          {project.assets.map((a) => (
                            <option key={a.id} value={a.id} className="bg-zinc-950">
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {frameButton("start")}
                    {startAsset && (
                      <button
                        onClick={() => setKeyframe(scene.id, "startFrameAssetId", undefined)}
                        className="text-zinc-500 hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-950/70 px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {endAsset ? (
                        <div className="h-8 w-8 shrink-0 overflow-hidden rounded">
                          <AssetThumb asset={endAsset} className="h-full w-full object-cover" />
                        </div>
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-zinc-900 text-[10px] text-zinc-600">
                          End
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-zinc-300">End Frame (Optional)</p>
                        <select
                          value={scene.endFrameAssetId || ""}
                          onChange={(e) =>
                            setKeyframe(scene.id, "endFrameAssetId", e.target.value || undefined)
                          }
                          className="max-w-[170px] bg-transparent text-[11px] text-zinc-400 focus:outline-none"
                        >
                          <option value="" className="bg-zinc-950">
                            None (open ending)
                          </option>
                          {project.assets.map((a) => (
                            <option key={a.id} value={a.id} className="bg-zinc-950">
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {frameButton("end")}
                    {endAsset && (
                      <button
                        onClick={() => setKeyframe(scene.id, "endFrameAssetId", undefined)}
                        className="text-zinc-500 hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Refined prompt preview / editor */}
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-amber-400">
                      Production Video Prompt {scene.refinedPrompt ? "(Refined)" : "(Draft)"}
                    </span>
                    {scene.refinedPrompt && (
                      <button
                        onClick={() =>
                          onUpdateProject((prev) => ({
                            ...prev,
                            scenes: prev.scenes.map((s) =>
                              s.id === scene.id ? { ...s, refinedPrompt: undefined } : s
                            ),
                          }))
                        }
                        className="text-zinc-500 hover:text-zinc-300"
                      >
                        Reset to draft
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={
                      scene.refinedPrompt ??
                      `${scene.visualDescription} Camera: ${scene.cameraPrompt} Audio: ${scene.audioPrompt}`
                    }
                    onChange={(e) =>
                      onUpdateProject((prev) => ({
                        ...prev,
                        scenes: prev.scenes.map((s) =>
                          s.id === scene.id ? { ...s, refinedPrompt: e.target.value } : s
                        ),
                      }))
                    }
                    className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-zinc-200 focus:border-amber-500/60 focus:outline-none"
                  />
                  <details className="text-[11px] text-zinc-400">
                    <summary className="cursor-pointer hover:text-zinc-200">
                      See everything that is sent, including the locked characters and style
                    </summary>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-zinc-950 p-3 font-sans leading-relaxed text-zinc-300">
                      {composeVideoPrompt(project, scene)}
                    </pre>
                  </details>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
