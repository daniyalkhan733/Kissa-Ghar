import type { AspectRatio, StylePreset } from "./schemas";
import type { ParsedStory } from "./storyParser";

export interface StoryDirection {
  preset: StylePreset;
  /** Why this style was chosen, in plain words */
  reason: string;
  /** True when the story itself asked for the style */
  asked: boolean;
  tone: string;
  comedy: boolean;
  aspectRatio: AspectRatio;
}

/** Styles named in the text. Exact names win over everything else. */
const NAMED: Array<[RegExp, StylePreset]> = [
  [/\broblox|\bblocky\b|\bblock avatar/, "blocky-avatar"],
  [/\bminecraft|\bvoxel/, "voxel-world"],
  [/\blego\b|\bbrick (toy|style|film)|\btoy bricks?/, "brick-toy"],
  [/\blow[- ]?poly/, "low-poly"],
  [/\bpixel[- ]?(art|style|animation)?\b|\b(8|16)[- ]?bit\b/, "pixel-art"],
  [/\b(motion graphics?|kinetic typography)\b/, "motion-graphics"],
  [/\b(doodle|stick ?(figure|man)|hand[- ]drawn sketch|sketch(book)? (style|animation)|pencil sketch)/, "doodle-sketch"],
  [/\b(flat (2d|design|style|animation|vector)|vector (style|art|animation)|2d (cartoon|animation|animated|style))/, "flat-2d"],
  [/\b(anime|manga|ghibli|shonen)\b/, "anime-2d"],
  [/\b(comic[- ]?(book|style|strip|panel)|graphic novel)/, "comic-ink"],
  [/\b(clay(mation)?|stop[- ]?motion|plasticine)\b/, "claymation"],
  [/\b(paper[- ]?(cut|cutout|craft)|cut[- ]?out animation|origami)/, "paper-cutout"],
  [/\b(water ?colou?r|storybook (style|illustration))/, "watercolor-folk"],
  [/\b(miniature painting|mughal (art|style|painting)|rajput painting|madhubani|indian miniature)/, "indian-miniature"],
  [/\b(chibi|vinyl toy|funko|kawaii)\b/, "chibi-vinyl"],
  [/\b(lalaji)\b/, "office-sitcom"],
  [/\b(pixar|disney|3d (cartoon|animation|animated|style|cgi)|cgi)\b/, "pixar-3d"],
];

/** Topics that suit a style. Every match adds its weight, and the highest total wins. */
const TOPICS: Array<[RegExp, StylePreset, number, string]> = [
  [/\b(gamers?|gaming|video ?games?|noob|obby|respawn|level up|game world|esports|pubg|free fire|fortnite)\b/g, "blocky-avatar", 2, "a gaming story"],
  [/\b(mining|craft(ing)? table|creeper|diamond sword|survival world)\b/g, "voxel-world", 3, "a block-world adventure"],
  [/\b(toys?|playroom|bricks|toy car|building set)\b/g, "brick-toy", 2, "a toy story"],
  [/\b(retro|arcade|1980s|80s|90s|nineties|cassette|floppy|old computer)\b/g, "pixel-art", 2, "a retro theme"],
  [/\b(exams?|homework|syllabus|diary|classroom|notebook|backbencher|hostel|tuition|maths?|school|college|students?|teacher|padha)\b|स्कूल|परीक्षा/g, "doodle-sketch", 1.4, "a school or student story"],
  [/\b(once upon a time|bedtime|grandmother|grandfather|dadi|nani|village|gaon|folk ?tale|lullaby|river|kisaan|farmer|ek baar|gaanv)\b|गाँव|गांव|दादी|नानी|नदी|एक बार|किसान/g, "watercolor-folk", 1.5, "a gentle folk or village tale"],
  [/\b(kings?|queens?|maharaja|maharani|mughal|rajput|raja|rani|palace|kingdom|birbal|akbar|tenali|empire|royal court|sultan|darbar|mahabharat|ramayan)\b|राजा|रानी|महल|बीरबल|अकबर/g, "indian-miniature", 1.7, "a story of kings and courts"],
  [/\b(mystery|train|rain|destiny|love|romance|heartbreak|confession|sakura|rooftop|memories|ghost|haunted|midnight|dream|lonely|letters?|samurai|ninja|spirit|baarish|pyaar|ishq)\b|प्यार|बारिश|भूत/g, "anime-2d", 1.3, "a dramatic, emotional story"],
  [/\b(superhero(es)?|super ?powers?|villain|hero|fight|battle|attack|punch|rescue|crime|detective|explosion|bomb|chase|robot|powers?|save the (city|world))\b/g, "comic-ink", 1.3, "an action story"],
  [/\b(bak(er|ery|ing)|cook(ing)?|chef|kitchen|cake|recipe|pizza|samosa|potter|handmade|biryani|jalebi)\b/g, "claymation", 1.7, "a food or handmade story"],
  [/\b(forest|jungle|animals?|lion|tiger|fox|rabbit|crow|sparrow|elephant|monkey|deer|tortoise|turtle|panchatantra|moral|birds?|wolf|bear|owl|parrot)\b|जंगल|शेर|बंदर|मछली|चिड़िया|कौआ|हाथी/g, "paper-cutout", 1.1, "an animal fable"],
  [/\b(kittens?|pupp(y|ies)|cat|cute|tiny|pet|bunny|hamster|toddler|baby|plushie)\b/g, "chibi-vinyl", 1.3, "a cute character story"],
  [/\b(facts?|how to|tips|did you know|explained?|explainer|tutorial|steps|benefits|why you should|learn|awareness|science|health|startup idea|product|app)\b/g, "flat-2d", 1.5, "an explainer"],
  [/\b(adventure|journey|island|explorer|mountain|treasure|quest|expedition|desert|ocean|voyage|astronaut|planet|space|rocket)\b/g, "low-poly", 1.3, "an adventure or journey"],
  [/\b(office|boss|employee|meeting|salary|appraisal|corporate|family|dost|bhai|roommates?|neighbou?rs?|shaadi|wedding)\b|ऑफिस/g, "pixar-3d", 1.2, "an everyday comedy with expressive faces"],
];

const COMEDY = /\b(comedy|comic timing|funny|hilarious|humou?r(ous)?|joke|sitcom|prank|parody|satire|roast|meme|savage|sarcastic|lol|haha+|lmao|mazedaar|mazaak|laughs?|laughing)\b|😂|🤣|😆|😹|मज़ाक|हँसी/giu;

const TONES: Array<[RegExp, string]> = [
  [/\b(horror|haunted|ghost|creepy|scary|bhoot|midnight)\b|भूत/i, "Eerie, tense, whispered, slow reveals"],
  [/\b(fight|battle|attack|superhero|villain|chase|explosion|robot|action)\b/i, "Epic, fast, heroic, energetic"],
  [/\b(love|heartbreak|romance|lonely|memories|goodbye|cry|cried|tears|pyaar)\b|प्यार|आँसू/i, "Emotional, heartfelt, quiet, honest"],
  [/\b(mystery|secret|strange|vanish|clue|detective|last train)\b/i, "Mysterious, atmospheric, slow burn"],
  [/\b(facts?|how to|tips|explain|benefits|why you should|learn)\b/i, "Clear, friendly, upbeat explainer"],
  [/\b(adventure|journey|quest|treasure|explore)\b/i, "Wondrous, adventurous, hopeful"],
];

/** Chooses the animation style, mood and frame that fit a story. */
export function chooseDirection(raw: string, story: ParsedStory): StoryDirection {
  const text = raw.toLowerCase();
  const about = `${story.title} ${story.brief}`.toLowerCase();

  const jokes = [...raw.matchAll(COMEDY)].length;
  const comedy = jokes >= 2 || /\b(comedy|funny|humou?r|sitcom|parody|satire)\b/i.test(raw) || (story.format === "chat" && jokes >= 1);
  const mood = TONES.find(([re]) => re.test(text))?.[1];
  const tone = comedy
    ? "Playful comedy, energetic delivery, exaggerated reactions, awkward pauses before punchlines"
    : mood ?? "Warm, cinematic, wondrous";
  const aspectRatio = story.aspectRatio ?? "9:16";
  const direction = { tone, comedy, aspectRatio };

  // Notes about the video count first, because a character may only mention a style in passing
  const named = NAMED.find(([re]) => re.test(about)) ?? NAMED.find(([re]) => re.test(text));
  if (named) return { ...direction, preset: named[1], asked: true, reason: "your story asks for this look" };

  const scores = new Map<StylePreset, { score: number; why: string }>();
  for (const [re, preset, weight, why] of TOPICS) {
    const found = new Set([...text.matchAll(re)].map((m) => m[0]));
    // Different words count more than one word repeated
    if (found.size) scores.set(preset, { score: weight * Math.min(4, found.size), why });
  }
  const pixar = scores.get("pixar-3d");
  if (comedy) scores.set("pixar-3d", { score: (pixar?.score ?? 0) + 1.5, why: "a comedy that needs expressive faces" });
  const best = [...scores].sort((a, b) => b[1].score - a[1].score)[0];
  if (!best) return { ...direction, preset: "pixar-3d", asked: false, reason: "a story carried by expressive faces" };
  return { ...direction, preset: best[0], asked: false, reason: best[1].why };
}
