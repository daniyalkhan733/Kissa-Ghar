"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BookmarkPlus,
  Download,
  FolderOpen,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { assetToVaultCharacter, createAssetArt, vaultCharacterToAsset } from "@/lib/cast";
import { getStyle, TTS_VOICE_OPTIONS } from "@/lib/constants";
import { fileToDataUrl, triggerDownload, uid } from "@/lib/media";
import type {
  AssetCategory,
  GlobalCharacter,
  Project,
  ProjectAsset,
  StudioPreferences,
} from "@/lib/schemas";
import {
  assetBlobKey,
  buildVaultCharacterDescription,
  buildVaultExportJson,
  deleteBlob,
  deleteVaultCharacter,
  getBlob,
  getStorageModeInfo,
  loadVaultCharacters,
  parseImportedVaultJson,
  saveBlob,
  saveVaultCharacter,
  vaultBlobKey,
} from "@/lib/storage";
import { useToast } from "./ToastProvider";

interface AssetLibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  prefs: StudioPreferences;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
}

export function AssetThumb({
  asset,
  className = "h-24 w-full object-cover",
}: {
  asset: { id: string; name: string; hasBlob: boolean; previewUrl?: string; artUpdatedAt?: number };
  className?: string;
}) {
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | undefined>(undefined);

  const version = `${asset.id}:${asset.artUpdatedAt ?? 0}`;

  useEffect(() => {
    if (!asset.hasBlob) return;
    let active = true;
    let objectUrl: string | undefined;

    getBlob(assetBlobKey(asset.id)).then((blob) => {
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setBlobEntry({ id: version, url: objectUrl });
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset.id, asset.hasBlob, version]);

  const url = asset.hasBlob
    ? blobEntry?.id === version
      ? blobEntry.url
      : undefined
    : asset.previewUrl;

  if (!url) {
    return (
      <div className={`flex items-center justify-center bg-zinc-900 text-zinc-600 ${className}`}>
        <ImagePlus className="h-5 w-5" />
      </div>
    );
  }
  return <img src={url} alt={asset.name} className={className} />;
}

function VaultThumb({ char }: { char: GlobalCharacter }) {
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | undefined>(undefined);

  useEffect(() => {
    if (!char.hasBlob) return;
    let active = true;
    let obj: string | undefined;
    getBlob(vaultBlobKey(char.id)).then((blob) => {
      if (!active || !blob) return;
      obj = URL.createObjectURL(blob);
      setBlobEntry({ id: char.id, url: obj });
    });
    return () => {
      active = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [char.id, char.hasBlob]);

  const url = char.hasBlob
    ? blobEntry?.id === char.id
      ? blobEntry.url
      : undefined
    : char.previewUrl;

  if (!url) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-zinc-900 text-zinc-600">
        <Users className="h-5 w-5" />
      </div>
    );
  }
  return <img src={url} alt={char.name} className="h-full w-full object-cover" />;
}

export function AssetLibraryDrawer({
  open,
  onClose,
  project,
  prefs,
  onUpdateProject,
}: AssetLibraryDrawerProps) {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"project" | "vault">("project");

  // Project Asset Form
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<AssetCategory>("character");
  const [description, setDescription] = useState("");
  const [generating, setGenerating] = useState(false);

  // Global Character Vault State
  const [vaultChars, setVaultChars] = useState<GlobalCharacter[]>([]);
  const [vaultName, setVaultName] = useState("");
  const [vaultRole, setVaultRole] = useState("Lead Character");
  const [vaultAppearance, setVaultAppearance] = useState("");
  const [vaultOutfit, setVaultOutfit] = useState("");
  const [vaultPersonality, setVaultPersonality] = useState("");
  const [vaultCatchphrases, setVaultCatchphrases] = useState("");
  const [vaultVoice, setVaultVoice] = useState("Kore");
  const [vaultSaving, setVaultSaving] = useState(false);
  const vaultFileRef = useRef<HTMLInputElement>(null);
  const vaultImportRef = useRef<HTMLInputElement>(null);

  const storageInfo = getStorageModeInfo();

  useEffect(() => {
    if (open) {
      loadVaultCharacters().then(setVaultChars).catch(() => {});
    }
  }, [open]);

  if (!open) return null;

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;

    const added: ProjectAsset[] = [];
    for (const file of files) {
      const id = uid("asset");
      await saveBlob(assetBlobKey(id), file, file.type || "image/png");
      const previewUrl = await fileToDataUrl(file);
      added.push({
        id,
        name: name.trim() || file.name.replace(/\.[^.]+$/, ""),
        category,
        description: description.trim() || `Reference ${category} uploaded for visual consistency.`,
        mimeType: file.type || "image/png",
        hasBlob: true,
        previewUrl: previewUrl.length < 120000 ? previewUrl : undefined,
        createdAt: Date.now(),
      });
    }

    onUpdateProject((prev) => ({ ...prev, assets: [...added, ...prev.assets] }));
    setName("");
    setDescription("");
    e.target.value = "";
    pushToast({ kind: "success", title: `Added ${added.length} asset${added.length > 1 ? "s" : ""}` });
  };

  const handleGenerateSheet = async () => {
    if (!name.trim() || !description.trim()) {
      pushToast({
        kind: "error",
        title: "Name and description required",
        message: "Describe the character or asset before generating.",
      });
      return;
    }

    setGenerating(true);
    try {
      const art = await createAssetArt({
        name: name.trim(),
        category,
        description: description.trim(),
        styleBible: project.styleBible,
        aspectRatio: project.aspectRatio,
        prefs,
      });
      const id = uid("asset");
      await saveBlob(assetBlobKey(id), art.blob, art.mimeType);

      const newAsset: ProjectAsset = {
        id,
        name: name.trim(),
        category,
        description: description.trim(),
        mimeType: art.mimeType,
        hasBlob: true,
        artStyle: art.artStyle,
        artSource: art.artSource,
        createdAt: Date.now(),
      };

      onUpdateProject((prev) => ({ ...prev, assets: [newAsset, ...prev.assets] }));
      setName("");
      setDescription("");
      pushToast({
        kind: "success",
        title: `${newAsset.name} is ready`,
        message: `${getStyle(project.styleBible.preset).label} style`,
      });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Artwork not created",
        message: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveAssetToVault = async (asset: ProjectAsset) => {
    const newChar = await assetToVaultCharacter(asset, prefs.ttsVoice);

    await saveVaultCharacter(newChar);
    setVaultChars((prev) => [newChar, ...prev]);
    pushToast({
      kind: "success",
      title: `Saved "${asset.name}" to Character Vault`,
      message: "Pick it in the Cast list of any new project.",
    });
  };

  const handleDeleteAsset = async (asset: ProjectAsset) => {
    if (asset.hasBlob) await deleteBlob(assetBlobKey(asset.id));
    onUpdateProject((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== asset.id),
      scenes: prev.scenes.map((s) => ({
        ...s,
        referenceAssetIds: s.referenceAssetIds.filter((id) => id !== asset.id),
        startFrameAssetId: s.startFrameAssetId === asset.id ? undefined : s.startFrameAssetId,
        endFrameAssetId: s.endFrameAssetId === asset.id ? undefined : s.endFrameAssetId,
      })),
    }));
  };

  const handleCreateVaultChar = async (withAiImage: boolean) => {
    if (!vaultName.trim()) {
      pushToast({ kind: "error", title: "Enter a character name" });
      return;
    }

    setVaultSaving(true);
    try {
      const id = uid("char");
      let hasBlob = false;
      let mimeType = "image/png";
      let art: Partial<GlobalCharacter> = {};

      const draftDesc = [
        vaultAppearance && `Appearance: ${vaultAppearance}`,
        vaultOutfit && `Outfit: ${vaultOutfit}`,
        vaultPersonality && `Personality: ${vaultPersonality}`,
      ]
        .filter(Boolean)
        .join(". ");

      if (withAiImage) {
        try {
          const made = await createAssetArt({
            name: vaultName.trim(),
            category: "character",
            description: draftDesc || `${vaultName} animated character`,
            styleBible: project.styleBible,
            prefs,
          });
          await saveBlob(vaultBlobKey(id), made.blob, made.mimeType);
          mimeType = made.mimeType;
          hasBlob = true;
          art = { artStyle: made.artStyle, artSource: made.artSource };
        } catch (err) {
          pushToast({
            kind: "error",
            title: "Saved without a picture",
            message: err instanceof Error ? err.message : "The artwork could not be created.",
          });
        }
      }

      const char: GlobalCharacter = {
        id,
        name: vaultName.trim(),
        role: vaultRole.trim() || "Character",
        appearance: vaultAppearance.trim(),
        outfit: vaultOutfit.trim(),
        personality: vaultPersonality.trim(),
        catchphrases: vaultCatchphrases.trim(),
        defaultVoice: vaultVoice,
        ...art,
        mimeType,
        hasBlob,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      await saveVaultCharacter(char);
      setVaultChars((prev) => [char, ...prev]);
      setVaultName("");
      setVaultAppearance("");
      setVaultOutfit("");
      setVaultPersonality("");
      setVaultCatchphrases("");
      pushToast({
        kind: "success",
        title: `Saved "${char.name}" globally`,
        message: "Reusable across every project",
      });
    } finally {
      setVaultSaving(false);
    }
  };

  const handleVaultImageUpload = async (char: GlobalCharacter, file?: File) => {
    if (!file) return;
    await saveBlob(vaultBlobKey(char.id), file, file.type || "image/png");
    const updated: GlobalCharacter = {
      ...char,
      hasBlob: true,
      mimeType: file.type || "image/png",
      artStyle: undefined,
      artSource: undefined,
      updatedAt: Date.now(),
    };
    await saveVaultCharacter(updated);
    setVaultChars((prev) => prev.map((c) => (c.id === char.id ? updated : c)));
    pushToast({ kind: "success", title: `Updated portrait for ${char.name}` });
  };

  const handleImportCharToProject = async (char: GlobalCharacter) => {
    const newAsset = await vaultCharacterToAsset(char);

    onUpdateProject((prev) => ({ ...prev, assets: [newAsset, ...prev.assets] }));
    pushToast({
      kind: "success",
      title: `Added "${char.name}" to ${project.title}`,
      message: "Same definition, look and voice.",
    });
  };

  const handleImportVaultJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = parseImportedVaultJson(await file.text());
      for (const c of imported) {
        await saveVaultCharacter(c);
      }
      setVaultChars((prev) => [...imported, ...prev]);
      pushToast({ kind: "success", title: `Imported ${imported.length} character(s)` });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Vault import failed",
        message: err instanceof Error ? err.message : "Invalid JSON",
      });
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-indigo-200/10 bg-[#0e0c21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-indigo-200/10 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Characters & Assets</h2>
            <p className="text-xs text-zinc-400">
              Project library & global reusable Character Vault
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close asset library"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Tabs */}
        <div className="flex gap-1 border-b border-white/10 bg-zinc-950/60 px-5 py-2">
          <button
            onClick={() => setTab("project")}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "project"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
            }`}
          >
            Project Assets ({project.assets.length})
          </button>
          <button
            onClick={() => setTab("vault")}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === "vault"
                ? "bg-emerald-500 text-zinc-950"
                : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Character Vault ({vaultChars.length})
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {tab === "project" ? (
            <>
              <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-950/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Add Reference Asset
                  </h3>
                  <span className="text-[10px] text-zinc-500">
                    Characters • Locations • Props • Style
                  </span>
                </div>

                {/* Visible Category Picker Pills */}
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "character", label: "Character" },
                      { id: "location", label: "Location" },
                      { id: "prop", label: "Prop" },
                      { id: "style", label: "Style Ref" },
                      { id: "frame", label: "Keyframe" },
                    ] as Array<{ id: AssetCategory; label: string }>
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        category === cat.id
                          ? "border-[#fcac20]/60 bg-[#fcac20]/15 text-[#fcac20]"
                          : "border-white/10 bg-zinc-900 text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    category === "location"
                      ? "Location name (e.g., Old Lantern Alley, Monsoon Rooftop)"
                      : category === "prop"
                        ? "Prop name (e.g., Golden Clay Lamp, Brass Key)"
                        : category === "style"
                          ? "Style ref name (e.g., Warm Watercolor Dusk)"
                          : category === "frame"
                            ? "Keyframe name (e.g., Opening Establishing Shot)"
                            : "Character name (e.g., Noor, Meera, Baba Rehmat)"
                  }
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    category === "character"
                      ? "Age and build, skin tone, face, hair style and colour, each piece of clothing with its colour, accessories"
                      : "Materials, colours, shape, lighting"
                  }
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGenerateSheet}
                    disabled={generating}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
                  >
                    {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {prefs.generationMode === "free" ? "Create Art ($0)" : "Create HD Sheet (paid)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload Image
                  </button>
                  <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleUpload} className="hidden" />
                </div>
              </div>

              {project.assets.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/15 py-12 text-center">
                  <ImagePlus className="h-8 w-8 text-zinc-600" />
                  <p className="mt-2 text-sm font-medium text-zinc-300">No project assets yet</p>
                  <p className="mt-1 max-w-xs text-xs text-zinc-500">
                    Upload pictures, create character sheets, or pull reusable characters from the{" "}
                    <button onClick={() => setTab("vault")} className="text-emerald-400 underline">
                      Character Vault
                    </button>
                    .
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {project.assets.map((asset) => (
                    <div key={asset.id} className="group overflow-hidden rounded-xl border border-white/10 bg-zinc-950">
                      <div className="relative h-28 w-full overflow-hidden bg-zinc-900">
                        <AssetThumb asset={asset} className="h-full w-full object-cover" />
                        <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium uppercase text-amber-300 backdrop-blur">
                          {asset.category}
                        </span>
                        <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
                          <button
                            onClick={() => handleSaveAssetToVault(asset)}
                            className="rounded-md bg-black/75 p-1 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                            title="Save to Global Character Vault (reuse in any project)"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteAsset(asset)}
                            className="rounded-md bg-black/75 p-1 text-zinc-300 hover:bg-rose-600 hover:text-white"
                            title="Delete asset"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="p-2.5">
                        <p className="truncate text-xs font-semibold text-zinc-100">{asset.name}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-500">{asset.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Hint linking to Locations / Props / Style Refs */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200/10 bg-[#141130]/80 px-3.5 py-2.5 text-[11px] text-indigo-200/75">
                <span>
                  Need to add a <strong className="text-white">Location, Prop, or Style Ref</strong>?
                </span>
                <button
                  type="button"
                  onClick={() => setTab("project")}
                  className="shrink-0 font-semibold text-[#fcac20] hover:underline"
                >
                  Open Project Assets →
                </button>
              </div>

              {/* Create Detailed Global Character */}
              <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    New Detailed Character (Global)
                  </h3>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => vaultImportRef.current?.click()}
                      className="rounded border border-white/10 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/10"
                      title="Import Cast JSON"
                    >
                      <Upload className="inline h-3 w-3 mr-1" />
                      Import
                    </button>
                    {vaultChars.length > 0 && (
                      <button
                        onClick={() =>
                          triggerDownload(
                            new Blob([buildVaultExportJson(vaultChars)], { type: "application/json" }),
                            `kissa-ghar-cast-vault.json`
                          )
                        }
                        className="rounded border border-white/10 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/10"
                        title="Export Cast JSON"
                      >
                        <Download className="inline h-3 w-3 mr-1" />
                        Export
                      </button>
                    )}
                    <input
                      ref={vaultImportRef}
                      type="file"
                      accept="application/json"
                      onChange={handleImportVaultJson}
                      className="hidden"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={vaultName}
                    onChange={(e) => setVaultName(e.target.value)}
                    placeholder="Name (e.g., Noor, Meera, Arjun)"
                    className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={vaultRole}
                    onChange={(e) => setVaultRole(e.target.value)}
                    placeholder="Role (e.g., Lead, Mentor, Sidekick)"
                    className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>

                <textarea
                  rows={2}
                  value={vaultAppearance}
                  onChange={(e) => setVaultAppearance(e.target.value)}
                  placeholder="Appearance (face, hair, age, eyes, skin tone, colors...)"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={vaultOutfit}
                  onChange={(e) => setVaultOutfit(e.target.value)}
                  placeholder="Outfit & props (traditional dress, shawl, lamp, satchel...)"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={vaultPersonality}
                  onChange={(e) => setVaultPersonality(e.target.value)}
                  placeholder="Personality / speaking vibe (gentle, curious, witty, bold...)"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={vaultCatchphrases}
                  onChange={(e) => setVaultCatchphrases(e.target.value)}
                  placeholder="Catchphrase or signature line (optional)"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
                />

                <div className="grid grid-cols-1 gap-2">
                  <select
                    value={vaultVoice}
                    onChange={(e) => setVaultVoice(e.target.value)}
                    className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100"
                  >
                    {TTS_VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={() => handleCreateVaultChar(true)}
                    disabled={vaultSaving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    {vaultSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Save + Generate Art
                  </button>
                  <button
                    onClick={() => handleCreateVaultChar(false)}
                    disabled={vaultSaving}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-60"
                  >
                    Save Profile Only
                  </button>
                </div>
              </div>

              {/* Saved Global Characters */}
              {vaultChars.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 py-10 text-center text-xs text-zinc-500">
                  Your global cast vault is empty. Save characters here to reuse across every new project!
                </div>
              ) : (
                <div className="space-y-3">
                  {vaultChars.map((char) => (
                    <div
                      key={char.id}
                      className="flex gap-3 rounded-xl border border-white/10 bg-zinc-950 p-3"
                    >
                      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                        <VaultThumb char={char} />
                        <label
                          className="absolute bottom-1 right-1 cursor-pointer rounded bg-black/75 p-1 text-zinc-200 hover:bg-emerald-600"
                          title="Replace portrait image"
                        >
                          <Upload className="h-3 w-3" />
                          <input
                            ref={vaultFileRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleVaultImageUpload(char, e.target.files?.[0])}
                          />
                        </label>
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-zinc-100">{char.name}</p>
                            <p className="text-[10px] text-emerald-400">
                              {char.role} • 🔊 {char.defaultVoice}
                            </p>
                          </div>
                          <button
                            onClick={async () => {
                              await deleteVaultCharacter(char.id);
                              setVaultChars((prev) => prev.filter((c) => c.id !== char.id));
                            }}
                            className="text-zinc-500 hover:text-rose-400"
                            title="Delete from Vault"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="line-clamp-2 text-[11px] text-zinc-400">
                          {buildVaultCharacterDescription(char)}
                        </p>
                        <button
                          onClick={() => handleImportCharToProject(char)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500 hover:text-zinc-950"
                        >
                          <Plus className="h-3 w-3" />
                          Add to &ldquo;{project.title}&rdquo;
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Storage Folder Indicator Footer */}
        <div className="flex items-center justify-between border-t border-white/10 bg-zinc-950 px-5 py-2.5 text-[10px] text-zinc-400">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate font-mono">{storageInfo.location}</span>
          </span>
          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
            {{ disk: "Disk Folder", cloud: "Online", browser: "This Browser" }[storageInfo.mode]}
          </span>
        </div>
      </aside>
    </div>
  );
}
