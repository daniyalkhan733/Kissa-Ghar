import type {
  AspectRatio,
  Project,
  StylePreset,
  StudioPreferences,
  VideoResolution,
} from "./schemas";

export const APP_NAME = "Kissa Ghar";
export const APP_TAGLINE = "AI Animated Story Studio";

export const DEFAULT_TEXT_MODEL = "gemini-2.5-flash";
export const DEFAULT_VIDEO_MODEL = "gemini-omni-1.2-flash";
export const DEFAULT_IMAGE_MODEL = "gemini-nano-banana-3";

export const TEXT_MODEL_OPTIONS = [
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Best Free Tier)" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite (Fast Free)" },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash (Latest)" },
];

export const IMAGE_MODEL_OPTIONS = [
  { id: "gemini-nano-banana-3", label: "Nano Banana 3 (Paid Billing)" },
  { id: "gemini-nano-banana-2.1", label: "Nano Banana 2.1 (Paid Billing)" },
  { id: "gemini-3.1-flash-image", label: "Gemini 3.1 Flash Image (Paid Billing)" },
];

export const TTS_VOICE_OPTIONS = [
  { id: "Kore", label: "Kore (Warm Storyteller)" },
  { id: "Aoede", label: "Aoede (Gentle / Female Lead)" },
  { id: "Charon", label: "Charon (Boss / Deep Authority)" },
  { id: "Puck", label: "Puck (Fresher / Energetic Comic)" },
  { id: "Fenrir", label: "Fenrir (Senior / Bold Satire)" },
];

export const SITCOM_SPEAKER_VOICES: Record<string, string> = {
  "Lalaji (Boss)": "Charon",
  "Fresher": "Puck",
  "Purana Khiladi": "Fenrir",
  "Female Employee": "Aoede",
  "Narrator": "Kore",
};

export function resolveSpeakerVoice(speaker?: string, fallbackVoice = "Kore"): string {
  if (!speaker) return fallbackVoice;
  const lower = speaker.toLowerCase();
  if (lower.includes("boss") || lower.includes("lala") || lower.includes("manager")) return "Charon";
  if (lower.includes("fresher") || lower.includes("intern") || lower.includes("junior")) return "Puck";
  if (lower.includes("senior") || lower.includes("purana") || lower.includes("khiladi") || lower.includes("bro") || lower.includes("uncle")) return "Fenrir";
  if (lower.includes("female") || lower.includes("hr") || lower.includes("admin") || lower.includes("woman") || lower.includes("girl")) return "Aoede";
  return SITCOM_SPEAKER_VOICES[speaker] || fallbackVoice;
}

export const DEFAULT_PREFERENCES: StudioPreferences = {
  apiKey: "",
  generationMode: "free",
  textModel: DEFAULT_TEXT_MODEL,
  videoModel: DEFAULT_VIDEO_MODEL,
  imageModel: DEFAULT_IMAGE_MODEL,
  defaultResolution: "360p",
  concurrency: 1,
  ttsVoice: "Kore",
  enableAmbientAudio: true,
  enableFreeVoiceover: true,
  uiMode: "easy",
  validationStatus: "idle",
};

/** Verified per-second rates for gemini-omni-1.2-flash (video + native audio) */
export const VIDEO_RATE_PER_SEC: Record<VideoResolution, number> = {
  "360p": 0.0232,
  "720p": 0.0695,
  "1080p": 0.1043,
  "4k": 0.2085,
};

export const RESOLUTION_META: Record<
  VideoResolution,
  { label: string; tag: string; desc: string }
> = {
  "360p": { label: "360p", tag: "Draft", desc: "Fastest & cheapest for timing checks" },
  "720p": { label: "720p", tag: "Standard", desc: "Balanced quality & iteration speed" },
  "1080p": { label: "1080p", tag: "HD Final", desc: "Crisp upsampled output for publishing" },
  "4k": { label: "4K", tag: "Cinema", desc: "Maximum detail, highest cost" },
};

export const ASPECT_RATIO_META: Record<
  AspectRatio,
  { label: string; platform: string; width: number; height: number; cssClass: string }
> = {
  "9:16": {
    label: "9:16 Vertical",
    platform: "Shorts / Reels / TikTok",
    width: 1080,
    height: 1920,
    cssClass: "aspect-[9/16]",
  },
  "16:9": {
    label: "16:9 Landscape",
    platform: "YouTube / Cinema",
    width: 1920,
    height: 1080,
    cssClass: "aspect-video",
  },
  "1:1": {
    label: "1:1 Square",
    platform: "Feed / Carousel",
    width: 1080,
    height: 1080,
    cssClass: "aspect-square",
  },
};

export const STYLE_PRESETS: Record<
  StylePreset,
  { label: string; description: string; palette: string; lighting: string }
> = {
  "pixar-3d": {
    label: "3D Animated Film",
    description: "Expressive stylized 3D characters, tactile fabrics, rich subsurface scattering, cinematic depth of field",
    palette: "Warm amber, teal shadows, rich jewel accents",
    lighting: "Golden rim light, soft volumetric key, bounce fill",
  },
  "anime-2d": {
    label: "2D Anime",
    description: "Hand-painted studio anime aesthetic, crisp expressive linework, lush painted backgrounds, atmospheric sky gradients",
    palette: "Saffron dusk, indigo night, vibrant sakura highlights",
    lighting: "Dramatic backlit silhouettes, glowing floating dust motes",
  },
  "watercolor-folk": {
    label: "Illustrated Folk Tale",
    description: "Storybook watercolor and gouache illustration, visible paper grain, delicate gold ink accents, whimsical proportions",
    palette: "Terracotta, saffron, peacock blue, parchment cream",
    lighting: "Lantern glow pooling across textured matte washes",
  },
  claymation: {
    label: "Stop-Motion Claymation",
    description: "Hand-crafted miniature sets, subtle thumbprint clay textures, charming tactile stop-motion cadence at 12fps feel",
    palette: "Earthy ochre, forest moss, cobalt ceramic, warm brass",
    lighting: "Practical miniature tungsten lamps, cozy soft shadows",
  },
  "motion-graphics": {
    label: "Editorial Motion Graphics",
    description: "Sleek kinetic 2D/2.5D vector geometry, clean typographic rhythm, smooth easing curves, layered parallax",
    palette: "Obsidian matte, electric saffron, crisp ivory, muted slate",
    lighting: "Subtle rim glows and crisp flat-shaded depth planes",
  },
  "office-sitcom": {
    label: "Lala Office Sitcom",
    description: "Stylized low-poly / clean cartoon Indian office comedy with bold expressive faces, active-speaker color spotlighting, desaturated background reactions, witty office signs & dark HUD gag overlays",
    palette: "Cool cubicle grey, white desk surfaces, pops of maroon/teal/mustard, bright yellow karaoke highlight, emerald pill banners, dark slate HUD cards",
    lighting: "Flat punchy sitcom office lighting with dramatic spotlight pop on the active speaker",
  },
  custom: {
    label: "Custom Style",
    description: "Define your own visual direction in the Style Bible",
    palette: "Custom palette",
    lighting: "Custom lighting",
  },
};

export const TONE_PRESETS = [
  "Warm, wondrous, nostalgic",
  "Playful, witty, fast-paced",
  "Suspenseful, moody, atmospheric",
  "Heartfelt, poetic, gentle",
  "Epic, energetic, heroic",
];

function svgPoster(title: string, subtitle: string, c1: string, c2: string, accent: string, emoji: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 1280">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="42%" r="48%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="720" height="1280" fill="url(#g)"/>
  <circle cx="360" cy="520" r="340" fill="url(#glow)"/>
  <circle cx="360" cy="520" r="140" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-width="2" stroke-dasharray="10 10"/>
  <text x="360" y="555" font-size="132" text-anchor="middle">${emoji}</text>
  <text x="360" y="760" font-family="system-ui, sans-serif" font-size="38" font-weight="700" fill="#ffffff" text-anchor="middle">${title}</text>
  <text x="360" y="818" font-family="system-ui, sans-serif" font-size="24" fill="#e4e4e7" fill-opacity="0.82" text-anchor="middle">${subtitle}</text>
  <rect x="210" y="868" width="300" height="44" rx="22" fill="#ffffff" fill-opacity="0.1"/>
  <text x="360" y="897" font-family="monospace" font-size="17" fill="${accent}" text-anchor="middle">DEMO STORYBOARD</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildStyleSummary(project: Pick<Project, "styleBible">): string {
  const preset = STYLE_PRESETS[project.styleBible.preset];
  const base =
    project.styleBible.preset === "custom"
      ? project.styleBible.customStyle || "Custom cinematic animated style"
      : `${preset.label}: ${preset.description}`;
  return `${base}. Color palette: ${project.styleBible.palette}. Lighting: ${project.styleBible.lighting}. Tone: ${project.styleBible.tone}.`;
}

export function createDemoProject(): Project {
  const now = Date.now();
  return {
    id: "demo-kissa-ghar-jaipur",
    title: "The Lantern Weaver of Jaipur",
    description:
      "A 30-second animated folk tale about a young girl who weaves trapped fireflies into paper lanterns to guide lost monsoon travelers home.",
    idea: "In twilight Jaipur, an imaginative young artisan named Meera releases glowing firefly lanterns across monsoon rooftops to bring the town's electricity back with magic.",
    targetDurationSec: 32,
    platform: "shorts",
    aspectRatio: "9:16",
    styleBible: {
      preset: "watercolor-folk",
      palette: "Deep indigo monsoon sky, warm saffron marigold, terracotta pink, glowing gold leaf",
      lighting: "Volumetric amber lantern glow cutting through warm misty twilight rain",
      tone: "Wondrous, poetic, gently magical",
    },
    transition: "crossfade",
    isDemo: true,
    assets: [
      {
        id: "demo-asset-meera",
        name: "Meera",
        category: "character",
        description:
          "10-year-old artisan girl wearing a saffron cotton kurta, braided dark hair with a tiny brass clip, wide curious eyes, ink-stained fingers.",
        mimeType: "image/svg+xml",
        hasBlob: false,
        previewUrl: svgPoster("Meera", "Protagonist • Saffron kurta", "#241932", "#4b2234", "#f59e0b", "👧"),
        createdAt: now - 100000,
      },
      {
        id: "demo-asset-pip",
        name: "Pip the Firefly",
        category: "character",
        description:
          "Tiny mischievous golden firefly with expressive glowing wings and a swirling amber light trail.",
        mimeType: "image/svg+xml",
        hasBlob: false,
        previewUrl: svgPoster("Pip", "Companion • Golden firefly", "#101828", "#2d1f14", "#fde047", "✨"),
        createdAt: now - 90000,
      },
      {
        id: "demo-asset-haveli",
        name: "Twilight Rooftop Haveli",
        category: "location",
        description:
          "Ornate sandstone rooftop overlooking pink-walled Jaipur alleys during a calm monsoon dusk, wet glistening tiles, arched jharokha balconies.",
        mimeType: "image/svg+xml",
        hasBlob: false,
        previewUrl: svgPoster("Rooftop Haveli", "Location • Monsoon dusk", "#0f172a", "#3b1d2e", "#fb923c", "🕌"),
        createdAt: now - 80000,
      },
    ],
    scenes: [
      {
        id: "demo-scene-1",
        order: 0,
        title: "The Blackout Dusk",
        durationSec: 6,
        visualDescription:
          "Wide vertical shot of Jaipur's sandstone rooftops right as a warm monsoon drizzle starts. Town lights flicker off one by one until only a tiny brass desk lamp glows inside Meera's arched balcony.",
        cameraPrompt:
          "Slow crane descent through light raindrops toward the glowing arched balcony, gentle parallax across wet terracotta domes, 35mm storybook lens.",
        audioPrompt:
          "Soft pattering monsoon rain, distant muffled thunder, a quiet power-down hum, then the delicate chime of a hanging brass bell.",
        voiceover: "The evening the storm swallowed the city lights, every rooftop fell silent—except one.",
        refinedPrompt:
          "Storybook watercolor-folk animated film in 9:16 vertical framing. Slow crane descent through shimmering twilight rain over Jaipur's terracotta pink haveli rooftops as warm window lights wink out one by one, leaving a single golden arched balcony glowing warmly against a deep indigo monsoon sky. Paper grain texture, delicate gold ink highlights, wet tile reflections. Audio: gentle monsoon rain, distant rolling thunder, soft brass bell chime.",
        referenceAssetIds: ["demo-asset-haveli"],
        starredTakeId: "demo-take-1a",
        trimStartSec: 0,
        nativeAudioMuted: false,
        nativeAudioVolume: 0.9,
        takes: [
          {
            id: "demo-take-1a",
            sceneId: "demo-scene-1",
            version: 1,
            status: "completed",
            kind: "generate",
            promptUsed: "Slow crane descent toward Meera's glowing arched balcony in twilight Jaipur rain.",
            durationSec: 6,
            resolution: "720p",
            aspectRatio: "9:16",
            model: DEFAULT_VIDEO_MODEL,
            estimatedCostUsd: 0.417,
            hasVideoBlob: false,
            demoFrameUrl: svgPoster("Scene 1", "The Blackout Dusk • 6s", "#0f172a", "#311b3d", "#fbbf24", "🌧️"),
            createdAt: now - 70000,
            completedAt: now - 65000,
          },
        ],
      },
      {
        id: "demo-scene-2",
        order: 1,
        title: "A Jar of Starlight",
        durationSec: 6,
        visualDescription:
          "Close-up of Meera folding delicate marigold-dyed paper into a lotus lantern. A tiny golden firefly named Pip peeks out from her brass teacup and lands softly on her fingertip.",
        cameraPrompt:
          "Intimate macro-style push-in over Meera's ink-stained hands to her smiling eyes lit by warm golden firefly light, shallow depth of field.",
        audioPrompt:
          "Crisp paper folding rustle, tiny shimmering harp twinkle as Pip lights up, cozy rain humming outside.",
        voiceover: "Meera folded paper like whispers—and her smallest friend brought the spark.",
        referenceAssetIds: ["demo-asset-meera", "demo-asset-pip"],
        starredTakeId: "demo-take-2a",
        trimStartSec: 0,
        nativeAudioMuted: false,
        nativeAudioVolume: 1,
        takes: [
          {
            id: "demo-take-2a",
            sceneId: "demo-scene-2",
            version: 1,
            status: "completed",
            kind: "generate",
            promptUsed: "Close-up of Meera folding a marigold paper lantern as Pip the golden firefly lands on her fingertip.",
            durationSec: 6,
            resolution: "720p",
            aspectRatio: "9:16",
            model: DEFAULT_VIDEO_MODEL,
            estimatedCostUsd: 0.417,
            hasVideoBlob: false,
            demoFrameUrl: svgPoster("Scene 2", "A Jar of Starlight • 6s", "#2b192e", "#5b2434", "#fde047", "🏮"),
            createdAt: now - 60000,
            completedAt: now - 55000,
          },
          {
            id: "demo-take-2b",
            sceneId: "demo-scene-2",
            version: 2,
            status: "completed",
            parentTakeId: "demo-take-2a",
            kind: "edit",
            editInstruction: "Make the golden firefly trail brighter and slow the camera push-in slightly.",
            promptUsed: "Close-up of Meera folding a marigold paper lantern; brighter swirling amber firefly trail, slower tender push-in.",
            durationSec: 6,
            resolution: "720p",
            aspectRatio: "9:16",
            model: DEFAULT_VIDEO_MODEL,
            estimatedCostUsd: 0.417,
            hasVideoBlob: false,
            demoFrameUrl: svgPoster("Scene 2 • v2", "Edited: brighter glow • 6s", "#321822", "#6e2e1d", "#fef08a", "✨"),
            createdAt: now - 50000,
            completedAt: now - 45000,
          },
        ],
      },
      {
        id: "demo-scene-3",
        order: 2,
        title: "First Lantern Lifts",
        durationSec: 7,
        visualDescription:
          "Meera steps onto the wet sandstone parapet and cups her lantern into the cool breeze. Pip spirals upward inside the translucent paper, lifting it smoothly above her outstretched fingertips.",
        cameraPrompt:
          "Low-angle tracking shot tilting upward as the glowing lantern rises past Meera's joyful face into the painted indigo sky.",
        audioPrompt:
          "Gentle whoosh of monsoon breeze, swelling bamboo flute melody, soft fluttering paper wings.",
        voiceover: "One gentle breath, and a single paper sun began to climb.",
        referenceAssetIds: ["demo-asset-meera", "demo-asset-pip", "demo-asset-haveli"],
        starredTakeId: "demo-take-3a",
        trimStartSec: 0,
        nativeAudioMuted: false,
        nativeAudioVolume: 1,
        takes: [
          {
            id: "demo-take-3a",
            sceneId: "demo-scene-3",
            version: 1,
            status: "completed",
            kind: "generate",
            promptUsed: "Low-angle shot tilting up as Meera releases the glowing paper lantern into twilight Jaipur.",
            durationSec: 7,
            resolution: "720p",
            aspectRatio: "9:16",
            model: DEFAULT_VIDEO_MODEL,
            estimatedCostUsd: 0.4865,
            hasVideoBlob: false,
            demoFrameUrl: svgPoster("Scene 3", "First Lantern Lifts • 7s", "#172038", "#432233", "#fb923c", "🪔"),
            createdAt: now - 40000,
            completedAt: now - 35000,
          },
        ],
      },
      {
        id: "demo-scene-4",
        order: 3,
        title: "A River of Gold",
        durationSec: 7,
        visualDescription:
          "Across the neighborhood, dozens of curious children open their balcony shutters and release matching paper lanterns until a winding river of saffron light drifts between the old stone arches.",
        cameraPrompt:
          "Sweeping aerial glide weaving gracefully through floating paper lanterns above glowing wet courtyards and upturned smiling faces.",
        audioPrompt:
          "Joyful layered strings, soft laughter echoing across rooftops, warm fluttering chorus of paper lanterns.",
        voiceover: "Soon, every balcony answered back—turning the dark alleyways into a sky of gold.",
        referenceAssetIds: ["demo-asset-haveli", "demo-asset-pip"],
        starredTakeId: "demo-take-4a",
        trimStartSec: 0,
        nativeAudioMuted: false,
        nativeAudioVolume: 1,
        takes: [
          {
            id: "demo-take-4a",
            sceneId: "demo-scene-4",
            version: 1,
            status: "completed",
            kind: "generate",
            promptUsed: "Aerial glide through a flowing river of glowing saffron lanterns over twilight Jaipur.",
            durationSec: 7,
            resolution: "720p",
            aspectRatio: "9:16",
            model: DEFAULT_VIDEO_MODEL,
            estimatedCostUsd: 0.4865,
            hasVideoBlob: false,
            demoFrameUrl: svgPoster("Scene 4", "A River of Gold • 7s", "#1e1b4b", "#7c2d12", "#facc15", "🌟"),
            createdAt: now - 30000,
            completedAt: now - 25000,
          },
        ],
      },
      {
        id: "demo-scene-5",
        order: 4,
        title: "Home Again",
        durationSec: 6,
        visualDescription:
          "The rain clears to reveal crisp stars. Meera waves from her glowing haveli as the floating lanterns illuminate a warm path for returning families below. Pip settles proudly on her shoulder.",
        cameraPrompt:
          "Gentle pull-back from Meera's silhouette into a breathtaking painterly poster frame of the lantern-lit city fading softly to twilight blue.",
        audioPrompt:
          "Warm resolved bansuri flute chord, soft distant chatter of happy families, peaceful night crickets.",
        voiceover: "Because when you share your smallest spark, the whole house remembers the way home.",
        referenceAssetIds: ["demo-asset-meera", "demo-asset-pip", "demo-asset-haveli"],
        starredTakeId: "demo-take-5a",
        trimStartSec: 0,
        nativeAudioMuted: false,
        nativeAudioVolume: 1,
        takes: [
          {
            id: "demo-take-5a",
            sceneId: "demo-scene-5",
            version: 1,
            status: "completed",
            kind: "generate",
            promptUsed: "Peaceful pull-back from Meera and Pip overlooking a lantern-lit Jaipur clearing after monsoon.",
            durationSec: 6,
            resolution: "720p",
            aspectRatio: "9:16",
            model: DEFAULT_VIDEO_MODEL,
            estimatedCostUsd: 0.417,
            hasVideoBlob: false,
            demoFrameUrl: svgPoster("Scene 5", "Home Again • 6s", "#0b1120", "#3a1f36", "#f59e0b", "🏡"),
            createdAt: now - 20000,
            completedAt: now - 15000,
          },
        ],
      },
    ],
    spendLedger: [],
    createdAt: now - 120000,
    updatedAt: now - 10000,
  };
}
