import { completeDefinition, designCharacter } from "./characterDesign";
import { normalizeName } from "./consistency";
import { readAction, readEffect, readEmotion, readParticles, readPlace, readProps, readTime } from "./scenePlan";
import { ScenePlanSchema, type ActorAction, type Emotion, type ScenePlan, type StoryDraft, type StoryInsert, type StoryShot } from "./schemas";
import { splitSentences, type ParsedCharacter, type ParsedShot, type ParsedStory } from "./storyParser";
import type { StoryDirection } from "./storyStyle";

type Actor = ScenePlan["actors"][number];
interface Beat {
  /** 0..1 through the shot, so beats keep their place when lengths change */
  at: number;
  actor: string;
  action: ActorAction;
  emotion: Emotion;
}
interface Staged {
  title: string;
  /** Comfortable and shortest usable length in seconds */
  ideal: number;
  min: number;
  speaker: string;
  line: string;
  visual: string;
  camera: string;
  audio: string;
  banner?: string;
  insert?: StoryInsert;
  plan: Omit<ScenePlan, "beats">;
  beats: Beat[];
}

const PLACE_LABELS: Record<ScenePlan["setting"]["kind"], string> = {
  office: "Modern office with desks, blinds and bookshelves",
  home: "Cosy living room at home",
  school: "Bright classroom with a blackboard",
  shop: "Small busy shop with stocked shelves",
  street: "City street lined with buildings",
  village: "Quiet village with mud houses",
  rooftop: "Rooftop terrace above the city",
  forest: "Green forest with tall trees",
  beach: "Open shore beside the water",
  mountain: "High mountain valley",
  desert: "Wide desert with sand dunes",
  stage: "Grand hall with a raised stage",
  space: "Rocky surface under a sky full of stars",
};
const BANNER_LABEL = /^(on[- ]?screen( text)?|text( on screen)?|screen text|super|title card)$/i;
const POSITIVE = /\b(good morning|good evening|congrat|welcome|yes|yay|hurray|hooray|won|win|love|amazing|excellent|happy|thank|great|finally|party|wah|shabash|badhai|maza)\b|बधाई|शाबाश|वाह/i;
const NEGATIVE = /\b(sorry|lost|alone|miss you|goodbye|died|gone|never|cry|crying|sad|galti|closed|broken|crashed|failed|fail ho|nahi (hoga|rahe)|chala gaya|dukh)\b|खो|अकेल|माफ़/i;
const FEAR = /\b(help|run|bachao|danger|ghost|bhoot|what is that|who is there|kaun hai|oh no)\b|बचाओ|भूत/i;
const TO_ALL = /\b(team|everyone|everybody|all of you|guys|friends|students|class|sab log|sabhi|doston?|dosto)\b|सब लोग|दोस्तों/i;
const LAUGHTER = /\b(laugh|giggl|hans(ne|te|ta|ti)\b|haha)|हँस|हंस/i;
const SILENCE = /\b(silence|silent|awkward pause|nobody (moves|speaks)|quiet|stare|freeze|sannata)\b|सन्नाटा|चुप्पी/i;
const AT_COMPUTER = /\b(computer|laptop|tabs?|typing|types|coding|codes|desk|keyboard|screen|youtube|excel|email|monitor)\b/i;
const IN_CHARGE = /\b(boss|manager|ceo|owner|malik|director|seth|teacher|principal|king|raja|maharaja|father|papa|inspector|captain|sir)\b/i;

/** Who "everyone" is, when the story uses the word */
const EVERYONE = /\b(everyone|everybody|all of (them|you)|team|sab (log|hans)|sabhi)\b|सब/i;

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const half = (n: number) => Math.round(n * 2) / 2;
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const same = (a: string) => a.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

function shouting(line: string): boolean {
  const words = line.match(/[A-Za-z]{2,}/g) ?? [];
  const loud = words.filter((w) => w === w.toUpperCase()).length;
  // "BUNTY! What are you doing?" is shouted even though only the name is in capitals
  return loud > 0 && /!/.test(line) && (loud >= words.length * 0.4 || /[A-Z]{4,}[^a-z]*!/.test(line));
}

/** How a line is said, first from the writer's own note and then from the words. */
function feeling(line: string, mood: string, strict: boolean): Emotion {
  const noted = /\b(sarcas|smirk|proud|confident|calm)/i.test(mood) ? "smug" : /\b(soft|gentl)/i.test(mood) ? "neutral" : mood ? readEmotion(mood) : undefined;
  if (noted) return noted;
  if (shouting(line)) return POSITIVE.test(line) ? "happy" : "angry";
  if (strict && /\?/.test(line) && /\b(why|what|where|who|how|kyun|kya|kahan|kaun)\b/i.test(line)) return "angry";
  if (FEAR.test(line)) return "scared";
  if (NEGATIVE.test(line)) return "sad";
  if (POSITIVE.test(line)) return "happy";
  if (/\.{3}|…/.test(line)) return "scared";
  if (/\?{2,}|\?!/.test(line)) return "surprised";
  if (/!/.test(line)) return "happy";
  return readEmotion(line) ?? "neutral";
}

/** Everything the story says about where and when it happens, carried forward until it changes. */
class Setting {
  private kind: ScenePlan["setting"]["kind"];
  private color: string;
  private time: ScenePlan["setting"]["time"];
  private words: string;
  private weather: ScenePlan["particles"];

  constructor(private story: ParsedStory, everything: string) {
    const written = story.brief.match(/^(?:setting|location|place)\s*[:–-]\s*(.+)$/im)?.[1] ?? "";
    const place = readPlace(written) ?? readPlace(`${story.title} ${story.brief}`) ?? readPlace(everything);
    this.kind = place?.kind ?? "home";
    this.color = place?.color ?? "#e0c49a";
    this.time = readTime(written) ?? readTime(story.shots[0]?.direction ?? "") ?? "day";
    this.words = readPlace(written) ? clip(written.replace(/[.\s]+$/, ""), 160) : "";
    this.weather = "none";
  }

  /** Reads a scene heading or a sentence of narration */
  update(text: string) {
    const place = readPlace(text);
    if (place && place.kind !== this.kind) {
      this.kind = place.kind;
      this.color = place.color;
      this.words = "";
      this.weather = "none";
    }
    this.time = readTime(text) ?? this.time;
    const weather = readParticles(text);
    if (weather !== "none") this.weather = weather;
  }

  get isOffice() {
    return this.kind === "office";
  }
  get indoors() {
    return ["office", "home", "school"].includes(this.kind);
  }
  get label() {
    const time = this.time === "day" ? "" : `, ${this.time}`;
    return `${this.words || PLACE_LABELS[this.kind]}${time}`;
  }
  get plan(): Pick<ScenePlan, "setting" | "particles" | "accentColor"> {
    return {
      particles: this.indoors && this.weather !== "fireflies" ? "none" : this.weather,
      accentColor: "#f59e0b",
      setting: {
        kind: this.kind,
        time: this.time,
        primaryColor: this.kind === "office" ? "#b9cfe6" : this.color,
        accentColor: this.time === "night" ? "#fbbf24" : "#f59e0b",
      },
    };
  }
}

/** Evenly spaced across the frame, turned towards the middle. */
function lineUp(names: string[]): Array<Pick<Actor, "name" | "x" | "facing">> {
  const n = names.length;
  if (n === 1) return [{ name: names[0], x: 0, facing: "camera" }];
  const reach = n === 2 ? 0.5 : 1;
  return names.map((name, i) => {
    const x = Math.round((-reach + (2 * reach * i) / (n - 1)) * 100) / 100;
    return { name, x, facing: n > 2 && Math.abs(x) < 0.5 ? "camera" : x < 0 ? "right" : "left" };
  });
}

/** Lengthens or shortens every shot so the whole story lands on the wanted length where the words allow it. */
function fitLengths(shots: Staged[], target?: number): number[] {
  const ideal = shots.map((s) => s.ideal);
  const total = ideal.reduce((a, b) => a + b, 0);
  if (!target || Math.abs(total - target) < 0.5) return ideal.map(half);
  let lengths: number[];
  if (total < target) {
    const k = Math.min(1.45, target / total);
    lengths = ideal.map((d) => half(Math.min(12, d * k)));
  } else {
    const room = shots.reduce((n, s) => n + s.ideal - s.min, 0);
    const k = room ? Math.min(1, (total - target) / room) : 0;
    lengths = shots.map((s) => half(s.ideal - (s.ideal - s.min) * k));
  }
  // Rounding leaves a second or two over, which the longest or shortest shots absorb
  let left = Math.round((target - lengths.reduce((a, b) => a + b, 0)) * 2);
  for (let pass = 0; left !== 0 && Math.abs(left) <= 10 && pass < 4; pass++) {
    const order = shots.map((_, i) => i).sort((a, b) => lengths[b] - shots[b].ideal - (lengths[a] - shots[a].ideal));
    for (const i of left > 0 ? order.reverse() : order) {
      if (!left) break;
      const next = lengths[i] + (left > 0 ? 0.5 : -0.5);
      if (next < shots[i].min - 0.01 || next < 1.5 || next > 12) continue;
      lengths[i] = next;
      left += left > 0 ? -1 : 1;
    }
  }
  return lengths;
}

function finish(staged: Staged[], target?: number): StoryShot[] {
  const lengths = fitLengths(staged, target);
  return staged.map((s, i) => ({
    title: clip(s.title, 80),
    durationSec: Math.max(1.5, lengths[i]),
    speaker: s.speaker,
    line: s.line.slice(0, 400),
    visualDescription: s.visual.slice(0, 1200),
    cameraPrompt: s.camera,
    audioPrompt: s.audio,
    topBanner: s.banner?.slice(0, 60),
    insert: s.insert,
    plan: ScenePlanSchema.parse({
      ...s.plan,
      beats: s.beats.slice(0, 16).map((b) => ({ startSec: Math.round(b.at * lengths[i] * 10) / 10, actor: b.actor, action: b.action, emotion: b.emotion })),
    }),
  }));
}

/** "Create a 40 second video about ...": the request around the idea, not the idea itself */
const REQUEST = /^\s*(please\s+)?(can you\s+)?(create|make|write|generate|give me|i want|i need|banao)\b[^.!?]{0,80}?\b(video|story|animation|film|movie|reel|shorts?|cartoon|script|clip|episode)\s+(about|of|on|where|in which|for|showing|with)\s+/i;
const ABOUT_THE_VIDEO = /\b(style|video|duration|aspect|ratio|resolution|voice ?over|subtitles?|captions?|music|animation)\b.*\b(should|must|be|in|use|keep|needs?)\b|\b(use|keep|in)\b.*\b(style|animation|captions?|subtitles?)\b/i;
const PRODUCTION_WORDS = /[,;]?\s*\b(\d{1,3}\s*[- ]?(seconds?|secs?|s|minutes?|mins?)\b|make (it|me) (a |an )?|(funny|comedy|emotional|vertical|reels?|shorts?|youtube|video|animation|animated|style|hinglish|hindi|english)\b(?=\s*([,.;]|$)))/gi;

/** A single idea has no scenes yet, so its own clauses become the shots. */
function expandIdea(story: ParsedStory): ParsedShot[] {
  if (story.format !== "idea") return story.shots;
  const said = splitSentences(story.shots.map((s) => s.text).join(" "));
  const plot = said.filter((s, i) => i === 0 || !ABOUT_THE_VIDEO.test(s));
  const text = plot.join(" ").replace(REQUEST, "").replace(PRODUCTION_WORDS, "").replace(/\s+/g, " ").replace(/^[\s,;.]+|[\s,;]+$/g, "");
  const clauses = text.split(/\s*[,;.]\s+|\s+(?=(?:and|but|then|until|when|aur|lekin|phir)\s)/i).map((c) => c.trim()).filter((c) => wordCount(c) > 1);
  const parts = (clauses.length ? clauses : [text || story.title]).filter(Boolean);
  return parts.map((c) => {
    const line = c[0].toUpperCase() + c.slice(1);
    return { kind: "line", scene: 0, speaker: "Narrator", text: line, mood: "", direction: line };
  });
}

/** A title for stories that came without one. */
export function nameStory(story: ParsedStory): string {
  if (story.title) return story.title;
  const names = story.characters.map((c) => c.name);
  if (names.length === 2 || names.length === 3) return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
  const first = (expandIdea(story).find((s) => s.text)?.text ?? "Untitled story").replace(/[.!?।]+$/, "");
  const words = first.split(/\s+/);
  const short = words.slice(0, 7).join(" ");
  return clip(words.length > 7 ? short.replace(/(\s+(of|the|a|an|to|in|on|and|with|for|by|ka|ki|ke|ko|se))+$/i, "") : short, 60);
}

/**
 * Stages a story with no AI call. It uses the habits of a comedy or drama editor: open wide, cut in
 * for punchlines, show who is being spoken to, and let listeners react.
 */
export function directStory(story: ParsedStory, direction: StoryDirection, options: { targetSec?: number; everything?: string } = {}): StoryDraft {
  const cast = story.characters;
  const shots = expandIdea(story);
  const everything = options.everything ?? shots.map((s) => `${s.direction} ${s.text}`).join(" ");
  const setting = new Setting(story, everything);
  const { comedy } = direction;
  const grave = !comedy && /eerie|tense|myster|emotional/i.test(direction.tone);
  const music = comedy
    ? "Light bouncy comedy music, quick funny reaction sounds"
    : `Background music that feels ${direction.tone.toLowerCase()}, natural ambience`;
  const prose = story.format === "story" || story.format === "scenes" || story.format === "idea";

  const order = (names: string[]) => cast.filter((c) => names.includes(c.name)).map((c) => c.name);
  const inCharge = (name: string) => {
    const c = cast.find((x) => x.name === name);
    return Boolean(c && IN_CHARGE.test(`${c.name} ${c.role}`));
  };
  /** Whoever is in charge stands near the middle of a group of four, where their size hides nobody */
  const crowd = (names: string[]) => {
    const list = order(names).slice(0, 4);
    const at = list.findIndex(inCharge);
    if (list.length === 4 && at >= 0) list.splice(2, 0, ...list.splice(at, 1));
    return list;
  };
  const mentioned = (text: string): string[] => {
    const hay = ` ${normalizeName(text)} `;
    return cast
      .filter((c) => {
        const parts = normalizeName(c.name).split(" ").filter((p) => p.length > 2 && !["mrs", "the"].includes(p));
        const role = normalizeName(c.role).split(" ").filter((p) => IN_CHARGE.test(p) && p !== "sir");
        return [...parts, ...role].some((p) => hay.includes(` ${p} `));
      })
      .map((c) => c.name);
  };
  const inScene = (scene: number): string[] => {
    const here = shots.filter((s) => s.scene === scene);
    const names = new Set(here.flatMap((s) => [s.speaker, ...mentioned(`${s.direction} ${s.mood}`)]));
    return order([...names]);
  };
  const atDesk = new Set(
    cast.filter((c) => !inCharge(c.name) && AT_COMPUTER.test(`${c.notes} ${shots.filter((s) => s.speaker === c.name).map((s) => s.mood).join(" ")}`)).map((c) => c.name)
  );

  const farewell: { action: ActorAction; emotion: Emotion } = grave ? { action: "idle", emotion: "neutral" } : { action: "wave", emotion: "happy" };

  const out: Staged[] = [];
  let lastScene = -1;
  let lastSeen: string[] = cast.slice(0, 1).map((c) => c.name);
  let lastLayout = "";
  let turn = 0;
  let banner: string | undefined;

  const add = (s: Partial<Staged> & Pick<Staged, "title" | "visual">, frame: { shot: ScenePlan["shot"]; camera?: ScenePlan["camera"]; actors: Actor[]; props?: ScenePlan["props"]; effect?: ScenePlan["effect"] }) => {
    const words = wordCount(s.line ?? "");
    const { shot, camera = "zoom-in", actors, props = [], effect = "none" } = frame;
    const lens = { wide: "Wide shot", medium: actors.length > 1 ? "Medium two-shot" : "Medium shot", close: "Close-up" }[shot];
    const move = { "zoom-in": "push in", "zoom-out": "slow pull out", static: "static, held still", drift: "gentle drift", orbit: "slow orbit around them", "pan-left": "pan left", "pan-right": "pan right", "tilt-up": "tilt up", "tilt-down": "tilt down" }[camera];
    out.push({
      ideal: Math.max(1.8, words * 0.36 + 0.8),
      min: Math.max(1.5, words * 0.27 + 0.5),
      speaker: "",
      line: "",
      camera: `${lens}, ${move}`,
      audio: music,
      beats: [],
      banner,
      ...s,
      visual: `${setting.label}. ${s.visual}`,
      plan: { ...setting.plan, shot, camera, effect, props, actors },
    });
    banner = undefined;
    if (actors.length) lastSeen = actors.map((a) => a.name);
  };

  shots.forEach((shot, i) => {
    const heading = (story.scenes[shot.scene]?.title ?? "").replace(/\s*[-–,]\s*(continuous|later|same( time)?|moments later)\b.*$/i, "");
    if (shot.scene !== lastScene) {
      // A script's own scene headings set the place. Dialogue never does, because people talk about other places.
      setting.update(`${heading} ${prose ? "" : shot.direction}`);
      if (heading && !prose) banner = clip(heading.toUpperCase(), 40);
    }
    if (prose) setting.update(shot.direction || shot.text);
    const opening = shot.scene !== lastScene;
    lastScene = shot.scene;
    const acted = `${shot.direction} ${shot.mood}`.trim();
    const everybody = cast.length <= 4 && EVERYONE.test(`${acted} ${shot.text}`);
    const group = (everybody ? cast.map((c) => c.name) : inScene(shot.scene)).slice(0, 4);

    if (shot.kind === "end") {
      const names = crowd(cast.slice(0, 4).map((c) => c.name));
      add(
        { title: "The end", visual: `End card: ${shot.text}, ${nameStory(story)}, with the cast behind the title.`, insert: { kind: "end", text: shot.text }, ideal: 2, min: 2 },
        { shot: "wide", actors: lineUp(names).map((a) => ({ ...a, ...farewell })) }
      );
      return;
    }

    if (shot.kind === "screen") {
      if (BANNER_LABEL.test(shot.mood) && shot.text.length <= 60) {
        const last = out[out.length - 1];
        if (last && !opening && !last.insert && !last.banner) last.banner = shot.text;
        else banner = shot.text;
        return;
      }
      const alert = /notification|alert|message|popup|pop[- ]up|congrat|warning|error/i.test(`${acted} ${shot.text}`);
      const words = wordCount(shot.text);
      add(
        {
          title: alert ? "Notification on screen" : "On the screen",
          visual: `A computer screen fills the frame and shows: ${shot.text}${shot.direction && !/^(screen|on-screen)/i.test(shot.direction) ? ` ${shot.direction}` : ""}`,
          insert: { kind: alert ? "notice" : "screen", text: shot.text },
          line: alert ? shot.text : "",
          ideal: Math.max(2.4, words * 0.3 + 0.8),
          min: Math.max(2, words * 0.24 + 0.4),
        },
        { shot: "close", actors: [], effect: /congrat|winner|won\b/i.test(shot.text) ? "confetti" : "none" }
      );
      return;
    }

    if (shot.kind === "action") {
      if (LAUGHTER.test(acted) || SILENCE.test(acted)) {
        const quiet = SILENCE.test(acted) && !LAUGHTER.test(acted);
        const names = group.length ? crowd(group) : lastSeen;
        const victim = names.length > 1 ? names.find(inCharge) : undefined;
        const shocked: Emotion[] = ["surprised", "scared", "neutral", "surprised"];
        add(
          {
            title: quiet ? "Dead silence" : "Everyone laughs",
            visual: `${acted}${quiet ? ` ${names.join(", ")} stare straight ahead.` : ` ${names.join(", ")}.`}`,
            audio: quiet ? "Dead silence, only crickets" : music,
            ideal: quiet ? 1.5 : 2,
            min: 1.5,
            beats: !quiet && victim ? [{ at: 0.5, actor: victim, action: "idle", emotion: "angry" }] : [],
          },
          {
            shot: names.length > 2 ? "wide" : "medium",
            camera: quiet ? "static" : "zoom-in",
            actors: lineUp(names).map((a, k) =>
              quiet
                ? { ...a, facing: "camera", action: "idle", emotion: shocked[k % 4] }
                : { ...a, action: a.name === victim ? "idle" : "laugh", emotion: a.name === victim ? "surprised" : "happy" }
            ),
          }
        );
        return;
      }
      stageAction(shot.direction || shot.mood, shot, opening, group);
      return;
    }

    const narrated = shot.speaker === "Narrator" || !cast.some((c) => c.name === shot.speaker);
    if (narrated) {
      stageAction(shot.direction || shot.text, shot, opening, group);
      return;
    }
    stageLine(shot, i, opening, group, acted);
  });

  /** Narration and stage directions: the characters act out the words. */
  function stageAction(text: string, shot: ParsedShot, opening: boolean, group: string[]) {
    const everyone = /\b(everyone|everybody|they|all of them|both|together|whole)\b|सब|दोनों/i.test(text);
    const own = mentioned(`${text} ${shot.text}`);
    // "He found a golden fish": whoever "he" is belongs in the shot too
    const lead = lastSeen[0] ?? cast[0]?.name;
    if (own.length === 1 && lead && !own.includes(lead) && /\b(he|she|him|her|his|they|them|usne|use|usko|woh|vo)\b|उस|वह|मैं/i.test(text)) own.push(lead);
    const names = order(own.length ? own : everyone && group.length > 1 ? group : lastSeen.length ? lastSeen.slice(0, 2) : cast.slice(0, 1).map((c) => c.name)).slice(0, 4);
    const whole = readAction(text);
    const mood = readEmotion(text);
    turn += 1;
    let layout: ScenePlan["shot"] = whole === "jump" ? "wide" : opening && out.length > 0 && names.length === 1 ? "medium" : names.length > 2 || opening || everyone ? "wide" : mood && mood !== "happy" ? "close" : (["medium", "close", "wide"] as const)[turn % 3];
    if (`${layout}${names.join()}` === lastLayout) layout = layout === "medium" ? "wide" : "medium";
    lastLayout = `${layout}${names.join()}`;
    const moving = whole === "walk" || whole === "run";
    const lower = text.toLowerCase();
    const actors: Actor[] = lineUp(names).map((a) => {
      // "Tara smiles while the crow flies off": each one does what is said after their name
      const at = lower.indexOf(normalizeName(a.name).split(" ").pop() ?? "");
      const mine = names.length > 1 && at >= 0 ? lower.slice(at).split(/[,.;]|\band\b|\bwhile\b|और/)[0] : lower;
      const action = readAction(mine) ?? (names.length === 1 || everyone || a.name === names[0] ? whole : undefined) ?? "idle";
      return { ...a, facing: moving ? "right" : a.facing, action, emotion: readEmotion(mine) ?? mood ?? "neutral" };
    });
    const closeUp = layout === "close" && !moving;
    const beats: Beat[] = actors.map((a, k) => ({
      at: 0.5 + k * 0.08,
      actor: a.name,
      action: a.action === "idle" ? (k % 2 ? "idle" : turn % 2 ? "look-up" : "idle") : a.action,
      emotion: a.emotion === "neutral" ? (comedy ? "smug" : grave || k % 2 ? "surprised" : "happy") : a.emotion,
    }));
    add(
      {
        title: clip(text.replace(/[.!?।]+$/, ""), 46),
        speaker: shot.text ? "Narrator" : "",
        line: shot.text,
        visual: text === shot.text || !shot.text ? `${text} On screen: ${names.join(", ")}.` : `${text} On screen: ${names.join(", ")}. The narrator speaks off screen.`,
        beats,
        ideal: shot.text ? Math.max(2.5, wordCount(shot.text) * 0.38 + 0.9) : 2.5,
        min: shot.text ? Math.max(2, wordCount(shot.text) * 0.29 + 0.6) : 1.8,
      },
      {
        shot: moving && layout === "close" ? "medium" : layout,
        camera: moving ? "drift" : opening ? "zoom-in" : (["zoom-in", "drift", "zoom-out", "orbit"] as const)[turn % 4],
        actors,
        props: closeUp ? [] : readProps(text).filter((p) => p.type !== "computer" || setting.indoors).slice(0, 3),
        effect: readEffect(text),
      }
    );
  }

  /** A spoken line. */
  function stageLine(shot: ParsedShot, i: number, opening: boolean, group: string[], acted: string) {
    const { speaker, text } = shot;
    const next = shots[i + 1];
    const near = shots.slice(0, i).filter((s) => s.scene === shot.scene).reverse().find((s) => s.speaker && s.speaker !== speaker && s.speaker !== "Narrator");
    const named = mentioned(text).filter((n) => n !== speaker);
    const directed = mentioned(acted).filter((n) => n !== speaker);
    const partner = named[0] ?? directed[0] ?? near?.speaker ?? (next?.scene === shot.scene && next.speaker !== "Narrator" && next.speaker !== speaker ? next.speaker : undefined);
    const words = wordCount(text);
    const loud = shouting(text);
    const callsEveryone = TO_ALL.test(text) && group.length > 2;
    const answersCall = /\bphone|call\b|फोन/i.test(acted) || /^\s*(hello|halo)\b[,\s]*(sir|ji|kaun|who|yes|haan)?\??/i.test(text);

    turn += 1;
    let layout: "group" | "two" | "close" | "medium" = "medium";
    const lastWasGroup = (out[out.length - 1]?.plan.actors.length ?? 0) > 2;
    if (answersCall) layout = "medium";
    else if (loud && words <= 2) layout = "close";
    else if ((out.length === 0 && group.length > 1) || (callsEveryone && !lastWasGroup)) layout = group.length > 2 ? "group" : "two";
    else if (named.length || directed.length) layout = "two";
    else if (words <= 4) layout = "close";
    else if (opening && partner) layout = "two";
    else layout = (["close", "two", "medium"] as const)[turn % 3];
    if (layout === "two" && !partner) layout = "medium";
    // The same framing twice in a row looks like a mistake
    if (`${layout}${speaker}` === lastLayout) layout = layout === "close" ? "medium" : "close";
    lastLayout = `${layout}${speaker}`;

    const first = feeling(text, shot.mood, comedy && inCharge(speaker) && words > 1);
    const seated = atDesk.has(speaker) && setting.indoors && layout !== "group";
    const greets = /^\s*(hello|hi|hey|good (morning|evening|night)|namaste|welcome|bye|alvida)\b|नमस्ते/i.test(text);
    const commands = first === "angry" && (loud || inCharge(speaker));
    const deadpan = comedy && words <= 1 && !loud;
    let action: ActorAction = seated ? "sit" : greets && !loud ? "wave" : commands && layout !== "close" ? "point" : "talk";
    let later: { action: ActorAction; emotion: Emotion } | undefined;
    if (deadpan) later = undefined;
    else if (commands) later = { action: loud && (callsEveryone || words > 4) ? "cheer" : action, emotion: "angry" };
    else if (comedy && first === "sad") later = { action: seated ? "sit" : "cheer", emotion: "surprised" };
    else if (comedy) later = { action: seated ? "sit" : /!/.test(text) && layout !== "close" ? "point" : "talk", emotion: first === "smug" ? "happy" : first === "neutral" && /\?/.test(text) ? "surprised" : inCharge(speaker) && loud ? "angry" : "smug" };
    else if (words > 5) later = { action: first === "happy" && /!/.test(text) ? "cheer" : "talk", emotion: first !== "neutral" ? first : /\?/.test(text) ? (grave ? "scared" : "surprised") : grave ? "neutral" : "happy" };

    const beats: Beat[] = [];
    let startEmotion = first;
    if (answersCall) {
      action = "idle";
      startEmotion = "surprised";
      later = undefined;
      beats.push({ at: 0.14, actor: speaker, action: "phone-call", emotion: "happy" });
    }
    if (later) beats.push({ at: 0.46, actor: speaker, ...later });

    const names = layout === "group" ? crowd([...new Set([speaker, ...group])]) : layout === "two" && partner ? order([speaker, partner]) : [speaker];
    const listenerSits = (name: string) => atDesk.has(name) && setting.isOffice && layout === "two";
    const actors: Actor[] = lineUp(names).map((a, k) => {
      if (a.name === speaker) return { ...a, facing: names.length === 1 || seated ? "camera" : a.facing, action, emotion: startEmotion };
      const last = shots.slice(0, i).reverse().find((s) => s.speaker === a.name);
      const waiting = last && /sleep/i.test(last.mood) ? "sleepy" : comedy && k % 2 ? "smug" : "neutral";
      return { ...a, facing: listenerSits(a.name) ? "camera" : a.facing, action: listenerSits(a.name) ? "sit" : "idle", emotion: waiting };
    });
    actors.forEach((a, k) => {
      if (a.name === speaker) return;
      const hit = named.includes(a.name) || names.length === 2;
      const still: ActorAction = a.action === "sit" ? "sit" : "idle";
      const reaction: { action: ActorAction; emotion: Emotion } = first === "angry"
        ? { action: hit && still === "idle" ? "scared" : still, emotion: hit ? "scared" : "surprised" }
        : comedy
          ? inCharge(a.name) ? { action: still, emotion: k % 2 ? "surprised" : "angry" } : turn % 3 === 0 && still === "idle" ? { action: "laugh", emotion: "happy" } : { action: still, emotion: "surprised" }
          : { action: still, emotion: first === "neutral" ? "surprised" : first };
      beats.push({ at: Math.min(0.75, 0.4 + k * 0.12), actor: a.name, ...reaction });
    });

    const needsDesk = seated || actors.some((a) => a.action === "sit");
    const others = names.filter((n) => n !== speaker);
    add(
      {
        title: clip(text.replace(/[.!?।…]+$/, ""), 46),
        speaker,
        line: text,
        visual: [
          shot.direction,
          `${speaker}${shot.mood ? ` (${shot.mood})` : ""} ${loud ? "shouts" : /\?/.test(text) ? "asks" : "speaks"}${others.length ? `${/\?/.test(text) && !loud ? " " : " to "}${others.join(", ")}` : ""}, first ${startEmotion === "neutral" ? "calm" : startEmotion}${later && later.emotion !== startEmotion ? `, then ${later.emotion}` : ""}.`,
          others.length ? `${others.join(" and ")} react${others.length > 1 ? "" : "s"} to every word.` : "",
        ].filter(Boolean).join(" "),
        beats: beats.sort((a, b) => a.at - b.at),
      },
      {
        shot: layout === "group" ? "wide" : layout === "close" ? "close" : "medium",
        camera: deadpan ? "static" : commands ? "zoom-in" : layout === "medium" ? (["zoom-in", "drift", "zoom-out"] as const)[turn % 3] : "zoom-in",
        actors,
        props: needsDesk ? [{ type: "computer", color: "#1e293b", x: 0, z: 0 }] : layout === "close" ? [] : readProps(shot.direction).filter((p) => p.type !== "computer").slice(0, 2),
        effect: commands && words <= 4 ? "speed-lines" : readEffect(shot.direction),
      }
    );
  }

  if (!shots.some((s) => s.kind === "end") && direction.preset !== "flat-2d" && direction.preset !== "motion-graphics") {
    const hindi = /[\u0900-\u097f]/.test(everything);
    const names = crowd(cast.slice(0, 4).map((c) => c.name));
    add(
      { title: "The end", visual: "End card with the title of the story.", insert: { kind: "end", text: hindi ? "समाप्त" : "THE END" }, ideal: 2, min: 2 },
      { shot: "wide", actors: lineUp(names).map((a) => ({ ...a, ...farewell })) }
    );
  }

  return {
    title: nameStory(story),
    logline: clip(shots.find((s) => s.text)?.text ?? "", 300),
    tone: direction.tone,
    preset: direction.preset,
    styleReason: direction.reason,
    cast: cast.map((c, i) => ({ name: c.name, description: designCharacter(c, i) })),
    shots: finish(out, options.targetSec),
  };
}

export const totalSeconds = (draft: Pick<StoryDraft, "shots">) => draft.shots.reduce((n, s) => n + s.durationSec, 0);

/**
 * Checks an AI-directed story against what was written: every scripted line must be there word for
 * word, every name must belong to the cast, and nobody may stand inside anybody else.
 */
export function repairDraft(ai: StoryDraft, story: ParsedStory, local: StoryDraft, direction: StoryDirection): { draft: StoryDraft; restored: number } {
  const cast: ParsedCharacter[] = [];
  const definitions = new Map<string, string>();
  const nameOf = (raw: string): string | undefined => {
    const wanted = normalizeName(raw);
    if (!wanted) return undefined;
    const exact = cast.find((c) => normalizeName(c.name) === wanted);
    if (exact) return exact.name;
    const loose = cast.filter((c) => normalizeName(c.name).split(" ").some((p) => p.length > 2 && wanted.split(" ").includes(p)));
    return loose.length === 1 ? loose[0].name : undefined;
  };
  // Names from the written story win over the model's spelling
  for (const c of story.characters) cast.push(c);
  for (const member of ai.cast) {
    if (!member.name || /narrator|voice ?over/i.test(member.name)) continue;
    const known = nameOf(member.name);
    if (!known) cast.push({ name: member.name, role: "", notes: "" });
    definitions.set(known ?? member.name, member.description);
  }

  const shots = ai.shots.map((shot): StoryShot => {
    const speaker = /narrator|voice ?over/i.test(shot.speaker) ? "Narrator" : nameOf(shot.speaker) ?? (shot.line ? "Narrator" : "");
    const actors = shot.plan.actors
      .flatMap((a) => {
        const name = nameOf(a.name);
        return name ? [{ ...a, name }] : [];
      })
      .filter((a, i, all) => all.findIndex((b) => b.name === a.name) === i)
      .slice(0, 4);
    if (speaker && speaker !== "Narrator" && !shot.insert && !actors.some((a) => a.name === speaker)) {
      actors.push({ name: speaker, x: actors.length ? 0.6 : 0, facing: "camera", action: "talk", emotion: "neutral" });
    }
    // Whoever has the line must be seen saying it
    const talker = shot.line ? actors.find((a) => a.name === speaker && a.action === "idle") : undefined;
    if (talker) talker.action = "talk";
    const spots = lineUp([...actors].sort((a, b) => a.x - b.x).map((a) => a.name));
    const need = Math.max(1.5, wordCount(shot.line) * 0.27 + 0.5);
    const durationSec = half(Math.min(15, Math.max(need, shot.durationSec)));
    return {
      ...shot,
      speaker,
      durationSec,
      plan: {
        ...shot.plan,
        actors: shot.insert ? actors : actors.slice(0, 4).map((a) => ({ ...a, x: spots.find((s) => s.name === a.name)?.x ?? a.x })),
        beats: shot.plan.beats
          .flatMap((b) => {
            const name = nameOf(b.actor);
            return name && actors.some((a) => a.name === name) ? [{ ...b, actor: name, startSec: Math.min(b.startSec, durationSec) }] : [];
          })
          .sort((a, b) => a.startSec - b.startSec),
      },
    };
  });

  // Put back anything the writer wrote that the model left out or reworded
  let restored = 0;
  const strict = story.format === "script" || story.format === "chat";
  const wanted = local.shots.filter((s) => (s.line && (strict || (s.speaker && s.speaker !== "Narrator"))) || (strict && s.insert && s.insert.kind !== "end"));
  if (story.format !== "idea") {
    let at = 0;
    for (const s of wanted) {
      const words = same(s.line || s.insert?.text || "");
      const found = shots.findIndex((x, i) => i >= Math.max(0, at - 1) && (same(x.line).includes(words) || same(x.insert?.text ?? "").includes(words)));
      if (found >= 0) {
        at = found + 1;
        continue;
      }
      // A line cut in two by the model is still complete
      const joined = same(shots.slice(Math.max(0, at - 1), at + 4).map((x) => x.line).join(" "));
      if (joined.includes(words)) continue;
      // It happens in the same room as the shots around it
      const { setting, particles } = (shots[at - 1] ?? shots[at] ?? s).plan;
      shots.splice(at, 0, { ...s, plan: { ...s.plan, setting, particles } });
      at += 1;
      restored += 1;
    }
  }

  return {
    restored,
    draft: {
      ...ai,
      title: story.title || ai.title || local.title,
      tone: direction.comedy && !/comed|funny|humou?r/i.test(ai.tone) ? `${ai.tone}, playful comedy` : ai.tone,
      cast: cast
        .filter((c) => shots.some((s) => s.speaker === c.name || s.plan.actors.some((a) => a.name === c.name)))
        .slice(0, 8)
        .map((c, i) => ({
          name: c.name,
          description: completeDefinition(c.name, definitions.get(c.name) ?? designCharacter(c, i), i),
        })),
      shots: shots.slice(0, 45),
    },
  };
}
