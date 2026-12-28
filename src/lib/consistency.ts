import { scoreCharacterDetail } from "./avatar";
import { buildStyleSummary, getStyle, resolveSpeakerVoice } from "./constants";
import { uid } from "./media";
import type { AssetCategory, GenerationMode, Project, ProjectAsset, SceneItem } from "./schemas";

/** Omni accepts at most six images per shot, including start and end frames. */
export const MAX_REFERENCES = 6;

/** Words too common to identify one character on their own. */
const GENERIC_NAME_WORDS = new Set([
  "boss", "bhai", "girl", "lady", "woman", "young", "little", "uncle", "aunty", "mother", "father",
  "brother", "sister", "king", "queen", "prince", "princess", "doctor", "teacher", "chai", "baker",
  "firefly", "robot", "captain", "master", "female", "employee", "manager", "senior", "junior", "with", "the",
]);

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

function nameKeys(asset: ProjectAsset, all: ProjectAsset[]): string[] {
  const full = normalizeName(asset.name);
  if (!full) return [];
  const keys = [full];
  if (asset.category !== "character") return keys;
  const others = all.filter((a) => a.id !== asset.id && a.category === "character").map((a) => normalizeName(a.name).split(" "));
  full.split(" ").forEach((part, index) => {
    const distinctive = part.length >= 4 || (index === 0 && part.length >= 3);
    if (distinctive && !GENERIC_NAME_WORDS.has(part) && !others.some((o) => o.includes(part))) keys.push(part);
  });
  return keys;
}

/** Finds every library asset the text names. */
export function findMentionedAssets(assets: ProjectAsset[], text: string): ProjectAsset[] {
  const haystack = ` ${normalizeName(text.replace(/[()]/g, " "))} `;
  return assets.filter(
    (a) => a.category !== "frame" && nameKeys(a, assets).some((k) => haystack.includes(` ${k} `))
  );
}

export function findCharacter(assets: ProjectAsset[], name?: string): ProjectAsset | undefined {
  if (!name?.trim()) return undefined;
  const chars = assets.filter((a) => a.category === "character");
  const wanted = normalizeName(name);
  return chars.find((a) => normalizeName(a.name) === wanted) ?? findMentionedAssets(chars, name)[0];
}

export interface SceneCast {
  characters: ProjectAsset[];
  others: ProjectAsset[];
}

/**
 * Everything defined in the asset library that belongs in this shot: assets linked by hand plus
 * any the script names. This is what makes consistency automatic for every project.
 */
export function getSceneCast(project: Pick<Project, "assets">, scene: SceneItem): SceneCast {
  const text = [
    scene.title,
    scene.visualDescription,
    scene.cameraPrompt,
    scene.speaker ?? "",
    ...(scene.actionBeats ?? []).map((b) => b.action),
  ].join(" . ");
  const mentioned = new Set(findMentionedAssets(project.assets, text).map((a) => a.id));
  const inShot = project.assets.filter((a) => scene.referenceAssetIds.includes(a.id) || mentioned.has(a.id));
  const speaker = findCharacter(project.assets, scene.speaker);
  const characters = inShot
    .filter((a) => a.category === "character")
    .sort((a, b) => Number(b.id === speaker?.id) - Number(a.id === speaker?.id));
  const rank: Record<AssetCategory, number> = { character: 0, location: 1, prop: 2, style: 3, frame: 4 };
  const others = inShot
    .filter((a) => a.category !== "character")
    .sort((a, b) => rank[a.category] - rank[b.category]);
  return { characters, others };
}

/** Reference order matters when slots run out: characters first, then place, props and style. */
export function getReferenceAssets(project: Pick<Project, "assets">, scene: SceneItem): ProjectAsset[] {
  const { characters, others } = getSceneCast(project, scene);
  const frames = [scene.startFrameAssetId, scene.endFrameAssetId].filter(Boolean);
  return [...characters, ...others]
    .filter((a) => !frames.includes(a.id))
    .slice(0, Math.max(0, MAX_REFERENCES - frames.length));
}

const clip = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

export function buildCharacterLock(characters: ProjectAsset[]): string {
  if (!characters.length) return "";
  return [
    "CHARACTER LOCK. These exact designs must stay identical from the first frame to the last. Never change face, hair, body proportions, skin tone, outfit, colours or accessories, and never add extra people who look like them:",
    ...characters.map((c) => `- ${c.name}: ${clip(c.description, 700)}`),
  ].join("\n");
}

function buildDialogue(project: Project, scene: SceneItem): string {
  const line = scene.voiceover.trim();
  if (project.voiceoverTrack?.hasBlob || !line) return "Dialogue: none. No spoken words.";
  const quoted = line.replace(/"/g, "'");
  const speaker = scene.speaker?.trim();
  if (speaker && !/narrator|voice ?over/i.test(speaker)) {
    return `Dialogue: ${speaker} speaks on camera with accurate lip-sync, saying exactly: "${quoted}". Nobody else speaks.`;
  }
  return `Dialogue: an off-screen narrator says exactly: "${quoted}". On-screen characters do not move their lips.`;
}

/**
 * The one prompt builder used for every Omni shot. Style, character definitions and rules are
 * always attached here, so a refined or hand-edited prompt can never lose them.
 */
export function composeVideoPrompt(project: Project, scene: SceneItem): string {
  const style = getStyle(project.styleBible.preset);
  const { characters, others } = getSceneCast(project, scene);
  const refined = scene.refinedPrompt?.trim();
  const beats = (scene.actionBeats ?? []).filter((b) => b.action.trim());
  const square =
    project.aspectRatio === "1:1"
      ? "Keep every face and action inside the central square of the frame, because the sides are cropped."
      : "";

  return [
    `STYLE. ${buildStyleSummary(project)}`,
    buildCharacterLock(characters),
    others.length
      ? `SETTING LOCK. Match these exactly:\n${others.map((a) => `- ${a.name} (${a.category}): ${clip(a.description, 350)}`).join("\n")}`
      : "",
    `SHOT. ${clip(refined || scene.visualDescription, 2200)}`,
    beats.length
      ? `TIMED ACTION.\n${beats.map((b) => `[${b.startSec}-${b.endSec}s] ${clip(b.action, 300)}`).join("\n")}`
      : "",
    refined ? "" : `CAMERA. ${clip(scene.cameraPrompt, 500)}`,
    refined ? "" : `SOUND. ${clip(scene.audioPrompt, 400)}`,
    buildDialogue(project, scene),
    `RULES. One continuous shot with no scene cuts. ${square} Do not show captions, subtitles, watermarks or random text. Do not use: ${style.avoid}.`,
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 7900);
}

/** Prompt for the still image a shot starts or ends on. */
export function composeKeyframePrompt(project: Project, scene: SceneItem, position: "start" | "end"): string {
  const { characters, others } = getSceneCast(project, scene);
  const beats = (scene.actionBeats ?? []).filter((b) => b.action.trim());
  const moment = position === "start" ? beats[0]?.action : beats[beats.length - 1]?.action;
  return [
    `STYLE. ${buildStyleSummary(project)}`,
    buildCharacterLock(characters),
    others.length ? `SETTING LOCK.\n${others.map((a) => `- ${a.name}: ${clip(a.description, 350)}`).join("\n")}` : "",
    `SHOT. ${clip(scene.visualDescription, 1200)}`,
    `CAMERA. ${clip(scene.cameraPrompt, 400)}`,
    moment
      ? `MOMENT. Show exactly this instant: ${clip(moment, 400)}`
      : `MOMENT. Show the ${position === "start" ? "opening" : "closing"} instant of this shot.`,
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 7900);
}

/** A character's own saved voice wins over keyword guesses. */
export function voiceForScene(project: Pick<Project, "assets">, scene: SceneItem, fallback: string): string {
  return (
    findCharacter(project.assets, scene.speaker)?.defaultVoice ||
    scene.voiceName ||
    resolveSpeakerVoice(scene.speaker, fallback)
  );
}

const FEMALE = /\b(she|her|woman|girl|lady|female|mother|grandmother|aunty|sister|queen|princess|dadi|nani|saree|sari|lehenga)\b/i;
const MALE = /\b(he|his|man|boy|male|father|grandfather|uncle|brother|king|prince|bhai|dada|mustache|moustache|beard)\b/i;

/** Gives a new character its own voice, avoiding ones already taken by the rest of the cast. */
export function pickVoice(name: string, description: string, taken: string[]): string {
  const text = `${name} ${description}`;
  const child = /\b(child|boy|girl|kid|\d-year|1[0-2]-year)\b/i.test(text);
  const choices = FEMALE.test(text)
    ? ["Aoede", "Kore"]
    : MALE.test(text)
      ? child ? ["Puck", "Fenrir", "Charon"] : ["Charon", "Fenrir", "Puck"]
      : ["Puck", "Aoede", "Fenrir", "Charon", "Kore"];
  return choices.find((v) => !taken.includes(v)) ?? choices[0];
}

/** Adds characters the script introduced to the library, so they are locked before any clip is made. */
export function buildNewCastAssets(
  cast: Array<{ name: string; description: string }>,
  existing: ProjectAsset[]
): ProjectAsset[] {
  const added: ProjectAsset[] = [];
  for (const member of cast) {
    if (/narrator|voice ?over/i.test(member.name)) continue;
    if (findCharacter([...existing, ...added], member.name)) continue;
    const taken = [...existing, ...added].map((a) => a.defaultVoice ?? "");
    added.push({
      id: uid("asset"),
      defaultVoice: pickVoice(member.name, member.description, taken),
      name: member.name.trim(),
      category: "character",
      description: member.description.trim(),
      mimeType: "image/png",
      hasBlob: false,
      createdAt: Date.now(),
    });
  }
  return added;
}

export interface ConsistencyIssue {
  level: "fix" | "tip";
  assetId?: string;
  sceneId?: string;
  message: string;
}

/** Plain-language check shown before anything is generated. */
export function auditConsistency(project: Project, mode: GenerationMode): ConsistencyIssue[] {
  const issues: ConsistencyIssue[] = [];
  const style = getStyle(project.styleBible.preset);
  const characters = project.assets.filter((a) => a.category === "character");

  if (!characters.length && project.scenes.length) {
    issues.push({ level: "fix", message: "No characters are defined. Add each character to the Asset Library so they look the same in every shot." });
  }
  for (const c of characters) {
    const { score, missing } = scoreCharacterDetail(c.description);
    if (score < 70 && missing.length) {
      issues.push({ level: "fix", assetId: c.id, message: `${c.name}: description is missing ${missing.join(", ")}.` });
    }
    const hasArt = c.hasBlob || Boolean(c.previewUrl);
    if (mode === "omni" && !hasArt) {
      issues.push({ level: "fix", assetId: c.id, message: `${c.name}: no character sheet yet, so Omni would guess the look.` });
    } else if (mode === "omni" && (c.mimeType.includes("svg") || c.artSource === "local")) {
      issues.push({ level: "fix", assetId: c.id, message: `${c.name}: only has simple free art. Create an HD sheet for a detailed look.` });
    }
    if (hasArt && c.artStyle && c.artStyle !== project.styleBible.preset) {
      issues.push({ level: "fix", assetId: c.id, message: `${c.name}: artwork was made in ${getStyle(c.artStyle).label}, but this project uses ${style.label}.` });
    }
    if (hasArt && c.artOutdated) {
      issues.push({ level: "fix", assetId: c.id, message: `${c.name}: the description changed after the artwork was made. Refresh the look.` });
    }
  }
  for (const scene of project.scenes) {
    const total = getSceneCast(project, scene);
    const count = total.characters.length + total.others.length;
    if (mode === "omni" && count > MAX_REFERENCES) {
      issues.push({ level: "tip", sceneId: scene.id, message: `Scene ${scene.order + 1} has ${count} references. Only the first ${MAX_REFERENCES} images can be sent, characters first.` });
    }
    if (scene.speaker && characters.length && !/narrator|voice ?over/i.test(scene.speaker) && !findCharacter(project.assets, scene.speaker)) {
      issues.push({ level: "fix", sceneId: scene.id, message: `Scene ${scene.order + 1}: speaker "${scene.speaker}" is not a character in the library.` });
    }
  }
  return issues;
}
