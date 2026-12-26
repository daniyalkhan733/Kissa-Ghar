import { Type } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  generateTextWithFallback,
  getTextModel,
  parseJsonLoose,
} from "@/lib/gemini";
import { FreeSceneRequestSchema } from "@/lib/schemas";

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

function buildFallbackSvg(w: number, h: number, title: string, accent: string): string {
  const safeTitle = title.replace(/[<>&"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1020"/>
      <stop offset="55%" stop-color="#1f1730"/>
      <stop offset="100%" stop-color="#3a1c28"/>
    </linearGradient>
    <radialGradient id="orb" cx="50%" cy="42%" r="45%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.72"/>
      <stop offset="60%" stop-color="${accent}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <circle cx="${Math.round(w * 0.5)}" cy="${Math.round(h * 0.42)}" r="${Math.round(Math.min(w, h) * 0.52)}" fill="url(#orb)"/>
  <path d="M0 ${Math.round(h * 0.78)} Q${Math.round(w * 0.25)} ${Math.round(h * 0.68)} ${Math.round(w * 0.5)} ${Math.round(h * 0.76)} T${w} ${Math.round(h * 0.72)} L${w} ${h} L0 ${h} Z" fill="#09090f" fill-opacity="0.88"/>
  <text x="${Math.round(w * 0.5)}" y="${Math.round(h * 0.87)}" font-family="system-ui,sans-serif" font-size="30" font-weight="700" fill="#fafafa" fill-opacity="0.85" text-anchor="middle">${safeTitle}</text>
</svg>`;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = FreeSceneRequestSchema.safeParse(body);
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

    const {
      title,
      prompt,
      cameraHint,
      moodHint,
      styleSummary,
      aspectRatio,
      editInstruction,
      previousSvg,
    } = parsed.data;

    const [w, h] =
      aspectRatio === "9:16"
        ? [720, 1280]
        : aspectRatio === "1:1"
          ? [960, 960]
          : [1280, 720];

    const { ai } = createGeminiClient(req);
    const model = getTextModel(parsed.data.textModel);

    const editBlock =
      editInstruction && previousSvg
        ? `\nTHIS IS A MULTI-TURN EDIT. Start from the previous SVG and apply this exact tweak while keeping composition cohesive:\nEdit Instruction: ${editInstruction}\nPrevious SVG (adapt and refine it):\n${previousSvg.slice(0, 6000)}\n`
        : "";

    const instruction = `You are a visual art director crafting ONE cinematic layered SVG scene illustration plus motion parameters for an in-browser 2D animation renderer (free-tier animated studio).

Scene Title: ${title}
Visual Description / Prompt: ${prompt}
Camera Hint: ${cameraHint || "Slow cinematic push-in"}
Audio / Mood Hint: ${moodHint || "Atmospheric"}
Global Style Bible: ${styleSummary || "Warm illustrated animation"}
Canvas Size: ${w} x ${h} (viewBox="0 0 ${w} ${h}")${editBlock}

Return JSON with:
- "svg": A complete, valid, artistically rich <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">...</svg> containing layered gradients, skies/interiors, silhouettes, characters/focal objects (paper boats, lanterns, architecture, moons, ripples, light beams), glowing radial highlights, and foreground framing. NO <script>, NO <image>, NO external URLs, NO huge text blocks (zero text or at most a subtle sign).
- "camera": one of "zoom-in", "zoom-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "drift"
- "particles": one of "fireflies", "rain", "embers", "snow", "dust", "none"
- "accentColor": hex color string matching the scene's key glow (e.g. "#f59e0b")`;

    const { response, modelUsed } = await generateTextWithFallback(ai, model, {
      contents: instruction,
      config: {
        temperature: 0.75,
        maxOutputTokens: 6144,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          required: ["svg", "camera", "particles", "accentColor"],
          properties: {
            svg: { type: Type.STRING },
            camera: {
              type: Type.STRING,
              enum: ["zoom-in", "zoom-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "drift"],
            },
            particles: {
              type: Type.STRING,
              enum: ["fireflies", "rain", "embers", "snow", "dust", "none"],
            },
            accentColor: { type: Type.STRING },
          },
        },
      },
    });

    const rawText = response.text || "{}";
    let parsedJson: {
      svg?: string;
      camera?: string;
      particles?: string;
      accentColor?: string;
    } = {};

    try {
      parsedJson = parseJsonLoose(rawText);
    } catch {
      parsedJson = { svg: rawText, camera: "zoom-in", particles: "dust", accentColor: "#f59e0b" };
    }

    const accentColor = /^#[0-9a-f]{3,8}$/i.test(parsedJson.accentColor || "")
      ? parsedJson.accentColor!
      : "#f59e0b";
    const svg = sanitizeSvg(parsedJson.svg || "") || buildFallbackSvg(w, h, title, accentColor);

    const allowedCameras = new Set([
      "zoom-in",
      "zoom-out",
      "pan-left",
      "pan-right",
      "tilt-up",
      "tilt-down",
      "drift",
    ]);
    const allowedParticles = new Set(["fireflies", "rain", "embers", "snow", "dust", "none"]);

    return NextResponse.json({
      ok: true,
      model: `${modelUsed} (Free Tier)`,
      data: {
        svg,
        camera: allowedCameras.has(parsedJson.camera || "") ? parsedJson.camera : "zoom-in",
        particles: allowedParticles.has(parsedJson.particles || "") ? parsedJson.particles : "dust",
        accentColor,
      },
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
