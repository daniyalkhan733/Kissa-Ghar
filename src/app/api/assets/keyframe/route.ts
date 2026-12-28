import { NextRequest, NextResponse } from "next/server";
import { mapGeminiError } from "@/lib/errors";
import { createGeminiClient, generateImage, getImageModel } from "@/lib/gemini";
import { KeyframeRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

/** Paints the first or last picture of a shot from the locked character sheets. */
export async function POST(req: NextRequest) {
  try {
    const parsed = KeyframeRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "VALIDATION",
            title: "Invalid keyframe request",
            message: parsed.error.issues[0]?.message || "Check the scene details.",
          },
        },
        { status: 400 }
      );
    }
    const { prompt, position, aspectRatio } = parsed.data;
    const references = parsed.data.references.filter((r) => /^image\/(png|jpe?g|webp)$/i.test(r.mimeType));
    const { ai } = createGeminiClient(req);
    const model = getImageModel(parsed.data.imageModel);

    const legend = references
      .map((r, i) => {
        const label = r.name || "Reference";
        return r.role === "start_frame"
          ? `Image ${i + 1} is the opening frame of this same shot. Keep its characters, set, light and camera side.`
          : `Image ${i + 1} is the approved design of "${label}". Copy it exactly, but not its background or layout.`;
      })
      .join("\n");
    const image = await generateImage(ai, model, {
      aspectRatio,
      references,
      prompt: `Paint one finished film frame: the ${position === "start" ? "FIRST" : "LAST"} frame of an animated shot.

${legend}

${prompt}

RULES. One single full-frame image, not a sheet or collage. Characters are fully integrated in the set with matching light and contact shadows. Rich detail in faces, hair, fabric and background. No text, captions, borders or watermarks.`,
    });
    return NextResponse.json({ ok: true, model, data: image });
  } catch (err) {
    const info = mapGeminiError(err);
    return NextResponse.json({ ok: false, error: info }, { status: info.httpStatus });
  }
}
