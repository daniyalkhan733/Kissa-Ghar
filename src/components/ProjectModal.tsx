"use client";

import React, { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { ASPECT_RATIO_META, STYLE_PRESETS } from "@/lib/constants";
import { uid } from "@/lib/media";
import type { AspectRatio, Project, StylePreset } from "@/lib/schemas";

interface ProjectModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial?: Project;
  onClose: () => void;
  onSave: (project: Project) => void;
}

export function ProjectModal({
  open,
  mode,
  initial,
  onClose,
  onSave,
}: ProjectModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [preset, setPreset] = useState<StylePreset>("pixar-3d");
  const [customStyle, setCustomStyle] = useState("");
  const [palette, setPalette] = useState(STYLE_PRESETS["pixar-3d"].palette);
  const [lighting, setLighting] = useState(STYLE_PRESETS["pixar-3d"].lighting);
  const [tone, setTone] = useState("Warm, cinematic, wondrous");

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && initial) {
      setTitle(initial.title);
      setDescription(initial.description);
      setAspectRatio(initial.aspectRatio);
      setPreset(initial.styleBible.preset);
      setCustomStyle(initial.styleBible.customStyle || "");
      setPalette(initial.styleBible.palette);
      setLighting(initial.styleBible.lighting);
      setTone(initial.styleBible.tone);
    } else {
      setTitle("");
      setDescription("");
      setAspectRatio("9:16");
      setPreset("pixar-3d");
      setCustomStyle("");
      setPalette(STYLE_PRESETS["pixar-3d"].palette);
      setLighting(STYLE_PRESETS["pixar-3d"].lighting);
      setTone("Warm, cinematic, wondrous");
    }
  }, [open, mode, initial]);

  if (!open) return null;

  const handlePresetChange = (next: StylePreset) => {
    setPreset(next);
    if (next !== "custom") {
      setPalette(STYLE_PRESETS[next].palette);
      setLighting(STYLE_PRESETS[next].lighting);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = Date.now();
    const platform =
      aspectRatio === "9:16" ? "shorts" : aspectRatio === "1:1" ? "square" : "youtube";

    if (mode === "edit" && initial) {
      onSave({
        ...initial,
        title: title.trim(),
        description: description.trim(),
        aspectRatio,
        platform,
        styleBible: {
          preset,
          customStyle: preset === "custom" ? customStyle.trim() : undefined,
          palette: palette.trim(),
          lighting: lighting.trim(),
          tone: tone.trim(),
        },
        updatedAt: now,
      });
    } else {
      onSave({
        id: uid("proj"),
        title: title.trim(),
        description: description.trim(),
        idea: description.trim(),
        targetDurationSec: 30,
        platform,
        aspectRatio,
        styleBible: {
          preset,
          customStyle: preset === "custom" ? customStyle.trim() : undefined,
          palette: palette.trim(),
          lighting: lighting.trim(),
          tone: tone.trim(),
        },
        transition: "cut",
        assets: [],
        scenes: [],
        spendLedger: [],
        createdAt: now,
        updatedAt: now,
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d11] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                {mode === "edit" ? "Project & Style Bible" : "New Story Project"}
              </h2>
              <p className="text-xs text-zinc-400">
                Global visual rules stay locked across every generated shot
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Project Title *</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., The Midnight Chai Cart"
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Description / Logline</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="A brief summary of your animated short..."
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Aspect Ratio</span>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(ASPECT_RATIO_META) as AspectRatio[]).map((ar) => {
                const active = aspectRatio === ar;
                return (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => setAspectRatio(ar)}
                    className={`rounded-lg border p-2.5 text-left transition ${
                      active
                        ? "border-amber-500/60 bg-amber-500/10 text-amber-100"
                        : "border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/20"
                    }`}
                  >
                    <p className="text-xs font-semibold">{ASPECT_RATIO_META[ar].label}</p>
                    <p className="mt-0.5 text-[10px] text-zinc-500">
                      {ASPECT_RATIO_META[ar].platform}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Art Style Preset</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(Object.keys(STYLE_PRESETS) as StylePreset[]).map((key) => {
                const active = preset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handlePresetChange(key)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition ${
                      active
                        ? "border-amber-500/60 bg-amber-500/10 text-amber-200"
                        : "border-white/10 bg-zinc-950 text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                    }`}
                  >
                    {STYLE_PRESETS[key].label}
                  </button>
                );
              })}
            </div>
          </div>

          {preset === "custom" && (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">Custom Art Direction</span>
              <textarea
                rows={2}
                value={customStyle}
                onChange={(e) => setCustomStyle(e.target.value)}
                placeholder="Describe rendering medium, brushwork, camera feel, influences..."
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
              />
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">Locked Color Palette</span>
              <input
                type="text"
                value={palette}
                onChange={(e) => setPalette(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">Lighting Mood</span>
              <input
                type="text"
                value={lighting}
                onChange={(e) => setLighting(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Emotional Tone</span>
            <input
              type="text"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-xs font-medium text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            {mode === "edit" ? "Update Project" : "Create Project"}
          </button>
        </div>
      </form>
    </div>
  );
}
