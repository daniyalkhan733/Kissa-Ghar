import { apiFetch } from "./api";
import { getAvatar, vaultCharacterToAsset } from "./cast";
import { pickVoice } from "./consistency";
import { nowMs, uid } from "./media";
import { stagingKey } from "./scenePlan";
import { StoryDraftSchema, type AspectRatio, type GlobalCharacter, type Project, type ProjectAsset, type SceneItem, type StoryDraft, type StudioPreferences, type StylePreset } from "./schemas";
import { directStory, repairDraft } from "./storyDirector";
import { parseStory, type ParsedStory } from "./storyParser";
import { chooseDirection, type StoryDirection } from "./storyStyle";
import { assetBlobKey, buildVaultCharacterDescription, saveBlob } from "./storage";
import { getStyle } from "./styles";

export interface StoryChoices {
  /** Unset means "choose for me" */
  preset?: StylePreset;
  targetSec?: number;
  aspectRatio?: AspectRatio;
}

/** Reads a story and settles what the user left open. Runs on every keystroke, so it stays local. */
export function understandStory(raw: string, choices: StoryChoices): { story: ParsedStory; direction: StoryDirection } {
  const story = parseStory(raw);
  const chosen = chooseDirection(raw, story);
  return {
    story,
    direction: {
      ...chosen,
      preset: choices.preset ?? chosen.preset,
      reason: choices.preset ? "you picked it" : chosen.reason,
      asked: Boolean(choices.preset) || chosen.asked,
      aspectRatio: choices.aspectRatio ?? chosen.aspectRatio,
    },
  };
}

const plainName = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\b(mr|mrs|ms|dr)\b/g, " ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** Saved characters with the same name as someone in the story. */
export function matchVault(names: string[], vault: GlobalCharacter[]): GlobalCharacter[] {
  return names.flatMap((n) => vault.find((v) => plainName(v.name) && plainName(v.name) === plainName(n)) ?? []);
}

/**
 * Turns any story into a staged draft. With a key, Gemini directs it and the result is checked
 * against the original words. Without one, or if Gemini fails, the built-in director does the work.
 */
export async function draftStory(options: {
  raw: string;
  choices: StoryChoices;
  vault: GlobalCharacter[];
  prefs: StudioPreferences;
  useAi: boolean;
  signal?: AbortSignal;
}): Promise<{ draft: StoryDraft; direction: StoryDirection; by: "gemini" | "local"; note?: string }> {
  const { raw, choices, prefs, vault } = options;
  const { story, direction } = understandStory(raw, choices);
  const targetSec = choices.targetSec ?? story.durationSec;
  const local = directStory(story, direction, { targetSec, everything: raw });
  if (!options.useAi) return { draft: local, direction, by: "local" };

  const known = matchVault(story.characters.map((c) => c.name), vault);
  const res = await apiFetch<unknown>("/api/story", {
    apiKey: prefs.apiKey,
    signal: options.signal,
    body: {
      story: raw.slice(0, 40000),
      preset: direction.asked ? direction.preset : undefined,
      aspectRatio: direction.aspectRatio,
      targetDurationSec: targetSec ? Math.max(8, Math.min(300, Math.round(targetSec))) : undefined,
      format: story.format,
      characters: story.characters.map((c) => {
        const saved = known.find((v) => plainName(v.name) === plainName(c.name));
        return { name: c.name, description: (saved ? buildVaultCharacterDescription(saved) : `${c.role} ${c.notes}`.trim()).slice(0, 1500) };
      }),
      textModel: prefs.textModel,
    },
  });
  const parsed = res.ok ? StoryDraftSchema.safeParse(res.data) : undefined;
  if (!parsed?.success) {
    const why = res.error?.message ?? "Gemini sent back an incomplete story.";
    return { draft: local, direction, by: "local", note: `Gemini could not direct this one, so the built-in director did. ${why}` };
  }
  const { draft, restored } = repairDraft(parsed.data, story, local, direction);
  const preset = direction.asked ? direction.preset : draft.preset;
  return {
    draft: { ...draft, preset },
    direction: { ...direction, preset, reason: direction.asked ? direction.reason : draft.styleReason || direction.reason },
    by: "gemini",
    note: restored ? `${restored} of your lines were missing from Gemini's version, so they were put back.` : undefined,
  };
}

/** Builds the finished project: locked cast, on-screen pictures, and every shot staged and ready to draw. */
export async function buildStoryProject(options: {
  raw: string;
  draft: StoryDraft;
  aspectRatio: AspectRatio;
  vault: GlobalCharacter[];
  onProgress?: (message: string) => void;
}): Promise<Project> {
  const { raw, draft, aspectRatio, vault, onProgress } = options;
  const now = nowMs();
  const style = getStyle(draft.preset);

  onProgress?.("Setting up the characters");
  const assets: ProjectAsset[] = [];
  const saved = matchVault(draft.cast.map((c) => c.name), vault);
  for (const member of draft.cast) {
    const match = saved.find((v) => plainName(v.name) === plainName(member.name));
    if (match) {
      // The story's own spelling is kept, because every line refers to it
      assets.push({ ...(await vaultCharacterToAsset(match)), name: member.name });
      continue;
    }
    assets.push({
      id: uid("asset"),
      name: member.name,
      category: "character",
      description: member.description,
      defaultVoice: pickVoice(member.name, member.description, assets.map((a) => a.defaultVoice ?? "")),
      mimeType: "image/png",
      hasBlob: false,
      createdAt: now + assets.length,
    });
  }
  const cast = assets.map((a) => ({ name: a.name, avatar: getAvatar(a) }));

  const scenes: SceneItem[] = [];
  let lastSpeaker: string | undefined;
  const pictures = draft.shots.filter((s) => s.insert).length;
  let drawn = 0;
  for (const [i, shot] of draft.shots.entries()) {
    let startFrameAssetId: string | undefined;
    if (shot.insert) {
      onProgress?.(`Drawing picture ${(drawn += 1)} of ${pictures}`);
      try {
        const { drawInsert } = await import("./insertArt");
        const owner = draft.cast.find((c) => shot.visualDescription.includes(c.name) && !/\b(boss|manager)\b/i.test(c.description.slice(0, 60)))?.name ?? lastSpeaker;
        const blob = await drawInsert({ insert: shot.insert, plan: shot.plan, cast, owner, title: draft.title, tagline: shot.visualDescription, style, aspectRatio });
        const id = uid("asset");
        await saveBlob(assetBlobKey(id), blob, blob.type);
        assets.push({
          id,
          name: shot.insert.kind === "end" ? "End card" : `On screen: ${shot.insert.text.slice(0, 40)}`,
          category: "frame",
          description: shot.visualDescription.slice(0, 600),
          mimeType: blob.type,
          hasBlob: true,
          artStyle: draft.preset,
          artSource: "local",
          artUpdatedAt: now,
          createdAt: now + 50 + i,
        });
        startFrameAssetId = id;
      } catch {
        // The shot is still staged with characters, so a picture that fails to draw does not stop the story
      }
    }
    const beats = shot.plan.beats;
    const scene: SceneItem = {
      id: uid("scene"),
      order: i,
      title: shot.title || `Shot ${i + 1}`,
      durationSec: shot.durationSec,
      visualDescription: shot.visualDescription,
      cameraPrompt: shot.cameraPrompt,
      audioPrompt: shot.audioPrompt,
      actionBeats: beats
        .map((b, k) => ({
          startSec: b.startSec,
          endSec: beats[k + 1]?.startSec ?? shot.durationSec,
          action: `${b.actor}: ${b.action.replace("-", " ")}, ${b.emotion}`,
        }))
        .filter((b) => b.endSec > b.startSec),
      voiceover: shot.line,
      speaker: shot.speaker || undefined,
      topBanner: shot.topBanner || undefined,
      referenceAssetIds: assets.filter((a) => a.category === "character" && shot.plan.actors.some((p) => p.name === a.name)).map((a) => a.id),
      startFrameAssetId,
      trimStartSec: 0,
      nativeAudioMuted: false,
      nativeAudioVolume: 1,
      takes: [],
    };
    scene.staging = { plan: shot.plan, madeFor: stagingKey(scene) };
    scenes.push(scene);
    if (shot.speaker && shot.speaker !== "Narrator") lastSpeaker = shot.speaker;
  }

  return {
    id: uid("proj"),
    title: draft.title || "Untitled story",
    description: draft.logline,
    idea: raw.trim().slice(0, 1200),
    targetDurationSec: Math.round(draft.shots.reduce((n, s) => n + s.durationSec, 0)),
    platform: aspectRatio === "9:16" ? "shorts" : aspectRatio === "1:1" ? "square" : "youtube",
    aspectRatio,
    styleBible: { preset: draft.preset, palette: style.palette, lighting: style.lighting, tone: draft.tone },
    transition: "cut",
    assets,
    scenes,
    spendLedger: [],
    createdAt: now,
    updatedAt: now,
  };
}
