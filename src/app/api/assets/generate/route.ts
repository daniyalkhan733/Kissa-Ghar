import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  extractImageFromResponse,
  generateTextWithFallback,
  getImageModel,
  getTextModel,
  parseJsonLoose,
} from "@/lib/gemini";
import { AssetGenerateRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

function sanitizeSvg(raw: string): string {
  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return "";
  return match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/href\s*=\s*"javascript:[^"]*"/gi, "");
}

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
- Use lush layered linearGradient & radialGradient skies/lighting, crisp stylized silhouettes, soft glow circles, depth planes, and harmonious highlights.
- No <script>, no external URLs, no <image>, and no watermarks or cluttered text labels.`;

  const { response, modelUsed } = await generateTextWithFallback(ai, model, {
    contents: prompt,
    config: {
      temperature: 0.7,
      maxOutputTokens: 6144,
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

    const prompt =
      category === "character"
        ? `Character reference turnaround sheet for "${name}". Clean neutral studio backdrop with front view, 3/4 view, and expressive close-up portrait arranged neatly so costume, hair, colors, and proportions are completely consistent for animation. Character details: ${description}. Art style: ${styleSummary || "Stylized cinematic animated film"}. No overlaid text labels.`
        : `Clean production reference art for ${category} "${name}". Details: ${description}. Art style: ${styleSummary || "Stylized cinematic animated film"}. Rich composition, crisp lighting, no text or watermarks.`;

    let extracted: { base64?: string; mimeType: string } = { mimeType: "image/png" };
    try {
      const interaction = await ai.interactions.create({
        model,
        input: prompt,
        response_format: {
          type: "image",
          aspect_ratio: aspectRatio === "9:16" ? "9:16" : aspectRatio === "1:1" ? "1:1" : "16:9",
          mime_type: "image/png",
        },
      });
      extracted = extractImageFromResponse(interaction);
    } catch {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseModalities: ["IMAGE"],
        },
      });
      extracted = extractImageFromResponse(response);
    }

    if (!extracted.base64) {
      throw new Error("The image model did not return image bytes. Try Free Tier ($0) mode in Settings.");
    }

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
