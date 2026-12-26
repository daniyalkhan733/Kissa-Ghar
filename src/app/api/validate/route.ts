import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  generateTextWithFallback,
  getTextModel,
  resolveApiKey,
} from "@/lib/gemini";
import { ValidateRequestSchema } from "@/lib/schemas";

export const maxDuration = 30;

export async function GET() {
  const hasEnvKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  return NextResponse.json({ hasEnvKey });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = ValidateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: { code: "VALIDATION", title: "Invalid request", message: parsed.error.message } },
        { status: 400 }
      );
    }

    const { source } = resolveApiKey(req);
    const hasEnvKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const { ai } = createGeminiClient(req);
    const model = getTextModel(parsed.data.textModel);

    // Lightweight ping to confirm key validity and model access (falls back on 503 spikes)
    const { modelUsed } = await generateTextWithFallback(ai, model, {
      contents: "Reply with the single word OK.",
      config: { maxOutputTokens: 8, temperature: 0 },
    });

    const fallbackNote = modelUsed !== model ? ` (fallback from ${model})` : "";

    return NextResponse.json({
      ok: true,
      source,
      hasEnvKey,
      model: modelUsed,
      message:
        source === "env"
          ? `Connected via server env (${modelUsed})${fallbackNote}`
          : `API key verified (${modelUsed})${fallbackNote}`,
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json(
      { ok: false, hasEnvKey: Boolean(process.env.GEMINI_API_KEY?.trim()), error: info },
      { status: info.httpStatus }
    );
  }
}
