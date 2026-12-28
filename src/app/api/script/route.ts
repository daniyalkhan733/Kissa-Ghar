import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  generateTextWithFallback,
  getTextModel,
  parseJsonLoose,
} from "@/lib/gemini";
import { ScriptRequestSchema, ScriptResponseSchema } from "@/lib/schemas";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = ScriptRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Check your story details",
            message: parsed.error.issues[0]?.message || "Invalid script payload.",
          },
        },
        { status: 400 }
      );
    }

    const {
      idea,
      targetDurationSec,
      tone,
      platform,
      aspectRatio,
      styleSummary,
      sitcomMode,
      characters,
    } = parsed.data;
    const { ai } = createGeminiClient(req);
    const model = getTextModel(parsed.data.textModel);

    const charBlock =
      characters.length > 0
        ? `\nLOCKED CAST AND ASSETS. These are already designed. Use these exact names, never rename or redesign them, and build the story around them:\n${characters
            .map((c) => `- ${c.name}: ${c.description.slice(0, 700)}`)
            .join("\n")}`
        : "";

    const productionRules = `- "cast": list EVERY character who appears, including the locked cast. For each new character write a complete visual definition of 40-90 words that an artist could draw identically every time: age and build, skin tone, face, exact hair style and colour, each garment with its exact colour, footwear, and 1-2 signature accessories. For locked characters copy the given name exactly.
- Always refer to characters by the exact name used in "cast". Name everyone visible in "visualDescription". Never write only "he", "the girl" or "the boss".
- "speaker" is the exact cast name of whoever says the line, or "Narrator" for off-screen narration.
- "actionBeats": 2-4 timed beats per scene covering the whole shot, each with startSec, endSec and one clear physical action or change of expression by a named character (for example "Meera gasps and steps back, eyes wide").
- Keep one location and one continuous shot per scene. The last beat should lead into the next scene.
- The voiceover must fit the scene: at most 2.3 words per second.`;

    const prompt = sitcomMode
      ? `You are a viral Hindi/Hinglish corporate satire comedy writer crafting a 9:16 YouTube Short in the exact style of "Lalaji Pro Max" (Indian "Lala company" office comedy: rapid speaker-swap cuts, deadpan sarcasm, relatable appraisal/probation/layoff/weekend-work jokes).

Story Idea: ${idea}
Target Total Duration: ~${targetDurationSec} seconds (sum of scene durations MUST be within ±3 seconds; each scene 3–8 seconds integer for snappy pacing)
Tone: ${tone} (Sharp, sarcastic, fast-paced Hinglish comedy)
Style Bible: ${styleSummary || "Stylized cartoon Indian office cubicle sitcom with active-speaker color spotlighting, desaturated background characters, and witty office wall posters"}${charBlock}

Rules:
- Produce 5 to 8 tight, snappy dialogue scenes alternating speakers.
- ${
          characters.length > 0
            ? `Assign "speaker" on EVERY scene. Use the locked cast names above exactly.`
            : `Assign "speaker" on EVERY scene, casting 2-4 characters from these archetypes: "Lalaji (Boss)", "Fresher", "Purana Khiladi", "Female Employee".`
        }
${productionRules}
- Write "voiceover" as SHORT, punchy spoken Hinglish dialogue (Devanagari Hindi OR Roman Hinglish + English office nouns like Excel, Probation, Salary, Appraisal, KT, Server, AI) — max 10–14 words per scene so audio stays snappy!
- Add a witty short "topBanner" (e.g., "BIG EXCEL + SERIOUS FACE") on key punchline scenes.
- Add a satirical "hudCard" ({ title, metric, badge }) on 2–3 scenes (e.g., title: "FAKE BUSY METER", metric: "Work: 10% | Excel Tabs: 47", badge: "SAFE").
- Visual descriptions should feature modular Indian office cubicles, expressive character reactions, and subtle funny background signs.
- Return valid JSON matching the schema.`
      : `You are the lead animated film director at "Kissa Ghar", a boutique AI animation studio.
Turn the user's idea into a cohesive, visually vivid shot list optimized for ${platform} (${aspectRatio}).

Story Idea: ${idea}
Target Total Duration: ~${targetDurationSec} seconds (sum of scene durations should closely match this; each scene MUST be 3 to 15 seconds integer)
Tone: ${tone}
Style Bible: ${styleSummary || "Warm cinematic animated short"}${charBlock}

Rules:
- Produce between 4 and 10 scenes (for ~18–24s produce 4–5 tight 3–5s scenes; for ~30–40s produce 5–6 scenes; for ~45–60s produce 6–9 scenes).
- CRITICAL: The SUM of all scene durationSec integers MUST be within ±3 seconds of ${targetDurationSec}s.
- Open with an immediate visual hook in Scene 1.
- Vary camera framing (wide, close-up, tracking, macro, crane) across consecutive scenes for dynamic rhythm.
- Every scene needs a specific, filmable Visual Description, a concrete Camera/Motion prompt (lens, movement, lighting), a Native Audio/SFX prompt (foley, ambience, music cue), and a concise, poetic Voiceover/Caption line.
${productionRules}
- Return valid JSON matching the requested schema.`;

    const { response, modelUsed } = await generateTextWithFallback(ai, model, {
      contents: prompt,
      config: {
        temperature: 0.8,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          required: ["title", "logline", "cast", "scenes"],
          properties: {
            title: { type: Type.STRING },
            logline: { type: Type.STRING },
            cast: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: ["name", "description"],
                properties: { name: { type: Type.STRING }, description: { type: Type.STRING } },
              },
            },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: [
                  "title",
                  "durationSec",
                  "visualDescription",
                  "cameraPrompt",
                  "audioPrompt",
                  "voiceover",
                  "speaker",
                  "actionBeats",
                ],
                properties: {
                  title: { type: Type.STRING },
                  durationSec: { type: Type.INTEGER },
                  visualDescription: { type: Type.STRING },
                  cameraPrompt: { type: Type.STRING },
                  audioPrompt: { type: Type.STRING },
                  voiceover: { type: Type.STRING },
                  speaker: { type: Type.STRING },
                  actionBeats: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      required: ["startSec", "endSec", "action"],
                      properties: {
                        startSec: { type: Type.NUMBER },
                        endSec: { type: Type.NUMBER },
                        action: { type: Type.STRING },
                      },
                    },
                  },
                  ...(sitcomMode
                    ? {
                        topBanner: { type: Type.STRING },
                        hudCard: {
                          type: Type.OBJECT,
                          required: ["title", "metric"],
                          properties: {
                            title: { type: Type.STRING },
                            metric: { type: Type.STRING },
                            badge: { type: Type.STRING },
                          },
                        },
                      }
                    : {}),
                  suggestedCharacters: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      },
    });

    const text = response.text;
    if (!text) {
      throw new Error("Gemini returned an empty script response.");
    }

    const rawJson = parseJsonLoose<unknown>(text);
    const validated = ScriptResponseSchema.safeParse(rawJson);
    if (!validated.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "MODEL_ERROR",
            title: "Unexpected script format",
            message: "Gemini returned JSON that didn't match the storyboard schema. Please retry.",
          },
        },
        { status: 502 }
      );
    }

    // Clamp durations safely into 3..15 and strip sitcom-only overlays when not in sitcomMode
    const normalized = {
      ...validated.data,
      scenes: validated.data.scenes.map((s) => ({
        ...s,
        durationSec: Math.min(15, Math.max(3, Math.round(s.durationSec))),
        ...(sitcomMode ? {} : { topBanner: undefined, hudCard: undefined }),
      })),
    };

    return NextResponse.json({ ok: true, model: modelUsed, data: normalized });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
