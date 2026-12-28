"use client";

import React, { useEffect, useState } from "react";
import { Check, Plus, Sparkles, Trash2, Users, X } from "lucide-react";
import { scoreCharacterDetail } from "@/lib/avatar";
import { pickVoice } from "@/lib/consistency";
import { ASPECT_RATIO_META, getStyle, STYLE_PRESETS } from "@/lib/constants";
import { uid } from "@/lib/media";
import type { AspectRatio, GlobalCharacter, Project, ProjectAsset, StylePreset } from "@/lib/schemas";
import { loadVaultCharacters } from "@/lib/storage";
import type { ProjectTemplate } from "@/lib/templates";
import { StylePicker } from "./StylePicker";

interface ProjectModalProps {
  open: boolean;
  mode: "create" | "edit";
  initial?: Project;
  /** Starting values when a template was picked */
  template?: ProjectTemplate;
  onClose: () => void;
  /** Vault characters are copied into the project by the caller */
  onSave: (project: Project, vaultCast: GlobalCharacter[]) => void;
}

interface NewCharacter {
  key: string;
  name: string;
  description: string;
}

export function ProjectModal({
  open,
  mode,
  initial,
  template,
  onClose,
  onSave,
}: ProjectModalProps) {
  const editing = mode === "edit" && Boolean(initial);
  const blankTemplate = !template || template.id === "tpl-blank";
  const startPreset: StylePreset = editing ? initial!.styleBible.preset : template?.preset ?? "pixar-3d";
  const [title, setTitle] = useState(editing ? initial!.title : blankTemplate ? "" : template!.title);
  const [description, setDescription] = useState(
    editing ? initial!.description : template?.defaultIdea ?? ""
  );
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(
    editing ? initial!.aspectRatio : template?.aspectRatio ?? "9:16"
  );
  const [preset, setPreset] = useState<StylePreset>(startPreset);
  const [customStyle, setCustomStyle] = useState(
    editing ? initial!.styleBible.customStyle || "" : ""
  );
  const [palette, setPalette] = useState(
    editing ? initial!.styleBible.palette : getStyle(startPreset).palette
  );
  const [lighting, setLighting] = useState(
    editing ? initial!.styleBible.lighting : getStyle(startPreset).lighting
  );
  const [tone, setTone] = useState(
    editing ? initial!.styleBible.tone : template?.tone ?? "Warm, cinematic, wondrous"
  );

  // Cast chosen up front, so every scene of a new project starts from defined characters
  const [vault, setVault] = useState<GlobalCharacter[]>([]);
  const [castIds, setCastIds] = useState<string[]>([]);
  const [newCast, setNewCast] = useState<NewCharacter[]>([]);
  const creating = open && mode === "create";

  useEffect(() => {
    if (!creating) return;
    let active = true;
    loadVaultCharacters()
      .then((list) => active && setVault(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [creating]);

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
      }, []);
    } else {
      const cast = vault.filter((c) => castIds.includes(c.id));
      const taken = cast.map((c) => c.defaultVoice);
      const assets: ProjectAsset[] = newCast
        .filter((c) => c.name.trim())
        .map((c) => {
          const defaultVoice = pickVoice(c.name, c.description, taken);
          taken.push(defaultVoice);
          return {
            id: uid("asset"),
            name: c.name.trim(),
            category: "character" as const,
            description: c.description.trim(),
            mimeType: "image/png",
            hasBlob: false,
            defaultVoice,
            createdAt: now,
          };
        });
      onSave({
        id: uid("proj"),
        title: title.trim(),
        description: description.trim(),
        idea: description.trim(),
        targetDurationSec: template?.targetDurationSec ?? 30,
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
        assets,
        scenes: [],
        spendLedger: [],
        createdAt: now,
        updatedAt: now,
      }, cast);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-indigo-200/10 bg-[#0e0c21] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-indigo-200/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                {mode === "edit" ? "Project & Style Bible" : "New Story Project"}
              </h2>
              <p className="text-xs text-zinc-400">
                The style and cast you choose here are used in every shot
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

          <div className="space-y-2">
            <span className="text-xs font-medium text-zinc-300">Animation Style</span>
            <StylePicker value={preset} onChange={handlePresetChange} />
          </div>

          {mode === "create" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">Cast</span>
                <button
                  type="button"
                  onClick={() => setNewCast((prev) => [...prev, { key: uid("new"), name: "", description: "" }])}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10"
                >
                  <Plus className="h-3 w-3" />
                  New character
                </button>
              </div>
              <p className="text-[11px] text-zinc-400">
                Characters keep the same face, hair and clothes in every scene. You can also leave this empty and
                let the script create the cast.
              </p>

              {vault.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {vault.map((char) => {
                    const picked = castIds.includes(char.id);
                    return (
                      <button
                        key={char.id}
                        type="button"
                        aria-pressed={picked}
                        onClick={() =>
                          setCastIds((prev) => (picked ? prev.filter((id) => id !== char.id) : [...prev, char.id]))
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                          picked
                            ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                            : "border-white/10 bg-zinc-950 text-zinc-300 hover:border-white/25"
                        }`}
                      >
                        {picked ? <Check className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5 text-zinc-500" />}
                        {char.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {newCast.map((c) => {
                const update = (patch: Partial<NewCharacter>) =>
                  setNewCast((prev) => prev.map((n) => (n.key === c.key ? { ...n, ...patch } : n)));
                const { missing } = scoreCharacterDetail(c.description);
                return (
                  <div key={c.key} className="space-y-1.5 rounded-lg border border-white/10 bg-zinc-950 p-2.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        aria-label="Character name"
                        value={c.name}
                        onChange={(e) => update({ name: e.target.value })}
                        placeholder="Name"
                        maxLength={80}
                        className="w-full rounded-md border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Remove character"
                        onClick={() => setNewCast((prev) => prev.filter((n) => n.key !== c.key))}
                        className="rounded p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      aria-label="Character description"
                      value={c.description}
                      onChange={(e) => update({ description: e.target.value })}
                      placeholder="8-year-old girl, warm brown skin, long black braid, big eyes, saffron kurta, teal trousers, red scarf"
                      className="w-full rounded-md border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
                    />
                    {c.description.trim() && missing.length > 0 && (
                      <p className="text-[11px] text-amber-300">Still missing: {missing.join(", ")}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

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
