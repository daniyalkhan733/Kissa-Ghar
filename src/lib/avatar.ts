import { AvatarSpecSchema, type AvatarSpec } from "./schemas";

/** Colour words used in character descriptions, including common Indian textile names. */
const COLORS: Record<string, string> = {
  black: "#1c1917", charcoal: "#3f3f46", white: "#f8fafc", cream: "#f3e6c8", beige: "#e7d5b8",
  ivory: "#f5f0e1", grey: "#8b909a", gray: "#8b909a", silver: "#c3cad4", steel: "#a8b3c2",
  red: "#dc2626", crimson: "#b91c1c", maroon: "#7f1d1d", vermilion: "#e0412f", burgundy: "#6b1d2e",
  orange: "#f97316", saffron: "#f59b1c", terracotta: "#c8623f", rust: "#b4532a", peach: "#fbbf9b",
  yellow: "#facc15", mustard: "#d9a514", marigold: "#f5a81c", turmeric: "#e0a010", gold: "#f5b301",
  golden: "#f5b301", amber: "#f59e0b", brass: "#c79a3b", copper: "#b8703c",
  green: "#22a34a", emerald: "#15803d", olive: "#6b7a2a", mint: "#86e0b3", teal: "#0f766e",
  turquoise: "#22b8b0", cyan: "#22d3ee", blue: "#2563eb", navy: "#1e3a6e", cobalt: "#1d4ed8",
  indigo: "#4338ca", sky: "#60b8f5", denim: "#3f618f", purple: "#7c3aed", violet: "#7c3aed",
  lavender: "#b9a4ee", pink: "#ec4899", magenta: "#c0267d", rose: "#e8638b",
  brown: "#7a4a24", tan: "#c99a6b", khaki: "#b8a36a", chestnut: "#6f3d22", blonde: "#e6c36a",
  dark: "#1f1a1a", platinum: "#e5e7eb",
};

const SKINS: Array<[RegExp, string]> = [
  [/\b(very fair|pale|porcelain)\b/, "#f3d0b5"],
  [/\b(fair|light)[- ](skin|complexion|skinned)/, "#ecbf96"],
  [/\b(wheatish|olive)[- ]?(skin|complexion|skinned)?/, "#d6a071"],
  [/\b(dusky|dark|deep brown)[- ](skin|complexion|skinned)/, "#8a5632"],
  [/\b(warm brown|brown|tan|bronze)[- ](skin|complexion|skinned)/, "#b97a4a"],
];

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9#,.;]+/g, " ").replace(/([,.;])/g, " $1 ").split(/\s+/).filter(Boolean);
}

/** Reads a colour with the word before it, so "navy blue" is navy and "dark brown" is a darker brown. */
function colorAt(tokens: string[], i: number): string | undefined {
  const color = COLORS[tokens[i]];
  if (!color) return undefined;
  const before = tokens[i - 1];
  const tone = { dark: 0.62, deep: 0.72, light: 1.35, pale: 1.5 }[before];
  if (tone) {
    const channel = (at: number) => {
      const v = parseInt(color.slice(at, at + 2), 16);
      return Math.round(tone < 1 ? v * tone : v + (255 - v) * (tone - 1)).toString(16).padStart(2, "0");
    };
    return `#${channel(1)}${channel(3)}${channel(5)}`;
  }
  return COLORS[before] ?? color;
}

/** Finds the colour attached to a garment or feature: "saffron cotton kurta" or "kurta in saffron". */
function colorNear(tokens: string[], nouns: string[]): string | undefined {
  for (let i = 0; i < tokens.length; i++) {
    if (!nouns.some((n) => tokens[i] === n || tokens[i] === `${n}s`)) continue;
    for (let back = 1; back <= 5; back++) {
      const w = tokens[i - back];
      if (!w || /[,.;]/.test(w) || w === "with" || w === "and" || w === "over") break;
      if (COLORS[w]) return colorAt(tokens, i - back);
    }
    if (["in", "of", "is", "are"].includes(tokens[i + 1])) {
      for (let fwd = 2; fwd <= 3; fwd++) {
        if (!COLORS[tokens[i + fwd]]) continue;
        // "kurta in navy blue": the more exact word comes first
        return tokens[i + fwd] === "dark" ? colorAt(tokens, i + fwd + 1) ?? COLORS.dark : COLORS[tokens[i + fwd]];
      }
    }
  }
  return undefined;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Turns a written character description into an exact, buildable look. The same text always gives
 * the same result, so a character never drifts between scenes even with no AI call.
 */
export function deriveAvatarSpec(name: string, description: string): AvatarSpec {
  const text = `${name}. ${description}`.toLowerCase();
  const t = words(text);
  const seed = hash(name.toLowerCase());
  const has = (re: RegExp) => re.test(text);
  const pick = <T,>(list: T[], shift = 0): T => list[(seed >>> shift) % list.length];

  const female = has(/\b(girl|woman|female|she|her|lady|mother|sister|aunty|grandmother|dadi|nani|queen|princess|heroine)\b/);
  const child = has(/\b(child|kid|boy|girl|toddler|baby|[4-9][- ]year|1[0-2][- ]year)/);

  const creature: AvatarSpec["creature"] = has(/\b(robot|android|cyborg|mech)\b/)
    ? "robot"
    : has(/\b(firefly|butterfly|bee|fairy light|dragonfly|spirit orb)\b/) && !has(/\b(girl|boy|man|woman)\b/)
      ? "flyer"
      : has(/\b(fish|goldfish|whale|dolphin|shark)\b/) && !has(/\b(girl|boy|man|woman)\b/)
        ? "fish"
      : has(/\b(sparrow|bird|parrot|crow|owl|peacock|pigeon|duck|hen|eagle|chicken|rooster|penguin|swan)\b/) && !has(/\b(girl|boy|man|woman)\b/)
        ? "bird"
        : has(/\b(dog|puppy|cat|kitten|fox|lion|tiger|cow|goat|elephant|horse|rabbit|wolf|bear|monkey|mouse|squirrel|deer|donkey|camel|sheep|lamb|pig|buffalo|panda|turtle|tortoise|dragon|dinosaur)\b/) &&
            !has(/\b(girl|boy|man|woman|human)\b/)
          ? "quadruped"
          : "human";

  const hairStyle: AvatarSpec["hairStyle"] = has(/\b(bald|shaved head|hairless)\b/)
    ? has(/\b(tuft|side hair|sides)\b/) ? "sides" : "bald"
    : has(/\b(braid|braided|plait|choti)/) ? "braid"
      : has(/\b(bun|topknot|jooda)\b/) ? "bun"
        : has(/\b(curly|afro|frizzy|ringlets)\b/) ? "curly"
          : has(/\b(bob|shoulder[- ]length)\b/) ? "bob"
            : has(/\b(long|flowing|waist[- ]length)\b[^.;]{0,24}\bhair\b/) ? "long"
              : has(/\b(spiky|messy|tousled|unruly)\b/) ? "spiky"
                : female ? pick(["long", "bob", "braid"] as const as AvatarSpec["hairStyle"][], 3) : "short";

  // "Maroon vest over a cream kurta" is two garments, so the vest must not replace the kurta
  const layered = has(/\b(vest|waistcoat|bandi|sadri|nehru jacket)\b/) && has(/\b(kurta|kurti|shirt|sherwani|salwar|dress)\b/);

  const topStyle: AvatarSpec["topStyle"] = has(/\b(armor|armour|chestplate)\b/) ? "armor"
    : has(/\b(saree|sari)\b/) ? "saree"
      : has(/\bhoodie|sweatshirt\b/) ? "hoodie"
        : has(layered ? /\b(blazer|suit|tuxedo)\b/ : /\b(blazer|suit|tuxedo|waistcoat)\b/) ? "suit"
          : !layered && has(/\b(jacket|coat|nehru|leather)\b/) ? "jacket"
            : has(/\b(kurta|kurti|sherwani|salwar)\b/) ? "kurta"
              : has(/\b(dress|frock|gown|lehenga|skirt)\b/) ? "dress"
                : has(/\bshirt\b/) && !has(/\b(t[- ]?shirt|tee|polo)\b/) ? "shirt" : "tshirt";

  const topNouns: Record<AvatarSpec["topStyle"], string[]> = {
    armor: ["armor", "armour", "chestplate", "cloak"], saree: ["saree", "sari"],
    hoodie: ["hoodie", "sweatshirt"], suit: ["blazer", "suit", "tuxedo", "waistcoat"],
    jacket: ["jacket", "coat", "blazer"], kurta: ["kurta", "kurti", "sherwani", "salwar"],
    dress: ["dress", "frock", "gown", "lehenga", "skirt"], shirt: ["shirt"], tshirt: ["shirt", "tee", "tshirt", "top", "sweater", "vest"],
  };
  const anyColor = t.map((w) => COLORS[w]).find(Boolean);
  const topColor = colorNear(t, topNouns[topStyle]) ?? (creature === "human" ? undefined : anyColor)
    ?? pick(["#2563eb", "#dc2626", "#0f766e", "#7c3aed", "#d97706", "#be185d"], 5);

  const accessories: AvatarSpec["accessories"] = [];
  if (has(/\b(chain|necklace|medallion|pendant)\b/)) accessories.push("chain");
  if (has(/\b(scarf|dupatta|muffler|gamcha|stole)\b/)) accessories.push("scarf");
  if (has(/\b(cape|cloak)\b/)) accessories.push("cape");
  if (has(/\b(backpack|satchel|school bag|rucksack)\b/)) accessories.push("backpack");
  if (has(/\b(necktie|tie)\b/)) accessories.push("tie");
  if (has(/\b(lanyard|id card)\b/)) accessories.push("lanyard");
  if (has(/\btilak\b/)) accessories.push("tilak");
  if (has(/\bbindi\b/)) accessories.push("bindi");
  if (has(/\b(earring|earrings|jhumka|jhumkas)\b/)) accessories.push("earrings");
  if (has(/\bmug\b/)) accessories.push("mug");

  return AvatarSpecSchema.parse({
    creature,
    build: child ? "child" : has(/\b(large|giant|huge|burly|stocky|heavy|fat|chubby|broad|muscular|hulking)\b/) ? "large"
      : has(/\b(slim|thin|lean|skinny|lanky|petite)\b/) ? "slim" : "average",
    skin: SKINS.find(([re]) => re.test(text))?.[1]
      ?? (creature === "human" ? pick(["#d6a071", "#c68b59", "#b97a4a"], 7) : anyColor ?? "#c99a6b"),
    eyeColor: colorNear(t, ["eye"]) ?? "#3b2314",
    hairStyle,
    hairColor: colorNear(t, ["hair", "braid", "bun", "curl"]) ?? colorNear(t, ["beard", "mustache", "moustache"]) ?? (has(/\b(old|elderly|grandmother|grandfather|dadi|nani)\b/) ? "#d4d4d8" : "#1c1917"),
    facialHair: has(/\b(handlebar|curled (handlebar )?mustache|curled moustache|handlebar moustache)\b/) ? "handlebar"
      : has(/\b(long|flowing|full)\b[^.;,]{0,16}\bbeard/) ? "long-beard" : has(/\bbeard/) ? "beard" : has(/\bmo?ustache/) ? "mustache" : "none",
    eyewear: has(/\b(sunglasses|aviator|aviators|shades)\b/) ? "sunglasses" : has(/\b(glasses|spectacles|specs)\b/) ? "glasses" : "none",
    headwear: has(/\b(turban|pagri|pagdi|safa)\b/) ? "turban" : has(/\bhood\b/) ? "hood"
      : has(/\b(crown|tiara)\b/) ? "crown" : has(/\b(cap|beanie)\b/) ? "cap" : has(/\b(hat|topi)\b/) ? "hat" : "none",
    headwearColor: colorNear(t, ["turban", "pagri", "hood", "crown", "cap", "beanie", "hat", "topi", "cloak"]) ?? topColor,
    mask: has(/\bmask(ed)?\b/) || creature === "robot",
    topStyle,
    topColor,
    topAccentColor: colorNear(t, ["embroidery", "trim", "collar", "border", "stripe", "lapel", "medallion", "clasp", "kurta"].filter((n) => !topNouns[topStyle].includes(n))) ?? "#f8e7b8",
    vestColor: layered ? colorNear(t, ["vest", "waistcoat", "bandi", "sadri", "jacket"]) ?? "#7f1d1d" : undefined,
    bottomColor: colorNear(t, ["trouser", "pant", "jean", "pajama", "pyjama", "legging", "short", "dhoti", "churidar", "skirt"])
      ?? (["dress", "saree", "suit", "armor"].includes(topStyle) ? topColor : topStyle === "kurta" ? "#f1e8d6" : "#334155"),
    shoeColor: colorNear(t, ["shoe", "boot", "sneaker", "sandal", "chappal", "jutti"]) ?? "#3f2d20",
    accessories,
    accessoryColor: colorNear(t, ["chain", "necklace", "medallion", "scarf", "dupatta", "cape", "cloak", "tie", "backpack", "satchel", "lanyard"]) ?? "#f5b301",
  });
}

const NOT_DRAWN: Array<[string, RegExp]> = [
  ["apron", /\bapron/], ["belt", /\bbelt/], ["bangles", /\bbangles?\b/], ["bracelet", /\bbracelet/], ["watch", /\bwatch\b/],
  ["ring", /\brings?\b/], ["bag", /\b(handbag|sling bag|jhola|purse|pouch)/], ["gloves", /\bgloves?\b/], ["walking stick", /\b(walking stick|cane|staff)\b/],
  ["sword", /\bsword/], ["umbrella", /\bumbrella/], ["scar", /\bscars?\b/], ["freckles", /\bfreckle/], ["tattoo", /\btattoo/],
  ["helmet", /\bhelmet/], ["headphones", /\bheadphones?/], ["flower in hair", /\bflowers? in (her|his|the)? ?hair|gajra/], ["hair clip", /\bhair ?clip|brass clip|ribbon\b/],
  ["stains", /\bstained/], ["anklets", /\banklet|payal\b/], ["wings", /\bwings?\b/], ["tail", /\btail\b/],
];

/** Described details the $0 renderer has no shape for, so the user hears about it before making clips. */
export function listUndrawnDetails(name: string, description: string, spec = deriveAvatarSpec(name, description)): string[] {
  const text = description.toLowerCase();
  const animal = spec.creature !== "human";
  return NOT_DRAWN.filter(([label, re]) => re.test(text) && !(animal && ["wings", "tail"].includes(label))).map(([label]) => label);
}

const DETAIL_CHECKS: Array<[string, RegExp]> = [
  ["age or build", /\b(\d+[- ]year|child|young|teen|adult|middle[- ]aged|elderly|old|tall|short|slim|stocky|large|petite|round|tiny|lean|broad)\b/],
  ["face", /\b(face|eyes?|eyed|nose|cheeks?|jaw|smile|mo?ustache|beard|eyebrows?|freckles|mask|beak|muzzle)\b/],
  ["hair or headwear", /\b(hair|haired|bald|braid(ed)?|bun|curls?|curly|turban|cap|hat|hood|helmet|fur|feathers?|wings?)\b/],
  ["outfit", /\b(kurta|kurti|shirt|dress|jacket|blazer|suit|saree|sari|hoodie|coat|trousers|jeans|armou?r|cloak|uniform|apron|sweater|skirt|lehenga|dhoti|collar)\b/],
  ["signature detail", /\b(chain|scarf|glasses|sunglasses|bag|clip|ring|earrings?|bangles?|tilak|bindi|pendant|watch|belt|shoes?|sandals?|boots?|scar|stained|embroider(ed|y)|medallion|glow(ing)?|trail)\b/],
];

/** Scores how fully a character is defined and lists what is still missing. */
export function scoreCharacterDetail(description: string): { score: number; missing: string[] } {
  const text = description.toLowerCase();
  // An animal or a robot is complete without a haircut and clothes
  const creature = deriveAvatarSpec("", description).creature !== "human";
  const checked = creature ? DETAIL_CHECKS.filter(([label]) => ["face", "signature detail"].includes(label)) : DETAIL_CHECKS;
  const missing = checked.filter(([, re]) => !re.test(text)).map(([label]) => label);
  const colorCount = new Set(words(text).filter((w) => COLORS[w])).size;
  if (colorCount < 2) missing.push("exact colours");
  const checks = checked.length + 1;
  const base = ((checks - missing.length) / checks) * 80;
  const length = Math.min(20, (description.trim().length / (creature ? 100 : 220)) * 20);
  return { score: Math.round(base + length), missing };
}
