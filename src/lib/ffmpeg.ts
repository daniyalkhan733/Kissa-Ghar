import JSZip from "jszip";
import { ASPECT_RATIO_META, buildStyleSummary } from "./constants";
import { safeFilename } from "./media";
import type { Project, SceneItem, VideoTake } from "./schemas";
import { assetBlobKey, bgmBlobKey, getBlob, takeBlobKey, voBlobKey } from "./storage";

function pad(n: number, width = 2) {
  return String(Math.floor(n)).padStart(width, "0");
}

function srtTime(seconds: number): string {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(rem, 3)}`;
}

/** The take used in the film: the starred one, or the first finished one. */
export function getActiveTake(scene: SceneItem): VideoTake | undefined {
  return scene.takes.find((t) => t.id === scene.starredTakeId && t.status === "completed") ?? scene.takes.find((t) => t.status === "completed");
}

export function getEffectiveSegment(scene: SceneItem): { start: number; end: number; duration: number } {
  const rawDur = getActiveTake(scene)?.durationSec ?? scene.durationSec;
  const start = Math.max(0, Math.min(scene.trimStartSec || 0, rawDur - 0.5));
  const end = scene.trimEndSec !== undefined ? Math.max(start + 0.5, Math.min(scene.trimEndSec, rawDur)) : rawDur;
  return { start, end, duration: Math.max(0.5, end - start) };
}

export function buildSrt(project: Project): string {
  let cursor = 0;
  const blocks: string[] = [];
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);

  ordered.forEach((scene) => {
    const { duration } = getEffectiveSegment(scene);
    const text = scene.voiceover.trim();
    if (text) {
      blocks.push(
        `${blocks.length + 1}\n${srtTime(cursor)} --> ${srtTime(cursor + duration)}\n${text}`
      );
    }
    cursor += duration;
  });

  return blocks.join("\n\n") + (blocks.length ? "\n" : "");
}

export function buildVtt(project: Project): string {
  const body = buildSrt(project)
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
    .trim();
  return `WEBVTT\n\n${body}\n`;
}

export function buildScriptMarkdown(project: Project): string {
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);
  const lines: string[] = [
    `# ${project.title}`,
    "",
    `> ${project.description || project.idea}`,
    "",
    `- **Studio:** Kissa Ghar`,
    `- **Aspect Ratio:** ${project.aspectRatio}`,
    `- **Platform:** ${project.platform}`,
    `- **Transition:** ${project.transition}`,
    `- **Style Bible:** ${buildStyleSummary(project)}`,
    "",
    "---",
    "",
    "## Shot List",
    "",
  ];

  ordered.forEach((scene, idx) => {
    const { start, end, duration } = getEffectiveSegment(scene);
    const starred = getActiveTake(scene);
    lines.push(`### Scene ${idx + 1}: ${scene.title} (${duration.toFixed(1)}s)`);
    if (start > 0 || end < (starred?.durationSec ?? scene.durationSec)) {
      lines.push(`- **Trim:** ${start.toFixed(1)}s → ${end.toFixed(1)}s`);
    }
    lines.push(`- **Visual:** ${scene.visualDescription}`);
    lines.push(`- **Camera / Motion:** ${scene.cameraPrompt}`);
    lines.push(`- **Native Audio / SFX:** ${scene.audioPrompt}`);
    if (scene.voiceover) {
      lines.push(`- **Voiceover / Caption:** "${scene.voiceover}"`);
    }
    if (scene.refinedPrompt) {
      lines.push(`- **Refined Prompt:** ${scene.refinedPrompt}`);
    }
    if (starred) {
      lines.push(`- **Selected Take:** v${starred.version} (${starred.resolution}, ${starred.kind})`);
    }
    lines.push("");
  });

  return lines.join("\n");
}

export function clipFilename(index: number, scene: SceneItem): string {
  const starred = getActiveTake(scene);
  const ext = starred?.videoMimeType?.includes("webm") ? "webm" : "mp4";
  return `scene-${String(index + 1).padStart(2, "0")}-${safeFilename(scene.title)}.${ext}`;
}

export function buildFfmpegOneLiner(project: Project): string {
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);
  const outName = `${safeFilename(project.title)}-final.mp4`;
  const lines = ordered.map((s, i) => `file '${clipFilename(i, s)}'`).join("\n");
  return `# Save these lines as concat.txt, then run:\n${lines}\n\nffmpeg -y -f concat -safe 0 -i concat.txt -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart "${outName}"`;
}

/** Every part gets the same size, frame rate and sound format, or FFmpeg cannot join them cleanly. */
function buildPartCommand(project: Project, scene: SceneItem, input: string, output: string): string {
  const { width, height } = ASPECT_RATIO_META[project.aspectRatio];
  const { start, duration } = getEffectiveSegment(scene);
  const silent = scene.nativeAudioMuted || getActiveTake(scene)?.hasAudio === false;
  const sound = silent
    ? "[1:a]anull[a]"
    : `[0:a]aresample=48000,volume=${(scene.nativeAudioVolume ?? 1).toFixed(2)},apad[a]`;
  const picture = `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},fps=24,setsar=1[v]`;
  return [
    `ffmpeg -y -ss ${start.toFixed(2)} -t ${duration.toFixed(2)} -i "${input}" -f lavfi -i "anullsrc=r=48000:cl=stereo"`,
    `-filter_complex "${picture};${sound}" -map "[v]" -map "[a]" -t ${duration.toFixed(2)}`,
    `-c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -ac 2 "${output}"`,
  ].join(" ");
}

export function buildStitchShellScript(project: Project, burnSubtitles = false): string {
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);
  const outName = `${safeFilename(project.title)}-final.mp4`;
  const lines: string[] = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    'echo "Stitching Kissa Ghar clips with FFmpeg..."',
    "mkdir -p _trimmed",
    ": > concat.txt",
    "",
  ];

  ordered.forEach((scene, i) => {
    const file = clipFilename(i, scene);
    const trimmed = `_trimmed/part-${String(i + 1).padStart(2, "0")}.mp4`;
    lines.push(
      `if [ -f "clips/${file}" ]; then`,
      `  ${buildPartCommand(project, scene, `clips/${file}`, trimmed)}`,
      `  echo "file '${trimmed}'" >> concat.txt`,
      `fi`
    );
  });

  if (burnSubtitles) {
    lines.push(
      "",
      `ffmpeg -y -f concat -safe 0 -i concat.txt -vf "subtitles=captions.srt:force_style='FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2'" -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart "${outName}"`
    );
  } else {
    lines.push(
      "",
      `ffmpeg -y -f concat -safe 0 -i concat.txt -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart "${outName}"`
    );
  }

  lines.push(`echo "Done! Exported ${outName}"`);
  return lines.join("\n") + "\n";
}

export function buildStitchPowerShellScript(project: Project, burnSubtitles = false): string {
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);
  const outName = `${safeFilename(project.title)}-final.mp4`;
  const lines: string[] = [
    "$ErrorActionPreference = 'Stop'",
    "Write-Host 'Stitching Kissa Ghar clips with FFmpeg...' -ForegroundColor Yellow",
    "New-Item -ItemType Directory -Force -Path '_trimmed' | Out-Null",
    "$concatLines = @()",
    "",
  ];

  ordered.forEach((scene, i) => {
    const file = clipFilename(i, scene);
    const trimmed = `_trimmed/part-${String(i + 1).padStart(2, "0")}.mp4`;
    lines.push(
      `if (Test-Path "clips/${file}") {`,
      `  ${buildPartCommand(project, scene, `clips/${file}`, trimmed)}`,
      `  $concatLines += "file '${trimmed}'"`,
      `}`
    );
  });

  lines.push(
    "",
    "$concatLines | Set-Content -Path 'concat.txt' -Encoding ascii"
  );

  if (burnSubtitles) {
    lines.push(
      `ffmpeg -y -f concat -safe 0 -i concat.txt -vf "subtitles=captions.srt" -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart "${outName}"`
    );
  } else {
    lines.push(
      `ffmpeg -y -f concat -safe 0 -i concat.txt -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -movflags +faststart "${outName}"`
    );
  }

  lines.push(`Write-Host "Done! Exported ${outName}" -ForegroundColor Green`);
  return lines.join("\n") + "\n";
}

export async function buildProjectZipBundle(
  project: Project,
  options: { burnSubtitles?: boolean; onProgress?: (label: string) => void } = {}
): Promise<Blob> {
  const zip = new JSZip();
  const ordered = [...project.scenes].sort((a, b) => a.order - b.order);

  options.onProgress?.("Writing script, captions & stitch scripts...");
  zip.file("project.json", JSON.stringify({ schema: "kissa-ghar-project-v2", project }, null, 2));
  zip.file("script.md", buildScriptMarkdown(project));
  zip.file("captions.srt", buildSrt(project));
  zip.file("captions.vtt", buildVtt(project));
  zip.file("stitch.sh", buildStitchShellScript(project, options.burnSubtitles));
  zip.file("stitch.ps1", buildStitchPowerShellScript(project, options.burnSubtitles));
  zip.file(
    "README-EXPORT.txt",
    [
      `${project.title} — Exported from Kissa Ghar`,
      "",
      "To stitch clips locally with FFmpeg:",
      "  • macOS / Linux: chmod +x stitch.sh && ./stitch.sh",
      "  • Windows PowerShell: .\\stitch.ps1",
      "",
      "All trim points and native audio levels are pre-configured in both scripts.",
    ].join("\n")
  );

  const clipsFolder = zip.folder("clips");
  for (let i = 0; i < ordered.length; i++) {
    const scene = ordered[i];
    const starred = getActiveTake(scene);
    if (starred?.hasVideoBlob && clipsFolder) {
      options.onProgress?.(`Packing clip ${i + 1}/${ordered.length}...`);
      const blob = await getBlob(takeBlobKey(starred.id));
      if (blob) {
        clipsFolder.file(clipFilename(i, scene), blob);
      }
    }
  }

  const assetsFolder = zip.folder("assets");
  if (assetsFolder) {
    for (const asset of project.assets) {
      if (asset.hasBlob) {
        const blob = await getBlob(assetBlobKey(asset.id));
        if (blob) {
          const ext = asset.mimeType.includes("jpeg")
            ? "jpg"
            : asset.mimeType.includes("webp")
              ? "webp"
              : asset.mimeType.includes("svg")
                ? "svg"
                : "png";
          assetsFolder.file(`${safeFilename(asset.name)}.${ext}`, blob);
        }
      }
    }
  }

  const audioFolder = zip.folder("audio");
  if (audioFolder) {
    if (project.voiceoverTrack?.hasBlob) {
      const vo = await getBlob(voBlobKey(project.id));
      if (vo) audioFolder.file(`voiceover-${safeFilename(project.voiceoverTrack.name)}`, vo);
    }
    if (project.bgmTrack?.hasBlob) {
      const bgm = await getBlob(bgmBlobKey(project.id));
      if (bgm) audioFolder.file(`bgm-${safeFilename(project.bgmTrack.name)}`, bgm);
    }
  }

  options.onProgress?.("Compressing ZIP archive...");
  return zip.generateAsync({ type: "blob" });
}
