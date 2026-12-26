import { STYLE_PRESETS } from "./constants";
import { nowMs, uid } from "./media";
import type { AspectRatio, Project, StylePreset } from "./schemas";

export interface ProjectTemplate {
  id: string;
  title: string;
  subtitle: string;
  aspectRatio: AspectRatio;
  platform: Project["platform"];
  preset: StylePreset;
  targetDurationSec: number;
  tone: string;
  defaultIdea: string;
  badge: string;
  accent: string;
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "tpl-office-sitcom",
    title: "Office Sitcom Short",
    subtitle: "Snappy Hinglish corporate comedy",
    aspectRatio: "9:16",
    platform: "shorts",
    preset: "office-sitcom",
    targetDurationSec: 30,
    tone: "Playful, witty, fast-paced",
    defaultIdea:
      "During Friday 6 PM appraisal meeting, Lalaji asks a fresher why he needs a raise when the office already provides free chai and experience.",
    badge: "Viral Short",
    accent: "#10b981",
  },
  {
    id: "tpl-bedtime-folk",
    title: "Animated Folk Tale",
    subtitle: "Warm illustrated storytelling",
    aspectRatio: "16:9",
    platform: "youtube",
    preset: "watercolor-folk",
    targetDurationSec: 40,
    tone: "Heartfelt, poetic, gentle",
    defaultIdea:
      "A tiny sparrow collects lost lullabies across a rainy village rooftop to help a sleepless baker finally dream of summer mangoes.",
    badge: "YouTube",
    accent: "#fcac20",
  },
  {
    id: "tpl-mystery-reel",
    title: "Mystery Story Reel",
    subtitle: "Atmospheric anime hook & twist",
    aspectRatio: "9:16",
    platform: "shorts",
    preset: "anime-2d",
    targetDurationSec: 30,
    tone: "Suspenseful, moody, atmospheric",
    defaultIdea:
      "Every midnight at 12:03 AM, the old brass clock at Platform 4 runs backwards for ten seconds—and tonight a ticket with tomorrow's date falls out.",
    badge: "Reels / TikTok",
    accent: "#818cf8",
  },
  {
    id: "tpl-product-promo",
    title: "Brand Promo Spot",
    subtitle: "Clean kinetic motion graphics",
    aspectRatio: "1:1",
    platform: "square",
    preset: "motion-graphics",
    targetDurationSec: 20,
    tone: "Epic, energetic, heroic",
    defaultIdea:
      "A fast, stylish product launch reel introducing an artisanal masala chai brand—from crackling cardamom pods to a steaming ceramic cup.",
    badge: "Square Ad",
    accent: "#f472b6",
  },
  {
    id: "tpl-blank",
    title: "Blank Project",
    subtitle: "Start fresh with your own idea",
    aspectRatio: "9:16",
    platform: "shorts",
    preset: "pixar-3d",
    targetDurationSec: 30,
    tone: "Warm, wondrous, nostalgic",
    defaultIdea: "",
    badge: "Custom",
    accent: "#94a3b8",
  },
];

export function createProjectFromTemplate(template: ProjectTemplate): Project {
  const now = nowMs();
  const presetMeta = STYLE_PRESETS[template.preset];
  return {
    id: uid("proj"),
    title: template.id === "tpl-blank" ? "Untitled Story" : `${template.title}`,
    description: template.defaultIdea || "A fresh Kissa Ghar animated short project.",
    idea: template.defaultIdea,
    targetDurationSec: template.targetDurationSec,
    platform: template.platform,
    aspectRatio: template.aspectRatio,
    styleBible: {
      preset: template.preset,
      palette: presetMeta.palette,
      lighting: presetMeta.lighting,
      tone: template.tone,
    },
    transition: "cut",
    assets: [],
    scenes: [],
    spendLedger: [],
    createdAt: now,
    updatedAt: now,
  };
}
