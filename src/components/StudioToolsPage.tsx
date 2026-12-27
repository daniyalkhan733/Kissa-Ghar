"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Copy,
  Cpu,
  Download,
  Gauge,
  Globe2,
  ImagePlus,
  Layers,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { buildStyleSummary, TTS_VOICE_OPTIONS } from "@/lib/constants";
import { base64ToBlob, fileToDataUrl, nowMs, triggerDownload, uid } from "@/lib/media";
import type {
  AssetCategory,
  GlobalCharacter,
  Project,
  ProjectAsset,
  SitcomRigId,
  StudioPreferences,
  WorldAsset,
  WorldAssetKind,
} from "@/lib/schemas";
import {
  assetBlobKey,
  buildVaultCharacterDescription,
  buildVaultExportJson,
  buildWorldAssetDescription,
  buildWorldExportJson,
  deleteBlob,
  deleteVaultCharacter,
  deleteWorldAsset,
  getBlob,
  loadVaultCharacters,
  loadWorldAssets,
  parseImportedVaultJson,
  parseImportedWorldJson,
  saveBlob,
  saveVaultCharacter,
  saveWorldAsset,
  vaultBlobKey,
  worldBlobKey,
} from "@/lib/storage";
import { AssetThumb } from "./AssetLibraryDrawer";
import { StudioSettingsPage } from "./StudioSettingsPage";
import { useToast } from "./ToastProvider";
import { UsagePanelBody } from "./UsageModal";

export type StudioToolsTab = "assets" | "characters" | "world" | "settings" | "usage";

interface StudioToolsPageProps {
  tab: StudioToolsTab;
  onChangeTab: (tab: StudioToolsTab) => void;
  project?: Project;
  prefs: StudioPreferences;
  hasEnvKey: boolean;
  onChangePrefs: (next: StudioPreferences) => void;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
}

function RemoteBlobThumb({
  blobKey,
  hasBlob,
  previewUrl,
  alt,
  fallbackIcon,
  cacheBust,
}: {
  blobKey: string;
  hasBlob: boolean;
  previewUrl?: string;
  alt: string;
  fallbackIcon: React.ReactNode;
  cacheBust?: number;
}) {
  const token = `${blobKey}:${cacheBust ?? 0}`;
  const [entry, setEntry] = useState<{ token: string; url: string } | undefined>(undefined);

  useEffect(() => {
    if (!hasBlob) return;
    let active = true;
    let obj: string | undefined;
    getBlob(blobKey).then((blob) => {
      if (!active || !blob) return;
      obj = URL.createObjectURL(blob);
      setEntry({ token, url: obj });
    });
    return () => {
      active = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [blobKey, hasBlob, token]);

  const url = hasBlob ? (entry?.token === token ? entry.url : undefined) : previewUrl;
  if (!url) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#141130] text-indigo-200/35">
        {fallbackIcon}
      </div>
    );
  }
  return <img src={url} alt={alt} className="h-full w-full object-cover" />;
}

const TOOL_TABS: Array<{
  id: StudioToolsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "assets", label: "Project Assets", icon: Layers },
  { id: "characters", label: "Character Vault", icon: Users },
  { id: "world", label: "World Bible", icon: Globe2 },
  { id: "settings", label: "Models & Settings", icon: Cpu },
  { id: "usage", label: "Usage & Quotas", icon: Gauge },
];

export function StudioToolsPage({
  tab,
  onChangeTab,
  project,
  prefs,
  hasEnvKey,
  onChangePrefs,
  onUpdateProject,
}: StudioToolsPageProps) {
  const { pushToast } = useToast();
  const isSitcomProject = project?.styleBible.preset === "office-sitcom";

  // Global lists
  const [vaultChars, setVaultChars] = useState<GlobalCharacter[]>([]);
  const [worldItems, setWorldItems] = useState<WorldAsset[]>([]);

  useEffect(() => {
    loadVaultCharacters().then(setVaultChars).catch(() => {});
    loadWorldAssets().then(setWorldItems).catch(() => {});
  }, []);

  // --- Project Assets tab state ---
  const [assetFilter, setAssetFilter] = useState<AssetCategory | "all">("all");
  const [assetQuery, setAssetQuery] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<AssetCategory>("location");
  const [description, setDescription] = useState("");
  const [generatingAsset, setGeneratingAsset] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // --- Character Vault tab state ---
  const [charQuery, setCharQuery] = useState("");
  const [vaultName, setVaultName] = useState("");
  const [vaultRole, setVaultRole] = useState("Lead Character");
  const [vaultAppearance, setVaultAppearance] = useState("");
  const [vaultOutfit, setVaultOutfit] = useState("");
  const [vaultPersonality, setVaultPersonality] = useState("");
  const [vaultCatchphrases, setVaultCatchphrases] = useState("");
  const [vaultVoice, setVaultVoice] = useState(prefs.ttsVoice || "Kore");
  const [vaultRig, setVaultRig] = useState<SitcomRigId | "">("");
  const [editingCharId, setEditingCharId] = useState<string | null>(null);
  const [vaultSaving, setVaultSaving] = useState(false);
  const [vaultEnhancing, setVaultEnhancing] = useState(false);
  const [vaultArtBusyId, setVaultArtBusyId] = useState<string | null>(null);
  const vaultImportRef = useRef<HTMLInputElement>(null);

  // --- World Bible (Global Locations / Props / Styles) state ---
  const [worldFilter, setWorldFilter] = useState<WorldAssetKind | "all">("all");
  const [worldQuery, setWorldQuery] = useState("");
  const [wName, setWName] = useState("");
  const [wKind, setWKind] = useState<WorldAssetKind>("location");
  const [wSetting, setWSetting] = useState("");
  const [wAtmosphere, setWAtmosphere] = useState("");
  const [wLighting, setWLighting] = useState("");
  const [wPalette, setWPalette] = useState("");
  const [wNotes, setWNotes] = useState("");
  const [editingWorldId, setEditingWorldId] = useState<string | null>(null);
  const [worldSaving, setWorldSaving] = useState(false);
  const [worldEnhancing, setWorldEnhancing] = useState(false);
  const [worldArtBusyId, setWorldArtBusyId] = useState<string | null>(null);
  const worldImportRef = useRef<HTMLInputElement>(null);

  const filteredProjectAssets = useMemo(() => {
    const list = project?.assets ?? [];
    const q = assetQuery.trim().toLowerCase();
    return list.filter((a) => {
      if (assetFilter !== "all" && a.category !== assetFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [project?.assets, assetFilter, assetQuery]);

  const filteredChars = useMemo(() => {
    const q = charQuery.trim().toLowerCase();
    if (!q) return vaultChars;
    return vaultChars.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.appearance.toLowerCase().includes(q)
    );
  }, [vaultChars, charQuery]);

  const filteredWorld = useMemo(() => {
    const q = worldQuery.trim().toLowerCase();
    return worldItems.filter((w) => {
      if (worldFilter !== "all" && w.kind !== worldFilter) return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.setting.toLowerCase().includes(q) ||
        w.atmosphere.toLowerCase().includes(q)
      );
    });
  }, [worldItems, worldFilter, worldQuery]);

  const handleUploadProjectAsset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!project) return;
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
        description: description.trim() || `Uploaded ${category} reference`,
        mimeType: file.type || "image/png",
        hasBlob: true,
        previewUrl: previewUrl.length < 140000 ? previewUrl : undefined,
        createdAt: nowMs(),
      });
    }
    onUpdateProject((prev) => ({ ...prev, assets: [...added, ...prev.assets] }));
    setName("");
    setDescription("");
    e.target.value = "";
    pushToast({ kind: "success", title: `Added ${added.length} asset(s) to project` });
  };

  const handleGenerateProjectAsset = async () => {
    if (!project) return;
    if (!name.trim() || description.trim().length < 5) {
      pushToast({ kind: "error", title: "Enter a name and short description" });
      return;
    }
    setGeneratingAsset(true);
    try {
      const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/generate", {
        apiKey: prefs.apiKey,
        body: {
          name: name.trim(),
          category,
          description: description.trim(),
          styleSummary: buildStyleSummary(project),
          aspectRatio: category === "location" ? project.aspectRatio : "1:1",
          mode: prefs.generationMode,
          textModel: prefs.textModel,
          imageModel: prefs.imageModel,
        },
      });
      if (!res.ok || !res.data?.base64) {
        throw new Error(res.error?.message || "Asset generation failed.");
      }
      const id = uid("asset");
      const blob = base64ToBlob(res.data.base64, res.data.mimeType);
      await saveBlob(assetBlobKey(id), blob, res.data.mimeType);
      const created: ProjectAsset = {
        id,
        name: name.trim(),
        category,
        description: description.trim(),
        mimeType: res.data.mimeType,
        hasBlob: true,
        createdAt: nowMs(),
      };
      onUpdateProject((prev) => ({ ...prev, assets: [created, ...prev.assets] }));
      setName("");
      setDescription("");
      pushToast({ kind: "success", title: `Generated ${category}: ${created.name}` });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Generation failed",
        message: err instanceof Error ? err.message : "Could not generate asset.",
      });
    } finally {
      setGeneratingAsset(false);
    }
  };

  const handlePromoteAssetToGlobal = async (asset: ProjectAsset) => {
    const srcBlob = asset.hasBlob ? await getBlob(assetBlobKey(asset.id)) : undefined;
    if (asset.category === "character") {
      const id = uid("char");
      if (srcBlob) await saveBlob(vaultBlobKey(id), srcBlob, asset.mimeType);
      const char: GlobalCharacter = {
        id,
        name: asset.name,
        role: "Saved Character",
        appearance: asset.description,
        outfit: "",
        personality: "",
        catchphrases: "",
        defaultVoice: asset.defaultVoice || prefs.ttsVoice || "Kore",
        mimeType: asset.mimeType,
        hasBlob: Boolean(srcBlob),
        previewUrl: !srcBlob ? asset.previewUrl : undefined,
        createdAt: nowMs(),
        updatedAt: nowMs(),
      };
      await saveVaultCharacter(char);
      setVaultChars((prev) => [char, ...prev]);
      pushToast({ kind: "success", title: `Saved "${asset.name}" to Character Vault` });
    } else {
      const kind: WorldAssetKind =
        asset.category === "prop" ? "prop" : asset.category === "style" ? "style" : "location";
      const id = uid("world");
      if (srcBlob) await saveBlob(worldBlobKey(id), srcBlob, asset.mimeType);
      const item: WorldAsset = {
        id,
        name: asset.name,
        kind,
        setting: asset.description,
        atmosphere: "",
        lighting: "",
        palette: "",
        notes: "",
        mimeType: asset.mimeType,
        hasBlob: Boolean(srcBlob),
        previewUrl: !srcBlob ? asset.previewUrl : undefined,
        createdAt: nowMs(),
        updatedAt: nowMs(),
      };
      await saveWorldAsset(item);
      setWorldItems((prev) => [item, ...prev]);
      pushToast({ kind: "success", title: `Saved "${asset.name}" to World Bible` });
    }
  };

  const handleDeleteProjectAsset = async (asset: ProjectAsset) => {
    if (!project) return;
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
    pushToast({ kind: "info", title: `Removed "${asset.name}"` });
  };

  const clearVaultForm = () => {
    setEditingCharId(null);
    setVaultName("");
    setVaultRole("Lead Character");
    setVaultAppearance("");
    setVaultOutfit("");
    setVaultPersonality("");
    setVaultCatchphrases("");
    setVaultVoice(prefs.ttsVoice || "Kore");
    setVaultRig("");
  };

  const startEditVaultChar = (char: GlobalCharacter) => {
    setEditingCharId(char.id);
    setVaultName(char.name);
    setVaultRole(char.role || "Character");
    setVaultAppearance(char.appearance || "");
    setVaultOutfit(char.outfit || "");
    setVaultPersonality(char.personality || "");
    setVaultCatchphrases(char.catchphrases || "");
    setVaultVoice(char.defaultVoice || prefs.ttsVoice || "Kore");
    setVaultRig(char.sitcomRig || "");
    pushToast({ kind: "info", title: `Editing "${char.name}"`, message: "Update fields, click AI Improve, or regenerate art." });
  };

  const handleEnhanceVaultForm = async () => {
    if (!vaultName.trim()) {
      pushToast({ kind: "error", title: "Enter a character name first" });
      return;
    }
    setVaultEnhancing(true);
    try {
      const res = await apiFetch<{
        role: string;
        appearance: string;
        outfit: string;
        personality: string;
        catchphrases: string;
      }>("/api/assets/enhance", {
        apiKey: prefs.apiKey,
        body: {
          kind: "character",
          name: vaultName.trim(),
          role: vaultRole.trim(),
          appearance: vaultAppearance.trim(),
          outfit: vaultOutfit.trim(),
          personality: vaultPersonality.trim(),
          catchphrases: vaultCatchphrases.trim(),
          styleSummary: project ? buildStyleSummary(project) : undefined,
          textModel: prefs.textModel,
        },
      });
      if (!res.ok || !res.data) {
        throw new Error(res.error?.message || "Could not enhance character profile.");
      }
      setVaultRole(res.data.role || vaultRole);
      setVaultAppearance(res.data.appearance || vaultAppearance);
      setVaultOutfit(res.data.outfit || vaultOutfit);
      setVaultPersonality(res.data.personality || vaultPersonality);
      if (res.data.catchphrases) setVaultCatchphrases(res.data.catchphrases);
      pushToast({ kind: "success", title: "Character profile enhanced", message: "Review the upgraded details and click Save." });
    } catch (err) {
      pushToast({ kind: "error", title: "AI Improve failed", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setVaultEnhancing(false);
    }
  };

  const handleUploadVaultPortrait = async (char: GlobalCharacter, file: File) => {
    setVaultArtBusyId(char.id);
    try {
      const mimeType = file.type || "image/png";
      await saveBlob(vaultBlobKey(char.id), file, mimeType);
      const updated: GlobalCharacter = {
        ...char,
        mimeType,
        hasBlob: true,
        previewUrl: undefined,
        updatedAt: nowMs(),
      };
      await saveVaultCharacter(updated);
      setVaultChars((prev) => prev.map((c) => (c.id === char.id ? updated : c)));
      pushToast({ kind: "success", title: `Updated image for "${char.name}"` });
    } catch (err) {
      pushToast({ kind: "error", title: "Upload failed", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setVaultArtBusyId(null);
    }
  };

  const handleRegenerateVaultArt = async (char: GlobalCharacter) => {
    setVaultArtBusyId(char.id);
    try {
      const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/generate", {
        apiKey: prefs.apiKey,
        body: {
          name: char.name,
          category: "character",
          description: buildVaultCharacterDescription(char),
          styleSummary: project ? buildStyleSummary(project) : "Photorealistic live-action cinematic costume sheet",
          aspectRatio: "1:1",
          mode: prefs.generationMode,
          textModel: prefs.textModel,
          imageModel: prefs.imageModel,
        },
      });
      if (!res.ok || !res.data?.base64) {
        throw new Error(res.error?.message || "Art generation failed.");
      }
      await saveBlob(vaultBlobKey(char.id), base64ToBlob(res.data.base64, res.data.mimeType), res.data.mimeType);
      const updated: GlobalCharacter = {
        ...char,
        mimeType: res.data.mimeType,
        hasBlob: true,
        previewUrl: undefined,
        updatedAt: nowMs(),
      };
      await saveVaultCharacter(updated);
      setVaultChars((prev) => prev.map((c) => (c.id === char.id ? updated : c)));
      pushToast({ kind: "success", title: `Generated fresh art for "${char.name}"` });
    } catch (err) {
      pushToast({ kind: "error", title: "Generation failed", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setVaultArtBusyId(null);
    }
  };

  const handleCopyCharPrompt = async (char: GlobalCharacter) => {
    const prompt = `Photorealistic live-action film costume turnaround reference sheet of "${char.name}" (${char.role}). Neutral dark charcoal studio backdrop, soft even overhead cinema lighting with crisp rim light. Four neat poses: full-body front view, 3/4 view, back view, and close-up face portrait.\n\nAppearance: ${char.appearance || "Consistent realistic features"}\nOutfit & props: ${char.outfit || "Authentic weathered fabrics and detailed props"}\nPersonality vibe: ${char.personality || "Expressive, commanding presence"}\n\nStyle: 8K VFX look-dev photography, ARRI Alexa 65 lens, physically based materials, natural textures, subtle film grain. Zero text, zero labels, zero logos, zero watermarks.`;
    await navigator.clipboard.writeText(prompt).catch(() => {});
    pushToast({ kind: "success", title: "Turnaround prompt copied!", message: `Paste into Gemini / Midjourney / Flux for ${char.name}.` });
  };

  const handleCreateVaultChar = async (generateArt: boolean) => {
    if (!vaultName.trim()) {
      pushToast({ kind: "error", title: "Enter a character name" });
      return;
    }
    setVaultSaving(true);
    try {
      const existing = editingCharId ? vaultChars.find((c) => c.id === editingCharId) : undefined;
      const id = existing?.id || uid("char");
      const now = nowMs();
      const draftChar: GlobalCharacter = {
        id,
        name: vaultName.trim(),
        role: vaultRole.trim() || "Character",
        appearance: vaultAppearance.trim(),
        outfit: vaultOutfit.trim(),
        personality: vaultPersonality.trim(),
        catchphrases: vaultCatchphrases.trim(),
        defaultVoice: vaultVoice,
        sitcomRig: isSitcomProject && vaultRig ? vaultRig : existing?.sitcomRig,
        mimeType: existing?.mimeType || "image/svg+xml",
        hasBlob: existing?.hasBlob || false,
        previewUrl: existing?.previewUrl,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const fullDesc = buildVaultCharacterDescription(draftChar);
      let hasBlob = draftChar.hasBlob;
      let mimeType = draftChar.mimeType;
      let previewUrl = draftChar.previewUrl;
      let artError: string | undefined;
      if (generateArt) {
        const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/generate", {
          apiKey: prefs.apiKey,
          body: {
            name: draftChar.name,
            category: "character",
            description: fullDesc,
            styleSummary: project ? buildStyleSummary(project) : "Cinematic illustrated animation",
            aspectRatio: "1:1",
            mode: prefs.generationMode,
            textModel: prefs.textModel,
            imageModel: prefs.imageModel,
          },
        });
        if (res.ok && res.data?.base64) {
          await saveBlob(vaultBlobKey(id), base64ToBlob(res.data.base64, res.data.mimeType), res.data.mimeType);
          hasBlob = true;
          mimeType = res.data.mimeType;
          previewUrl = undefined;
        } else {
          artError = res.error?.message || "Could not generate image.";
        }
      }
      const created: GlobalCharacter = {
        ...draftChar,
        mimeType,
        hasBlob,
        previewUrl,
        updatedAt: nowMs(),
      };
      await saveVaultCharacter(created);
      setVaultChars((prev) =>
        existing ? prev.map((c) => (c.id === created.id ? created : c)) : [created, ...prev]
      );
      clearVaultForm();
      if (artError) {
        pushToast({ kind: "info", title: `Profile saved (no new art)`, message: artError });
      } else {
        pushToast({
          kind: "success",
          title: existing ? `Updated "${created.name}"` : `Saved "${created.name}" to Character Vault`,
        });
      }
    } finally {
      setVaultSaving(false);
    }
  };

  const handleAddCharToProject = async (char: GlobalCharacter) => {
    if (!project) {
      pushToast({ kind: "info", title: "Open a project first to add characters" });
      return;
    }
    const id = uid("asset");
    let hasBlob = false;
    if (char.hasBlob) {
      const b = await getBlob(vaultBlobKey(char.id));
      if (b) {
        await saveBlob(assetBlobKey(id), b, char.mimeType);
        hasBlob = true;
      }
    }
    const asset: ProjectAsset = {
      id,
      name: char.name,
      category: "character",
      description: buildVaultCharacterDescription(char),
      mimeType: char.mimeType,
      hasBlob,
      previewUrl: !hasBlob ? char.previewUrl : undefined,
      vaultCharacterId: char.id,
      defaultVoice: char.defaultVoice,
      createdAt: nowMs(),
    };
    onUpdateProject((prev) => ({ ...prev, assets: [asset, ...prev.assets] }));
    pushToast({ kind: "success", title: `Added "${char.name}" to ${project.title}` });
  };

  const clearWorldForm = () => {
    setEditingWorldId(null);
    setWName("");
    setWSetting("");
    setWAtmosphere("");
    setWLighting("");
    setWPalette("");
    setWNotes("");
  };

  const startEditWorldItem = (item: WorldAsset) => {
    setEditingWorldId(item.id);
    setWName(item.name);
    setWKind(item.kind);
    setWSetting(item.setting || "");
    setWAtmosphere(item.atmosphere || "");
    setWLighting(item.lighting || "");
    setWPalette(item.palette || "");
    setWNotes(item.notes || "");
    pushToast({ kind: "info", title: `Editing "${item.name}"` });
  };

  const handleEnhanceWorldForm = async () => {
    if (!wName.trim()) {
      pushToast({ kind: "error", title: "Enter a name first" });
      return;
    }
    setWorldEnhancing(true);
    try {
      const res = await apiFetch<{
        setting: string;
        atmosphere: string;
        lighting: string;
        palette: string;
        notes: string;
      }>("/api/assets/enhance", {
        apiKey: prefs.apiKey,
        body: {
          kind: wKind,
          name: wName.trim(),
          setting: wSetting.trim(),
          atmosphere: wAtmosphere.trim(),
          lighting: wLighting.trim(),
          palette: wPalette.trim(),
          notes: wNotes.trim(),
          styleSummary: project ? buildStyleSummary(project) : undefined,
          textModel: prefs.textModel,
        },
      });
      if (!res.ok || !res.data) throw new Error(res.error?.message || "Enhancement failed.");
      setWSetting(res.data.setting || wSetting);
      setWAtmosphere(res.data.atmosphere || wAtmosphere);
      setWLighting(res.data.lighting || wLighting);
      setWPalette(res.data.palette || wPalette);
      setWNotes(res.data.notes || wNotes);
      pushToast({ kind: "success", title: "World profile enhanced", message: "Review and save changes." });
    } catch (err) {
      pushToast({ kind: "error", title: "AI Improve failed", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setWorldEnhancing(false);
    }
  };

  const handleUploadWorldImage = async (item: WorldAsset, file: File) => {
    setWorldArtBusyId(item.id);
    try {
      const mimeType = file.type || "image/png";
      await saveBlob(worldBlobKey(item.id), file, mimeType);
      const updated: WorldAsset = {
        ...item,
        mimeType,
        hasBlob: true,
        previewUrl: undefined,
        updatedAt: nowMs(),
      };
      await saveWorldAsset(updated);
      setWorldItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      pushToast({ kind: "success", title: `Updated image for "${item.name}"` });
    } catch (err) {
      pushToast({ kind: "error", title: "Upload failed", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setWorldArtBusyId(null);
    }
  };

  const handleRegenerateWorldArt = async (item: WorldAsset) => {
    setWorldArtBusyId(item.id);
    try {
      const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/generate", {
        apiKey: prefs.apiKey,
        body: {
          name: item.name,
          category: item.kind,
          description: buildWorldAssetDescription(item),
          styleSummary: project ? buildStyleSummary(project) : "Cinematic photorealistic environment",
          aspectRatio: item.kind === "location" ? "16:9" : "1:1",
          mode: prefs.generationMode,
          textModel: prefs.textModel,
          imageModel: prefs.imageModel,
        },
      });
      if (!res.ok || !res.data?.base64) throw new Error(res.error?.message || "Art generation failed.");
      await saveBlob(worldBlobKey(item.id), base64ToBlob(res.data.base64, res.data.mimeType), res.data.mimeType);
      const updated: WorldAsset = {
        ...item,
        mimeType: res.data.mimeType,
        hasBlob: true,
        previewUrl: undefined,
        updatedAt: nowMs(),
      };
      await saveWorldAsset(updated);
      setWorldItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      pushToast({ kind: "success", title: `Generated fresh art for "${item.name}"` });
    } catch (err) {
      pushToast({ kind: "error", title: "Generation failed", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setWorldArtBusyId(null);
    }
  };

  const handleCopyWorldPrompt = async (item: WorldAsset) => {
    const prompt = `Photorealistic cinematic 16:9 production concept art for ${item.kind} "${item.name}".\nSetting: ${item.setting || "Detailed atmospheric environment"}\nAtmosphere: ${item.atmosphere || "Moody cinematic air and depth"}\nLighting: ${item.lighting || "Dramatic volumetric rim lighting"}\nColor palette: ${item.palette || "Rich cinema-graded tones"}\nNotes: ${item.notes || "Authentic textures, no text or watermarks"}\n\nStyle: ARRI Alexa 65 anamorphic cinematography, ultra-detailed materials, subtle film grain. Zero text, zero logos, zero watermarks.`;
    await navigator.clipboard.writeText(prompt).catch(() => {});
    pushToast({ kind: "success", title: "Prompt copied!", message: `Ready to paste for ${item.name}.` });
  };

  const handleCreateWorldItem = async (generateArt: boolean) => {
    if (!wName.trim()) {
      pushToast({ kind: "error", title: "Enter a location, prop, or style name" });
      return;
    }
    setWorldSaving(true);
    try {
      const existing = editingWorldId ? worldItems.find((i) => i.id === editingWorldId) : undefined;
      const id = existing?.id || uid("world");
      const fullDesc = buildWorldAssetDescription({
        kind: wKind,
        setting: wSetting.trim(),
        atmosphere: wAtmosphere.trim(),
        lighting: wLighting.trim(),
        palette: wPalette.trim(),
        notes: wNotes.trim(),
      });
      let hasBlob = existing?.hasBlob || false;
      let mimeType = existing?.mimeType || "image/svg+xml";
      let previewUrl = existing?.previewUrl;
      let artError: string | undefined;
      if (generateArt) {
        const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/generate", {
          apiKey: prefs.apiKey,
          body: {
            name: wName.trim(),
            category: wKind,
            description: fullDesc,
            styleSummary: project ? buildStyleSummary(project) : "Cinematic illustrated environment",
            aspectRatio: wKind === "location" ? "16:9" : "1:1",
            mode: prefs.generationMode,
            textModel: prefs.textModel,
            imageModel: prefs.imageModel,
          },
        });
        if (res.ok && res.data?.base64) {
          await saveBlob(worldBlobKey(id), base64ToBlob(res.data.base64, res.data.mimeType), res.data.mimeType);
          hasBlob = true;
          mimeType = res.data.mimeType;
          previewUrl = undefined;
        } else {
          artError = res.error?.message || "Could not generate image.";
        }
      }
      const created: WorldAsset = {
        id,
        name: wName.trim(),
        kind: wKind,
        setting: wSetting.trim(),
        atmosphere: wAtmosphere.trim(),
        lighting: wLighting.trim(),
        palette: wPalette.trim(),
        notes: wNotes.trim(),
        mimeType,
        hasBlob,
        previewUrl,
        createdAt: existing?.createdAt || nowMs(),
        updatedAt: nowMs(),
      };
      await saveWorldAsset(created);
      setWorldItems((prev) =>
        existing ? prev.map((i) => (i.id === created.id ? created : i)) : [created, ...prev]
      );
      clearWorldForm();
      if (artError) {
        pushToast({ kind: "info", title: `Saved (no new art)`, message: artError });
      } else {
        pushToast({
          kind: "success",
          title: existing ? `Updated "${created.name}"` : `Saved "${created.name}" to World Bible`,
        });
      }
    } finally {
      setWorldSaving(false);
    }
  };

  const handleAddWorldToProject = async (item: WorldAsset) => {
    if (!project) {
      pushToast({ kind: "info", title: "Open a project first to attach world assets" });
      return;
    }
    const id = uid("asset");
    let hasBlob = false;
    if (item.hasBlob) {
      const b = await getBlob(worldBlobKey(item.id));
      if (b) {
        await saveBlob(assetBlobKey(id), b, item.mimeType);
        hasBlob = true;
      }
    }
    const asset: ProjectAsset = {
      id,
      name: item.name,
      category: item.kind,
      description: buildWorldAssetDescription(item),
      mimeType: item.mimeType,
      hasBlob,
      previewUrl: !hasBlob ? item.previewUrl : undefined,
      createdAt: nowMs(),
    };
    onUpdateProject((prev) => ({ ...prev, assets: [asset, ...prev.assets] }));
    pushToast({ kind: "success", title: `Added "${item.name}" to ${project.title}` });
  };

  const handleImportVault = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = parseImportedVaultJson(await file.text());
      for (const c of imported) await saveVaultCharacter(c);
      setVaultChars((prev) => [...imported, ...prev]);
      pushToast({ kind: "success", title: `Imported ${imported.length} character(s)` });
    } catch (err) {
      pushToast({ kind: "error", title: "Import failed", message: err instanceof Error ? err.message : "Invalid JSON" });
    } finally {
      e.target.value = "";
    }
  };

  const handleImportWorld = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = parseImportedWorldJson(await file.text());
      for (const item of imported) await saveWorldAsset(item);
      setWorldItems((prev) => [...imported, ...prev]);
      pushToast({ kind: "success", title: `Imported ${imported.length} world item(s)` });
    } catch (err) {
      pushToast({ kind: "error", title: "Import failed", message: err instanceof Error ? err.message : "Invalid JSON" });
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Studio Tools Header + Full-Width Tab Switcher */}
      <div className="flex flex-col gap-4 rounded-2xl border border-indigo-200/12 bg-gradient-to-br from-[#16133a] via-[#100e26] to-[#0c0a1d] p-5 sm:p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#fcac20]">
              Studio Tools Workspace
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
              {tab === "assets"
                ? "Project Assets & References"
                : tab === "characters"
                  ? "Global Character Vault"
                  : tab === "world"
                    ? "World Bible — Locations, Props & Styles"
                    : tab === "settings"
                      ? "Models, Engine & Studio Settings"
                      : "API Usage & Daily Quota Meter"}
            </h2>
            <p className="mt-0.5 text-xs text-indigo-200/60">
              {tab === "assets"
                ? `Manage characters, locations, props, style refs, and keyframes for ${project?.title || "your project"}.`
                : tab === "characters"
                  ? "Save rich reusable characters once and pull them into any story in one click."
                  : tab === "world"
                    ? "Build a reusable library of locations, props, and visual style guides for future projects."
                    : tab === "settings"
                      ? "Switch engines, paste future Gemini model IDs directly, and manage API keys & audio defaults."
                      : "Monitor free-tier voiceover and text limits in real time with automatic 429 reset tracking."}
            </p>
          </div>
        </div>

        <nav className="flex flex-wrap gap-1.5 rounded-xl border border-indigo-200/10 bg-[#0b091a]/80 p-1">
          {TOOL_TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => onChangeTab(id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#fcac20] text-[#141130] shadow shadow-[#fcac20]/20"
                    : "text-indigo-200/70 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB 1: Project Assets */}
      {tab === "assets" && (
        !project ? (
          <div className="rounded-2xl border border-dashed border-indigo-200/15 bg-[#100e24] p-12 text-center text-xs text-indigo-200/60">
            Open or create a project in Projects Hub to manage project-specific assets.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            {/* Add / Generate Form */}
            <div className="space-y-3 rounded-2xl border border-indigo-200/10 bg-[#100e24] p-5 xl:col-span-1">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#fcac20]">
                Add or Generate Asset
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "character", label: "Character" },
                    { id: "location", label: "Location" },
                    { id: "prop", label: "Prop" },
                    { id: "style", label: "Style Ref" },
                    { id: "frame", label: "Keyframe" },
                  ] as Array<{ id: AssetCategory; label: string }>
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      category === c.id
                        ? "border-[#fcac20]/60 bg-[#fcac20]/15 text-[#fcac20]"
                        : "border-indigo-200/10 bg-[#0b091a] text-indigo-200/60 hover:text-white"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  category === "location"
                    ? "e.g., Old Lantern Alley, Doom Citadel"
                    : category === "prop"
                      ? "e.g., Golden Clay Lamp, Brass Key"
                      : category === "style"
                        ? "e.g., Warm Watercolor Dusk"
                        : category === "frame"
                          ? "e.g., Scene 4 Opening Still"
                          : "e.g., Noor, Doctor Doom"
                }
                className="w-full rounded-xl border border-indigo-200/10 bg-[#0b091a] px-3 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-[#fcac20]/60 focus:outline-none"
              />
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Visual details, lighting, colors, props, mood..."
                className="w-full rounded-xl border border-indigo-200/10 bg-[#0b091a] px-3 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-[#fcac20]/60 focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={handleGenerateProjectAsset}
                  disabled={generatingAsset}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#fcac20] px-3 py-2 text-xs font-bold text-[#141130] transition hover:brightness-105 disabled:opacity-60"
                >
                  {generatingAsset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {prefs.generationMode === "free" ? "Generate ($0)" : "Generate"}
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-white hover:bg-white/10"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload
                </button>
                <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleUploadProjectAsset} className="hidden" />
              </div>
            </div>

            {/* Assets Grid */}
            <div className="space-y-4 xl:col-span-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {(["all", "character", "location", "prop", "style", "frame"] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setAssetFilter(f)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                        assetFilter === f
                          ? "bg-white/15 text-white"
                          : "bg-white/[0.04] text-indigo-200/60 hover:text-white"
                      }`}
                    >
                      {f === "all" ? `All (${project.assets.length})` : f}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-52">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-indigo-200/35" />
                  <input
                    value={assetQuery}
                    onChange={(e) => setAssetQuery(e.target.value)}
                    placeholder="Search assets..."
                    className="w-full rounded-lg border border-indigo-200/10 bg-[#100e24] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-indigo-200/35 focus:border-[#fcac20]/50 focus:outline-none"
                  />
                </div>
              </div>

              {filteredProjectAssets.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-indigo-200/15 bg-[#100e24]/60 py-14 text-center">
                  <ImagePlus className="h-7 w-7 text-indigo-200/30" />
                  <p className="mt-2 text-xs text-indigo-200/60">No matching project assets yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredProjectAssets.map((asset) => (
                    <div
                      key={asset.id}
                      className="group overflow-hidden rounded-2xl border border-indigo-200/10 bg-[#100e24] transition hover:border-indigo-200/25"
                    >
                      <div className="relative h-32 w-full bg-[#151233]">
                        <AssetThumb asset={asset} className="h-full w-full object-cover" />
                        <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[9.5px] font-semibold uppercase text-[#fcac20] backdrop-blur">
                          {asset.category}
                        </span>
                        <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
                          <button
                            onClick={() => handlePromoteAssetToGlobal(asset)}
                            className="rounded-md bg-black/75 p-1 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                            title={asset.category === "character" ? "Save to global Character Vault" : "Save to global World Bible"}
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteProjectAsset(asset)}
                            className="rounded-md bg-black/75 p-1 text-zinc-300 hover:bg-rose-600 hover:text-white"
                            title="Delete asset"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="p-3">
                        <p className="truncate text-xs font-semibold text-white">{asset.name}</p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-indigo-200/55">{asset.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* TAB 2: Global Character Vault */}
      {tab === "characters" && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="space-y-3 rounded-2xl border border-emerald-500/25 bg-[#100e24] p-5 xl:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                {editingCharId ? `Editing: ${vaultName || "Character"}` : "New Global Character"}
              </h3>
              <div className="flex items-center gap-1.5">
                {editingCharId && (
                  <button
                    onClick={clearVaultForm}
                    className="rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2 py-1 text-[10px] text-indigo-100 hover:bg-white/10"
                  >
                    <X className="mr-0.5 inline h-3 w-3" /> Cancel
                  </button>
                )}
                <button
                  onClick={() => vaultImportRef.current?.click()}
                  className="rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2 py-1 text-[10px] text-indigo-100 hover:bg-white/10"
                >
                  <Upload className="mr-1 inline h-3 w-3" /> Import
                </button>
                {vaultChars.length > 0 && (
                  <button
                    onClick={() =>
                      triggerDownload(
                        new Blob([buildVaultExportJson(vaultChars)], { type: "application/json" }),
                        "kissa-ghar-cast-vault.json"
                      )
                    }
                    className="rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2 py-1 text-[10px] text-indigo-100 hover:bg-white/10"
                  >
                    <Download className="mr-1 inline h-3 w-3" /> Export
                  </button>
                )}
                <input ref={vaultImportRef} type="file" accept="application/json" onChange={handleImportVault} className="hidden" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                value={vaultName}
                onChange={(e) => setVaultName(e.target.value)}
                placeholder="Name (e.g., Noor)"
                className="rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/60 focus:outline-none"
              />
              <input
                value={vaultRole}
                onChange={(e) => setVaultRole(e.target.value)}
                placeholder="Role (e.g., Lead)"
                className="rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
            <textarea
              rows={3}
              value={vaultAppearance}
              onChange={(e) => setVaultAppearance(e.target.value)}
              placeholder="Appearance (face, hair, age, eyes, skin tone, colors...)"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/60 focus:outline-none"
            />
            <input
              value={vaultOutfit}
              onChange={(e) => setVaultOutfit(e.target.value)}
              placeholder="Outfit & signature props"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/60 focus:outline-none"
            />
            <input
              value={vaultPersonality}
              onChange={(e) => setVaultPersonality(e.target.value)}
              placeholder="Personality & voice vibe"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/60 focus:outline-none"
            />
            <input
              value={vaultCatchphrases}
              onChange={(e) => setVaultCatchphrases(e.target.value)}
              placeholder="Catchphrase / signature line (optional)"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/60 focus:outline-none"
            />
            <div className={`grid gap-2 ${isSitcomProject ? "grid-cols-2" : "grid-cols-1"}`}>
              <select
                value={vaultVoice}
                onChange={(e) => setVaultVoice(e.target.value)}
                className="rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white"
              >
                {TTS_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              {isSitcomProject && (
                <select
                  value={vaultRig}
                  onChange={(e) => setVaultRig(e.target.value as SitcomRigId | "")}
                  className="rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white"
                >
                  <option value="">No Sitcom Rig</option>
                  <option value="lalaji">Rig: Lalaji Boss</option>
                  <option value="doom">Rig: Mask Doom</option>
                  <option value="fresher">Rig: Fresher</option>
                  <option value="senior">Rig: Purana Khiladi</option>
                  <option value="hr">Rig: HR / Admin</option>
                </select>
              )}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleEnhanceVaultForm}
                disabled={vaultEnhancing || vaultSaving}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#fcac20]/40 bg-[#fcac20]/10 px-3 py-2 text-xs font-semibold text-[#fcac20] transition hover:bg-[#fcac20]/20 disabled:opacity-50"
                title="Upgrade appearance, outfit & personality into a film-grade model description"
              >
                {vaultEnhancing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                AI Improve Model Details ($0)
              </button>
              <button
                onClick={() => handleCreateVaultChar(true)}
                disabled={vaultSaving}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-[#091410] hover:bg-emerald-400 disabled:opacity-60"
              >
                {vaultSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {editingCharId ? "Save + Regen Art" : "Save + Generate Art"}
              </button>
              <button
                onClick={() => handleCreateVaultChar(false)}
                disabled={vaultSaving}
                className="rounded-xl border border-indigo-200/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-white hover:bg-white/10"
              >
                {editingCharId ? "Save Changes" : "Profile Only"}
              </button>
            </div>
          </div>

          <div className="space-y-4 xl:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-indigo-200/65">
                {vaultChars.length} reusable character(s) across all projects
              </p>
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-indigo-200/35" />
                <input
                  value={charQuery}
                  onChange={(e) => setCharQuery(e.target.value)}
                  placeholder="Search characters..."
                  className="w-full rounded-lg border border-indigo-200/10 bg-[#100e24] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-indigo-200/35 focus:border-emerald-500/50 focus:outline-none"
                />
              </div>
            </div>

            {filteredChars.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-indigo-200/15 bg-[#100e24]/60 py-14 text-center text-xs text-indigo-200/55">
                No characters found. Save one on the left to reuse across future stories!
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredChars.map((char) => {
                  const isEditing = editingCharId === char.id;
                  const busy = vaultArtBusyId === char.id;
                  return (
                    <div
                      key={char.id}
                      className={`flex flex-col gap-3 rounded-2xl border p-3.5 transition ${
                        isEditing
                          ? "border-emerald-400/60 bg-[#142029]"
                          : "border-indigo-200/10 bg-[#100e24] hover:border-indigo-200/25"
                      }`}
                    >
                      <div className="flex gap-3.5">
                        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[#161334]">
                          <RemoteBlobThumb
                            blobKey={vaultBlobKey(char.id)}
                            hasBlob={char.hasBlob}
                            previewUrl={char.previewUrl}
                            alt={char.name}
                            cacheBust={char.updatedAt}
                            fallbackIcon={<Users className="h-6 w-6" />}
                          />
                          {busy && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                              <Loader2 className="h-5 w-5 animate-spin text-[#fcac20]" />
                            </div>
                          )}
                          <label
                            className="absolute inset-x-0 bottom-0 flex cursor-pointer items-center justify-center gap-1 bg-black/75 py-1 text-[9px] font-semibold text-white transition hover:bg-[#fcac20] hover:text-[#141130]"
                            title="Upload realistic portrait image"
                          >
                            <Upload className="h-2.5 w-2.5" />
                            <span>{char.hasBlob ? "Replace" : "Upload"}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleUploadVaultPortrait(char, f);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-white">{char.name}</p>
                            <button
                              onClick={async () => {
                                await deleteVaultCharacter(char.id);
                                if (editingCharId === char.id) clearVaultForm();
                                setVaultChars((prev) => prev.filter((c) => c.id !== char.id));
                                pushToast({ kind: "info", title: `Removed "${char.name}" from Vault` });
                              }}
                              className="text-indigo-200/40 hover:text-rose-400"
                              title="Delete from Vault"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <p className="text-[10px] font-medium text-emerald-400">
                            {char.role} • {char.defaultVoice}
                          </p>
                          <p className="mt-1 line-clamp-2 text-[11px] text-indigo-200/55">
                            {char.appearance || char.outfit || char.personality}
                          </p>
                        </div>
                      </div>

                      {/* Full Model Improvement Action Row */}
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-indigo-200/10 pt-2.5">
                        <button
                          onClick={() => handleAddCharToProject(char)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#fcac20]/15 px-2.5 py-1 text-[11px] font-semibold text-[#fcac20] transition hover:bg-[#fcac20]/25"
                        >
                          <Plus className="h-3 w-3" />
                          Add
                        </button>
                        <button
                          onClick={() => startEditVaultChar(char)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200/10 bg-white/[0.04] px-2 py-1 text-[10.5px] font-medium text-indigo-100/90 transition hover:bg-white/10"
                          title="Edit & AI Improve character details"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          onClick={() => handleRegenerateVaultArt(char)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10.5px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                          title="Generate or regenerate artwork"
                        >
                          <Sparkles className="h-3 w-3" />
                          {char.hasBlob ? "Regen" : "Gen Art"}
                        </button>
                        <button
                          onClick={() => handleCopyCharPrompt(char)}
                          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-indigo-200/10 bg-white/[0.04] px-2 py-1 text-[10.5px] text-indigo-200/75 transition hover:bg-white/10 hover:text-white"
                          title="Copy realistic turnaround sheet prompt for Gemini / Midjourney / Flux"
                        >
                          <Copy className="h-3 w-3" />
                          Prompt
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: World Bible (Global Locations, Props & Style Refs) */}
      {tab === "world" && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="space-y-3 rounded-2xl border border-sky-500/25 bg-[#100e24] p-5 xl:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                {editingWorldId ? `Editing: ${wName || "Asset"}` : "New World Asset (Global)"}
              </h3>
              <div className="flex items-center gap-1.5">
                {editingWorldId && (
                  <button
                    onClick={clearWorldForm}
                    className="rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2 py-1 text-[10px] text-indigo-100 hover:bg-white/10"
                  >
                    <X className="mr-0.5 inline h-3 w-3" /> Cancel
                  </button>
                )}
                <button
                  onClick={() => worldImportRef.current?.click()}
                  className="rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2 py-1 text-[10px] text-indigo-100 hover:bg-white/10"
                >
                  <Upload className="mr-1 inline h-3 w-3" /> Import
                </button>
                {worldItems.length > 0 && (
                  <button
                    onClick={() =>
                      triggerDownload(
                        new Blob([buildWorldExportJson(worldItems)], { type: "application/json" }),
                        "kissa-ghar-world-bible.json"
                      )
                    }
                    className="rounded-lg border border-indigo-200/15 bg-white/[0.04] px-2 py-1 text-[10px] text-indigo-100 hover:bg-white/10"
                  >
                    <Download className="mr-1 inline h-3 w-3" /> Export
                  </button>
                )}
                <input ref={worldImportRef} type="file" accept="application/json" onChange={handleImportWorld} className="hidden" />
              </div>
            </div>

            <div className="flex gap-1.5">
              {(["location", "prop", "style"] as WorldAssetKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setWKind(k)}
                  className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold capitalize transition ${
                    wKind === k
                      ? "border-sky-400/60 bg-sky-500/15 text-sky-300"
                      : "border-indigo-200/10 bg-[#0b091a] text-indigo-200/60 hover:text-white"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>

            <input
              value={wName}
              onChange={(e) => setWName(e.target.value)}
              placeholder={
                wKind === "location"
                  ? "e.g., Old Lantern Alley, Latverian Citadel"
                  : wKind === "prop"
                    ? "e.g., Golden Clay Lamp, Ancient Key"
                    : "e.g., Rainy Monsoon Watercolor Look"
              }
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/60 focus:outline-none"
            />
            <textarea
              rows={2}
              value={wSetting}
              onChange={(e) => setWSetting(e.target.value)}
              placeholder="Architecture, era, details, environment..."
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/60 focus:outline-none"
            />
            <input
              value={wAtmosphere}
              onChange={(e) => setWAtmosphere(e.target.value)}
              placeholder="Atmosphere / weather (foggy rain, warm dusk...)"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/60 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={wLighting}
                onChange={(e) => setWLighting(e.target.value)}
                placeholder="Lighting"
                className="rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/60 focus:outline-none"
              />
              <input
                value={wPalette}
                onChange={(e) => setWPalette(e.target.value)}
                placeholder="Color palette"
                className="rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/60 focus:outline-none"
              />
            </div>
            <input
              value={wNotes}
              onChange={(e) => setWNotes(e.target.value)}
              placeholder="Camera / continuity notes (optional)"
              className="w-full rounded-lg border border-indigo-200/10 bg-[#0b091a] px-2.5 py-2 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/60 focus:outline-none"
            />

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleEnhanceWorldForm}
                disabled={worldEnhancing || worldSaving}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#fcac20]/40 bg-[#fcac20]/10 px-3 py-2 text-xs font-semibold text-[#fcac20] transition hover:bg-[#fcac20]/20 disabled:opacity-50"
              >
                {worldEnhancing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                AI Improve World Details ($0)
              </button>
              <button
                onClick={() => handleCreateWorldItem(true)}
                disabled={worldSaving}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-[#07131d] hover:bg-sky-400 disabled:opacity-60"
              >
                {worldSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {editingWorldId ? "Save + Regen Art" : "Save + Generate Art"}
              </button>
              <button
                onClick={() => handleCreateWorldItem(false)}
                disabled={worldSaving}
                className="rounded-xl border border-indigo-200/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-white hover:bg-white/10"
              >
                {editingWorldId ? "Save Changes" : "Save Only"}
              </button>
            </div>
          </div>

          <div className="space-y-4 xl:col-span-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(["all", "location", "prop", "style"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setWorldFilter(f)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                      worldFilter === f
                        ? "bg-white/15 text-white"
                        : "bg-white/[0.04] text-indigo-200/60 hover:text-white"
                    }`}
                  >
                    {f === "all" ? `All (${worldItems.length})` : `${f}s`}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-indigo-200/35" />
                <input
                  value={worldQuery}
                  onChange={(e) => setWorldQuery(e.target.value)}
                  placeholder="Search locations & props..."
                  className="w-full rounded-lg border border-indigo-200/10 bg-[#100e24] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-indigo-200/35 focus:border-sky-400/50 focus:outline-none"
                />
              </div>
            </div>

            {filteredWorld.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-indigo-200/15 bg-[#100e24]/60 py-14 text-center">
                <MapPin className="h-7 w-7 text-indigo-200/30" />
                <p className="mt-2 text-xs text-indigo-200/60">
                  No global locations, props, or style refs saved yet.
                </p>
                <p className="mt-1 text-[11px] text-indigo-200/40">
                  Create reusable worlds here (or promote any project asset) to speed up future episodes.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredWorld.map((item) => {
                  const busy = worldArtBusyId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`overflow-hidden rounded-2xl border transition ${
                        editingWorldId === item.id
                          ? "border-sky-400/60 bg-[#122031]"
                          : "border-indigo-200/10 bg-[#100e24]"
                      }`}
                    >
                      <div className="relative h-32 w-full bg-[#151233]">
                        <RemoteBlobThumb
                          blobKey={worldBlobKey(item.id)}
                          hasBlob={item.hasBlob}
                          previewUrl={item.previewUrl}
                          alt={item.name}
                          cacheBust={item.updatedAt}
                          fallbackIcon={<Globe2 className="h-6 w-6" />}
                        />
                        {busy && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/65">
                            <Loader2 className="h-5 w-5 animate-spin text-[#fcac20]" />
                          </div>
                        )}
                        <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[9.5px] font-semibold uppercase text-sky-300 backdrop-blur">
                          {item.kind}
                        </span>
                        <div className="absolute right-2 top-2 flex gap-1">
                          <label
                            className="cursor-pointer rounded-md bg-black/70 p-1 text-zinc-200 hover:bg-[#fcac20] hover:text-[#141130]"
                            title="Upload realistic reference image"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleUploadWorldImage(item, f);
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <button
                            onClick={async () => {
                              await deleteWorldAsset(item.id);
                              if (editingWorldId === item.id) clearWorldForm();
                              setWorldItems((prev) => prev.filter((i) => i.id !== item.id));
                              pushToast({ kind: "info", title: `Removed "${item.name}"` });
                            }}
                            className="rounded-md bg-black/70 p-1 text-zinc-300 hover:bg-rose-600 hover:text-white"
                            title="Delete from World Bible"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="p-3.5">
                        <p className="truncate text-sm font-semibold text-white">{item.name}</p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-indigo-200/55">
                          {buildWorldAssetDescription(item)}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-indigo-200/10 pt-2.5">
                          <button
                            onClick={() => handleAddWorldToProject(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/25"
                          >
                            <Plus className="h-3 w-3" />
                            Add
                          </button>
                          <button
                            onClick={() => startEditWorldItem(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200/10 bg-white/[0.04] px-2 py-1 text-[10.5px] font-medium text-indigo-100/90 hover:bg-white/10"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            onClick={() => handleRegenerateWorldArt(item)}
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10.5px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                          >
                            <Sparkles className="h-3 w-3" />
                            {item.hasBlob ? "Regen" : "Gen Art"}
                          </button>
                          <button
                            onClick={() => handleCopyWorldPrompt(item)}
                            className="ml-auto inline-flex items-center gap-1 rounded-lg border border-indigo-200/10 bg-white/[0.04] px-2 py-1 text-[10.5px] text-indigo-200/75 hover:bg-white/10 hover:text-white"
                          >
                            <Copy className="h-3 w-3" />
                            Prompt
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Models & Studio Settings */}
      {tab === "settings" && (
        <StudioSettingsPage
          key="full-settings-page"
          prefs={prefs}
          onChangePrefs={onChangePrefs}
          hasEnvKey={hasEnvKey}
        />
      )}

      {/* TAB 5: Full-Page Usage & Quotas */}
      {tab === "usage" && (
        <div className="rounded-2xl border border-indigo-200/10 bg-[#100e24] p-5 sm:p-6">
          <UsagePanelBody />
        </div>
      )}
    </div>
  );
}
