import { VIDEO_RATE_PER_SEC } from "./constants";
import type { Project, SpendEntry, VideoResolution } from "./schemas";

export function estimateVideoCost(
  durationSec: number,
  resolution: VideoResolution
): number {
  const rate = VIDEO_RATE_PER_SEC[resolution] ?? VIDEO_RATE_PER_SEC["720p"];
  return Number((Math.max(1, durationSec) * rate).toFixed(4));
}

export function estimateBatchCost(
  durations: number[],
  resolution: VideoResolution
): number {
  const totalSec = durations.reduce((sum, d) => sum + Math.max(0, d), 0);
  return estimateVideoCost(totalSec, resolution);
}

export function sumProjectSpend(ledger: SpendEntry[]): number {
  return Number(ledger.reduce((acc, item) => acc + item.amountUsd, 0).toFixed(4));
}

export function formatUsd(amount: number): string {
  if (amount <= 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export function getProjectDurationSec(project: Project): number {
  return project.scenes.reduce((sum, scene) => {
    const starred = scene.takes.find((t) => t.id === scene.starredTakeId);
    const base = starred?.durationSec ?? scene.durationSec;
    const end = scene.trimEndSec !== undefined ? Math.min(scene.trimEndSec, base) : base;
    const effective = Math.max(0.5, end - (scene.trimStartSec || 0));
    return sum + effective;
  }, 0);
}
