import { GoogleGenAI } from "@google/genai";
import { NextRequest } from "next/server";
import { hasAccess } from "./access";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_TEXT_MODEL,
  DEFAULT_VIDEO_MODEL,
} from "./constants";

export function resolveApiKey(req: NextRequest): {
  apiKey: string | undefined;
  source: "header" | "env" | "none";
} {
  const headerKey = req.headers.get("x-gemini-api-key")?.trim();
  if (headerKey) {
    return { apiKey: headerKey, source: "header" };
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && hasAccess(req)) {
    return { apiKey: envKey, source: "env" };
  }
  return { apiKey: undefined, source: "none" };
}

export function createGeminiClient(req: NextRequest): {
  ai: GoogleGenAI;
  source: "header" | "env";
  apiKey: string;
} {
  const { apiKey, source } = resolveApiKey(req);
  if (!apiKey || source === "none") {
    throw new Error("Missing Gemini API key");
  }
  return {
    ai: new GoogleGenAI({ apiKey }),
    source,
    apiKey,
  };
}

export function getTextModel(requested?: string): string {
  return requested?.trim() || process.env.GEMINI_TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL;
}

export function getVideoModel(requested?: string): string {
  return requested?.trim() || process.env.GEMINI_VIDEO_MODEL?.trim() || DEFAULT_VIDEO_MODEL;
}

export function getImageModel(requested?: string): string {
  return requested?.trim() || process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL;
}

const FALLBACK_TEXT_MODELS = [
  "gemini-2.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
];

function isTransientUnavailable(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : JSON.stringify(err ?? "")).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("not found")
  );
}

/**
 * Calls generateContent and transparently retries/falls back on transient 503 spikes.
 */
export async function generateTextWithFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  params: Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model">
): Promise<{
  response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>>;
  modelUsed: string;
}> {
  const candidates = [
    primaryModel,
    ...FALLBACK_TEXT_MODELS.filter((m) => m !== primaryModel),
  ];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const response = await ai.models.generateContent({ ...params, model });
      return { response, modelUsed: model };
    } catch (err) {
      lastErr = err;
      if (!isTransientUnavailable(err) || i === candidates.length - 1) {
        throw err;
      }
      // Brief pause before trying the fallback Flash model
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw lastErr;
}

/**
 * Safely strips optional markdown code fences before JSON.parse.
 */
export function parseJsonLoose<T = unknown>(text: string): T {
  const trimmed = text.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(unfenced) as T;
}

/**
 * Extracts inline or URI video metadata defensively from an Interaction response.
 */
export function extractVideoFromInteraction(interaction: unknown): {
  base64?: string;
  uri?: string;
  mimeType: string;
} {
  const obj = interaction as Record<string, unknown> | null;
  if (!obj) return { mimeType: "video/mp4" };

  const outputVideo = obj.output_video as
    | { data?: string; uri?: string; mime_type?: string }
    | undefined;
  if (outputVideo?.data || outputVideo?.uri) {
    return {
      base64: outputVideo.data,
      uri: outputVideo.uri,
      mimeType: outputVideo.mime_type || "video/mp4",
    };
  }

  // Defensive fallback: scan outputs / steps arrays if SDK shape varies
  const outputs = (obj.outputs ?? obj.content ?? []) as Array<Record<string, unknown>>;
  if (Array.isArray(outputs)) {
    for (const part of outputs) {
      if (part?.type === "video" && (part.data || part.uri)) {
        return {
          base64: typeof part.data === "string" ? part.data : undefined,
          uri: typeof part.uri === "string" ? part.uri : undefined,
          mimeType: typeof part.mime_type === "string" ? part.mime_type : "video/mp4",
        };
      }
    }
  }

  return { mimeType: "video/mp4" };
}

/**
 * Makes one image, optionally guided by reference pictures. Models that reject the newer
 * request shape are retried once with the classic one.
 */
export async function generateImage(
  ai: GoogleGenAI,
  model: string,
  options: { prompt: string; aspectRatio: string; references?: Array<{ base64: string; mimeType: string }> }
): Promise<{ base64: string; mimeType: string }> {
  const { prompt, aspectRatio, references = [] } = options;
  let result: { base64?: string; mimeType: string };
  try {
    const interaction = await ai.interactions.create({
      model,
      input: [
        ...references.map((r) => ({ type: "image" as const, data: r.base64, mime_type: r.mimeType })),
        { type: "text" as const, text: prompt },
      ],
      response_format: {
        type: "image",
        aspect_ratio: aspectRatio as "9:16" | "16:9" | "1:1",
        image_size: "2K",
        mime_type: "image/png",
      },
    });
    result = extractImageFromResponse(interaction);
  } catch (err) {
    // Only a rejected request shape is worth a second try. Billing, key and quota errors are not.
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (!/400|404|invalid|unsupported|not found|unknown/.test(msg) || /api key|quota|billing/.test(msg)) throw err;
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [...references.map((r) => ({ inlineData: { data: r.base64, mimeType: r.mimeType } })), { text: prompt }],
        },
      ],
      config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio } },
    });
    result = extractImageFromResponse(response);
  }
  if (!result.base64) throw new Error("The image model did not return a picture. Please try again.");
  return { base64: result.base64, mimeType: result.mimeType };
}

/**
 * Extracts image data from either an Interaction or GenerateContent response.
 */
export function extractImageFromResponse(resp: unknown): {
  base64?: string;
  mimeType: string;
} {
  const obj = resp as Record<string, unknown> | null;
  if (!obj) return { mimeType: "image/png" };

  const outputImage = obj.output_image as
    | { data?: string; mime_type?: string }
    | undefined;
  if (outputImage?.data) {
    return {
      base64: outputImage.data,
      mimeType: outputImage.mime_type || "image/png",
    };
  }

  const candidates = obj.candidates as
    | Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }>
    | undefined;
  if (Array.isArray(candidates)) {
    for (const cand of candidates) {
      const parts = cand.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          return {
            base64: part.inlineData.data,
            mimeType: part.inlineData.mimeType || "image/png",
          };
        }
      }
    }
  }

  return { mimeType: "image/png" };
}
