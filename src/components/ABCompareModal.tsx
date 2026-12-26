"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Star, X } from "lucide-react";
import { computeWordDiff } from "@/lib/media";
import type { VideoTake } from "@/lib/schemas";
import { getBlob, takeBlobKey } from "@/lib/storage";

interface ABCompareModalProps {
  open: boolean;
  sceneTitle: string;
  takeA?: VideoTake;
  takeB?: VideoTake;
  starredTakeId?: string;
  onStar: (takeId: string) => void;
  onClose: () => void;
}

function useTakeMediaUrl(take?: VideoTake) {
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | undefined>(undefined);
  const takeId = take?.id;
  const hasVideoBlob = Boolean(take?.hasVideoBlob);

  useEffect(() => {
    if (!takeId || !hasVideoBlob) return;
    let active = true;
    let objUrl: string | undefined;
    getBlob(takeBlobKey(takeId)).then((blob) => {
      if (!active || !blob) return;
      objUrl = URL.createObjectURL(blob);
      setBlobEntry({ id: takeId, url: objUrl });
    });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [takeId, hasVideoBlob]);

  if (!take) return undefined;
  if (take.hasVideoBlob) {
    return blobEntry?.id === take.id ? blobEntry.url : undefined;
  }
  return take.demoFrameUrl;
}

export function ABCompareModal({
  open,
  sceneTitle,
  takeA,
  takeB,
  starredTakeId,
  onStar,
  onClose,
}: ABCompareModalProps) {
  const urlA = useTakeMediaUrl(takeA);
  const urlB = useTakeMediaUrl(takeB);
  const refA = useRef<HTMLVideoElement>(null);
  const refB = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  if (!open || !takeA || !takeB) return null;

  const diffTokens = computeWordDiff(takeA.promptUsed, takeB.promptUsed);

  const togglePlay = () => {
    const a = refA.current;
    const b = refB.current;
    if (playing) {
      a?.pause();
      b?.pause();
      setPlaying(false);
    } else {
      if (a) a.play().catch(() => {});
      if (b) b.play().catch(() => {});
      setPlaying(true);
    }
  };

  const restart = () => {
    if (refA.current) refA.current.currentTime = 0;
    if (refB.current) refB.current.currentTime = 0;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0d0d11] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">A/B Take Comparison</h2>
            <p className="text-xs text-zinc-400">{sceneTitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {(takeA.hasVideoBlob || takeB.hasVideoBlob) && (
              <>
                <button
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? "Pause Sync" : "Play Sync"}
                </button>
                <button
                  onClick={restart}
                  className="rounded-lg border border-white/15 p-1.5 text-zinc-300 hover:bg-white/10"
                  title="Restart both"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              onClick={onClose}
              aria-label="Close comparison"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              { label: "Take A", take: takeA, url: urlA, ref: refA },
              { label: "Take B", take: takeB, url: urlB, ref: refB },
            ].map(({ label, take, url, ref }) => {
              const isStarred = starredTakeId === take.id;
              return (
                <div
                  key={take.id}
                  className={`overflow-hidden rounded-xl border bg-zinc-950 ${
                    isStarred ? "border-amber-500/60" : "border-white/10"
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-xs">
                    <span className="font-semibold text-zinc-200">
                      {label} • v{take.version} ({take.resolution}, {take.durationSec}s)
                    </span>
                    <button
                      onClick={() => onStar(take.id)}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                        isStarred
                          ? "bg-amber-500 text-zinc-950"
                          : "bg-white/10 text-zinc-300 hover:bg-amber-500/20 hover:text-amber-300"
                      }`}
                    >
                      <Star className={`h-3 w-3 ${isStarred ? "fill-zinc-950" : ""}`} />
                      {isStarred ? "Starred" : "Star"}
                    </button>
                  </div>
                  <div className="flex aspect-video items-center justify-center bg-black">
                    {take.hasVideoBlob && url ? (
                      <video
                        ref={ref}
                        src={url}
                        loop
                        muted={label === "Take B"}
                        playsInline
                        className="max-h-72 w-full object-contain"
                      />
                    ) : url ? (
                      <img src={url} alt={label} className="max-h-72 w-full object-contain" />
                    ) : (
                      <span className="text-xs text-zinc-600">No media preview</span>
                    )}
                  </div>
                  <div className="p-3 text-[11px] text-zinc-400">
                    {take.editInstruction && (
                      <p className="mb-1 text-amber-300">
                        Edit: &ldquo;{take.editInstruction}&rdquo;
                      </p>
                    )}
                    <p className="line-clamp-3">{take.promptUsed}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-zinc-950 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Prompt Diff (Take A → Take B)
            </p>
            <p className="mt-2 text-xs leading-relaxed">
              {diffTokens.map((tok, i) => (
                <span
                  key={i}
                  className={
                    tok.kind === "added"
                      ? "mr-1 rounded bg-emerald-500/20 px-1 text-emerald-300"
                      : tok.kind === "removed"
                        ? "mr-1 rounded bg-rose-500/20 px-1 text-rose-300 line-through"
                        : "mr-1 text-zinc-400"
                  }
                >
                  {tok.text}
                </span>
              ))}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
