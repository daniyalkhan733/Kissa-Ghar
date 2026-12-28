import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import { createGeminiClient, extractVideoFromInteraction } from "@/lib/gemini";
import { VideoStatusRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = VideoStatusRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid job ID",
            message: parsed.error.issues[0]?.message || "Missing interactionId.",
          },
        },
        { status: 400 }
      );
    }

    const { interactionId, includeVideo } = parsed.data;
    const { ai, apiKey } = createGeminiClient(req);
    const interaction = await ai.interactions.get(interactionId);

    const status = interaction.status || "in_progress";
    const video = extractVideoFromInteraction(interaction);

    let videoBase64 = includeVideo && status === "completed" ? video.base64 : undefined;

    // If the API returned a URI instead of inline base64, safely proxy/fetch it server-side
    if (includeVideo && status === "completed" && !videoBase64 && video.uri) {
      const fetchUrl = video.uri.includes("key=")
        ? video.uri
        : `${video.uri}${video.uri.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`;
      const upstream = await fetch(fetchUrl);
      if (upstream.ok) {
        const buffer = Buffer.from(await upstream.arrayBuffer());
        videoBase64 = buffer.toString("base64");
      }
    }

    if (includeVideo && status === "completed" && !videoBase64) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "MODEL_ERROR",
            title: "Video file not ready",
            message: "Gemini finished this clip but its file could not be downloaded yet.",
            retryable: true,
          },
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      data: {
        interactionId: interaction.id || interactionId,
        status,
        videoBase64,
        videoUri: video.uri,
        mimeType: video.mimeType,
      },
    });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
