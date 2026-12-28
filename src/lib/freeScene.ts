import { apiFetch } from "./api";
import { getAssetBlob, getAvatar } from "./cast";
import { composeVideoPrompt, findCharacter, getSceneCast, voiceForScene } from "./consistency";
import { buildStyleSummary, getStyle } from "./constants";
import { isComedy } from "./styles";
import { renderFreeClip, type FreeClip } from "./freeRender";
import { base64ToBlob } from "./media";
import { buildLocalPlan, reconcilePlan, stagingKey } from "./scenePlan";
import type { Project, SceneItem, ScenePlan, StudioPreferences, VideoResolution, VideoTake } from "./schemas";

export interface FreeSceneResult {
  clip: FreeClip;
  plan: ScenePlan;
  svg?: string;
  engineLabel: string;
  voiceName?: string;
  /** True when a voice was made just now, which counts against the per-minute limit */
  usedLiveVoice: boolean;
  /** Things that did not go to plan, in plain words */
  notices: string[];
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Uses the saved voice line if there is one, otherwise asks the free Gemini voice for it. */
async function getVoice(
  project: Project,
  scene: SceneItem,
  prefs: StudioPreferences,
  onWait: (message: string) => void
): Promise<{ blob?: Blob; voiceName?: string; live: boolean; warning?: string }> {
  const voiceName = voiceForScene(project, scene, prefs.ttsVoice || "Kore");
  if (scene.voiceoverAudioKey) {
    try {
      const res = await fetch(`/api/storage/media?key=${encodeURIComponent(scene.voiceoverAudioKey)}`, { cache: "no-store" });
      if (res.ok) return { blob: await res.blob(), voiceName, live: false };
    } catch {
      // fall through to the live voice
    }
  }
  const line = scene.voiceover.trim();
  if (!line || project.voiceoverTrack?.hasBlob || !(prefs.enableFreeVoiceover ?? true)) return { live: false };

  let warning = "Voice unavailable";
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await apiFetch<{ base64: string; mimeType: string; voiceName: string }>("/api/audio/tts", {
      apiKey: prefs.apiKey,
      body: {
        text: line,
        voiceName,
        styleHint: `${scene.speaker ? `${scene.speaker} character voice, ` : ""}${project.styleBible.tone}`.slice(0, 300),
      },
    });
    if (res.ok && res.data?.base64) {
      return { blob: base64ToBlob(res.data.base64, res.data.mimeType || "audio/wav"), voiceName: res.data.voiceName, live: true };
    }
    warning = res.error?.message || warning;
    const daily = res.quota?.isDaily || /per day|daily/i.test(warning);
    const limited = res.error?.code === "RATE_LIMIT" || /429|rate|quota|exhaust/i.test(warning);
    if (daily || !limited || attempt === 2) break;
    onWait(`Free voice limit reached for this minute. Trying again in 21 seconds (${attempt + 2} of 3).`);
    await wait(21000);
  }
  return { live: false, warning };
}

/** Applies only what an instruction changes, so an edit without AI still keeps the rest of the shot. */
function editPlanLocally(previous: ScenePlan, project: Project, scene: SceneItem, durationSec: number, instruction: string): ScenePlan {
  const before = buildLocalPlan(project, scene, durationSec);
  const after = buildLocalPlan(project, scene, durationSec, instruction);
  const changed = (Object.keys(after) as Array<keyof ScenePlan>).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  return { ...previous, ...Object.fromEntries(changed.map((k) => [k, after[k]])) };
}

/** Makes one $0 clip: stages the locked characters, adds voice and sound, and renders it here. */
export async function makeFreeScene(options: {
  project: Project;
  scene: SceneItem;
  prefs: StudioPreferences;
  durationSec: number;
  resolution: VideoResolution;
  kind: "generate" | "edit" | "extend";
  parentTake?: VideoTake;
  /** What the user typed for an edit or extension */
  instruction?: string;
  onProgress: (pct: number) => void;
  onWait: (message: string) => void;
}): Promise<FreeSceneResult> {
  const { project, scene, prefs, durationSec, parentTake, instruction } = options;
  const style = getStyle(project.styleBible.preset);
  const notices: string[] = [];

  const { characters } = getSceneCast(project, scene);
  const speaker = findCharacter(project.assets, scene.speaker);

  // A picture chosen as the opening frame is animated as it is. A frame taken from the previous clip
  // is skipped, because the same characters already carry over and a still would freeze them.
  const startAsset = project.assets.find((a) => a.id === scene.startFrameAssetId && !a.id.startsWith("frame-"));
  const startBlob = startAsset ? await getAssetBlob(startAsset) : undefined;

  const voicePromise = getVoice(project, scene, prefs, options.onWait);

  const wantsArtwork = style.engine === "artwork" && !startBlob;
  const previousPlan = parentTake?.scenePlan;
  let plan: ScenePlan;
  let svg = wantsArtwork ? parentTake?.freeSceneSvg : undefined;

  if (options.kind === "extend" && previousPlan && !instruction && (svg || !wantsArtwork)) {
    // Nothing new was asked for, so the finished shot simply runs longer
    plan = previousPlan;
  } else if (options.kind === "generate" && !instruction && !wantsArtwork && scene.staging?.madeFor === stagingKey(scene)) {
    plan = scene.staging.plan;
  } else {
    const change = instruction
      ? options.kind === "extend"
        ? `The shot now lasts ${durationSec} seconds. Keep everything so far, then continue with: ${instruction}`
        : instruction
      : undefined;
    const res = await apiFetch<{ plan: unknown; svg?: string }>("/api/video/free-scene", {
      apiKey: prefs.apiKey,
      body: {
        title: scene.title.slice(0, 120) || "Scene",
        prompt: composeVideoPrompt(project, scene),
        engine: wantsArtwork ? "artwork" : "plan",
        durationSec,
        speaker: scene.speaker?.slice(0, 80),
        characters: characters.slice(0, 5).map((c) => ({ name: c.name.slice(0, 80), description: c.description.slice(0, 2000) })),
        previousPlan: change ? previousPlan : undefined,
        cameraHint: scene.cameraPrompt.slice(0, 1500),
        moodHint: scene.audioPrompt.slice(0, 1500),
        styleSummary: buildStyleSummary(project).slice(0, 4000),
        aspectRatio: project.aspectRatio,
        editInstruction: change?.slice(0, 1000),
        previousSvg: change && svg && svg.length < 80000 ? svg : undefined,
        textModel: prefs.textModel,
      },
    });
    if (res.ok && res.data?.plan) {
      plan = reconcilePlan(res.data.plan, project, scene, durationSec, instruction);
      svg = wantsArtwork ? res.data.svg : undefined;
    } else {
      plan = previousPlan && instruction
        ? editPlanLocally(previousPlan, project, scene, durationSec, instruction)
        : buildLocalPlan(project, scene, durationSec, instruction);
      const reason = res.error?.message || "Gemini did not answer.";
      notices.push(
        instruction
          ? `Only simple changes could be applied, because the AI director was unavailable: ${reason}`
          : `Staged from the script's keywords, because the AI director was unavailable: ${reason}`
      );
      if (wantsArtwork && !svg) notices.push("Shown with posed characters instead of a designed illustration.");
    }
  }

  const voice = await voicePromise;
  if (voice.warning) notices.push(`No voice this time: ${voice.warning}`);

  const staged = plan.actors.flatMap((a) => {
    const asset = findCharacter(project.assets, a.name);
    return asset ? [{ name: a.name, avatar: getAvatar(asset) }] : [];
  });
  if (!staged.length && !startBlob && !svg) {
    notices.push("No characters are on screen. Add them to the Asset Library and name them in the scene.");
  }

  const imageUrl = startBlob ? URL.createObjectURL(startBlob) : undefined;
  try {
    const clip = await renderFreeClip({
      style,
      plan,
      actors: staged,
      speaker: speaker?.name,
      voiceover: scene.voiceover,
      speakerOnScreen: Boolean(speaker && scene.voiceover.trim()),
      artwork: imageUrl ? { imageUrl } : svg ? { svg } : undefined,
      durationSec,
      aspectRatio: project.aspectRatio,
      resolution: options.resolution,
      voiceoverBlob: voice.blob,
      enableAmbient: prefs.enableAmbientAudio ?? true,
      comedy: isComedy(project.styleBible),
      seed: scene.id,
      onProgress: options.onProgress,
    });
    return {
      clip,
      plan,
      svg,
      engineLabel: imageUrl ? "Animated picture" : svg ? "Animated illustration" : `${style.label} characters`,
      voiceName: voice.blob ? voice.voiceName : undefined,
      usedLiveVoice: voice.live,
      notices,
    };
  } finally {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
  }
}
