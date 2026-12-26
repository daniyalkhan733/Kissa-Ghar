import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import {
  createGeminiClient,
  extractVideoFromInteraction,
  getVideoModel,
} from "@/lib/gemini";
import { VideoGenerateRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = VideoGenerateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid video generation request",
            message: parsed.error.issues[0]?.message || "Check prompt, duration, or references.",
          },
        },
        { status: 400 }
      );
    }

    const { prompt, durationSec, resolution, aspectRatio, references, startFrame, endFrame } =
      parsed.data;
    const { ai } = createGeminiClient(req);
    const model = getVideoModel(parsed.data.videoModel);

    // Clamp duration safely when start/end frame interpolation is active
    const safeDuration =
      startFrame && endFrame ? Math.min(10, Math.max(3, durationSec)) : durationSec;

    // Assemble multimodal input blocks (up to 6 raster references + optional start/end frames)
    // Note: Interactions API ImageContent does not accept a `name` field.
    const inputBlocks: Array<
      | { type: "image"; data: string; mime_type: string }
      | { type: "text"; text: string }
    > = [];

    const guidanceNotes: string[] = [];
    const isRasterImage = (mime: string) =>
      /^image\/(png|jpe?g|webp|gif|bmp|heic|heif|tiff)$/i.test(mime);

    const pushImage = (
      img: { base64: string; mimeType: string; name?: string },
      noteBuilder: (index: number) => string
    ) => {
      if (!isRasterImage(img.mimeType)) return false;
      inputBlocks.push({
        type: "image",
        data: img.base64,
        mime_type: img.mimeType,
      });
      guidanceNotes.push(noteBuilder(inputBlocks.length));
      return true;
    };

    if (startFrame) {
      pushImage(startFrame, (n) => `Use image #${n} as the exact opening frame.`);
    }

    if (endFrame) {
      pushImage(endFrame, (n) => `Smoothly interpolate motion to end on image #${n}.`);
    }

    const remainingSlots = Math.max(0, 6 - inputBlocks.length);
    for (const ref of references.slice(0, remainingSlots)) {
      pushImage(ref, (n) =>
        ref.name
          ? `Maintain visual consistency for "${ref.name}" using image #${n}.`
          : `Use image #${n} as a visual reference.`
      );
    }

    const fullText =
      guidanceNotes.length > 0 ? `${guidanceNotes.join(" ")}\n\n${prompt}` : prompt;

    inputBlocks.push({ type: "text", text: fullText });

    const interaction = await ai.interactions.create({
      model,
      input: inputBlocks.length === 1 ? fullText : inputBlocks,
      store: true,
      background: true,
      response_format: {
        type: "video",
        aspect_ratio: aspectRatio === "1:1" ? "1:1" : aspectRatio,
        resolution,
        duration: `${safeDuration}s`,
      },
    });

    const video = extractVideoFromInteraction(interaction);
    const status = interaction.status || (video.base64 || video.uri ? "completed" : "in_progress");

    return NextResponse.json({
      ok: true,
      model,
      data: {
        interactionId: interaction.id,
        status,
        durationSec: safeDuration,
        resolution,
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
