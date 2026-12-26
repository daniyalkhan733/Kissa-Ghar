import { GoogleGenAI } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import { resolveApiKey } from "@/lib/gemini";
import { TtsRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

// Active Gemini TTS lineup with fallback (2.5-preview-tts retires Jan 30, 2027)
const TTS_MODELS = [
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-2.5-flash-preview-tts",
];

/** Wraps raw 16-bit signed little-endian PCM in a standard 44-byte RIFF/WAV header. */
function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitDepth = 16): Buffer {
  const byteRate = (sampleRate * channels * bitDepth) / 8;
  const blockAlign = (channels * bitDepth) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
}

function parseSampleRate(mimeType: string): number {
  const match = mimeType.match(/rate=(\d+)/i);
  return match ? Number(match[1]) : 24000;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = TtsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid narration text",
            message: parsed.error.issues[0]?.message || "Provide voiceover text to synthesize.",
          },
        },
        { status: 400 }
      );
    }

    const { text, voiceName, styleHint } = parsed.data;
    const { apiKey } = resolveApiKey(req);
    if (!apiKey) {
      throw new Error("Missing Gemini API key");
    }
    // Gemini TTS models require the v1beta endpoint for speechConfig
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "v1beta" },
    });

    // Never put stage/tone instructions inside `text` — Gemini TTS reads `text` verbatim!
    // Pass sustained tone instructions via `speechMetadata.style` instead.
    const cleanText = text.trim();
    const deliveryStyle =
      styleHint?.trim() || "natural, warm, expressive storytelling";

    const parseQuotaInfo = (err: unknown): {
      isDaily: boolean;
      retryAfterSec?: number;
      quotaLimit?: number;
    } => {
      const raw = err instanceof Error ? err.message : String(err);
      const isDaily = /PerDay|requests per day/i.test(raw);
      const retryMatch = raw.match(/"retryDelay"\s*:\s*"(\d+)s"/i) || raw.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
      const retryAfterSec = retryMatch ? Math.ceil(Number(retryMatch[1])) : undefined;
      const limitMatch = raw.match(/"quotaValue"\s*:\s*"(\d+)"/i);
      const quotaLimit = limitMatch ? Number(limitMatch[1]) : undefined;
      return { isDaily, retryAfterSec, quotaLimit };
    };

    let lastErr: unknown;
    const exhaustedModels: Array<{
      model: string;
      isDaily: boolean;
      retryAfterSec?: number;
      quotaLimit?: number;
    }> = [];

    for (const model of TTS_MODELS) {
      try {
        const isV38 = model.includes("3.8");
        const part = isV38
          ? { text: cleanText, speechMetadata: { style: deliveryStyle } }
          : { text: cleanText };

        const response = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [part] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

        const parts = response.candidates?.[0]?.content?.parts ?? [];
        const audioPart = parts.find((p) => p.inlineData?.data);
        if (!audioPart?.inlineData?.data) {
          throw new Error(`Model ${model} returned no audio bytes.`);
        }

        const rawMime = audioPart.inlineData.mimeType || "audio/L16;rate=24000";
        const rawBytes = Buffer.from(audioPart.inlineData.data, "base64");

        // Wrap raw PCM as standard playable WAV for all browsers
        const isWavOrMp3 = /wav|mp3|mpeg|ogg/i.test(rawMime);
        const outBytes = isWavOrMp3
          ? rawBytes
          : wrapPcmAsWav(rawBytes, parseSampleRate(rawMime));
        const outMime = isWavOrMp3 ? rawMime : "audio/wav";

        return NextResponse.json({
          ok: true,
          model,
          quota: exhaustedModels.length > 0 ? { exhaustedModels } : undefined,
          data: {
            base64: outBytes.toString("base64"),
            mimeType: outMime,
            voiceName,
          },
        });
      } catch (err) {
        lastErr = err;
        const qi = parseQuotaInfo(err);
        if (qi.isDaily || /429|RESOURCE_EXHAUSTED/i.test(String(err))) {
          exhaustedModels.push({ model, ...qi });
        }
        // Continue to next TTS fallback model
      }
    }

    const info = mapGeminiError(lastErr);
    const allDaily =
      exhaustedModels.length > 0 && exhaustedModels.every((m) => m.isDaily);
    const maxRetrySec = exhaustedModels.reduce<number | undefined>(
      (acc, m) =>
        m.retryAfterSec ? (acc ? Math.min(acc, m.retryAfterSec) : m.retryAfterSec) : acc,
      undefined
    );

    return NextResponse.json(
      {
        ok: false,
        quota: {
          isDaily: allDaily,
          retryAfterSec: maxRetrySec,
          exhaustedModels,
        },
        error: allDaily
          ? {
              ...info,
              title: "Daily voiceover limit reached",
              message: `Free Tier daily TTS quota (10/day per model) is exhausted across all 3 models.${
                maxRetrySec ? ` Resets in ~${Math.ceil(maxRetrySec / 60)} min.` : ""
              }`,
              retryable: false,
            }
          : info,
      },
      { status: info.httpStatus }
    );
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
