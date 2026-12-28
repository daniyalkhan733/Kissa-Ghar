import { apiFetch } from "./api";
import { deriveAvatarSpec } from "./avatar";
import { buildStyleSummary, getStyle, STYLE_PRESETS } from "./constants";
import { base64ToBlob, blobToBase64, dataUrlToBlob, nowMs, toRasterBlob, uid } from "./media";
import type {
  AspectRatio,
  AssetCategory,
  AvatarSpec,
  GlobalCharacter,
  Project,
  ProjectAsset,
  StudioPreferences,
  StyleBible,
  StylePreset,
} from "./schemas";
import { assetBlobKey, buildVaultCharacterDescription, getBlob, saveBlob, vaultBlobKey } from "./storage";

/** Used when art is made from the Vault with no project open. */
const NEUTRAL_STYLE: StyleBible = {
  preset: "pixar-3d",
  palette: STYLE_PRESETS["pixar-3d"].palette,
  lighting: STYLE_PRESETS["pixar-3d"].lighting,
  tone: "Warm, cinematic, wondrous",
};

/** The one look every scene draws for this character. */
export function getAvatar(asset: Pick<ProjectAsset, "name" | "description" | "avatar">): AvatarSpec {
  return asset.avatar ?? deriveAvatarSpec(asset.name, asset.description);
}

export interface AssetArt {
  blob: Blob;
  mimeType: string;
  artStyle: StylePreset;
  artSource: "local" | "ai";
}

/**
 * Makes artwork for an asset in the project's style. In free mode a character sheet is drawn on
 * this computer from the same model that appears in the clips, so the two always match.
 */
export async function createAssetArt(options: {
  name: string;
  category: AssetCategory;
  description: string;
  avatar?: AvatarSpec;
  styleBible?: StyleBible;
  aspectRatio?: AspectRatio;
  prefs: StudioPreferences;
}): Promise<AssetArt> {
  const { name, category, description, prefs } = options;
  const styleBible = options.styleBible ?? NEUTRAL_STYLE;

  if (category === "character" && prefs.generationMode === "free") {
    const { renderCharacterSheet } = await import("./rig3d");
    const blob = await renderCharacterSheet(getAvatar({ name, description, avatar: options.avatar }), getStyle(styleBible.preset));
    return { blob, mimeType: "image/png", artStyle: styleBible.preset, artSource: "local" };
  }

  const res = await apiFetch<{ base64: string; mimeType: string }>("/api/assets/generate", {
    apiKey: prefs.apiKey,
    body: {
      name: name.slice(0, 80),
      category,
      description: (description.trim() || name).padEnd(5, "."),
      styleSummary: buildStyleSummary({ styleBible }).slice(0, 4000),
      aspectRatio: category === "character" ? "16:9" : options.aspectRatio ?? "16:9",
      mode: prefs.generationMode,
      textModel: prefs.textModel,
      imageModel: prefs.imageModel,
    },
  });
  if (!res.ok || !res.data?.base64) throw new Error(res.error?.message || "Could not create the artwork.");
  return {
    blob: base64ToBlob(res.data.base64, res.data.mimeType),
    mimeType: res.data.mimeType,
    artStyle: styleBible.preset,
    artSource: "ai",
  };
}

/** Creates and stores art for a project asset. Returns the fields to merge into that asset. */
export async function refreshAssetArt(
  project: Pick<Project, "styleBible" | "aspectRatio">,
  asset: ProjectAsset,
  prefs: StudioPreferences
): Promise<Partial<ProjectAsset>> {
  const art = await createAssetArt({
    name: asset.name,
    category: asset.category,
    description: asset.description,
    avatar: asset.avatar,
    styleBible: project.styleBible,
    aspectRatio: project.aspectRatio,
    prefs,
  });
  await saveBlob(assetBlobKey(asset.id), art.blob, art.mimeType);
  return {
    hasBlob: true,
    previewUrl: undefined,
    mimeType: art.mimeType,
    artStyle: art.artStyle,
    artSource: art.artSource,
    artUpdatedAt: nowMs(),
    artOutdated: false,
  };
}

/**
 * Draws missing or out-of-style character sheets at $0, right after a cast is chosen, written or
 * restyled. Uploaded pictures and paid art are never replaced.
 */
export async function prepareCastArt(
  project: Pick<Project, "styleBible" | "aspectRatio" | "assets">,
  prefs: StudioPreferences
): Promise<Record<string, Partial<ProjectAsset>>> {
  const patches: Record<string, Partial<ProjectAsset>> = {};
  if (prefs.generationMode !== "free") return patches;
  for (const asset of project.assets) {
    if (asset.category !== "character") continue;
    const missing = !asset.hasBlob && !asset.previewUrl;
    const stale = asset.artSource === "local" && (asset.artStyle !== project.styleBible.preset || asset.artOutdated);
    if (!missing && !stale) continue;
    try {
      patches[asset.id] = await refreshAssetArt(project, asset, prefs);
    } catch {
      // The sheet is only a preview here. Clips are drawn from the definition, so carry on.
    }
  }
  return patches;
}

/** An asset's picture, ready to send to an image or video model. */
export async function toInlineImage(
  asset: ProjectAsset,
  role: "reference" | "start_frame" | "end_frame"
): Promise<InlineImage | undefined> {
  try {
    const stored = await getAssetBlob(asset);
    if (!stored) return undefined;
    const blob = await toRasterBlob(stored);
    return { name: asset.name.slice(0, 80), role, mimeType: blob.type, base64: await blobToBase64(blob) };
  } catch {
    return undefined;
  }
}

export interface InlineImage {
  name: string;
  role: "reference" | "start_frame" | "end_frame";
  mimeType: string;
  base64: string;
}

/** Copies a Vault character into a project with its exact look, voice and artwork. */
export async function vaultCharacterToAsset(char: GlobalCharacter): Promise<ProjectAsset> {
  const id = uid("asset");
  let hasBlob = false;
  let mimeType = char.mimeType;
  if (char.hasBlob) {
    const blob = await getBlob(vaultBlobKey(char.id));
    if (blob) {
      mimeType = blob.type || char.mimeType;
      await saveBlob(assetBlobKey(id), blob, mimeType);
      hasBlob = true;
    }
  }
  return {
    id,
    name: char.name,
    category: "character",
    description: buildVaultCharacterDescription(char),
    mimeType,
    hasBlob,
    previewUrl: hasBlob ? undefined : char.previewUrl,
    vaultCharacterId: char.id,
    defaultVoice: char.defaultVoice,
    artStyle: char.artStyle,
    artSource: char.artSource,
    avatar: char.avatar,
    createdAt: nowMs(),
  };
}

/** Saves a project character to the Vault without losing any part of its definition. */
export async function assetToVaultCharacter(asset: ProjectAsset, fallbackVoice: string): Promise<GlobalCharacter> {
  const id = uid("char");
  const blob = asset.hasBlob ? await getBlob(assetBlobKey(asset.id)) : undefined;
  if (blob) await saveBlob(vaultBlobKey(id), blob, blob.type || asset.mimeType);

  const labels = "Role|Appearance|Outfit|Personality|Catchphrases";
  const part = (label: string) =>
    asset.description.match(new RegExp(`${label}:\\s*([\\s\\S]*?)(?=\\s*(?:${labels}):|$)`))?.[1].replace(/\.+$/, "").trim() ?? "";
  const appearance = part("Appearance") || asset.description;
  return {
    id,
    name: asset.name.slice(0, 80),
    role: (part("Role") || "Saved Character").slice(0, 80),
    // A very long definition continues in the next field, because each one has a size limit
    appearance: appearance.slice(0, 1200),
    outfit: (part("Outfit") || appearance.slice(1200)).slice(0, 800),
    personality: part("Personality").slice(0, 800),
    catchphrases: part("Catchphrases").slice(0, 600),
    defaultVoice: asset.defaultVoice || fallbackVoice || "Kore",
    artStyle: asset.artStyle,
    artSource: asset.artSource,
    avatar: asset.avatar,
    mimeType: asset.mimeType,
    hasBlob: Boolean(blob),
    previewUrl: blob ? undefined : asset.previewUrl,
    createdAt: nowMs(),
    updatedAt: nowMs(),
  };
}

/** The stored picture behind an asset, wherever it is kept. */
export async function getAssetBlob(asset: ProjectAsset): Promise<Blob | undefined> {
  if (asset.hasBlob) return getBlob(assetBlobKey(asset.id));
  return asset.previewUrl ? dataUrlToBlob(asset.previewUrl) : undefined;
}
