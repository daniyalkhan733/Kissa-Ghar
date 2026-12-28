import { z } from "zod";

export const AspectRatioSchema = z.enum(["9:16", "16:9", "1:1"]);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ResolutionSchema = z.enum(["360p", "720p", "1080p", "4k"]);
export type VideoResolution = z.infer<typeof ResolutionSchema>;

export const StylePresetSchema = z.enum([
  "blocky-avatar",
  "voxel-world",
  "brick-toy",
  "low-poly",
  "pixel-art",
  "flat-2d",
  "doodle-sketch",
  "motion-graphics",
  "pixar-3d",
  "chibi-vinyl",
  "anime-2d",
  "comic-ink",
  "claymation",
  "paper-cutout",
  "watercolor-folk",
  "indian-miniature",
  "office-sitcom",
  "custom",
]);
export type StylePreset = z.infer<typeof StylePresetSchema>;

export const TransitionSchema = z.enum(["cut", "crossfade"]);
export type TransitionType = z.infer<typeof TransitionSchema>;

export const AssetCategorySchema = z.enum([
  "character",
  "location",
  "prop",
  "style",
  "frame",
]);
export type AssetCategory = z.infer<typeof AssetCategorySchema>;

export const TakeStatusSchema = z.enum([
  "queued",
  "generating",
  "completed",
  "failed",
]);
export type TakeStatus = z.infer<typeof TakeStatusSchema>;

export const StudioStageSchema = z.enum([
  "script",
  "assets",
  "generate",
  "preview",
]);
export type StudioStage = z.infer<typeof StudioStageSchema>;

/* -------------------------------------------------------------------------- */
/* Locked character looks & shot plans                                        */
/* -------------------------------------------------------------------------- */

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Exact buildable look of a character. Stored on the asset so every scene draws the same person. */
export const AvatarSpecSchema = z.object({
  creature: z.enum(["human", "robot", "flyer", "bird", "quadruped", "fish"]).catch("human"),
  build: z.enum(["child", "slim", "average", "large"]).catch("average"),
  skin: HexColor.catch("#c68642"),
  eyeColor: HexColor.catch("#3b2314"),
  hairStyle: z
    .enum(["bald", "short", "spiky", "long", "bob", "bun", "braid", "curly", "sides"])
    .catch("short"),
  hairColor: HexColor.catch("#1c1917"),
  facialHair: z.enum(["none", "mustache", "handlebar", "beard", "long-beard"]).catch("none"),
  eyewear: z.enum(["none", "glasses", "sunglasses"]).catch("none"),
  headwear: z.enum(["none", "cap", "turban", "hood", "crown", "hat"]).catch("none"),
  headwearColor: HexColor.catch("#dc2626"),
  mask: z.boolean().catch(false),
  topStyle: z
    .enum(["tshirt", "shirt", "kurta", "hoodie", "jacket", "suit", "dress", "saree", "armor"])
    .catch("tshirt"),
  topColor: HexColor.catch("#2563eb"),
  topAccentColor: HexColor.catch("#f8fafc"),
  /** Sleeveless layer worn open over the top, such as a vest or Nehru jacket */
  vestColor: HexColor.optional().catch(undefined),
  bottomColor: HexColor.catch("#334155"),
  shoeColor: HexColor.catch("#27272a"),
  accessories: z
    .array(z.enum(["chain", "scarf", "cape", "backpack", "tie", "lanyard", "tilak", "bindi", "earrings", "mug"]))
    .max(8)
    .catch([]),
  accessoryColor: HexColor.catch("#f5b301"),
});
export type AvatarSpec = z.infer<typeof AvatarSpecSchema>;

export const ActorActionSchema = z.enum([
  "idle",
  "talk",
  "walk",
  "run",
  "wave",
  "jump",
  "dance",
  "point",
  "cheer",
  "sit",
  "look-up",
  "scared",
  "hold",
  "phone-call",
  "laugh",
]);
export type ActorAction = z.infer<typeof ActorActionSchema>;

export const EmotionSchema = z.enum([
  "neutral",
  "happy",
  "sad",
  "angry",
  "surprised",
  "scared",
  "smug",
  "sleepy",
]);
export type Emotion = z.infer<typeof EmotionSchema>;

export const CameraMoveSchema = z.enum([
  "zoom-in",
  "zoom-out",
  "pan-left",
  "pan-right",
  "tilt-up",
  "tilt-down",
  "drift",
  "orbit",
  "static",
]);

export const ScenePlanSchema = z.object({
  shot: z.enum(["wide", "medium", "close"]).catch("medium"),
  camera: CameraMoveSchema.catch("zoom-in"),
  particles: z.enum(["fireflies", "rain", "embers", "snow", "dust", "none"]).catch("none"),
  effect: z.enum(["none", "portal", "lightning", "sparkle", "confetti", "speed-lines"]).catch("none"),
  accentColor: HexColor.catch("#f59e0b"),
  setting: z
    .object({
      kind: z
        .enum([
          "office",
          "home",
          "school",
          "shop",
          "street",
          "village",
          "rooftop",
          "forest",
          "beach",
          "mountain",
          "desert",
          "stage",
          "space",
        ])
        .catch("street"),
      time: z.enum(["dawn", "day", "sunset", "night"]).catch("day"),
      primaryColor: HexColor.catch("#c9a27a"),
      accentColor: HexColor.catch("#f59e0b"),
    })
    .catch({ kind: "street", time: "day", primaryColor: "#c9a27a", accentColor: "#f59e0b" }),
  props: z
    .array(
      z.object({
        type: z
          .enum([
            "table",
            "chair",
            "lamp",
            "tree",
            "rock",
            "car",
            "box",
            "lantern",
            "book",
            "cup",
            "ball",
            "flower",
            "sign",
            "computer",
            "bench",
            "boat",
          ])
          .catch("box"),
        color: HexColor.catch("#f59e0b"),
        x: z.number().min(-1).max(1).catch(0.7),
        z: z.number().min(-1).max(1).catch(-0.3),
      })
    )
    .max(10)
    .catch([]),
  actors: z
    .array(
      z.object({
        name: z.string().max(80),
        x: z.number().min(-1).max(1).catch(0),
        facing: z.enum(["left", "right", "camera"]).catch("camera"),
        action: ActorActionSchema.catch("idle"),
        emotion: EmotionSchema.catch("neutral"),
      })
    )
    .max(5)
    .catch([]),
  beats: z
    .array(
      z.object({
        startSec: z.number().min(0).max(30).catch(0),
        actor: z.string().max(80),
        action: ActorActionSchema.catch("idle"),
        emotion: EmotionSchema.catch("neutral"),
      })
    )
    .max(16)
    .catch([]),
});
export type ScenePlan = z.infer<typeof ScenePlanSchema>;

export interface ActionBeat {
  startSec: number;
  endSec: number;
  action: string;
}

export interface StyleBible {
  preset: StylePreset;
  customStyle?: string;
  palette: string;
  lighting: string;
  tone: string;
}

export interface ProjectAsset {
  id: string;
  name: string;
  category: AssetCategory;
  description: string;
  mimeType: string;
  /** Stored as Blob in studio-data/media/assets (with IndexedDB fallback) under key `asset:<id>` */
  hasBlob: boolean;
  /** Optional inline SVG/data URL preview for demo or quick thumbs */
  previewUrl?: string;
  /** Optional linked global vault character ID */
  vaultCharacterId?: string;
  /** Optional default TTS voice carried over from vault */
  defaultVoice?: string;
  /** Style preset the artwork was made in, so a style change can be flagged */
  artStyle?: StylePreset;
  /** "local" = simple $0 sheet drawn on this computer, "ai" = image model */
  artSource?: "local" | "ai";
  /** Changes whenever the artwork is replaced, so previews reload */
  artUpdatedAt?: number;
  /** Set when the description was edited after the artwork was made */
  artOutdated?: boolean;
  /** Look corrected by hand. Without it the look is read from the description. */
  avatar?: AvatarSpec;
  createdAt: number;
}

export const SitcomRigSchema = z.enum(["lalaji", "doom", "fresher", "senior", "hr"]);
export type SitcomRigId = z.infer<typeof SitcomRigSchema>;

export interface GlobalCharacter {
  id: string;
  name: string;
  role: string;
  appearance: string;
  outfit: string;
  personality: string;
  catchphrases: string;
  defaultVoice: string;
  sitcomRig?: SitcomRigId;
  artStyle?: StylePreset;
  artSource?: "local" | "ai";
  avatar?: AvatarSpec;
  mimeType: string;
  hasBlob: boolean;
  previewUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export const GlobalCharacterSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(80),
  role: z.string().max(80).default("Character"),
  appearance: z.string().max(1200).default(""),
  outfit: z.string().max(800).default(""),
  personality: z.string().max(800).default(""),
  catchphrases: z.string().max(600).default(""),
  defaultVoice: z.string().max(40).default("Kore"),
  sitcomRig: SitcomRigSchema.optional(),
  artStyle: StylePresetSchema.optional().catch(undefined),
  artSource: z.enum(["local", "ai"]).optional().catch(undefined),
  avatar: AvatarSpecSchema.optional().catch(undefined),
  mimeType: z.string().default("image/png"),
  hasBlob: z.boolean().default(false),
  previewUrl: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export const WorldAssetKindSchema = z.enum(["location", "prop", "style"]);
export type WorldAssetKind = z.infer<typeof WorldAssetKindSchema>;

export interface WorldAsset {
  id: string;
  name: string;
  kind: WorldAssetKind;
  setting: string;
  atmosphere: string;
  lighting: string;
  palette: string;
  notes: string;
  mimeType: string;
  hasBlob: boolean;
  previewUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export const WorldAssetSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(80),
  kind: WorldAssetKindSchema.default("location"),
  setting: z.string().max(400).default(""),
  atmosphere: z.string().max(600).default(""),
  lighting: z.string().max(400).default(""),
  palette: z.string().max(400).default(""),
  notes: z.string().max(800).default(""),
  mimeType: z.string().default("image/svg+xml"),
  hasBlob: z.boolean().default(false),
  previewUrl: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export const GenerationModeSchema = z.enum(["free", "omni"]);
export type GenerationMode = z.infer<typeof GenerationModeSchema>;

export interface VideoTake {
  id: string;
  sceneId: string;
  version: number;
  status: TakeStatus;
  /** Server-side Interactions API id used for multi-turn editing & extending */
  interactionId?: string;
  /** Parent take id if branched via edit/extend */
  parentTakeId?: string;
  kind: "generate" | "edit" | "extend" | "upscale";
  editInstruction?: string;
  promptUsed: string;
  durationSec: number;
  resolution: VideoResolution;
  aspectRatio: AspectRatio;
  model: string;
  estimatedCostUsd: number;
  /** Stored as Blob in IndexedDB under key `take:<id>` */
  hasVideoBlob: boolean;
  /** Mime type of stored video blob (video/webm for Free Tier, video/mp4 for Omni) */
  videoMimeType?: string;
  /** Whether audio (VO and/or ambient SFX) is baked into the clip */
  hasAudio?: boolean;
  /** Saved TTS voice used if narrated */
  voiceName?: string;
  /** Saved SVG markup for free-tier multi-turn re-rendering */
  freeSceneSvg?: string;
  /** Shot plan used by the free renderers, kept so edits build on it */
  scenePlan?: ScenePlan;
  /** Start time in seconds of each spoken word, measured from the voice track */
  wordTimings?: number[];
  /** Camera & particle metadata for free-tier renders */
  freeMotion?: {
    camera: z.infer<typeof CameraMoveSchema>;
    particles: "fireflies" | "rain" | "embers" | "snow" | "dust" | "none";
    accentColor: string;
  };
  /** Optional remote/data URL for demo mode */
  demoFrameUrl?: string;
  /** Cached last-frame data URL extracted via canvas */
  lastFrameUrl?: string;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface HudCardOverlay {
  title: string;
  metric: string;
  badge?: string;
}

export interface SceneItem {
  id: string;
  order: number;
  title: string;
  durationSec: number;
  visualDescription: string;
  cameraPrompt: string;
  audioPrompt: string;
  /** Timed actions inside the shot */
  actionBeats?: ActionBeat[];
  voiceover: string;
  /** Optional character speaker name for multi-voice sitcom dialogue */
  speaker?: string;
  /** Optional Gemini TTS voice override per scene (e.g. Charon, Puck, Aoede) */
  voiceName?: string;
  /** Optional saved per-scene voiceover media key (e.g. `scenevo:last-door-hi-s1`) baked directly into renders */
  voiceoverAudioKey?: string;
  /** Optional bright top pill banner overlay (e.g. "BIG EXCEL + SERIOUS FACE") */
  topBanner?: string;
  /** Optional dark slate UI/chart gag card overlay */
  hudCard?: HudCardOverlay;
  refinedPrompt?: string;
  /** Asset IDs from the project library (max 6) */
  referenceAssetIds: string[];
  /** Optional explicit start/end frame asset IDs */
  startFrameAssetId?: string;
  endFrameAssetId?: string;
  /** Hand-made staging for $0 clips. Used as is until the scene's description, camera or beats change. */
  staging?: { plan: ScenePlan; madeFor: string };
  /** Active starred take id */
  starredTakeId?: string;
  /** Non-destructive trim controls (seconds) */
  trimStartSec: number;
  trimEndSec?: number;
  /** Per-scene native audio controls */
  nativeAudioMuted: boolean;
  nativeAudioVolume: number; // 0 to 1
  takes: VideoTake[];
}

export interface SpendEntry {
  id: string;
  sceneId?: string;
  takeId?: string;
  label: string;
  model: string;
  resolution?: VideoResolution;
  durationSec?: number;
  amountUsd: number;
  createdAt: number;
}

export interface CritiqueItem {
  severity: "info" | "warn" | "strong";
  category: "hook" | "pacing" | "continuity" | "audio" | "camera";
  sceneNumber?: number;
  note: string;
  suggestion: string;
}

export interface DirectorCritique {
  overallScore: number;
  summary: string;
  items: CritiqueItem[];
  generatedAt: number;
}

export interface AudioTrackMeta {
  name: string;
  mimeType: string;
  volume: number; // 0 to 1
  hasBlob: boolean;
}

export interface Project {
  id: string;
  title: string;
  description: string;
  idea: string;
  targetDurationSec: number;
  platform: "shorts" | "youtube" | "square" | "film";
  aspectRatio: AspectRatio;
  styleBible: StyleBible;
  transition: TransitionType;
  assets: ProjectAsset[];
  scenes: SceneItem[];
  critique?: DirectorCritique;
  spendLedger: SpendEntry[];
  voiceoverTrack?: AudioTrackMeta;
  bgmTrack?: AudioTrackMeta;
  isDemo?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StudioPreferences {
  apiKey: string;
  /** "free" = $0 Gemini Flash + SVG/Canvas WebM renderer (no billing). "omni" = paid video/image APIs. */
  generationMode: GenerationMode;
  textModel: string;
  videoModel: string;
  imageModel: string;
  defaultResolution: VideoResolution;
  concurrency: 1 | 2;
  ttsVoice: string;
  enableAmbientAudio: boolean;
  enableFreeVoiceover: boolean;
  uiMode?: "easy" | "pro";
  activeProjectId?: string;
  lastValidatedAt?: number;
  validationStatus?: "idle" | "valid" | "invalid" | "env";
  validationMessage?: string;
}

/* -------------------------------------------------------------------------- */
/* API Request & Response Zod Schemas                                         */
/* -------------------------------------------------------------------------- */

export const ScriptSceneDraftSchema = z.object({
  title: z.string().min(1).max(80),
  durationSec: z.number().int().min(3).max(15),
  visualDescription: z.string().min(10).max(1200),
  cameraPrompt: z.string().min(5).max(800),
  audioPrompt: z.string().min(5).max(600),
  voiceover: z.string().max(400),
  speaker: z.string().max(60).optional(),
  actionBeats: z
    .array(
      z.object({
        startSec: z.number().min(0).max(15),
        endSec: z.number().min(0).max(15),
        action: z.string().min(2).max(400),
      })
    )
    .max(8)
    .catch([]),
  topBanner: z.string().max(90).optional(),
  hudCard: z
    .object({
      title: z.string().max(50),
      metric: z.string().max(80),
      badge: z.string().max(30).optional(),
    })
    .optional(),
  suggestedCharacters: z.array(z.string()).default([]),
});

export const ScriptRequestSchema = z.object({
  idea: z.string().min(5, "Describe your story idea in at least a few words.").max(1200),
  targetDurationSec: z.number().int().min(12).max(120).default(35),
  tone: z.string().min(2).max(120).default("Warm, cinematic, wondrous"),
  platform: z.enum(["shorts", "youtube", "square", "film"]).default("shorts"),
  aspectRatio: AspectRatioSchema.default("9:16"),
  styleSummary: z.string().max(4000).default(""),
  sitcomMode: z.boolean().default(false),
  characters: z
    .array(z.object({ name: z.string(), description: z.string() }))
    .default([]),
  textModel: z.string().min(1).optional(),
});

export const ScriptResponseSchema = z.object({
  title: z.string(),
  logline: z.string(),
  cast: z
    .array(z.object({ name: z.string().min(1).max(80), description: z.string().min(5).max(1500) }))
    .max(6)
    .catch([]),
  scenes: z.array(ScriptSceneDraftSchema).min(3).max(12),
});

/* -------------------------------------------------------------------------- */
/* Master story box: any text in, a fully staged project out                  */
/* -------------------------------------------------------------------------- */

const shortText = (max: number) => z.string().transform((s) => s.trim().slice(0, max));

/** A picture shown instead of characters: a computer screen, a pop-up message or a title card. */
export const StoryInsertSchema = z.object({
  kind: z.enum(["screen", "notice", "end"]),
  text: shortText(200),
});
export type StoryInsert = z.infer<typeof StoryInsertSchema>;

export const StoryShotSchema = z.object({
  title: shortText(80),
  durationSec: z.number().min(1).max(15).catch(3),
  /** Exact cast name, "Narrator", or empty */
  speaker: shortText(80).catch(""),
  line: shortText(400).catch(""),
  visualDescription: shortText(1200),
  cameraPrompt: shortText(400).catch("Medium shot, slow push in"),
  audioPrompt: shortText(400).catch(""),
  topBanner: shortText(60).optional().catch(undefined),
  insert: StoryInsertSchema.optional().catch(undefined),
  plan: ScenePlanSchema,
});
export type StoryShot = z.infer<typeof StoryShotSchema>;

export const StoryDraftSchema = z.object({
  title: shortText(120),
  logline: shortText(400).catch(""),
  tone: shortText(200).catch("Warm, cinematic, wondrous"),
  preset: StylePresetSchema.catch("pixar-3d"),
  styleReason: shortText(160).catch(""),
  cast: z.array(z.object({ name: shortText(80), description: shortText(1500) })).max(8).catch([]),
  shots: z.array(StoryShotSchema).min(1).max(45),
});
export type StoryDraft = z.infer<typeof StoryDraftSchema>;

export const StoryRequestSchema = z.object({
  story: z.string().min(3, "Write or paste a story first.").max(40000),
  /** Set when the user or the story itself already decided */
  preset: StylePresetSchema.optional(),
  aspectRatio: AspectRatioSchema.default("9:16"),
  targetDurationSec: z.number().int().min(8).max(300).optional(),
  /** What the built-in reader found, so the model keeps the same names */
  characters: z.array(z.object({ name: z.string().max(80), description: z.string().max(1500) })).max(8).default([]),
  /** "script" keeps every line word for word, "idea" lets the model write the dialogue */
  format: z.enum(["script", "chat", "scenes", "story", "idea"]).default("story"),
  textModel: z.string().optional(),
});

export const CritiqueRequestSchema = z.object({
  projectTitle: z.string().min(1),
  platform: z.enum(["shorts", "youtube", "square", "film"]),
  targetDurationSec: z.number().int().min(6).max(300),
  styleSummary: z.string().default(""),
  scenes: z
    .array(
      z.object({
        order: z.number().int(),
        title: z.string(),
        durationSec: z.number(),
        visualDescription: z.string(),
        cameraPrompt: z.string(),
        audioPrompt: z.string(),
        voiceover: z.string(),
      })
    )
    .min(1),
  textModel: z.string().optional(),
});

export const CritiqueResponseSchema = z.object({
  overallScore: z.number().min(0).max(100),
  summary: z.string(),
  items: z
    .array(
      z.object({
        severity: z.enum(["info", "warn", "strong"]),
        category: z.enum(["hook", "pacing", "continuity", "audio", "camera"]),
        sceneNumber: z.number().int().optional(),
        note: z.string(),
        suggestion: z.string(),
      })
    )
    .min(1)
    .max(12),
});

export const RefineRequestSchema = z.object({
  scene: z.object({
    title: z.string(),
    durationSec: z.number(),
    visualDescription: z.string(),
    cameraPrompt: z.string(),
    audioPrompt: z.string(),
    voiceover: z.string(),
    speaker: z.string().optional(),
    actionBeats: z.array(z.object({ startSec: z.number(), endSec: z.number(), action: z.string() })).default([]),
  }),
  styleSummary: z.string().default(""),
  characters: z
    .array(z.object({ name: z.string(), category: z.string(), description: z.string() }))
    .default([]),
  aspectRatio: AspectRatioSchema.default("9:16"),
  textModel: z.string().optional(),
});

export const AssetGenerateRequestSchema = z.object({
  name: z.string().min(1).max(80),
  category: AssetCategorySchema.default("character"),
  description: z.string().min(5).max(4000),
  styleSummary: z.string().max(4000).default(""),
  aspectRatio: AspectRatioSchema.default("16:9"),
  mode: GenerationModeSchema.default("free"),
  textModel: z.string().optional(),
  imageModel: z.string().optional(),
});

export const FreeSceneRequestSchema = z.object({
  title: z.string().min(1).max(120),
  prompt: z.string().min(5).max(8000),
  /** "plan" stages the locked characters; "artwork" also designs a full illustration */
  engine: z.enum(["plan", "artwork"]).default("plan"),
  durationSec: z.number().min(1).max(30).default(6),
  speaker: z.string().max(80).optional(),
  characters: z
    .array(z.object({ name: z.string().max(80), description: z.string().max(2000) }))
    .max(5)
    .default([]),
  previousPlan: ScenePlanSchema.optional(),
  cameraHint: z.string().max(1500).default(""),
  moodHint: z.string().max(1500).default(""),
  styleSummary: z.string().max(4000).default(""),
  aspectRatio: AspectRatioSchema.default("9:16"),
  editInstruction: z.string().max(1000).optional(),
  previousSvg: z.string().max(80000).optional(),
  textModel: z.string().optional(),
});

export const InlineImageSchema = z.object({
  name: z.string().optional(),
  role: z.enum(["reference", "start_frame", "end_frame"]).default("reference"),
  mimeType: z.string().min(3),
  base64: z.string().min(10),
});

export const KeyframeRequestSchema = z.object({
  prompt: z.string().min(5).max(8000),
  position: z.enum(["start", "end"]).default("start"),
  aspectRatio: AspectRatioSchema.default("9:16"),
  references: z.array(InlineImageSchema).max(6).default([]),
  imageModel: z.string().optional(),
});

export const VideoGenerateRequestSchema = z.object({
  prompt: z.string().min(5).max(8000),
  durationSec: z.number().int().min(3).max(15).default(6),
  resolution: ResolutionSchema.default("720p"),
  aspectRatio: AspectRatioSchema.default("9:16"),
  videoModel: z.string().optional(),
  references: z.array(InlineImageSchema).max(6).default([]),
  startFrame: InlineImageSchema.optional(),
  endFrame: InlineImageSchema.optional(),
});

export const VideoEditRequestSchema = z.object({
  previousInteractionId: z.string().min(1),
  mode: z.enum(["edit", "extend", "upscale"]).default("edit"),
  instruction: z.string().min(3).max(2000),
  durationSec: z.number().int().min(3).max(15).optional(),
  resolution: ResolutionSchema.optional(),
  aspectRatio: AspectRatioSchema.optional(),
  videoModel: z.string().optional(),
});

export const VideoStatusRequestSchema = z.object({
  interactionId: z.string().min(1),
  includeVideo: z.boolean().default(true),
});

export const ValidateRequestSchema = z.object({
  textModel: z.string().optional(),
});

export const TtsRequestSchema = z.object({
  text: z.string().min(1).max(1200),
  voiceName: z.string().min(1).max(40).default("Kore"),
  styleHint: z.string().max(300).optional(),
});
