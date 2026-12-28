import type { AspectRatio } from "./schemas";

/** One moment of the story in the order it was written. */
export interface ParsedShot {
  kind: "line" | "action" | "screen" | "end";
  /** Index into `scenes` */
  scene: number;
  /** Cast name, "Narrator", or empty when nobody speaks */
  speaker: string;
  /** Spoken or on-screen words, exactly as written */
  text: string;
  /** Acting note from brackets, such as "half asleep" */
  mood: string;
  /** Stage directions that lead into this moment */
  direction: string;
}

export interface ParsedCharacter {
  name: string;
  role: string;
  notes: string;
}

export interface ParsedStory {
  title: string;
  format: "script" | "chat" | "scenes" | "story" | "idea";
  characters: ParsedCharacter[];
  scenes: Array<{ title: string; seconds?: number }>;
  shots: ParsedShot[];
  /** Genre, setting, style notes and anything else that describes the video rather than happens in it */
  brief: string;
  durationSec?: number;
  aspectRatio?: AspectRatio;
  spokenLines: number;
  /** Moments past the limit of one episode */
  leftOut: number;
}

const MAX_SHOTS = 40;
const NARRATOR = /^(narrator|narration|voice ?over|v\.? ?o\.?|sutradhar|katha ?vachak|सूत्रधार|कथावाचक)$/i;
const GROUP = /^(everyone|everybody|all|all together|both|sab|sabhi|together|team|crowd|सब|सभी)$/i;
const META = /^(title|genre|duration|length|runtime|setting|location|place|tone|mood|style|visual style|art style|animation( style)?|format|platform|aspect ratio|ratio|voices?|editing|language|theme|logline|synopsis|premise|hashtags?|caption|target audience|audience|notes?|my suggestion|suggestions?|moral|message|resolution|series|episode|hook|cta|call to action|शीर्षक)$/i;
const SCREEN = /^(screen|on[- ]?screen( text)?|text( on screen)?|screen text|super|title card|popup|pop[- ]up|notification|display)$/i;
const SOUND = /^(sfx|sound( effects?)?|music|bgm|audio|background music)$/i;
const DIRECTION = /^(visuals?|action|camera|shot|scene|description|scene description|what happens|stage direction|expression|दृश्य)$/i;
const CAST_FIELD = /^(age|gender|outfit|clothes|clothing|dress|look|looks|appearance|personality|role|catchphrase|voice|hair|face|traits?|description)$/i;
const CAST_HEADING = /^((main|the|key|meet the)\s+)*(characters?|cast|kirdaar|kirdar|patra|पात्र|किरदार)(\s*(list|details|descriptions?|&.*))?\s*:?$/i;
const NOTES_HEADING = /^((animation|visual|production|video|style|editing|director'?s?)\s+)*(directions?|notes?|style|styling|guidelines|requirements|suggestions?|hashtags?|caption|specs?|details)\s*:?$/i;
const THE_END = /^(the end|end|fin|finis|khatam|samapt|समाप्त|end of (story|episode|scene))\b[\s.!]*$/i;
const SPEECH_VERB = "(?:said|says|asked|asks|replied|replies|shouted|shouts|whispered|whispers|yelled|yells|cried|cries|answered|answers|exclaimed|laughed|screamed|muttered|called|bola|boli|kaha|poocha|puchha|chillaya|chillayi)";
const NUMBER = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|[ivx]+)";
const SCENE = new RegExp(`^(?:scene|sc\\.?|shot|act|part|panel|frame|clip|सीन|दृश्य)\\s*[#:.-]?\\s*${NUMBER}(?![\\p{L}\\d])\\s*[:.\\-–—·|]*\\s*(.*)$`, "iu");
const SLUG = /^(?:int|ext|int\.?\/ext|i\/e)[.\s]+(.*)$/i;
const CHAT_STAMP = /^\[?\s*(?:\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+)?\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\s*\]?\s*(?:[-–]\s*)?(?=[^\s:][^:]{0,40}:)/i;
const CHAT_NOISE = /<media omitted>|end-to-end encrypted|created group|added you|changed the subject|missed (voice|video) call|this message was deleted/i;
const NAME = "[\\p{L}][\\p{L}\\p{M}\\p{N} .'’&_-]{0,40}?";
const LABEL = new RegExp(`^(${NAME})\\s*((?:\\([^)]*\\)\\s*)*)[:：]\\s*(.*)$`, "u");
const DASH_QUOTE = new RegExp(`^(${NAME})\\s*((?:\\([^)]*\\)\\s*)*)[-–—]+\\s*(["“].+)$`, "u");
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu;

const wordsOf = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const bare = (s: string) => s.replace(EMOJI, "").replace(/\s+/g, " ").trim();
const unquote = (s: string) => {
  const t = s.trim();
  return /^["“”'‘]/.test(t) && /["“”'’][.!?]?$/.test(t) && !/["“”]/.test(t.slice(1).replace(/["“”'’][.!?]?$/, ""))
    ? t.slice(1).replace(/["“”'’]([.!?]?)$/, "$1").trim()
    : t;
};
const lettersOnly = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const isCaps = (s: string) => /[A-Z]/.test(s) && s === s.toUpperCase();
const titleCase = (s: string) => (isCaps(s) ? s.toLowerCase().replace(/(^|[\s.-])\p{L}/gu, (m) => m.toUpperCase()) : s);

interface Line {
  text: string;
  heading: boolean;
  blankBefore: boolean;
}

const TRANSITION = /^(fade (in|out|to)\b|(smash |match |jump )?cut to\b|dissolve to\b|intercut\b|end credits\b).{0,20}$/i;
const SUBTITLE_TIME = /^\d{0,2}:?\d{1,2}:\d{2}[,.]\d{1,3}\s*-->/;

/** Stories copied out of other tools often arrive as JSON. Its fields are written out as a plain script. */
function fromJson(raw: string): string {
  const start = raw.trim().replace(/^```(json)?|```$/g, "").trim();
  if (!/^[{[]/.test(start)) return raw;
  let data: unknown;
  try {
    data = JSON.parse(start);
  } catch {
    return raw;
  }
  const out: string[] = [];
  const pick = (o: Record<string, unknown>, keys: RegExp) => {
    const found = Object.entries(o).find(([k, v]) => keys.test(k) && (typeof v === "string" || typeof v === "number") && String(v).trim());
    return found ? String(found[1]) : "";
  };
  const walk = (value: unknown, key: string) => {
    if (Array.isArray(value)) {
      const people = /character|cast/i.test(key);
      if (people) out.push("", "Characters");
      value.forEach((v, i) => {
        if (/scene|shot|panel/i.test(key)) out.push("", `Scene ${i + 1}`);
        if (typeof v === "string") out.push(v);
        else if (people && v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          const rest = Object.entries(o).filter(([k, x]) => !/name/i.test(k) && typeof x !== "object").map(([, x]) => String(x));
          out.push(`${pick(o, /name/i)}: ${rest.join(", ")}`);
        } else walk(v, key);
      });
      if (people) out.push("", "## Story");
    } else if (value && typeof value === "object") {
      const o = value as Record<string, unknown>;
      const visual = pick(o, /visual|action|description|setting|location/i);
      const line = pick(o, /dialog|line|text|voice ?over|narration|speech|says/i);
      const speaker = pick(o, /speaker|character|name|who/i);
      const title = pick(o, /^(title|heading)$/i);
      if (title) out.push(/scene|shot|panel/i.test(key) ? `Visual: ${title}` : `Title: ${title}`);
      if (visual) out.push(`Visual: ${visual}`);
      if (line) out.push(`${speaker || "Narrator"}: ${line}`);
      Object.entries(o).forEach(([k, v]) => v && typeof v === "object" && walk(v, k));
    }
  };
  walk(data, "");
  return out.length ? out.join("\n") : raw;
}

/** Removes markdown, links, chat timestamps and list markers, and keeps the words. */
function cleanLines(raw: string): { lines: Line[]; chat: number; subtitles: boolean } {
  const lines: Line[] = [];
  let chat = 0;
  let blank = true;
  let columns: string[] = [];
  let subtitles = false;
  const source = fromJson(raw).replace(/\r/g, "").replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/[\u00a0\u202f]/g, " ").replace(/<br\s*\/?>/gi, "\n");
  for (const original of source.split("\n")) {
    let s = original.trim();
    if (SUBTITLE_TIME.test(s)) subtitles = true;
    if (/^\d{1,4}$/.test(s) || SUBTITLE_TIME.test(s) || TRANSITION.test(s)) s = "";
    if (/^(-{3,}|={3,}|\*{3,}|_{3,}|```.*)$/.test(s)) s = "";
    // Pictures and links pasted along with a script are never part of it
    s = s.replace(/!?\[[^\]]*\]\(\s*https?:[^)]*\)/g, (m) => (m.length > s.length * 0.75 ? "" : m.replace(/^!?\[([^\]]*)\].*$/, "$1")));
    s = s.replace(/https?:\/\/\S+/g, "").replace(/<\/?[a-z][^>]*>/gi, "");
    const heading = /^#{1,6}\s/.test(s);
    s = s.replace(/^#{1,6}\s+/, "").replace(/^>\s?/, "").replace(/\\$/, "").replace(/\*\*|__|`/g, "").replace(/(^|\s)[*_](\S[^*_]*\S)[*_](?=\s|[.,:!?]|$)/g, "$1$2");
    // Tables: the headings say which column is the speaker, the picture and the words
    let cells = [s];
    if (/^\|.*\|$/.test(s)) {
      const row = s.slice(1, -1).split("|").map((c) => c.trim());
      if (row.every((c) => /^:?-*:?$/.test(c))) continue;
      if (!columns.length && row.some((c) => /^(speaker|character|dialogues?|visuals?|scene|time|audio|voice ?over|action|shot|line|narration)\b/i.test(c))) {
        columns = row.map((c) => c.toLowerCase());
        continue;
      }
      const cell = (re: RegExp) => unquote(row[columns.findIndex((c) => re.test(c))] ?? "");
      const spoken = cell(/dialog|line|voice|narration|audio|speech/);
      const seen = cell(/visual|action|description|picture/);
      const who = cell(/speaker|character|who|name/);
      cells = columns.length && (spoken || seen)
        ? [seen && `Visual: ${seen}`, spoken && (LABEL.test(spoken) ? spoken : `${who || "Narrator"}: ${spoken}`)].filter((c): c is string => Boolean(c))
        : [row.filter((c) => c && !/^[\d:.\s–-]+s?$/.test(c)).slice(0, 2).join(": ")];
    } else columns = [];
    for (let cell of cells) {
      if (CHAT_STAMP.test(cell)) {
        cell = cell.replace(CHAT_STAMP, "");
        chat += 1;
      }
      cell = cell.replace(/^\s*(?:[-*•●▪◦–]|\(?\d{1,2}[.)])\s+/, "").trim();
      if (!bare(cell) || CHAT_NOISE.test(cell)) {
        blank = true;
        continue;
      }
      lines.push({ text: cell, heading, blankBefore: blank });
      blank = false;
    }
  }
  return { lines, chat, subtitles };
}

function readDuration(text: string): number | undefined {
  const m = text.match(/(\d{1,3})\s*[- ]?\s*(seconds?|secs?|s|sec|minutes?|mins?|min)\b(?!\s*(ago|later|before))/i);
  if (!m) return /\b(one|ek)[- ]minute\b/i.test(text) ? 60 : undefined;
  const n = Number(m[1]) * (/^m/i.test(m[2]) ? 60 : 1);
  return n >= 6 && n <= 300 ? n : undefined;
}

function readAspect(text: string): AspectRatio | undefined {
  if (/9\s*[:x×]\s*16|\b(vertical|portrait|reels?|shorts?|tiktok|instagram story)\b/i.test(text)) return "9:16";
  if (/16\s*[:x×]\s*9|\b(landscape|horizontal|widescreen|full youtube video|tv)\b/i.test(text)) return "16:9";
  if (/1\s*[:x×]\s*1\b|\b(square)\b/i.test(text)) return "1:1";
  return undefined;
}

/** Splits text into sentences without breaking inside quotes, "Mr." or "...". */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuote = false;
  const chars = [...text.replace(/\s+/g, " ").trim()];
  chars.forEach((c, i) => {
    current += c;
    if (c === "“" || (c === '"' && !inQuote)) inQuote = true;
    else if (c === "”" || c === '"') inQuote = false;
    const ends = /[.!?।]/.test(c) || (/["”]/.test(c) && /[.!?।]/.test(chars[i - 1] ?? ""));
    const next = chars.slice(i + 1).join("").trimStart();
    const abbreviation = /\b(mr|mrs|ms|dr|prof|st|vs|no|etc|jr|sr)\.$/i.test(current) || /\.\.$/.test(current) || /^[.!?।"”]/.test(chars[i + 1] ?? "");
    // `"Stop!" said Meera.` is one sentence
    const continues = /["”]/.test(c) && /^[a-z]/.test(next);
    if (ends && !inQuote && !abbreviation && !continues && (chars[i + 1] === " " || !chars[i + 1])) {
      if (current.trim()) out.push(current.trim());
      current = "";
    }
  });
  if (current.trim()) out.push(current.trim());
  return out;
}

/** Long lines become several shots, cut where a speaker would breathe. */
export function splitLongLine(text: string, maxWords = 16): string[] {
  if (wordsOf(text).length <= maxWords) return [text];
  const pieces: string[] = [];
  for (const sentence of splitSentences(text)) {
    const parts = wordsOf(sentence).length > maxWords ? sentence.split(/(?<=[,;:—–])\s+/) : [sentence];
    for (const part of parts) {
      const w = wordsOf(part);
      for (let i = 0; i < w.length; i += maxWords) pieces.push(w.slice(i, i + maxWords).join(" "));
    }
  }
  const joined: string[] = [];
  for (const p of pieces) {
    const last = joined[joined.length - 1];
    if (last && wordsOf(last).length + wordsOf(p).length <= maxWords) joined[joined.length - 1] = `${last} ${p}`;
    else joined.push(p);
  }
  return joined;
}

class Cast {
  list: ParsedCharacter[] = [];

  /** Finds who a label means: "Boss", "Sharma" and "Boss Sharma" are all "Mr. Sharma – The Boss". */
  find(label: string): ParsedCharacter | undefined {
    const wanted = lettersOnly(label);
    if (!wanted) return undefined;
    const exact = this.list.find((c) => lettersOnly(c.name) === wanted);
    if (exact) return exact;
    const parts = wanted.split(" ").filter((p) => p.length > 1 && !["the", "mr", "mrs", "ms", "dr"].includes(p));
    if (!parts.length) return undefined;
    const matches = this.list.filter((c) => {
      const known = lettersOnly(`${c.name} ${c.role}`).split(" ");
      return parts.every((p) => known.includes(p));
    });
    if (matches.length === 1) return matches[0];
    const byName = this.list.filter((c) => parts.some((p) => p.length >= 3 && lettersOnly(c.name).split(" ").includes(p)));
    return byName.length === 1 && parts.length > 1 ? byName[0] : undefined;
  }

  add(label: string, role = "", notes = ""): ParsedCharacter {
    const name = titleCase(bare(label)).replace(/^[\s.:-]+|[\s:-]+$/g, "").slice(0, 60);
    const found = this.find(name);
    if (found) {
      if (role && !found.role) found.role = role;
      if (notes) found.notes = `${found.notes} ${notes}`.trim();
      return found;
    }
    const made = { name, role, notes };
    this.list.push(made);
    return made;
  }
}

/** Names a sentence points at: "a girl named Meera", capitalised names, or "the old baker". */
const ROLE_NOUN = "girl|boy|woman|man|king|queen|prince|princess|baker|farmer|teacher|student|doctor|thief|robot|wizard|witch|soldier|fisherman|tailor|potter|weaver|shopkeeper|grandmother|grandfather|mother|father|sparrow|bird|crow|parrot|owl|lion|tiger|fox|rabbit|cat|dog|puppy|kitten|elephant|monkey|horse|bear|wolf|deer|mouse|turtle|tortoise|fish|dragon|bee|butterfly|squirrel|goat|cow|panda|dinosaur|daughter|son|sister|brother|wife|husband|friend|maa|papa|mummy|dost|behen|beti|dadi|nani|ninja|pirate|astronaut|superhero|detective";
const HINDI_ROLES: Record<string, string> = {
  लड़का: "boy", लड़के: "boy", लड़की: "girl", राजा: "king", रानी: "queen", किसान: "farmer", मछली: "fish", शेर: "lion", बंदर: "monkey", चिड़िया: "sparrow", कौआ: "crow", कौवा: "crow",
  तोता: "parrot", बिल्ली: "cat", कुत्ता: "dog", हाथी: "elephant", लोमड़ी: "fox", खरगोश: "rabbit", कछुआ: "turtle", दादी: "grandmother", नानी: "grandmother", दादा: "grandfather", माँ: "mother", पिता: "father", चोर: "thief", मुर्गी: "bird",
};
const HINDI_ENDING: Array<[RegExp, string]> = [[/ड़/g, "ड़"], [/ढ़/g, "ढ़"]];
const SUBJECTS = new Set("bee butterfly sparrow bird crow parrot owl eagle penguin lion tiger fox rabbit cat dog puppy kitten elephant monkey horse bear wolf deer mouse turtle fish whale dolphin dragon dinosaur robot panda".split(" "));
const NOT_A_NAME = new Set(
  "the a an and but or so then when while if in on at to of for from with by as is was it he she they we you i his her their its my your our this that these those there here one once every each some all no not yes monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december mumbai delhi india jaipur london paris youtube instagram whatsapp facebook google ai god english hindi hinglish suddenly finally meanwhile later after before now today tomorrow yesterday what why how who where which ek tha thi the aur lekin phir jab tab woh vo yeh ye usne uski uska unhone wahan yahan kya kyun hai hain ho tum aap main hum mein se ko ka ki ke par toh bhi nahi theek achha acha arre are haan haanji nahin bhai sir madam beta papa mummy maa mom dad hello hey hi oh yes okay please thank thanks sorry create make write generate style video story animation uski uske uska unka mera meri tera teri kal aaj abhi bas chalo dekho suno".split(" ")
);

function findProseCast(text: string, cast: Cast) {
  const hindiNames: ParsedCharacter[] = [];
  for (const m of text.matchAll(/नाम\s+([\p{L}\p{M}]+)\s+(?:था|थी|है)/gu)) hindiNames.push(cast.add(m[1]));
  // The letters can be typed in two ways that look the same
  const same = (w: string) => HINDI_ENDING.reduce((t, [from, to]) => t.replace(from, to), w.normalize("NFC"));
  const hindiWords = text.split(/[^\p{L}\p{M}]+/u);
  for (const [word, role] of Object.entries(HINDI_ROLES)) {
    if (cast.list.length >= 4 || !hindiWords.some((w) => same(w) === same(word))) continue;
    const owner = hindiNames.find((c) => !c.notes);
    const person = /boy|girl|king|queen|farmer/.test(role);
    if (owner && person) owner.notes = role;
    else cast.add(word, "", role);
  }
  for (const m of text.matchAll(/\b(?:named|called|naam(?: tha| thi| hai)?|name was|name is)\s+(\p{Lu}[\p{L}\p{M}]+(?:\s\p{Lu}[\p{L}\p{M}]+)?)/gu)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 60), m.index);
    cast.add(m[1], "", before.split(/[.!?,;]/).pop()?.trim() ?? "");
  }
  const counts = new Map<string, { n: number; mid: number }>();
  for (const sentence of splitSentences(text)) {
    const tokens = sentence.split(/\s+/).filter(Boolean);
    tokens.forEach((token, i) => {
      // The first word of a quote is a capital whether or not it is a name
      if (/^["“]/.test(token)) return;
      const w = token.replace(/['’]s$/, "").replace(/[^\p{L}\p{M}]/gu, "");
      if (w.length < 3 || !/^\p{Lu}\p{Ll}/u.test(w) || NOT_A_NAME.has(w.toLowerCase())) return;
      const at = /\b(in|at|from|near|to|of)$/i.test(tokens[i - 1] ?? "") ? 0 : 1;
      const c = counts.get(w) ?? { n: 0, mid: 0 };
      counts.set(w, { n: c.n + at, mid: c.mid + (i > 0 ? at : 0) });
    });
  }
  for (const [name, c] of [...counts].sort((a, b) => b[1].n - a[1].n)) {
    if (cast.list.length >= 5) break;
    if ((c.mid > 0 && c.n >= 1) || c.n >= 2) cast.add(name);
  }
  const roles = new RegExp(`\\b(?:a|an|the|one|ek|old|little|young|tiny|chhota|chhoti|his|her|their|my|uski|uska|uske|unki|mera|meri)\\s+((?:[a-z-]+\\s){0,2})(${ROLE_NOUN})\\b`, "gi");
  for (const m of text.matchAll(roles)) {
    if (cast.list.length >= 4) break;
    const noun = m[2].toLowerCase();
    // "A cat becomes the king" is still one character
    const same = cast.list[cast.list.length - 1];
    if (same && /\b(becomes?|became|turn(s|ed)? into|was|is|as|like)\s*$/i.test(text.slice(0, m.index))) {
      same.notes = `${same.notes}, ${noun}`.replace(/^, /, "");
      continue;
    }
    const near = text.slice(Math.max(0, (m.index ?? 0) - 30), (m.index ?? 0) + m[0].length + 30).toLowerCase();
    // "a girl named Meera" is already Meera, and so is "Meera, a girl from the hills"
    const known = cast.list.find((c) => {
      const who = lettersOnly(c.name);
      return who === noun || lettersOnly(c.notes).split(" ").includes(noun) || new RegExp(`${noun}[ ,]+(?:named |called |ka naam )?${who}|${who}[ ,]+(?:was |is |the |a |an )*(?:[a-z]+ )?${noun}`, "u").test(near);
    });
    if (known) {
      if (!lettersOnly(known.notes).includes(noun)) known.notes = `${known.notes} ${m[1]}${noun}`.trim();
      continue;
    }
    cast.add(noun[0].toUpperCase() + noun.slice(1), "", `${m[1]}${noun}`.trim());
  }
}

/** Turns a paragraph into narration and quoted speech, in order. */
function readProse(text: string, scene: number, cast: Cast, direction = ""): ParsedShot[] {
  const shots: ParsedShot[] = [];
  let lastNamed: ParsedCharacter | undefined;
  for (const sentence of splitSentences(text)) {
    const plain = sentence.replace(/["“][^"”]*["”]/g, " ");
    const named = cast.list.filter((c) => ` ${lettersOnly(plain)} `.includes(` ${lettersOnly(c.name).split(" ")[0]} `));
    const quotes = [...sentence.matchAll(/["“]([^"”]+)["”]/g)];
    if (quotes.length) {
      const verb = plain.match(new RegExp(`(?:([\\p{L}\\p{M}]+)\\s+(?:ne\\s+)?${SPEECH_VERB}|${SPEECH_VERB}\\s+(?:the\\s+)?([\\p{L}\\p{M}]+))`, "iu"));
      const hindi = plain.match(/([\p{L}\p{M}]+)\s+(?:ने|बोला|बोली)(?=\s|$)/u);
      const speaker = (hindi && cast.find(hindi[1])) || (verb && (cast.find(verb[1] ?? "") ?? cast.find(verb[2] ?? ""))) || named[0] || lastNamed;
      const lead = plain.replace(new RegExp(`\\b${SPEECH_VERB}\\b`, "gi"), "").replace(/\s+/g, " ").replace(/[\s,.]+$/, "").trim();
      quotes.forEach((q, i) =>
        shots.push({ kind: "line", scene, speaker: speaker?.name ?? "Narrator", text: q[1].replace(/,$/, "").trim(), mood: i ? "" : lead.slice(0, 160), direction: i ? "" : direction || sentence })
      );
    } else {
      shots.push({ kind: "line", scene, speaker: "Narrator", text: sentence, mood: "", direction: direction || sentence });
    }
    if (named[0]) lastNamed = named[0];
  }
  return shots;
}

function cleanSceneTitle(raw: string): { title: string; seconds?: number; direction: string } {
  const range = raw.match(/(\d{1,3})(?::(\d{2}))?\s*(?:seconds?|secs?|s)?\s*[-–—]\s*(\d{1,3})(?::(\d{2}))?\s*(?:(?:seconds?|secs?|s)\b)?/i);
  const at = (m?: string, s?: string) => (s === undefined ? Number(m) : Number(m) * 60 + Number(s));
  const seconds = range ? at(range[3], range[4]) - at(range[1], range[2]) : undefined;
  const rest = bare(raw.replace(range?.[0] ?? "\u0000", " ").replace(/\b(seconds?|secs?)\b/gi, " ").replace(/\(\s*\)|\[\s*\]/g, " "))
    .split(/\s*[·|]\s*/)
    .map((p) => p.replace(/^[\s:.,–—-]+|[\s:,–—-]+$/g, ""))
    .filter(Boolean)
    .join(", ");
  const isSentence = wordsOf(rest).length > 7 || /[.!?।]$/.test(rest);
  return { title: isSentence ? "" : titleCase(rest).slice(0, 80), seconds: seconds && seconds > 0 && seconds <= 120 ? seconds : undefined, direction: isSentence ? rest : "" };
}

/**
 * Reads a story in whatever shape it was written: scripts, screenplays, chat exports, storyboards,
 * scene lists, prose or a single idea. Words are never rewritten, only sorted into shots.
 */
export function parseStory(raw: string): ParsedStory {
  const { lines, chat, subtitles } = cleanLines(raw.slice(0, 40000));
  const cast = new Cast();
  const scenes: ParsedStory["scenes"] = [];
  const shots: ParsedShot[] = [];
  const brief: string[] = [];
  const loose: string[] = [];
  let title = "";
  let section: "intro" | "cast" | "story" | "notes" = "intro";
  let person: ParsedCharacter | undefined;
  let pending: string[] = [];
  let openSpeaker: { name: string; mood: string } | undefined;
  let ended = false;
  let leftOut = 0;

  const label = (text: string) => text.match(LABEL) ?? text.match(DASH_QUOTE);
  const known = (name: string) => META.test(name) || SCREEN.test(name) || SOUND.test(name) || DIRECTION.test(name) || CAST_FIELD.test(name);
  const isSpeaker = (m: RegExpMatchArray | null): m is RegExpMatchArray =>
    Boolean(m && !/^(he|she|it|they|i|we|you)$/i.test(bare(m[1])) && !(/\d$/.test(m[1]) && /^\d/.test(m[3])) && !known(bare(m[1])) && wordsOf(m[1]).length <= 4 && !CAST_HEADING.test(bare(m[1])) && !NOTES_HEADING.test(bare(m[1])) && !SCENE.test(bare(m[0])));

  const hasScenes = lines.some((l) => SCENE.test(bare(l.text)) || SLUG.test(bare(l.text)));
  const labelled = lines.filter((l) => isSpeaker(label(l.text)));
  const capsCues = new Map<string, number>();
  lines.forEach((l, i) => {
    const cue = bare(l.text).replace(/\s*\((v\.?o\.?|o\.?s\.?|cont'?d|contd)\.?\)/gi, "");
    if (isCaps(cue) && wordsOf(cue).length <= 3 && /^[\p{L}][\p{L}\d .'-]*$/u.test(cue) && lines[i + 1] && !lines[i + 1].blankBefore && !THE_END.test(cue)) {
      capsCues.set(cue, (capsCues.get(cue) ?? 0) + 1);
    }
  });
  const screenplay = !labelled.length && (lines.some((l) => SLUG.test(bare(l.text))) || [...capsCues.values()].some((n) => n > 1));
  const scripted = labelled.length >= 2 || screenplay || lines.some((l) => { const m = label(l.text); return m && (NARRATOR.test(bare(m[1])) || SCREEN.test(bare(m[1]))); });

  const scene = () => {
    if (!scenes.length) scenes.push({ title: "" });
    return scenes.length - 1;
  };
  const push = (shot: Omit<ParsedShot, "scene" | "direction"> & { direction?: string }) => {
    const direction = [...pending, shot.direction ?? ""].filter(Boolean).join(" ");
    pending = [];
    if (shots.length < MAX_SHOTS) shots.push({ ...shot, scene: scene(), direction });
    else leftOut += 1;
  };
  /** A direction that is a moment of its own gets a shot. The rest set up the next line. */
  const flushAction = (text: string) => {
    const strong = /\b(laugh|silence|silent|everyone|everybody|all of them|runs?|falls?|crash|explod|dance|dancing|hugs?|cries|fights?|jumps?|faints?|sab hans|freeze|sannata)|हँस|हंस|सन्नाटा|नाच|भाग|रोने/i.test(text);
    if (strong && shots.length) push({ kind: "action", speaker: "", text: "", mood: text });
    else pending.push(text);
  };
  const say = (speakerLabel: string, moods: string, body: string) => {
    const nameText = bare(speakerLabel);
    let mood = moods.replace(/[()]/g, " ").trim();
    const spoken = body.replace(/\(([^)]*)\)|\[([^\]]*)\]/g, (_, a, b) => {
      mood = `${mood} ${a ?? b}`.trim();
      return " ";
    });
    const text = unquote(spoken.replace(/\s+/g, " ").trim());
    if (!text) {
      openSpeaker = { name: nameText, mood };
      return;
    }
    const speaker = NARRATOR.test(nameText)
      ? "Narrator"
      : GROUP.test(nameText)
        ? cast.list[0]?.name ?? "Narrator"
        : cast.add(nameText.replace(new RegExp(`\\s+${SPEECH_VERB}$`, "i"), "")).name;
    splitLongLine(text).forEach((part, i) => push({ kind: "line", speaker, text: part, mood: i ? "" : mood }));
  };

  lines.forEach((line, index) => {
    const text = line.text;
    const clean = bare(text);
    const m = label(text);
    const name = m ? bare(m[1]) : "";

    if (openSpeaker) {
      const speaker = openSpeaker;
      const isNew = m || SCENE.test(clean) || SLUG.test(clean) || THE_END.test(clean);
      if (/^\(.*\)$/.test(clean)) {
        openSpeaker = { ...speaker, mood: `${speaker.mood} ${clean.slice(1, -1)}`.trim() };
        return;
      }
      openSpeaker = undefined;
      if (!isNew) {
        say(speaker.name, speaker.mood, text);
        // Screenplay speech can run over several lines
        if (lines[index + 1] && !lines[index + 1].blankBefore && !label(lines[index + 1].text)) openSpeaker = { name: speaker.name, mood: "" };
        return;
      }
    }

    if (THE_END.test(clean)) {
      if (shots.length) push({ kind: "end", speaker: "", text: clean.replace(/[.!\s]+$/, ""), mood: "" });
      ended = true;
      section = "notes";
      return;
    }
    if (ended) {
      brief.push(clean);
      return;
    }

    const heading = clean.match(SCENE);
    const slug = clean.match(SLUG);
    if (heading || slug) {
      section = "story";
      person = undefined;
      const s = cleanSceneTitle((heading ?? slug)![1]);
      scenes.push({ title: s.title, seconds: s.seconds });
      pending = [];
      if (s.direction) {
        if (scripted) flushAction(s.direction);
        else loose.push(s.direction);
      }
      return;
    }

    if (!title && !isSpeaker(m) && (line.heading || (index === 0 && !subtitles && wordsOf(clean).length <= 12 && !/[.।]$/.test(clean) && !m))) {
      title = clean.replace(/^(title|story|script)\s*[:–—-]\s*/i, "").replace(/\s*[:：–—-]\s*$/, "");
      return;
    }
    if (m && /^(title|शीर्षक)$/i.test(name)) {
      title = bare(unquote(m[3]));
      return;
    }
    if (CAST_HEADING.test(clean)) {
      section = "cast";
      person = undefined;
      return;
    }
    if (m && CAST_HEADING.test(name)) {
      // "Characters: Raju, Shyam and Babu Bhaiya"
      section = "cast";
      m[3].split(/,|;|\band\b|&|\baur\b/).map((p) => p.trim()).filter(Boolean).forEach((p) => {
        const [, n, note] = p.match(/^([^(]+)(?:\(([^)]*)\))?/) ?? [];
        if (n && wordsOf(n).length <= 4) person = cast.add(n, note ?? "");
      });
      return;
    }
    if (NOTES_HEADING.test(clean) && (line.heading || wordsOf(clean).length <= 3)) {
      section = "notes";
      return;
    }
    if (line.heading) {
      // "Story: The Boss Is Watching!" opens the story itself
      if (section !== "intro" || /\b(story|script|dialogues?|kahani|scene)\b/i.test(clean)) section = "story";
      if (section !== "story") brief.push(clean);
      return;
    }

    if (section === "cast") {
      const entry = m && !known(name) ? [name, m[2], m[3]] : clean.match(/^([^–—:(]{2,40}?)\s*(\([^)]*\))?\s+[–—-]\s+(.+)$/)?.slice(1);
      // Without headings, a quoted line after the list means the dialogue has begun
      const speaks = Boolean(m && /^["“(]/.test(m[3]) && cast.find(name));
      if (!speaks) {
        if (entry && wordsOf(entry[0]).length <= 4) {
          person = cast.add(entry[0], `${entry[1] ?? ""} ${wordsOf(entry[2] ?? "").length <= 8 ? entry[2] : ""}`.replace(/\s+/g, " ").trim(), wordsOf(entry[2] ?? "").length > 8 ? entry[2] : "");
        } else if (person) person.notes = `${person.notes} ${clean}`.trim();
        else if (wordsOf(clean).length <= 4) person = cast.add(clean.replace(/\(.*\)/, ""), clean.match(/\((.*)\)/)?.[1] ?? "");
        else brief.push(clean);
        return;
      }
      section = "story";
    }

    if (m && known(name) && !(DIRECTION.test(name) || SCREEN.test(name) || SOUND.test(name))) {
      brief.push(clean);
      return;
    }
    if (section === "notes") {
      brief.push(clean);
      return;
    }

    if (scripted) {
      const cue = clean.replace(/\s*\((v\.?o\.?|o\.?s\.?|cont'?d|contd)\.?\)/gi, "");
      if (screenplay && capsCues.has(cue)) {
        section = "story";
        openSpeaker = { name: cue, mood: "" };
        return;
      }
      if (m && SCREEN.test(name)) {
        section = "story";
        push({ kind: "screen", speaker: "", text: unquote(m[3]), mood: name });
        return;
      }
      if (m && SOUND.test(name)) {
        if (section === "story") pending.push(clean);
        else brief.push(clean);
        return;
      }
      if (m && DIRECTION.test(name)) {
        section = "story";
        flushAction(m[3]);
        return;
      }
      if (m && isSpeaker(m)) {
        section = "story";
        say(m[1], m[2], m[3]);
        return;
      }
      const alone = clean.match(/^["“](.+)["”][.!?]?$/);
      if (alone) {
        const before = pending.join(" ");
        const shown = /\b(screen|computer|laptop|phone|mobile|notification|message|sign|board|tv|poster|letter|note|popup|alert)\b/i.test(before);
        push(shown ? { kind: "screen", speaker: "", text: alone[1], mood: before } : { kind: "line", speaker: "Narrator", text: alone[1], mood: "" });
        return;
      }
      if (section === "intro" && hasScenes) {
        brief.push(clean);
        return;
      }
      if (section === "intro" && wordsOf(clean).length <= 5 && /\d/.test(clean)) {
        brief.push(clean);
        return;
      }
      section = "story";
      flushAction(clean.replace(/^[([]|[)\]]$/g, "").replace(/:$/, ""));
      return;
    }

    if (section === "intro" && (hasScenes || (wordsOf(clean).length <= 6 && !/[.!?।]$/.test(clean) && lines.length > 2))) brief.push(clean);
    else loose.push(clean);
  });

  if (scripted) {
    if (pending.length && shots.length) shots[shots.length - 1].direction = `${shots[shots.length - 1].direction} ${pending.join(" ")}`.trim();
  } else {
    if (!loose.length && title) loose.push(title);
    const all = loose.join(" ");
    findProseCast(all, cast);
    loose.forEach((paragraph, i) => {
      const at = hasScenes ? Math.min(i, Math.max(0, scenes.length - 1)) : scene();
      for (const shot of readProse(paragraph, at, cast)) {
        splitLongLine(shot.text, 18).forEach((part, k) => {
          if (shots.length < MAX_SHOTS) shots.push({ ...shot, text: part, mood: k ? "" : shot.mood });
          else leftOut += 1;
        });
      }
    });
  }
  scene();

  // "Visual: Boy flies a kite" names someone too, even without a line to say
  const seen = shots.map((s) => s.direction || s.mood).join(" ");
  if (!cast.list.length && scripted) findProseCast(seen, cast);
  const noun = cast.list.length ? undefined : seen.match(new RegExp(`\\b(${ROLE_NOUN})\\b`, "i"))?.[1].toLowerCase();
  if (noun) cast.add(noun[0].toUpperCase() + noun.slice(1), "", noun);
  if (!cast.list.length && shots.length) {
    // Facts and explainers name nobody, so their subject or a presenter carries the video
    const about = lettersOnly(`${title} ${shots.map((s) => s.text).join(" ")}`);
    const subject = [...about.matchAll(/\b([a-z]{3,9}?)(?:s|es)?\b/g)].map((m) => m[1]).find((w) => SUBJECTS.has(w));
    if (subject) cast.add(subject[0].toUpperCase() + subject.slice(1), "", `friendly ${subject}`);
    else {
      const host = cast.add("Host", "friendly presenter");
      if (!scripted) shots.forEach((s) => (s.speaker = s.kind === "line" ? host.name : s.speaker));
    }
  }

  // Screenplays give ages where a character first appears: "MEERA, 24, holds an old ticket"
  for (const c of cast.list) {
    if (/\d/.test(`${c.role} ${c.notes}`)) continue;
    const name = c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const age = raw.match(new RegExp(`${name}\\s*[,(]\\s*(\\d{1,2})\\b(?!:)`, "i"))?.[1];
    if (age) c.role = `${c.role} (${age})`.trim();
  }

  const spokenLines = shots.filter((s) => s.kind === "line" && s.speaker !== "Narrator").length;
  const totalWords = shots.reduce((n, s) => n + wordsOf(s.text).length, 0);
  // One or two sentences with nobody speaking is a premise, not yet a story
  const premise = totalWords <= 60 && loose.length <= 1 && !/["“]/.test(loose.join(" ")) && splitSentences(loose.join(" ")).length <= 2;
  const about = `${title} ${brief.join(". ")}`;
  const sceneSum = scenes.reduce((n, s) => n + (s.seconds ?? 0), 0);
  return {
    title: title.replace(/^["“]|["”]$/g, "").slice(0, 120),
    format: chat >= 2 ? "chat" : scripted ? "script" : hasScenes ? "scenes" : premise ? "idea" : "story",
    characters: cast.list.slice(0, 8),
    scenes,
    shots,
    brief: brief.join("\n"),
    durationSec: readDuration(scripted || hasScenes ? about : `${about} ${raw.slice(0, 300)}`) ?? (sceneSum >= 10 ? sceneSum : undefined),
    aspectRatio: readAspect(about) ?? (scripted || hasScenes ? undefined : readAspect(raw.slice(0, 400))),
    spokenLines,
    leftOut,
  };
}
