import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  extractVideoFromInteraction,
  getVideoModel,
} from "@/lib/gemini";
import { VideoEditRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = VideoEditRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid edit instruction",
            message: parsed.error.issues[0]?.message || "Provide a clear edit or extend instruction.",
          },
        },
        { status: 400 }
      );
    }

    const { previousInteractionId, mode, instruction, durationSec, resolution, aspectRatio } =
      parsed.data;
    const { ai } = createGeminiClient(req);
    const model = getVideoModel(parsed.data.videoModel);

    const formattedInput =
      mode === "extend"
        ? `Seamlessly extend this video by ${durationSec ?? 5} seconds continuing the exact motion, characters, lighting, and audio ambience: ${instruction}`
        : mode === "upscale"
          ? `Preserve the exact framing, motion, characters, timing, and audio from the previous video, re-rendered crisply at ${resolution ?? "1080p"} with clean fine detail. ${instruction}`
          : `${instruction}\n\nKeep everything else the same: identical characters, faces, outfits, colours, background, framing, timing and sound.`;

    const responseFormat: {
      type: "video";
      aspect_ratio?: string;
      resolution?: "360p" | "720p" | "1080p" | "4k";
      duration?: string;
    } = { type: "video" };

    if (aspectRatio) responseFormat.aspect_ratio = aspectRatio === "1:1" ? "16:9" : aspectRatio;
    if (resolution) responseFormat.resolution = resolution;
    if (mode === "extend" && durationSec) {
      responseFormat.duration = `${Math.min(10, Math.max(3, durationSec))}s`;
    }

    const interaction = await ai.interactions.create({
      model,
      previous_interaction_id: previousInteractionId,
      input: formattedInput,
      store: true,
      background: true,
      response_format: responseFormat,
    });

    const video = extractVideoFromInteraction(interaction);
    const status = interaction.status || (video.base64 || video.uri ? "completed" : "in_progress");

    return NextResponse.json({
      ok: true,
      model,
      data: {
        interactionId: interaction.id,
        status,
        mode,
        videoBase64: status === "completed" ? video.base64 : undefined,
        videoUri: status === "completed" ? video.uri : undefined,
        mimeType: video.mimeType,
      },
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
