import { findCharacter, getSceneCast, normalizeName } from "./consistency";
import { ScenePlanSchema, type ActorAction, type Emotion, type Project, type SceneItem, type ScenePlan } from "./schemas";

const ACTION_WORDS: Array<[RegExp, ActorAction]> = [
  [/\b(phone call|on the phone|answers? (the|his|her|their) phone|phone (to|at) (his|her|their) ear)/, "phone-call"],
  [/\b(laugh|giggl|cracks? up|burst(s|ing)? out)/, "laugh"],
  [/\b(danc|groove|bhangra)/, "dance"],
  [/\b(run|sprint|chase|rush|dash|flee)/, "run"],
  [/\b(walk|stroll|step|march|enter|approach|wander)/, "walk"],
  [/\b(jump|leap|hop|bounce)/, "jump"],
  [/\b(cheer|celebrat|victory|arms up|hooray)/, "cheer"],
  [/\b(wave|waving|greet|hello)/, "wave"],
  [/\b(point|gestur|shows? )/, "point"],
  [/\b(sit(s|ting)?\b|seated|crouch|kneel)/, "sit"],
  [/\b(trembl|scared|terrified|panic|cower|shiver)/, "scared"],
  [/\b(look(s|ing)? up|gaze|stares? up|watch(es)? the sky)/, "look-up"],
  [/\b(hold|cup|carr|raise|lift|fold|cradle)/, "hold"],
];
const EMOTION_WORDS: Array<[RegExp, Emotion]> = [
  [/\b(half[- ]asleep|sleepy|drowsy|yawn|dozing|dozes)/, "sleepy"],
  [/\b(angry|furious|rage|gussa|shout|yell)/, "angry"],
  [/\b(scared|terrified|panic|afraid|nervous|trembl|darr)/, "scared"],
  [/\b(surpris|shock|gasp|astonish|stunned|wide[- ]eyed)/, "surprised"],
  [/\b(sad|cry|tears|lonely|disappoint|heartbroken|sorrow)/, "sad"],
  [/\b(smug|smirk|swagger|sly|confident grin|unbothered)/, "smug"],
  [/\b(happy|joy|smil|laugh|delight|excited|cheer|proud|celebrat)/, "happy"],
];
const SETTINGS: Array<[RegExp, ScenePlan["setting"]["kind"], string]> = [
  [/\b(office|cubicle|boardroom|desk job|corporate)/, "office", "#cbd5e1"],
  [/\b(classroom|school|blackboard)/, "school", "#d9c9a3"],
  [/\b(shop|store|stall|market|bazaar|chai cart|cafe)/, "shop", "#d8a05c"],
  [/\b(rooftop|terrace|balcony|haveli)/, "rooftop", "#c8623f"],
  [/\b(kitchen|bedroom|living room|home|house|room|indoors)/, "home", "#e0c49a"],
  [/\b(forest|jungle|woods|trees|garden|park)/, "forest", "#4d7c3a"],
  [/\b(beach|sea|ocean|shore|river|lake)/, "beach", "#e8cf98"],
  [/\b(mountain|himalaya|cliff|snowy|valley)/, "mountain", "#7c8a99"],
  [/\b(desert|dune|sand)/, "desert", "#e0b070"],
  [/\b(stage|concert|theatre|theater|spotlight)/, "stage", "#7c2d5a"],
  [/\b(space|planet|galaxy|spaceship|moon base|asteroid)/, "space", "#6b7280"],
  [/\b(village|hut|farm|field|gaon)/, "village", "#c98f55"],
  [/\b(street|road|city|alley|lane|gutter|platform|station)/, "street", "#b8a48c"],
];
const PROPS: Array<[RegExp, ScenePlan["props"][number]["type"], string]> = [
  [/\blantern|diya/, "lantern", "#f59e0b"], [/\bcar\b|taxi|rickshaw/, "car", "#facc15"],
  [/\bbook|letter|scroll|postcard|notebook/, "book", "#b45309"], [/\bcup|chai|tea|coffee/, "cup", "#e8c78a"],
  [/\bball|cricket|football/, "ball", "#dc2626"], [/\bboat/, "boat", "#f8fafc"], [/\bflower|marigold|rose\b/, "flower", "#f97316"],
  [/\blamp/, "lamp", "#fbbf24"], [/\bbench/, "bench", "#92400e"], [/\bcomputer|laptop|screen/, "computer", "#1e293b"],
  [/\bbox|crate|parcel|gift/, "box", "#a16207"], [/\btable|desk/, "table", "#92400e"], [/\bsign|board|poster/, "sign", "#15803d"],
];

const first = <T,>(list: Array<[RegExp, T, ...unknown[]]>, text: string): T | undefined => list.find(([re]) => re.test(text))?.[1];

/** Identifies what a hand-made plan was staged from, so an edited scene gets staged afresh. */
export function stagingKey(scene: Pick<SceneItem, "visualDescription" | "cameraPrompt" | "actionBeats" | "speaker">): string {
  return JSON.stringify([scene.visualDescription, scene.cameraPrompt, scene.actionBeats ?? [], scene.speaker ?? ""]);
}

/** Keyword staging used with no AI call, and as the base an AI plan is checked against. */
export function buildLocalPlan(project: Project, scene: SceneItem, durationSec: number, extra = ""): ScenePlan {
  const { characters, others } = getSceneCast(project, scene);
  const cast = (characters.length ? characters : project.assets.filter((a) => a.category === "character").slice(0, 1)).slice(0, 4);
  const place = others.filter((a) => a.category === "location").map((a) => `${a.name} ${a.description}`).join(" ");
  const visual = `${extra} ${scene.title} ${scene.visualDescription}`.toLowerCase();
  const camera = `${extra} ${scene.cameraPrompt}`.toLowerCase();
  const all = `${visual} ${place} ${scene.audioPrompt}`.toLowerCase();
  const night = /\b(night|midnight|moon|stars|blackout)/.test(all);
  const setting = SETTINGS.find(([re]) => re.test(visual)) ?? SETTINGS.find(([re]) => re.test(all));
  const speaker = findCharacter(project.assets, scene.speaker);

  const actors = cast.map((c, i) => {
    const near = visual.split(/[.;!?]/).filter((s) => s.includes(normalizeName(c.name).split(" ")[0])).join(" ") || visual;
    const speaking = speaker?.id === c.id && Boolean(scene.voiceover.trim());
    const spread = cast.length === 1 ? 0 : -0.6 + (1.2 * i) / (cast.length - 1);
    return {
      name: c.name,
      x: spread,
      facing: (cast.length === 1 ? "camera" : spread < -0.05 ? "right" : spread > 0.05 ? "left" : "camera") as "camera" | "left" | "right",
      action: first(ACTION_WORDS, near) ?? (speaking ? ("talk" as const) : ("idle" as const)),
      emotion: first(EMOTION_WORDS, `${near} ${speaking ? scene.voiceover.toLowerCase() : ""}`) ?? ("neutral" as const),
    };
  });

  const beats = (scene.actionBeats ?? []).flatMap((b) => {
    const text = b.action.toLowerCase();
    const named = actors.filter((a) => normalizeName(text).includes(normalizeName(a.name).split(" ")[0]));
    return (named.length ? named : actors.slice(0, 1)).map((a) => ({
      startSec: Math.min(b.startSec, durationSec),
      actor: a.name,
      action: first(ACTION_WORDS, text) ?? a.action,
      emotion: first(EMOTION_WORDS, text) ?? a.emotion,
    }));
  });

  return ScenePlanSchema.parse({
    shot: /\b(close[- ]?up|macro|tight)/.test(camera) ? "close" : /\b(wide|aerial|establishing|crane|full shot)/.test(camera) ? "wide" : "medium",
    camera: /orbit|circl|around/.test(camera) ? "orbit"
      : /pull[- ]?back|pull[- ]?out|zoom[- ]?out/.test(camera) ? "zoom-out"
        : /pan(s|ning)? left/.test(camera) ? "pan-left"
          : /pan(s|ning)? right|track/.test(camera) ? "pan-right"
            : /tilt(s|ing)? up|low[- ]angle/.test(camera) ? "tilt-up"
              : /tilt(s|ing)? down|descent|crane/.test(camera) ? "tilt-down"
                : /static|locked/.test(camera) ? "static" : /drift|glide|handheld/.test(camera) ? "drift" : "zoom-in",
    particles: /\b(rain|monsoon|baarish|drizzle)/.test(all) ? "rain" : /\bsnow/.test(all) ? "snow"
      : /firefl|magic|glowing lantern/.test(all) ? "fireflies" : /ember|fire|flame/.test(all) ? "embers"
        : /dust|sunbeam/.test(all) ? "dust" : "none",
    effect: /portal/.test(all) ? "portal" : /lightning|thunder/.test(visual) ? "lightning" : /confetti|party|celebrat/.test(visual) ? "confetti"
      : /sparkle|glint|magic/.test(visual) ? "sparkle" : /speed lines|zoom|dash|sprint/.test(visual) ? "speed-lines" : "none",
    accentColor: /emerald|green/.test(visual) ? "#22c55e" : /\bblue|rain/.test(visual) ? "#60a5fa" : "#f59e0b",
    setting: {
      kind: setting?.[1] ?? "street",
      time: night ? "night" : /\b(dusk|sunset|twilight|golden hour|evening)/.test(all) ? "sunset" : /\b(dawn|sunrise|early morning)/.test(all) ? "dawn" : "day",
      primaryColor: setting?.[2] ?? "#b8a48c",
      accentColor: night ? "#fbbf24" : "#f59e0b",
    },
    props: PROPS.filter(([re]) => re.test(visual)).slice(0, 4).map(([, type, color], i) => ({
      type, color, x: i % 2 ? -0.85 : 0.85, z: i < 2 ? 0.1 : -0.5,
    })),
    actors,
    beats,
  });
}

/**
 * Forces an AI plan back onto the real cast: unknown names are dropped, missing characters are
 * restored, and the speaker always talks. The library decides who is on screen, not the model.
 */
export function reconcilePlan(raw: unknown, project: Project, scene: SceneItem, durationSec: number, extra = ""): ScenePlan {
  const base = buildLocalPlan(project, scene, durationSec, extra);
  const parsed = ScenePlanSchema.safeParse(raw);
  if (!parsed.success) return base;
  const plan = parsed.data;
  const cast = project.assets.filter((a) => a.category === "character");
  const canonical = (name: string) => findCharacter(cast, name)?.name;

  const actors = plan.actors.flatMap((a) => {
    const name = canonical(a.name);
    return name ? [{ ...a, name }] : [];
  });
  const unique = actors.filter((a, i) => actors.findIndex((b) => b.name === a.name) === i);
  for (const a of base.actors) if (!unique.some((u) => u.name === a.name)) unique.push(a);
  const staged = [...unique].sort((a, b) => a.x - b.x).slice(0, 4);
  // Keep bodies from overlapping
  for (let i = 1; i < staged.length; i++) {
    if (staged[i].x - staged[i - 1].x < 0.45) staged[i] = { ...staged[i], x: staged[i - 1].x + 0.45 };
  }
  const shift = staged.length ? (staged[0].x + staged[staged.length - 1].x) / 2 : 0;

  return {
    ...plan,
    actors: staged.map((a) => ({ ...a, x: Math.max(-1, Math.min(1, a.x - shift)) })),
    beats: plan.beats
      .flatMap((b) => {
        const name = canonical(b.actor);
        return name ? [{ ...b, actor: name, startSec: Math.min(b.startSec, durationSec) }] : [];
      })
      .sort((a, b) => a.startSec - b.startSec),
  };
}

/** What a character is doing at time t, plus the pose it is blending from. */
export function actorStateAt(plan: ScenePlan, name: string, t: number) {
  const actor = plan.actors.find((a) => a.name === name);
  let current = { action: actor?.action ?? "idle", emotion: actor?.emotion ?? "neutral" } as { action: ActorAction; emotion: Emotion };
  let previous = current;
  let since = 0;
  for (const b of plan.beats) {
    if (b.actor !== name || b.startSec > t) continue;
    if (b.action !== current.action || b.emotion !== current.emotion) {
      previous = current;
      since = b.startSec;
      current = { action: b.action, emotion: b.emotion };
    }
  }
  const k = since === 0 ? 1 : Math.min(1, (t - since) / 0.35);
  return { ...current, previousAction: previous.action, blend: k * k * (3 - 2 * k) };
}
