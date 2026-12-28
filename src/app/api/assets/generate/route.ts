import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  generateImage,
  generateTextWithFallback,
  getImageModel,
  getTextModel,
  parseJsonLoose,
} from "@/lib/gemini";
import { AssetGenerateRequestSchema } from "@/lib/schemas";
import { sanitizeSvg } from "@/lib/svg";

export const maxDuration = 60;

function buildFallbackAssetSvg(w: number, h: number, name: string, category: string): string {
  const safeName = name.replace(/[<>&"']/g, "");
  const safeCat = category.toUpperCase().replace(/[<>&"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#111827"/>
      <stop offset="100%" stop-color="#311b32"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="45%" r="42%">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.65"/>
      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <circle cx="${Math.round(w / 2)}" cy="${Math.round(h * 0.45)}" r="${Math.round(Math.min(w, h) * 0.36)}" fill="url(#glow)"/>
  <circle cx="${Math.round(w / 2)}" cy="${Math.round(h * 0.45)}" r="${Math.round(Math.min(w, h) * 0.16)}" fill="#fbbf24" fill-opacity="0.22" stroke="#fbbf24" stroke-opacity="0.6" stroke-width="3"/>
  <text x="${Math.round(w / 2)}" y="${Math.round(h * 0.78)}" font-family="system-ui,sans-serif" font-size="38" font-weight="700" fill="#fafafa" text-anchor="middle">${safeName}</text>
  <text x="${Math.round(w / 2)}" y="${Math.round(h * 0.84)}" font-family="monospace" font-size="18" fill="#fbbf24" text-anchor="middle">${safeCat}</text>
</svg>`;
}

async function generateFreeSvgAsset(
  req: NextRequest,
  data: {
    name: string;
    category: string;
    description: string;
    styleSummary: string;
    aspectRatio: string;
    textModel?: string;
  }
) {
  const { ai } = createGeminiClient(req);
  const model = getTextModel(data.textModel);
  const [w, h] =
    data.aspectRatio === "9:16"
      ? [720, 1280]
      : data.aspectRatio === "1:1"
        ? [960, 960]
        : [1280, 720];

  const prompt = `Create a richly detailed, atmospheric, stylized SVG illustration for an animated film production reference asset.
Subject Name: "${data.name}"
Category: ${data.category}
Description: ${data.description}
Art Style: ${data.styleSummary || "Warm cinematic animated film"}
ViewBox: 0 0 ${w} ${h}

Rules:
- Return JSON with a single key "svg" containing valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">...</svg> markup.
- Follow the art style literally. Build clear foreground, midground and background planes with at least 60 distinct shapes, consistent light direction, material texture and small storytelling details.
- No <script>, no external URLs, no <image>, and no watermarks or cluttered text labels.`;

  const { response, modelUsed } = await generateTextWithFallback(ai, model, {
    contents: prompt,
    config: {
      temperature: 0.7,
      maxOutputTokens: 16384,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        required: ["svg"],
        properties: {
          svg: { type: Type.STRING },
        },
      },
    },
  });

  const rawText = response.text || "";
  let candidateSvg = "";
  try {
    const parsed = parseJsonLoose<{ svg?: string }>(rawText);
    candidateSvg = parsed.svg || "";
  } catch {
    candidateSvg = rawText;
  }

  const svg =
    sanitizeSvg(candidateSvg) ||
    sanitizeSvg(rawText) ||
    buildFallbackAssetSvg(w, h, data.name, data.category);

  const base64 = Buffer.from(svg, "utf8").toString("base64");
  return { base64, mimeType: "image/svg+xml", model: modelUsed };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = AssetGenerateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid asset description",
            message: parsed.error.issues[0]?.message || "Please describe the character or asset.",
          },
        },
        { status: 400 }
      );
    }

    const { name, category, description, styleSummary, aspectRatio, mode } = parsed.data;

    // Free Tier ($0) mode: craft crisp vector reference art via free Gemini Flash
    if (mode === "free") {
      const svgOut = await generateFreeSvgAsset(req, {
        name,
        category,
        description,
        styleSummary,
        aspectRatio,
        textModel: parsed.data.textModel,
      });
      return NextResponse.json({
        ok: true,
        model: `${svgOut.model} (Free SVG)`,
        data: {
          base64: svgOut.base64,
          mimeType: svgOut.mimeType,
          isFreeSvg: true,
        },
      });
    }

    // Paid Omni mode: use image model
    const { ai } = createGeminiClient(req);
    const model = getImageModel(parsed.data.imageModel);

    const style = styleSummary || "Stylized cinematic animated film";
    const prompt =
      category === "character"
        ? `Character model sheet for "${name}", the single source of truth for an animated film.

DESIGN (follow every word, invent nothing that contradicts it): ${description}

ART STYLE (build the character natively in this medium): ${style}

LAYOUT: plain light-grey background, even studio light. Four views of the SAME character side by side with identical design, colours and proportions: full-body front, full-body three-quarter, full-body back, and one large face close-up. Neutral standing pose, whole body visible including shoes. Crisp fine detail in the hair, eyes, fabric texture, stitching and accessories. No text, labels, borders or other characters.`
        : `Production reference art for the ${category} "${name}" in an animated film.

DESIGN: ${description}

ART STYLE: ${style}

${category === "location" ? "A wide establishing view with clear foreground, midground and background, and open space where characters can stand. No people." : "Clean, detailed and centred."} No text or watermarks.`;

    const extracted = await generateImage(ai, model, { prompt, aspectRatio: category === "character" ? "16:9" : aspectRatio });

    return NextResponse.json({
      ok: true,
      model,
      data: {
        base64: extracted.base64,
        mimeType: extracted.mimeType,
      },
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
