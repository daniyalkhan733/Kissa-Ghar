import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  generateTextWithFallback,
  getTextModel,
  parseJsonLoose,
} from "@/lib/gemini";
import { CritiqueRequestSchema, CritiqueResponseSchema } from "@/lib/schemas";

export const maxDuration = 45;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = CritiqueRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid critique request",
            message: parsed.error.issues[0]?.message || "Add at least one scene first.",
          },
        },
        { status: 400 }
      );
    }

    const { projectTitle, platform, targetDurationSec, styleSummary, scenes } = parsed.data;
    const { ai } = createGeminiClient(req);
    const model = getTextModel(parsed.data.textModel);

    const shotText = scenes
      .sort((a, b) => a.order - b.order)
      .map(
        (s, idx) =>
          `Scene ${idx + 1}: "${s.title}" (${s.durationSec}s)\n  Visual: ${s.visualDescription}\n  Camera: ${s.cameraPrompt}\n  Audio: ${s.audioPrompt}\n  VO: ${s.voiceover || "(none)"}`
      )
      .join("\n\n");

    const prompt = `You are a veteran short-form animation director reviewing a storyboard for "${projectTitle}".
Platform: ${platform}
Target Duration: ${targetDurationSec}s
Style Bible: ${styleSummary}

Storyboard:
${shotText}

Evaluate ruthlessly but constructively:
1. Hook strength in the first 3 seconds (Scene 1)
2. Pacing & duration balance vs target (${targetDurationSec}s)
3. Camera variety & jarring angle/continuity jumps between scenes
4. Audio/SFX & voiceover alignment

Give an overallScore (0–100), a 1–2 sentence executive summary, and 4–8 concrete items categorized as hook/pacing/continuity/audio/camera with severity strong/info/warn.`;

    const { response, modelUsed } = await generateTextWithFallback(ai, model, {
      contents: prompt,
      config: {
        temperature: 0.5,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          required: ["overallScore", "summary", "items"],
          properties: {
            overallScore: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: ["severity", "category", "note", "suggestion"],
                properties: {
                  severity: { type: Type.STRING, enum: ["info", "warn", "strong"] },
                  category: {
                    type: Type.STRING,
                    enum: ["hook", "pacing", "continuity", "audio", "camera"],
                  },
                  sceneNumber: { type: Type.INTEGER },
                  note: { type: Type.STRING },
                  suggestion: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const text = response.text;
    if (!text) throw new Error("Empty critique response.");
    const validated = CritiqueResponseSchema.parse(parseJsonLoose(text));

    return NextResponse.json({
      ok: true,
      model: modelUsed,
      data: { ...validated, generatedAt: Date.now() },
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
