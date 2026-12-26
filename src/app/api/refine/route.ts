import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import { createGeminiClient, generateTextWithFallback, getTextModel } from "@/lib/gemini";
import { RefineRequestSchema } from "@/lib/schemas";

export const maxDuration = 45;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = RefineRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid refine request",
            message: parsed.error.issues[0]?.message || "Invalid scene payload.",
          },
        },
        { status: 400 }
      );
    }

    const { scene, styleSummary, characters, aspectRatio } = parsed.data;
    const { ai } = createGeminiClient(req);
    const model = getTextModel(parsed.data.textModel);

    const charText =
      characters.length > 0
        ? characters.map((c) => `- ${c.name} (${c.category}): ${c.description}`).join("\n")
        : "No specific reference assets tagged.";

    const prompt = `You are a cinematographer crafting a single production-ready prompt for the Gemini Omni 1.2 Flash video generation model (${aspectRatio} aspect ratio, ${scene.durationSec}s duration, 24 FPS with synchronized native audio).

Merge these inputs into ONE cohesive, vivid, richly filmable paragraph (110–180 words) covering: visual style & texture, exact framing & aspect ratio composition, subject action & micro-expressions, lighting & color palette, lens & camera movement, and synchronized native audio/SFX/music cues at the end.

Do NOT use markdown bullets or headings—output ONLY the finished prompt paragraph.

Global Style Bible: ${styleSummary}
Tagged Characters / Assets:
${charText}

Scene Title: ${scene.title}
Visual Description: ${scene.visualDescription}
Camera / Motion Direction: ${scene.cameraPrompt}
Audio / SFX Direction: ${scene.audioPrompt}
Voiceover Mood Reference: ${scene.voiceover || "(visual storytelling only)"}`;

    const { response, modelUsed } = await generateTextWithFallback(ai, model, {
      contents: prompt,
      config: { temperature: 0.65, maxOutputTokens: 2048 },
    });

    const refinedPrompt = response.text?.trim();
    if (!refinedPrompt) {
      throw new Error("Gemini returned an empty refined prompt.");
    }

    return NextResponse.json({ ok: true, model: modelUsed, data: { refinedPrompt } });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
