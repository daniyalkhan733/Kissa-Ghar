import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  generateTextWithFallback,
  getTextModel,
  parseJsonLoose,
} from "@/lib/gemini";

export const maxDuration = 45;

const EnhanceRequestSchema = z.object({
  kind: z.enum(["character", "location", "prop", "style"]),
  name: z.string().min(1).max(100),
  role: z.string().max(100).optional(),
  appearance: z.string().max(1500).optional(),
  outfit: z.string().max(1000).optional(),
  personality: z.string().max(1000).optional(),
  catchphrases: z.string().max(800).optional(),
  setting: z.string().max(1000).optional(),
  atmosphere: z.string().max(800).optional(),
  lighting: z.string().max(600).optional(),
  palette: z.string().max(600).optional(),
  notes: z.string().max(1000).optional(),
  styleSummary: z.string().max(800).optional(),
  textModel: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = EnhanceRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid enhance request",
            message: parsed.error.issues[0]?.message || "Provide a name first.",
          },
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { ai } = createGeminiClient(req);
    const model = getTextModel(d.textModel);

    if (d.kind === "character") {
      const prompt = `You are a senior live-action film costume designer and VFX look-dev director.
Upgrade this character profile into a crisp, richly detailed, visually consistent production model sheet description suitable for photorealistic/high-end AI image and video generation. Keep the user's exact character identity, language cues, and tone—just make the visual textures, proportions, materials, facial details, lighting cues, and costume specifics far sharper and more filmable. Avoid any text-on-image instructions.

Name: ${d.name}
Role: ${d.role || "(infer from name/notes)"}
Style Target: ${d.styleSummary || "Photorealistic live-action cinema with authentic material textures"}
Current Appearance: ${d.appearance || "(expand cleanly)"}
Current Outfit & Props: ${d.outfit || "(expand cleanly)"}
Current Personality: ${d.personality || "(keep concise and vivid)"}
Current Catchphrases: ${d.catchphrases || "(leave unchanged if empty)"}

Return valid JSON with keys: role, appearance, outfit, personality, catchphrases. Keep appearance under 500 chars, outfit under 400 chars, personality under 250 chars.`;

      const { response, modelUsed } = await generateTextWithFallback(ai, model, {
        contents: prompt,
        config: {
          temperature: 0.65,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            required: ["role", "appearance", "outfit", "personality", "catchphrases"],
            properties: {
              role: { type: Type.STRING },
              appearance: { type: Type.STRING },
              outfit: { type: Type.STRING },
              personality: { type: Type.STRING },
              catchphrases: { type: Type.STRING },
            },
          },
        },
      });

      const raw = parseJsonLoose<Record<string, string>>(response.text || "{}");
      return NextResponse.json({
        ok: true,
        model: modelUsed,
        data: {
          role: (raw.role || d.role || "Character").slice(0, 80),
          appearance: (raw.appearance || d.appearance || "").slice(0, 1200),
          outfit: (raw.outfit || d.outfit || "").slice(0, 800),
          personality: (raw.personality || d.personality || "").slice(0, 800),
          catchphrases: (raw.catchphrases ?? d.catchphrases ?? "").slice(0, 600),
        },
      });
    }

    // World Bible asset (location / prop / style)
    const prompt = `You are a senior film production designer and cinematographer.
Upgrade this ${d.kind} bible entry into a vivid, richly detailed, visually consistent reference profile for high-end AI image and video generation. Keep the user's core concept while upgrading textures, architecture/materials, weather/atmosphere, lighting motivation, color palette, and camera/continuity notes.

Kind: ${d.kind}
Name: ${d.name}
Style Target: ${d.styleSummary || "Photorealistic live-action cinema"}
Current Setting/Details: ${d.setting || "(expand cleanly)"}
Current Atmosphere: ${d.atmosphere || "(expand cleanly)"}
Current Lighting: ${d.lighting || "(expand cleanly)"}
Current Palette: ${d.palette || "(expand cleanly)"}
Current Notes: ${d.notes || "(expand cleanly)"}

Return valid JSON with keys: setting, atmosphere, lighting, palette, notes.`;

    const { response, modelUsed } = await generateTextWithFallback(ai, model, {
      contents: prompt,
      config: {
        temperature: 0.65,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          required: ["setting", "atmosphere", "lighting", "palette", "notes"],
          properties: {
            setting: { type: Type.STRING },
            atmosphere: { type: Type.STRING },
            lighting: { type: Type.STRING },
            palette: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
        },
      },
    });

    const raw = parseJsonLoose<Record<string, string>>(response.text || "{}");
    return NextResponse.json({
      ok: true,
      model: modelUsed,
      data: {
        setting: (raw.setting || d.setting || "").slice(0, 400),
        atmosphere: (raw.atmosphere || d.atmosphere || "").slice(0, 600),
        lighting: (raw.lighting || d.lighting || "").slice(0, 400),
        palette: (raw.palette || d.palette || "").slice(0, 400),
        notes: (raw.notes || d.notes || "").slice(0, 800),
      },
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
