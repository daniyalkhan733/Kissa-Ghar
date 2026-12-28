import type { StyleBible, StylePreset } from "./schemas";

/** Which $0 renderer draws a style. `rig3d` = posed characters, `artwork` = a designed illustration with camera moves. */
export type FreeEngine = "rig3d" | "artwork";
export type RigLook = "blocky" | "voxel" | "brick" | "soft" | "chibi" | "clay" | "lowpoly" | "toon";
/** Hand-made surface added over cel-shaded characters */
export type StyleFinish = "ink" | "comic" | "flat" | "doodle" | "paper" | "watercolor" | "miniature";
export type StyleGroup = "Game & Toy" | "Simple" | "Cinematic" | "Creative" | "Custom";

export interface StyleMeta {
  label: string;
  group: StyleGroup;
  /** Short plain-language line for the picker */
  blurb: string;
  /** Rendering medium, sent to every image and video prompt */
  description: string;
  palette: string;
  lighting: string;
  /** How characters must be built in this style */
  characterRules: string;
  /** How things move in this style */
  motionRules: string;
  /** What breaks this style */
  avoid: string;
  engine: FreeEngine;
  look?: RigLook;
  finish?: StyleFinish;
  /** Adds punch-in zooms and pop-up reactions */
  comedy?: boolean;
  /** $0 renderer finishing: hold each drawing for N fps, or shrink to N pixels wide */
  holdFps?: number;
  pixelWidth?: number;
  swatch: [string, string, string];
}

export const STYLE_GROUPS: StyleGroup[] = ["Game & Toy", "Simple", "Cinematic", "Creative", "Custom"];

export const STYLE_PRESETS: Record<StylePreset, StyleMeta> = {
  "blocky-avatar": {
    label: "Blocky Avatar (Roblox-style)",
    group: "Game & Toy",
    blurb: "Rounded block people in a bright 3D game world",
    description:
      "Bright 3D user-made-game look: original blocky avatars with rounded box torsos, separate block arms and legs, smooth plastic surfaces, simple painted faces and clean modular game-world sets",
    palette: "Bright primary colours, sky blue, grass green, clean white highlights",
    lighting: "Clear sunny game lighting with crisp soft-edged shadows",
    characterRules:
      "Rounded rectangular head, box torso, one-piece block arms and legs with no fingers, flat painted face decal, chunky moulded hair and accessories. Original characters only, no logos or game UI",
    motionRules: "Snappy game-emote motion: stiff limbs swinging from shoulders and hips, bouncy landings",
    avoid: "realistic human anatomy, fingers, photorealistic skin, brand logos",
    engine: "rig3d",
    look: "blocky",
    swatch: ["#38bdf8", "#22c55e", "#ef4444"],
  },
  "voxel-world": {
    label: "Voxel World",
    group: "Game & Toy",
    blurb: "Sharp cubes and pixel textures",
    description:
      "3D voxel adventure look: everything built from sharp-edged cubes, low-resolution pixel textures, blocky trees, terrain and buildings on a visible grid",
    palette: "Earthy greens and browns, stone grey, saturated accent colours",
    lighting: "Directional sunlight with hard cube shadows and light distance haze",
    characterRules:
      "Perfect cube head, rectangular prism body and limbs with sharp edges, pixel-art face and pixel-textured clothes",
    motionRules: "Limbs swing as rigid blocks from the joints, simple rhythmic walk",
    avoid: "curved surfaces, smooth organic shapes, realistic anatomy",
    engine: "rig3d",
    look: "voxel",
    swatch: ["#65a30d", "#78716c", "#92400e"],
  },
  "brick-toy": {
    label: "Toy Brick Figures",
    group: "Game & Toy",
    blurb: "Glossy plastic mini-figures and studded bricks",
    description:
      "Macro-photographed toy brick film: glossy plastic mini-figures and studded brick-built sets, tiny mould lines, fingerprints and light scratches on plastic",
    palette: "Glossy primary red, yellow, blue, white and black plastic",
    lighting: "Soft studio light with bright plastic reflections and shallow miniature depth of field",
    characterRules:
      "Cylinder head with a top stud, tapered block torso, curved clip hands, square legs, printed face and printed clothing details. Original figures only, no logos",
    motionRules: "Charming stop-motion steps with small pops between poses",
    avoid: "soft bending limbs, realistic skin, brand logos",
    engine: "rig3d",
    look: "brick",
    holdFps: 12,
    swatch: ["#facc15", "#dc2626", "#2563eb"],
  },
  "low-poly": {
    label: "Low-Poly 3D",
    group: "Game & Toy",
    blurb: "Faceted shapes, clean indie-game feel",
    description:
      "Stylised low-poly 3D: faceted flat-shaded geometry, visible triangles, minimal textures, elegant simplified shapes",
    palette: "Soft teal, coral, sand and dusk purple",
    lighting: "Large soft sun with coloured ambient light separating every facet",
    characterRules: "Faceted heads and limbs with simple clean faces and clear flat colour blocks",
    motionRules: "Smooth simple arcs with clear silhouettes",
    avoid: "fine textures, realistic skin, noisy detail",
    engine: "rig3d",
    look: "lowpoly",
    swatch: ["#2dd4bf", "#fb7185", "#a78bfa"],
  },
  "pixel-art": {
    label: "Pixel Art",
    group: "Game & Toy",
    blurb: "Retro 16-bit game scenes",
    description:
      "Detailed 16-bit pixel art: crisp square pixels, limited palette, hand-placed dithering, parallax game backgrounds",
    palette: "Limited 32-colour palette with deep navy shadows and warm highlights",
    lighting: "Pixel-dithered glow and strong rim colour",
    characterRules: "Large-head sprite proportions, crisp one-pixel outline, readable colour blocks",
    motionRules: "Sprite-style held frames at about 12 fps with parallax background scrolling",
    avoid: "smooth gradients, blur, anti-aliased edges, 3D rendering",
    engine: "rig3d",
    look: "toon",
    finish: "flat",
    holdFps: 12,
    pixelWidth: 216,
    swatch: ["#1e1b4b", "#f97316", "#22d3ee"],
  },
  "flat-2d": {
    label: "Simple Flat Cartoon",
    group: "Simple",
    blurb: "Clean shapes, bold colours, easy to read",
    description:
      "Clean flat 2D cartoon: bold simple shapes, smooth dark outlines, solid colour fills with one shadow tone, uncluttered backgrounds",
    palette: "Cheerful solid colours with one strong accent per scene",
    lighting: "Even light with simple two-tone shading",
    characterRules: "Large expressive eyes, simple rounded hands, consistent outline weight, solid colour clothing",
    motionRules: "Clear pose-to-pose cartoon acting with squash, stretch and anticipation",
    avoid: "3D rendering, photo textures, heavy gradients",
    engine: "rig3d",
    look: "toon",
    finish: "flat",
    swatch: ["#fde047", "#60a5fa", "#f472b6"],
  },
  "doodle-sketch": {
    label: "Doodle Sketch",
    group: "Simple",
    blurb: "Hand-drawn notebook characters",
    description:
      "Playful hand-drawn notebook doodles: wobbly black ink lines on off-white paper, marker colour accents, simple stick-style bodies with expressive faces",
    palette: "Off-white paper, black ink, red and blue marker accents",
    lighting: "No shading, only light hatching",
    characterRules: "Simple round heads, thin limbs, one signature colour or prop that never changes",
    motionRules: "Boiling line wobble redrawn at about 8 fps",
    avoid: "3D rendering, realistic shading, photo backgrounds",
    engine: "rig3d",
    look: "toon",
    finish: "doodle",
    holdFps: 8,
    swatch: ["#fafaf9", "#18181b", "#ef4444"],
  },
  "motion-graphics": {
    label: "Editorial Motion Graphics",
    group: "Simple",
    blurb: "Sleek geometry for promos and explainers",
    description:
      "Sleek kinetic 2D/2.5D vector geometry, clean typographic rhythm, smooth easing curves, layered parallax",
    palette: "Obsidian matte, electric saffron, crisp ivory, muted slate",
    lighting: "Subtle rim glows and crisp flat-shaded depth planes",
    characterRules: "Geometric simplified figures with clean silhouettes and minimal faces",
    motionRules: "Smooth eased moves, shape transitions and layered parallax",
    avoid: "photorealism, clutter, sketchy lines",
    engine: "artwork",
    swatch: ["#18181b", "#f59e0b", "#f5f5f4"],
  },
  "pixar-3d": {
    label: "3D Animated Film",
    group: "Cinematic",
    blurb: "Feature-film characters, rich detail",
    description:
      "Expressive stylized 3D characters, tactile fabrics, rich subsurface scattering, cinematic depth of field",
    palette: "Warm amber, teal shadows, rich jewel accents",
    lighting: "Golden rim light, soft volumetric key, bounce fill",
    characterRules:
      "Large expressive eyes, appealing exaggerated proportions, individually groomed hair, visible fabric weave and stitching, soft skin shading",
    motionRules: "Fluid feature-film acting with anticipation, weight, overlapping hair and cloth, and eye darts",
    avoid: "flat shading, plastic skin, stiff poses",
    engine: "rig3d",
    look: "soft",
    swatch: ["#f59e0b", "#0f766e", "#7c3aed"],
  },
  "chibi-vinyl": {
    label: "Chibi Vinyl Toy",
    group: "Cinematic",
    blurb: "Big heads, tiny bodies, very cute",
    description:
      "Cute collectible vinyl-toy 3D: oversized heads, tiny bodies, smooth satin surfaces, simple candy-coloured sets",
    palette: "Pastel pink, mint, butter yellow, warm white",
    lighting: "Large softbox light with gentle pastel bounce",
    characterRules: "Head about half the total height, big glossy eyes, small mouth, stubby limbs, simplified costume details",
    motionRules: "Bouncy, light movement with quick head tilts",
    avoid: "realistic proportions, gritty texture",
    engine: "rig3d",
    look: "chibi",
    swatch: ["#f9a8d4", "#6ee7b7", "#fef08a"],
  },
  "anime-2d": {
    label: "2D Anime",
    group: "Cinematic",
    blurb: "Painted skies and dramatic light",
    description:
      "Hand-painted studio anime aesthetic, crisp expressive linework, lush painted backgrounds, atmospheric sky gradients",
    palette: "Saffron dusk, indigo night, vibrant sakura highlights",
    lighting: "Dramatic backlit silhouettes, glowing floating dust motes",
    characterRules: "Detailed layered eyes, clean tapered linework, two-tone cel shading, defined hair strands and highlights",
    motionRules: "Held poses broken by fast expressive action, wind in hair and cloth",
    avoid: "3D rendering, western cartoon proportions, muddy shading",
    engine: "rig3d",
    look: "toon",
    finish: "ink",
    swatch: ["#fb923c", "#4338ca", "#f9a8d4"],
  },
  "comic-ink": {
    label: "Comic Book Ink",
    group: "Cinematic",
    blurb: "Bold ink, halftone dots, action energy",
    description:
      "Dynamic comic-book panels in motion: bold black inks, halftone dot shading, dramatic foreshortening, speed lines",
    palette: "Deep black, hero red, electric blue, warm yellow",
    lighting: "Hard high-contrast light with heavy ink shadows",
    characterRules: "Strong silhouettes, heavy contour lines, spot-black shadows, bold readable costume shapes",
    motionRules: "Punchy poses, impact frames and speed lines",
    avoid: "soft pastel shading, 3D rendering",
    engine: "rig3d",
    look: "toon",
    finish: "comic",
    holdFps: 12,
    swatch: ["#111827", "#dc2626", "#facc15"],
  },
  claymation: {
    label: "Stop-Motion Claymation",
    group: "Creative",
    blurb: "Handmade clay with fingerprints",
    description:
      "Hand-crafted miniature sets, subtle thumbprint clay textures, charming tactile stop-motion cadence at 12fps feel",
    palette: "Earthy ochre, forest moss, cobalt ceramic, warm brass",
    lighting: "Practical miniature tungsten lamps, cozy soft shadows",
    characterRules: "Rounded sculpted clay bodies, visible thumbprints and seams, bead-like eyes, replacement mouths",
    motionRules: "Stop-motion on twos at about 12 fps with tiny natural jitters",
    avoid: "smooth digital surfaces, motion blur",
    engine: "rig3d",
    look: "clay",
    holdFps: 12,
    swatch: ["#d97706", "#4d7c0f", "#1d4ed8"],
  },
  "paper-cutout": {
    label: "Paper Cut-Out",
    group: "Creative",
    blurb: "Layered craft paper with real shadows",
    description:
      "Layered paper-craft diorama: cut construction paper, visible fibres and torn edges, real drop shadows between layers",
    palette: "Craft cream, tomato red, forest green, deep teal",
    lighting: "Soft side light casting shadows between paper layers",
    characterRules: "Flat jointed paper puppets with clean cut edges and separate layered clothing pieces",
    motionRules: "Hinged puppet joints, layers sliding at different depths, about 12 fps",
    avoid: "smooth 3D rendering, gradients without paper texture",
    engine: "rig3d",
    look: "toon",
    finish: "paper",
    holdFps: 12,
    swatch: ["#fef3c7", "#dc2626", "#0f766e"],
  },
  "watercolor-folk": {
    label: "Illustrated Folk Tale",
    group: "Creative",
    blurb: "Storybook watercolour and gold ink",
    description:
      "Storybook watercolor and gouache illustration, visible paper grain, delicate gold ink accents, whimsical proportions",
    palette: "Terracotta, saffron, peacock blue, parchment cream",
    lighting: "Lantern glow pooling across textured matte washes",
    characterRules: "Gentle storybook proportions, soft painted edges, patterned textiles, fine ink facial features",
    motionRules: "Slow lyrical movement with drifting paint-like atmosphere",
    avoid: "3D rendering, hard vector edges, neon colours",
    engine: "rig3d",
    look: "toon",
    finish: "watercolor",
    swatch: ["#c2410c", "#f59e0b", "#0e7490"],
  },
  "indian-miniature": {
    label: "Indian Folk Painting",
    group: "Creative",
    blurb: "Miniature-painting patterns that move",
    description:
      "Living Indian miniature and folk painting: ornate borders, flat stacked perspective, fine patterned textiles, mineral pigments and gold leaf",
    palette: "Vermilion, indigo, turmeric yellow, leaf green, gold",
    lighting: "Flat decorative light with glowing gold accents",
    characterRules: "Large almond eyes, elegant profile or three-quarter faces, finely patterned clothes and jewellery",
    motionRules: "Graceful puppet-like movement with animated borders and patterns",
    avoid: "realistic perspective, 3D rendering, western cartoon faces",
    engine: "rig3d",
    look: "toon",
    finish: "miniature",
    swatch: ["#b91c1c", "#312e81", "#eab308"],
  },
  "office-sitcom": {
    label: "Lala Office Sitcom",
    group: "Creative",
    blurb: "Fast Hinglish office comedy shorts",
    description:
      "Stylized low-poly / clean cartoon Indian office comedy with bold expressive faces, active-speaker color spotlighting, desaturated background reactions, witty office signs & dark HUD gag overlays",
    palette:
      "Cool cubicle grey, white desk surfaces, pops of maroon/teal/mustard, bright yellow karaoke highlight, emerald pill banners, dark slate HUD cards",
    lighting: "Flat punchy sitcom office lighting with dramatic spotlight pop on the active speaker",
    characterRules: "Bold readable faces, strong signature costume pieces, exaggerated reactions",
    motionRules: "Snappy reactions, punch-in zooms and comic timing",
    avoid: "photorealism, subtle expressions",
    engine: "rig3d",
    look: "toon",
    finish: "ink",
    comedy: true,
    swatch: ["#94a3b8", "#7f1d1d", "#16a34a"],
  },
  custom: {
    label: "Custom Style",
    group: "Custom",
    blurb: "Describe your own look",
    description: "Define your own visual direction in the Style Bible",
    palette: "Custom palette",
    lighting: "Custom lighting",
    characterRules: "Follow the custom art direction exactly and keep every character identical between shots",
    motionRules: "Natural expressive movement that suits the custom art direction",
    avoid: "mixing in other art styles",
    engine: "rig3d",
    look: "toon",
    finish: "ink",
    swatch: ["#71717a", "#a1a1aa", "#f59e0b"],
  },
};

/** Comic timing, bouncy music and reaction sounds suit any style when the project's tone is comedy. */
export function isComedy(styleBible: Pick<StyleBible, "preset" | "tone">): boolean {
  return Boolean(getStyle(styleBible.preset).comedy) || /\b(comed(y|ic)|comical|funny|sitcom|slapstick|humou?r(ous)?|parody)\b/i.test(styleBible.tone);
}

/** Safe lookup: imported projects may carry a preset this build does not know. */
export function getStyle(preset: StylePreset): StyleMeta {
  return STYLE_PRESETS[preset] ?? STYLE_PRESETS.custom;
}
