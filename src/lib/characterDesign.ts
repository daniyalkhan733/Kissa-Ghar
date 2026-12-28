import { deriveAvatarSpec, scoreCharacterDetail } from "./avatar";
import type { ParsedCharacter } from "./storyParser";

type Gender = "man" | "woman";

const FEMALE_NAMES = new Set(
  "priya sneha meera mira riya ria tara anjali pooja puja neha kavya kavita sita gita geeta radha lakshmi laxmi asha usha nisha isha disha aisha ayesha fatima zara sara sarah maya diya divya aditi ananya simran preeti jyoti rekha sunita anita seema reema meena mina leela lila rani shreya swati pinky chinki munni babli guddi kiran nandini ishita trisha tanvi emma olivia sophia mia emily lily anna alice lucy grace ella chloe jane mary kate rose ruby amelia ava".split(" ")
);
const MALE_NAMES = new Set(
  "krishna aditya raja shiva ravi hari ali bala chandra surya munna chintu bunty pappu guddu raju kaka baba dada chacha mama nana luca joshua noah mustafa rana sharma verma gupta mishra akela sikandar hanuma arjuna karna bheema rama".split(" ")
);

function genderOf(name: string, text: string): Gender {
  const t = ` ${text.toLowerCase()} `;
  if (/\b(she|her|woman|girl|lady|female|mother|mom|mummy|maa|sister|aunty|aunt|grandmother|dadi|nani|queen|princess|wife|daughter|beti|heroine|didi|bhabhi|behen|witch|mrs|ms|miss)\b/.test(t)) return "woman";
  if (/\b(he|his|man|boy|male|father|dad|papa|brother|uncle|grandfather|king|prince|husband|son|bhai|bhaiya|sir|mr|wizard|chacha)\b/.test(t)) return "man";
  const first = name.toLowerCase().replace(/^(mr|mrs|ms|dr|captain|doctor|inspector|officer|professor|agent|king|queen|prince|princess|chef)\.?\s+/, "").split(/\s+/)[0] ?? "";
  if (FEMALE_NAMES.has(first)) return "woman";
  if (MALE_NAMES.has(first)) return "man";
  return /(a|i|ee|ita|ika)$/.test(first) || /[ाीि]$/.test(first) ? "woman" : "man";
}

interface Look {
  age: number;
  build: string;
  man: [hair: string, outfit: string, signature: string];
  woman: [hair: string, outfit: string, signature: string];
}

/** Outfits people expect for a role, so a boss never looks like the intern. */
const ROLES: Array<[RegExp, Look]> = [
  [/\b(king|raja|maharaja|sultan|emperor|queen|rani|maharani)\b/, { age: 48, build: "broad", man: ["long black hair, thick handlebar mustache, gold crown", "maroon velvet sherwani with gold embroidery, cream churidar trousers, gold jutti shoes", "gold medallion chain"], woman: ["long braided black hair, gold crown", "crimson silk saree with gold border, gold sandals", "gold necklace, gold jhumka earrings, small red bindi"] }],
  [/\b(prince|princess|rajkumar|rajkumari)\b/, { age: 20, build: "slim", man: ["neat short black hair, small gold crown", "royal blue sherwani with gold embroidery, cream trousers, gold jutti shoes", "gold chain"], woman: ["long flowing black hair, small gold crown", "rose pink lehenga dress with gold embroidery, gold sandals", "gold necklace, gold earrings"] }],
  [/\b(superhero(ine)?|hero|heroine|saviou?r)\b/, { age: 24, build: "muscular", man: ["short tousled black hair", "cobalt blue armor suit with gold trim, red boots", "flowing red cape"], woman: ["long flowing black hair", "crimson armor suit with gold trim, white boots", "flowing navy cape"] }],
  [/\b(villain|thief|robber|chor|gangster|don|kidnapper)\b/, { age: 35, build: "lean", man: ["messy black hair, short black beard", "black hoodie with crimson trim, charcoal trousers, black boots", "dark sunglasses"], woman: ["black bob hair", "black leather jacket with crimson trim, charcoal trousers, black boots", "dark sunglasses"] }],
  [/\b(wizard|witch|magician|jaadugar|sorcerer)\b/, { age: 60, build: "slim", man: ["long white beard, purple hat", "purple jacket with silver trim, violet trousers, brown boots", "silver cloak"], woman: ["long silver hair, purple hat", "purple dress with silver trim, black boots", "silver pendant chain"] }],
  [/\b(police|cop|inspector|constable|havaldar)\b/, { age: 38, build: "broad", man: ["neat short black hair, black mustache, khaki cap", "khaki shirt with red trim, khaki trousers, brown boots", "yellow ID card lanyard"], woman: ["black bun hair, khaki cap", "khaki shirt with red trim, khaki trousers, brown boots", "yellow ID card lanyard"] }],
  [/\b(station ?master|conductor|driver|guard|watchman|chowkidar)\b/, { age: 55, build: "average", man: ["short grey hair, grey mustache, navy blue cap", "navy blue coat with gold trim, charcoal trousers, black shoes", "round spectacles"], woman: ["grey bun hair, navy blue cap", "navy blue coat with gold trim, charcoal trousers, black shoes", "round spectacles"] }],
  [/\b(grandmother|grandma|dadi|nani|old (woman|lady))\b/, { age: 70, build: "petite", man: ["short white hair", "cream saree with maroon border, tan sandals", "round gold spectacles"], woman: ["silver white bun hair", "cream saree with maroon border, tan sandals", "round gold spectacles, small red bindi"] }],
  [/\b(grandfather|grandpa|dada ?ji|nana ?ji|old man|elder|sage|rishi|saint)\b/, { age: 72, build: "lean", man: ["short white hair, long white beard", "ivory kurta with saffron trim, white dhoti, tan sandals", "round spectacles, saffron scarf"], woman: ["silver white bun hair", "cream saree with maroon border, tan sandals", "round spectacles"] }],
  [/\b(doctor|scientist|professor|surgeon)\b/, { age: 45, build: "average", man: ["neat short dark brown hair", "white coat with sky blue collar, charcoal trousers, brown shoes", "black-rimmed glasses"], woman: ["dark brown bun hair", "white coat with teal collar, charcoal trousers, black shoes", "black-rimmed glasses"] }],
  [/\b(teacher|sir ji|principal|madam|headmaster|tutor)\b/, { age: 46, build: "average", man: ["neat short black hair, black mustache", "mustard yellow kurta with brown trim, brown vest over the kurta, cream trousers, brown shoes", "round spectacles"], woman: ["black bun hair", "teal saree with gold border, tan sandals", "black-rimmed glasses, small red bindi"] }],
  [/\b(boss|manager|ceo|owner|malik|director|seth|businessman|businesswoman|head|chairman|landlord|politician|neta)\b/, { age: 45, build: "large broad", man: ["neat short black hair, thick black mustache", "navy blue suit with ivory collar and red tie, navy trousers, black polished shoes", "black-rimmed glasses, white coffee mug in hand"], woman: ["sleek black bob hair", "maroon blazer with cream collar, black trousers, black shoes", "black-rimmed glasses, white coffee mug in hand"] }],
  [/\b(it guy|it girl|it support|it|engineer|developer|programmer|coder|techie|hacker|sysadmin|nerd|geek)\b/, { age: 24, build: "slim lanky", man: ["curly dark brown hair", "sky blue shirt with white collar, khaki trousers, brown shoes", "round black glasses, yellow ID card lanyard"], woman: ["dark brown bob hair", "sky blue shirt with white collar, khaki trousers, brown shoes", "round black glasses, yellow ID card lanyard"] }],
  [/\b(chef|cook|baker|halwai)\b/, { age: 40, build: "chubby", man: ["short black hair, handlebar mustache, white hat", "white coat with red trim, charcoal trousers, black shoes", "red scarf"], woman: ["black bun hair, white hat", "white coat with rose pink trim, charcoal trousers, black shoes", "rose pink scarf"] }],
  [/\b(farmer|kisan|villager|fisherman|shepherd|potter|weaver|carpenter|tailor)\b/, { age: 40, build: "lean", man: ["short black hair, black mustache, saffron turban", "white cotton kurta with brown trim, cream dhoti, brown sandals", "red scarf"], woman: ["long braided black hair", "marigold yellow saree with red border, brown sandals", "red bindi, gold earrings"] }],
  [/\b(captain|pilot|commander)\b/, { age: 34, build: "average", man: ["neat short dark brown hair", "navy blue jacket with gold trim, charcoal trousers, black boots", "orange scarf"], woman: ["black bun hair", "navy blue jacket with gold trim, charcoal trousers, black boots", "orange scarf"] }],
  [/\b(host|presenter|anchor|reporter)\b/, { age: 27, build: "average", man: ["neat short black hair", "teal blazer with white collar, navy blue trousers, brown shoes", "round black glasses"], woman: ["black bob hair", "teal blazer with white collar, navy blue trousers, brown shoes", "gold earrings"] }],
  [/\b(shopkeeper|vendor|chaiwala|dukandar|barber)\b/, { age: 42, build: "stocky", man: ["short black hair, thick black mustache", "white shirt with grey collar, maroon vest over the shirt, brown trousers, tan sandals", "red checked scarf"], woman: ["black bun hair", "green saree with yellow border, tan sandals", "red bindi, gold earrings"] }],
  [/\b(mother|mom|mummy|maa|aunty|housewife)\b/, { age: 42, build: "average", man: ["short black hair", "coral saree with gold border", "red bindi"], woman: ["long braided black hair", "peach pink saree with gold border, tan sandals", "small red bindi, gold earrings"] }],
  [/\b(father|dad|papa|uncle|chacha)\b/, { age: 46, build: "stocky", man: ["short black hair, black mustache", "olive green shirt with cream collar, brown trousers, brown shoes", "silver spectacles"], woman: ["black bun hair", "olive green kurta, cream trousers", "red bindi"] }],
  [/\b(astronaut|cosmonaut)\b/, { age: 30, build: "average", man: ["short brown hair", "white jacket with orange trim, white trousers, silver boots", "blue backpack"], woman: ["brown bob hair", "white jacket with orange trim, white trousers, silver boots", "blue backpack"] }],
  [/\b(ninja|samurai|warrior|soldier|knight)\b/, { age: 28, build: "muscular", man: ["black topknot hair", "charcoal armor with crimson trim, black trousers, black boots", "red scarf"], woman: ["long black braid", "charcoal armor with crimson trim, black trousers, black boots", "red scarf"] }],
  [/\b(fresher|intern|trainee|student|teenager|college|roommate)\b/, { age: 21, build: "slim", man: ["messy black hair", "yellow hoodie with white trim, denim blue jeans, white sneakers", "blue backpack"], woman: ["black bob hair", "purple hoodie with white trim, denim blue jeans, white sneakers", "teal backpack"] }],
];

/** Everyday outfits handed out in order, so no two characters wear the same colour. */
const EVERYDAY: Record<Gender, Array<[string, string, string]>> = {
  man: [
    ["messy black hair", "orange cotton hoodie with cream trim, denim blue jeans, white sneakers", "silver chain"],
    ["neat short dark brown hair", "teal shirt with white collar, khaki trousers, brown shoes", "orange scarf"],
    ["curly black hair", "red jacket with white trim, charcoal trousers, white sneakers", "yellow scarf"],
    ["short black hair, short black beard", "purple kurta with gold embroidery, cream trousers, brown sandals", "gold chain"],
    ["short chestnut hair, green cap", "mustard yellow tshirt, navy blue jeans, red sneakers", "blue backpack"],
  ],
  woman: [
    ["long flowing black hair", "emerald green kurta with gold embroidery, cream trousers, tan sandals", "gold jhumka earrings, small red bindi"],
    ["dark brown bob hair", "rose pink dress with white collar, white shoes", "silver pendant chain"],
    ["long braided black hair", "turquoise blue kurta with silver trim, white trousers, tan sandals", "yellow scarf, silver earrings"],
    ["curly chestnut hair", "violet jacket with cream trim, denim blue jeans, white sneakers", "round glasses"],
    ["black bun hair", "marigold orange saree with maroon border, gold sandals", "gold necklace, red bindi"],
  ],
};

const CHILD = {
  man: [["messy black hair", "red tshirt, navy blue shorts, white sneakers", "yellow backpack"], ["curly dark brown hair", "sky blue hoodie with white trim, brown shorts, red sneakers", "green scarf"]],
  woman: [["long braided black hair", "yellow dress with orange trim, white shoes", "red scarf"], ["black bob hair", "turquoise blue dress with white collar, pink shoes", "purple backpack"]],
} as const;

/** Animals and machines: fur, feathers or metal instead of clothes. */
const CREATURES: Array<[RegExp, string]> = [
  [/\b(robot|android|mech|cyborg)\b/, "silver steel body with cobalt blue panels, round glowing cyan eyes, dome head, smooth metal face, orange scarf"],
  [/\b(crow|raven)\b/, "small crow with glossy black feathers and wings, bright amber eyes, grey beak, small red scarf"],
  [/\b(parrot)\b/, "small parrot with bright green feathers and wings, round dark eyes, red beak, yellow scarf"],
  [/\b(sparrow|bird|pigeon|chicken|hen|rooster|duck|swan|penguin)\b/, "small sparrow bird with warm brown feathers and wings, cream chest, round dark eyes, short orange beak, blue scarf"],
  [/\b(owl|eagle|peacock)\b/, "round owl bird with chestnut brown feathers and wings, large golden eyes, small beak, green scarf"],
  [/\b(fish|whale|dolphin)\b/, "small golden orange fish with shimmering fins, large round dark eyes, round smiling face, swishing tail"],
  [/\b(firefly|butterfly|bee|dragonfly)\b/, "tiny firefly with glowing golden body and shimmering wings, large round eyes, smiling face, warm glowing trail"],
  [/\b(cat|kitten|billi)\b/, "small orange cat with cream chest fur, bright green eyes, round face, long striped tail, blue scarf"],
  [/\b(dog|puppy|kutta)\b/, "small golden brown dog with cream chest fur, round dark eyes, soft muzzle, wagging tail, red scarf"],
  [/\b(lion)\b/, "large golden lion with thick chestnut brown mane fur, amber eyes, broad muzzle, tufted tail, gold chain"],
  [/\b(tiger)\b/, "large orange tiger with black stripes in the fur, amber eyes, broad muzzle, long tail, red scarf"],
  [/\b(fox|wolf)\b/, "slim orange fox with cream chest fur, sharp green eyes, narrow muzzle, bushy tail, teal scarf"],
  [/\b(rabbit|bunny|mouse|squirrel|hamster)\b/, "small white rabbit with soft fur, large round brown eyes, pink nose, tiny tail, purple scarf"],
  [/\b(elephant)\b/, "large grey elephant with smooth grey hide, kind dark eyes, round face, short tail, red scarf"],
  [/\b(monkey)\b/, "small brown monkey with cream face fur, wide dark eyes, curled tail, red scarf"],
  [/\b(turtle|tortoise)\b/, "small green turtle with olive green hide, kind round eyes, wrinkled smiling face, short tail, yellow scarf"],
  [/\b(bear|panda)\b/, "large brown bear with thick fur, small dark eyes, round muzzle, short tail, green scarf"],
  [/\b(deer|horse|cow|goat|donkey|camel|sheep|lamb|pig|buffalo)\b/, "tan brown deer with cream chest fur, large gentle dark eyes, soft muzzle, short tail, orange scarf"],
  [/\b(dragon|dinosaur)\b/, "large emerald green dragon with golden belly hide, bright amber eyes, broad smiling muzzle, long tail, gold chain"],
];

const GARMENT = /\b(kurta|kurti|t-?shirt|shirt|dress|jacket|blazer|suit|saree|sari|hoodie|coat|uniform|sweater|lehenga|gown|sherwani|robe|armou?r)\b/i;
const COLOR = /\b(black|white|cream|grey|gray|silver|red|crimson|maroon|orange|saffron|peach|yellow|mustard|gold|golden|green|emerald|olive|teal|turquoise|blue|navy|indigo|purple|violet|lavender|pink|brown|tan|khaki)\b/i;

/**
 * Completes a character so it can be drawn the same way every time. Everything the writer said is
 * kept word for word, and only what is missing is added.
 */
export function designCharacter(character: ParsedCharacter, index: number): string {
  const { name } = character;
  const role = character.role.replace(/[()]/g, " ").replace(/\b\d{1,2}\b/g, " ").replace(/\s+/g, " ").trim();
  const notes = character.notes.replace(/\s+/g, " ").trim();
  const identity = `${name} ${role}`.toLowerCase();
  const all = `${identity} ${notes}`.toLowerCase();
  const said = [role && `Role: ${role}.`, notes && `Notes: ${notes.replace(/[.\s]+$/, "")}.`].filter(Boolean).join(" ");

  const person = /\b(boy|girl|man|woman)\b/.test(all);
  const creature = person ? undefined : CREATURES.find(([re]) => re.test(all));
  if (creature) {
    const own = notes && COLOR.test(notes) ? `, ${notes.match(COLOR)?.[0].toLowerCase()} colouring` : "";
    const crown = /\b(king|queen|raja|rani|prince|princess)\b/.test(all) ? ", gold crown" : "";
    const kind = all.match(creature[0])?.[0] ?? "";
    // Keeps the animal's real name in front of the nearest shape the engine can build
    const lead = kind && !creature[1].includes(kind) ? `A ${kind}: ` : "";
    return `${said ? `${said} ` : ""}Appearance: ${lead}${creature[1]}${crown}${own}.`.slice(0, 1500);
  }

  const gender = genderOf(name, `${identity} ${notes}`);
  // Only the opening words say who someone is. Later ones may be about other people, as in "argues with the boss".
  const opening = notes.toLowerCase().split(/\s+/).slice(0, 5).filter((w) => !/^(it|don['’]?t?|head)$/.test(w)).join(" ");
  const stated = Number(`${character.role} ${notes}`.match(/\b(\d{1,2})(?=\s*(?:\)|,|years?|yrs?|-year|$))/)?.[1]) || undefined;
  const young = /\b(boy|girl|child|kid|baccha|toddler|daughter|beti|son)\b/.test(all) || (stated !== undefined && stated < 13);
  const look = young ? undefined : ROLES.find(([re]) => re.test(identity))?.[1] ?? ROLES.find(([re]) => re.test(opening))?.[1];
  const [hair, outfit, signature] = look?.[gender] ?? (young ? CHILD[gender][index % 2] : EVERYDAY[gender][index % 5]);
  const age = stated ?? look?.age ?? (young ? 9 : 25);
  const { missing } = scoreCharacterDetail(notes);
  const needs = (label: string) => missing.includes(label);

  const appearance = [
    `${age}-year-old ${young ? (gender === "man" ? "boy" : "girl") : gender}`,
    needs("age or build") ? `${look?.build ?? (young ? "small" : index % 2 ? "slim" : "average")} build` : "",
    /\b(skin|complexion)\b/i.test(notes) ? "" : `${["warm brown", "wheatish", "light", "brown"][index % 4]} skin`,
    needs("face") ? `${["round", "oval", "narrow", "soft"][index % 4]} face, expressive dark brown eyes` : "",
    needs("hair or headwear") ? hair : "",
  ];
  const garment = notes.match(GARMENT)?.[0];
  const clothes = needs("outfit")
    ? outfit
    : COLOR.test(notes)
      ? ""
      : `${outfit.match(COLOR)?.[0] ?? "blue"} ${garment ?? "shirt"}`;
  // A detail the writer gave, such as a coffee mug, is never doubled
  const extras = signature.split(", ").filter((s) => !new RegExp(`\\b${s.split(" ").pop()}`, "i").test(notes));
  return [
    said,
    `Appearance: ${appearance.filter(Boolean).join(", ")}.`,
    clothes || extras.length ? `Outfit: ${[clothes, ...extras].filter(Boolean).join(", ")}.` : "",
  ].filter(Boolean).join(" ").slice(0, 1500);
}

/** Completes a definition written by the AI if it left something out. */
export function completeDefinition(name: string, description: string, index: number): string {
  const { score, missing } = scoreCharacterDetail(description);
  if (score >= 70 || !missing.length || deriveAvatarSpec(name, description).creature !== "human") return description;
  return designCharacter({ name, role: "", notes: description }, index);
}
