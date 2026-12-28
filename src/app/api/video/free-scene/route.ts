import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import { createGeminiClient, generateTextWithFallback, getTextModel, parseJsonLoose } from "@/lib/gemini";
import { ActorActionSchema, CameraMoveSchema, EmotionSchema, FreeSceneRequestSchema, ScenePlanSchema } from "@/lib/schemas";
import { sanitizeSvg } from "@/lib/svg";

export const maxDuration = 60;

const shape = ScenePlanSchema.shape;
const optionsOf = (schema: { unwrap: () => unknown }) => (schema.unwrap() as { options: string[] }).options;
const text = { type: Type.STRING };
const number = { type: Type.NUMBER };
const choice = (options: readonly string[]) => ({ type: Type.STRING, enum: [...options] });

const PLAN_FORMAT = {
  type: Type.OBJECT,
  required: ["shot", "camera", "particles", "effect", "accentColor", "setting", "props", "actors", "beats"],
  properties: {
    shot: choice(["wide", "medium", "close"]),
    camera: choice(CameraMoveSchema.options),
    particles: choice(optionsOf(shape.particles)),
    effect: choice(optionsOf(shape.effect)),
    accentColor: text,
    setting: {
      type: Type.OBJECT,
      required: ["kind", "time", "primaryColor", "accentColor"],
      properties: {
        kind: choice(["office", "home", "school", "shop", "street", "village", "rooftop", "forest", "beach", "mountain", "desert", "stage", "space"]),
        time: choice(["dawn", "day", "sunset", "night"]),
        primaryColor: text,
        accentColor: text,
      },
    },
    props: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["type", "color", "x", "z"],
        properties: {
          type: choice(["table", "chair", "lamp", "tree", "rock", "car", "box", "lantern", "book", "cup", "ball", "flower", "sign", "computer", "bench", "boat"]),
          color: text,
          x: number,
          z: number,
        },
      },
    },
    actors: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["name", "x", "facing", "action", "emotion"],
        properties: {
          name: text,
          x: number,
          facing: choice(["left", "right", "camera"]),
          action: choice(ActorActionSchema.options),
          emotion: choice(EmotionSchema.options),
        },
      },
    },
    beats: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["startSec", "actor", "action", "emotion"],
        properties: { startSec: number, actor: text, action: choice(ActorActionSchema.options), emotion: choice(EmotionSchema.options) },
      },
    },
  },
};

/** Stages a free shot. Characters come from the asset library, so the model only directs them. */
export async function POST(req: NextRequest) {
  try {
    const parsed = FreeSceneRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid scene request",
            message: parsed.error.issues[0]?.message || "Check scene details.",
          },
        },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const [w, h] = d.aspectRatio === "9:16" ? [1080, 1920] : d.aspectRatio === "1:1" ? [1080, 1080] : [1920, 1080];
    const artwork = d.engine === "artwork";
    const { ai } = createGeminiClient(req);

    const instruction = `You are the animation director of one ${d.durationSec}-second shot (${d.aspectRatio}).

SCENE: ${d.title}
${d.prompt}
CAMERA NOTE: ${d.cameraHint || "Your choice"}
MOOD AND SOUND: ${d.moodHint || "Your choice"}
SPEAKER: ${d.speaker || "none"}
CHARACTERS (already designed, use these exact names): ${d.characters.map((c) => `${c.name} (${c.description.slice(0, 160)})`).join("; ") || "none"}
${
  d.editInstruction && d.previousPlan
    ? `\nTHIS IS AN EDIT of a finished shot. Change only what the instruction asks and keep every other value the same.
INSTRUCTION: ${d.editInstruction}
CURRENT PLAN: ${JSON.stringify(d.previousPlan)}\n`
    : ""
}
Return "plan":
- actors: everyone visible, at most 4. x runs from -1 (left) to 1 (right). People talking to each other face each other. Choose the opening action and emotion.
- beats: 2 to 6 changes of action or emotion that act out the story over the full ${d.durationSec} seconds. Listeners must react too. The speaker mostly uses "talk" or "point".
- shot: "close" for emotion or a punchline, "medium" for dialogue, "wide" for scale or movement.
- setting: the closest kind, the time of day, and the real main colour of the place as #rrggbb.
- props: 0 to 5 objects the story mentions, x and z from -1 to 1.
- effect: only when the story clearly needs one.
- all colours as #rrggbb.${
      artwork
        ? `

Return "svg": one finished illustration as <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">.
ART STYLE, follow it literally: ${d.styleSummary || "Clean modern illustration"}
- At least 80 distinct shapes in clear foreground, midground and background planes, one light direction, strong focal point.
- Fill the entire canvas. No <script>, <image>, <foreignObject>, external links or watermark.${d.previousSvg && d.editInstruction ? `\n- Edit this existing illustration, changing only what was asked:\n${d.previousSvg}` : ""}`
        : ""
    }`;

    const { response, modelUsed } = await generateTextWithFallback(ai, getTextModel(d.textModel), {
      contents: instruction,
      config: {
        temperature: d.editInstruction ? 0.4 : 0.7,
        maxOutputTokens: artwork ? 32768 : 8192,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          required: artwork ? ["plan", "svg"] : ["plan"],
          properties: { plan: PLAN_FORMAT, ...(artwork ? { svg: text } : {}) },
        },
      },
    });

    let raw: { plan?: unknown; svg?: string };
    try {
      raw = parseJsonLoose(response.text || "{}");
    } catch {
      throw new Error("Gemini returned an incomplete shot plan. Please try again.");
    }
    const plan = ScenePlanSchema.safeParse(raw.plan);
    const svg = artwork ? sanitizeSvg(raw.svg || "") : "";
    if (!plan.success || (artwork && !svg)) throw new Error("Gemini returned an incomplete shot plan. Please try again.");

    return NextResponse.json({ ok: true, model: modelUsed, data: { plan: plan.data, svg: svg || undefined } });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
