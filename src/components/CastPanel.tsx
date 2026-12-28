"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, ImagePlus, Loader2, RefreshCw, SlidersHorizontal, Sparkles, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { listUndrawnDetails, scoreCharacterDetail } from "@/lib/avatar";
import { getAvatar, refreshAssetArt } from "@/lib/cast";
import { auditConsistency } from "@/lib/consistency";
import { buildStyleSummary, getStyle, TTS_VOICE_OPTIONS } from "@/lib/constants";
import { AvatarSpecSchema, type AvatarSpec, type Project, type ProjectAsset, type StudioPreferences } from "@/lib/schemas";
import { AssetThumb } from "./AssetLibraryDrawer";
import { useToast } from "./ToastProvider";

interface CastPanelProps {
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onOpenAssetLibrary: () => void;
}

const FIELD =
  "rounded-md border border-white/10 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none";
const BUTTON =
  "inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-50";

/** Every character of the project: how fully it is defined, how it looks, and what to fix. */
export function CastPanel({ project, prefs, onUpdateProject, onOpenAssetLibrary }: CastPanelProps) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState<string[]>([]);
  const [editingLook, setEditingLook] = useState<string | null>(null);
  const free = prefs.generationMode === "free";
  const style = getStyle(project.styleBible.preset);
  const characters = project.assets.filter((a) => a.category === "character");
  const issues = auditConsistency(project, prefs.generationMode).filter((i) => i.level === "fix" && !i.sceneId);
  const sceneIssues = auditConsistency(project, prefs.generationMode).filter((i) => i.sceneId || !i.assetId);

  const patchAsset = (id: string, patch: Partial<ProjectAsset>) =>
    onUpdateProject((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));

  /** Uploaded pictures are the user's own, so they are only replaced after a clear yes. */
  const refreshLooks = async (list: ProjectAsset[]) => {
    const uploaded = list.filter((a) => a.hasBlob && !a.artSource);
    if (
      uploaded.length &&
      !window.confirm(`This replaces the current picture of ${uploaded.map((a) => a.name).join(", ")}. Continue?`)
    ) {
      return;
    }
    setBusy((prev) => [...prev, ...list.map((a) => a.id)]);
    const failed: string[] = [];
    let reason = "";
    for (const asset of list) {
      try {
        patchAsset(asset.id, await refreshAssetArt(project, asset, prefs));
      } catch (err) {
        failed.push(asset.name);
        reason = err instanceof Error ? err.message : "Please try again.";
      }
      setBusy((prev) => prev.filter((id) => id !== asset.id));
    }
    if (failed.length) pushToast({ kind: "error", title: `No new look for ${failed.join(", ")}`, message: reason });
    else pushToast({ kind: "success", title: list.length === 1 ? `${list[0].name} is ready` : "The whole cast is ready", message: `${style.label} style` });
  };

  const saveDescription = async (asset: ProjectAsset, description: string) => {
    const next = description.trim();
    if (next === asset.description.trim()) return;
    const hasArt = asset.hasBlob || Boolean(asset.previewUrl);
    patchAsset(asset.id, { description: next, artOutdated: hasArt });
    // The $0 sheet costs nothing to redraw, so it always follows the text
    if (free && asset.artSource === "local") await refreshLooks([{ ...asset, description: next }]);
  };

  const addDetail = async (asset: ProjectAsset) => {
    setBusy((prev) => [...prev, asset.id]);
    try {
      const res = await apiFetch<{ appearance: string; outfit: string; personality: string }>("/api/assets/enhance", {
        apiKey: prefs.apiKey,
        body: {
          kind: "character",
          name: asset.name,
          appearance: asset.description.slice(0, 1500),
          outfit: "",
          styleSummary: buildStyleSummary(project).slice(0, 4000),
          textModel: prefs.textModel,
        },
      });
      if (!res.ok || !res.data) throw new Error(res.error?.message || "Please try again.");
      const { appearance, outfit, personality } = res.data;
      await saveDescription(
        asset,
        [appearance && `Appearance: ${appearance}`, outfit && `Outfit: ${outfit}`, personality && `Personality: ${personality}`]
          .filter(Boolean)
          .join(" ")
      );
      pushToast({ kind: "success", title: `${asset.name} now has more detail`, message: "Check the text and change anything you like." });
    } catch (err) {
      pushToast({ kind: "error", title: "Detail not added", message: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setBusy((prev) => prev.filter((id) => id !== asset.id));
    }
  };

  const saveLook = async (asset: ProjectAsset, avatar: AvatarSpec | undefined) => {
    patchAsset(asset.id, { avatar });
    setEditingLook(null);
    if (free && (asset.artSource === "local" || !asset.hasBlob)) await refreshLooks([{ ...asset, avatar }]);
  };

  const needArt = characters.filter((c) => issues.some((i) => i.assetId === c.id && !/missing/.test(i.message)));
  const noArt = characters.filter((c) => !c.hasBlob && !c.previewUrl);
  const toRefresh = [...new Set([...needArt, ...noArt])];

  return (
    <section className="rounded-2xl border border-white/10 bg-[#101014] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Cast ({characters.length})</h2>
            <p className="text-xs text-zinc-400">
              Drawn in {style.label} style. Each definition is locked into every scene.
            </p>
          </div>
        </div>
        {toRefresh.length > 0 && (
          <button
            type="button"
            onClick={() => refreshLooks(toRefresh)}
            disabled={busy.length > 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy.length > 0 ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {free ? `Draw ${toRefresh.length} looks ($0)` : `Create ${toRefresh.length} HD sheets (paid)`}
          </button>
        )}
      </div>

      {characters.length === 0 ? (
        <button
          type="button"
          onClick={onOpenAssetLibrary}
          className="mt-4 w-full rounded-lg border border-dashed border-white/15 py-6 text-xs text-zinc-400 hover:border-emerald-500/40 hover:text-emerald-300"
        >
          Add your characters in the Asset Library, or generate a script to create them
        </button>
      ) : (
        <div className="mt-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          {characters.map((asset) => {
            const { score, missing } = scoreCharacterDetail(asset.description);
            const own = issues.filter((i) => i.assetId === asset.id && !/description is missing/.test(i.message));
            const undrawn = free ? listUndrawnDetails(asset.name, asset.description) : [];
            const isBusy = busy.includes(asset.id);
            const hasArt = asset.hasBlob || Boolean(asset.previewUrl);
            return (
              <article key={asset.id} className="overflow-hidden rounded-xl border border-white/10 bg-zinc-950">
                <div className="relative h-44 w-full bg-zinc-900">
                  <AssetThumb asset={asset} className="h-full w-full object-contain" />
                  {isBusy && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                      <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                    </div>
                  )}
                </div>
                <div className="space-y-2.5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-zinc-100">{asset.name}</p>
                    <select
                      aria-label={`Voice of ${asset.name}`}
                      value={asset.defaultVoice || prefs.ttsVoice}
                      onChange={(e) => patchAsset(asset.id, { defaultVoice: e.target.value })}
                      className={FIELD}
                    >
                      {TTS_VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <textarea
                    key={asset.description}
                    rows={3}
                    aria-label={`Definition of ${asset.name}`}
                    defaultValue={asset.description}
                    onBlur={(e) => saveDescription(asset, e.target.value)}
                    className={`w-full leading-relaxed ${FIELD}`}
                  />

                  <p className={`flex items-start gap-1.5 text-[11px] ${missing.length ? "text-amber-300" : "text-emerald-300"}`}>
                    {missing.length ? (
                      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />
                    )}
                    {missing.length ? `Detail ${score}/100. Missing: ${missing.join(", ")}` : `Detail ${score}/100. Fully defined`}
                  </p>
                  {own.map((i) => (
                    <p key={i.message} className="flex items-start gap-1.5 text-[11px] text-amber-300">
                      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                      {i.message.replace(`${asset.name}: `, "")}
                    </p>
                  ))}

                  {undrawn.length > 0 && (
                    <p className="text-[11px] text-zinc-400">
                      Not drawn in $0 clips: {undrawn.join(", ")}. Paid Omni is told about everything.
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={BUTTON} disabled={isBusy} onClick={() => addDetail(asset)}>
                      <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                      Add detail with AI
                    </button>
                    <button type="button" className={BUTTON} disabled={isBusy} onClick={() => refreshLooks([asset])}>
                      {hasArt ? <RefreshCw className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />}
                      {free ? (hasArt ? "Redraw look ($0)" : "Draw look ($0)") : hasArt ? "New HD sheet (paid)" : "HD sheet (paid)"}
                    </button>
                    <button
                      type="button"
                      className={BUTTON}
                      aria-expanded={editingLook === asset.id}
                      onClick={() => setEditingLook(editingLook === asset.id ? null : asset.id)}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Adjust look
                    </button>
                  </div>

                  {editingLook === asset.id && <LookEditor asset={asset} onSave={(avatar) => saveLook(asset, avatar)} />}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {sceneIssues.length > 0 && characters.length > 0 && (
        <ul className="mt-4 space-y-1 border-t border-white/10 pt-3 text-[11px] text-amber-300">
          {sceneIssues.map((i) => (
            <li key={i.message}>{i.message}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

const CHOICES: Array<{ key: keyof AvatarSpec; label: string; options: string[] }> = [
  { key: "creature", label: "Kind", options: ["human", "robot", "flyer", "bird", "quadruped", "fish"] },
  { key: "build", label: "Build", options: ["child", "slim", "average", "large"] },
  { key: "hairStyle", label: "Hair", options: ["bald", "short", "spiky", "long", "bob", "bun", "braid", "curly", "sides"] },
  { key: "facialHair", label: "Facial hair", options: ["none", "mustache", "handlebar", "beard", "long-beard"] },
  { key: "eyewear", label: "Eyewear", options: ["none", "glasses", "sunglasses"] },
  { key: "headwear", label: "Headwear", options: ["none", "cap", "turban", "hood", "crown", "hat"] },
  { key: "topStyle", label: "Clothing", options: ["tshirt", "shirt", "kurta", "hoodie", "jacket", "suit", "dress", "saree", "armor"] },
];
const COLOR_KEYS: Array<{ key: keyof AvatarSpec; label: string }> = [
  { key: "skin", label: "Skin" },
  { key: "eyeColor", label: "Eyes" },
  { key: "hairColor", label: "Hair" },
  { key: "headwearColor", label: "Headwear" },
  { key: "topColor", label: "Clothing" },
  { key: "topAccentColor", label: "Trim" },
  { key: "bottomColor", label: "Trousers" },
  { key: "shoeColor", label: "Shoes" },
  { key: "accessoryColor", label: "Accessory" },
];
const ACCESSORIES: AvatarSpec["accessories"] = ["chain", "scarf", "cape", "backpack", "tie", "lanyard", "tilak", "bindi", "earrings", "mug"];

/** Corrects the look read from the description. It is used in every $0 clip. */
function LookEditor({ asset, onSave }: { asset: ProjectAsset; onSave: (avatar: AvatarSpec | undefined) => void }) {
  const [draft, setDraft] = useState<AvatarSpec>(() => getAvatar(asset));
  const set = (key: keyof AvatarSpec, value: unknown) => setDraft((prev) => AvatarSpecSchema.parse({ ...prev, [key]: value }));
  return (
    <div className="space-y-3 rounded-lg border border-white/10 bg-[#101014] p-3">
      <p className="text-[11px] text-zinc-400">
        Read from the description. Changes here apply to $0 clips and $0 sheets. Paid Omni follows the description
        and the HD sheet.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {CHOICES.map(({ key, label, options }) => (
          <label key={key} className="space-y-1">
            <span className="text-[11px] text-zinc-400">{label}</span>
            <select value={String(draft[key])} onChange={(e) => set(key, e.target.value)} className={`w-full ${FIELD}`}>
              {options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="flex items-end gap-2 pb-1.5 text-xs text-zinc-200">
          <input type="checkbox" checked={draft.mask} onChange={(e) => set("mask", e.target.checked)} />
          Mask
        </label>
        <label className="flex items-end gap-2 pb-1.5 text-xs text-zinc-200">
          <input
            type="checkbox"
            checked={Boolean(draft.vestColor)}
            onChange={(e) => set("vestColor", e.target.checked ? "#7f1d1d" : undefined)}
          />
          Vest
          {draft.vestColor && (
            <input
              type="color"
              aria-label="Vest colour"
              value={draft.vestColor}
              onChange={(e) => set("vestColor", e.target.value)}
              className="h-5 w-6 cursor-pointer rounded border border-white/15 bg-transparent"
            />
          )}
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        {COLOR_KEYS.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-1.5 text-[11px] text-zinc-300">
            <input
              type="color"
              value={String(draft[key])}
              onChange={(e) => set(key, e.target.value)}
              className="h-6 w-6 cursor-pointer rounded border border-white/15 bg-transparent"
            />
            {label}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {ACCESSORIES.map((name) => (
          <label key={name} className="flex items-center gap-1.5 text-[11px] text-zinc-300">
            <input
              type="checkbox"
              checked={draft.accessories.includes(name)}
              onChange={(e) =>
                set("accessories", e.target.checked ? [...draft.accessories, name] : draft.accessories.filter((a) => a !== name))
              }
            />
            {name}
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onSave(draft)}
          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Save look
        </button>
        {asset.avatar && (
          <button type="button" className={BUTTON} onClick={() => onSave(undefined)}>
            Follow the description again
          </button>
        )}
      </div>
    </div>
  );
}
