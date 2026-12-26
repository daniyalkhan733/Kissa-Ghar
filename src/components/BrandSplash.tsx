"use client";

import React from "react";
import Image from "next/image";

interface BrandLogoProps {
  compact?: boolean;
  showTagline?: boolean;
}

export function BrandLogo({ compact = false, showTagline = true }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#141136] p-1.5 shadow-lg shadow-black/40 ring-1 ring-[#fcac20]/15">
        <Image
          src="/brand/kissa-ghar-mark-dark.png"
          alt="Kissa Ghar logo"
          width={32}
          height={26}
          className="h-auto w-full object-contain"
          priority
        />
      </div>
      {!compact && (
        <div className="hidden sm:block">
          <h1 className="text-[15px] font-bold leading-none tracking-tight">
            <span className="text-white">Kissa</span>{" "}
            <span className="text-[#fcac20]">Ghar</span>
          </h1>
          {showTagline && (
            <p className="mt-0.5 text-[9.5px] font-medium uppercase tracking-[0.2em] text-indigo-200/55">
              Story Studio
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface BrandSplashProps {
  progress?: number;
  statusText?: string;
  exiting?: boolean;
}

export function BrandSplash({
  progress,
  statusText = "Initializing studio workspace...",
  exiting = false,
}: BrandSplashProps) {
  const pct =
    typeof progress === "number" ? Math.max(4, Math.min(100, Math.round(progress))) : undefined;

  return (
    <div
      className={`kg-splash-bg fixed inset-0 z-50 flex flex-col items-center justify-center px-6 transition-opacity duration-500 ${
        exiting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      role="status"
      aria-live="polite"
      aria-label="Loading Kissa Ghar Story Studio"
    >
      {/* Ambient top hairline matching software window chrome */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#fcac20]/50 to-transparent" />

      {/* Main Centered Brand Lockup */}
      <div className="relative flex w-full max-w-sm flex-col items-center">
        {/* Soft breathing golden aura behind mark */}
        <div className="kg-aura-pulse pointer-events-none absolute -top-10 h-44 w-44 rounded-full bg-[#fcac20]/15 blur-3xl" />

        {/* Animated Kissa Ghar Logo Mark */}
        <div className="kg-float relative mb-5 flex flex-col items-center">
          <div className="relative flex h-24 w-24 items-center justify-center rounded-3xl border border-white/10 bg-gradient-to-b from-[#1f1b52] to-[#100e28] p-4 shadow-2xl shadow-black/60 ring-1 ring-[#fcac20]/20">
            <Image
              src="/brand/kissa-ghar-mark-dark.png"
              alt="Kissa Ghar"
              width={96}
              height={79}
              className="h-auto w-full object-contain drop-shadow-[0_4px_12px_rgba(252,172,32,0.25)]"
              priority
            />
          </div>
          {/* Soft floor shadow mirroring splash graphic */}
          <div className="mt-3 h-2 w-20 rounded-full bg-black/50 blur-md" />
        </div>

        {/* Crisp Brand Wordmark */}
        <h1 className="text-3xl font-extrabold tracking-tight">
          <span className="text-white">Kissa</span>{" "}
          <span className="text-[#fcac20]">Ghar</span>
        </h1>
        <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.26em] text-indigo-200/60">
          AI Animated Story Studio
        </p>

        {/* Studio Boot Progress Bar */}
        <div className="mt-8 w-64 max-w-full">
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08] ring-1 ring-white/[0.06]">
            {pct !== undefined ? (
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#f59e0b] via-[#fcac20] to-[#fde047] transition-all duration-300 ease-out"
                style={{ width: `${pct}%` }}
              />
            ) : (
              <div className="kg-progress-bar h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-[#fcac20] to-transparent" />
            )}
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px]">
            <span className="truncate text-indigo-200/70">{statusText}</span>
            {pct !== undefined && (
              <span className="ml-3 shrink-0 font-mono text-[10px] text-[#fcac20]/90">
                {pct}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Subtle Software Version Footer */}
      <div className="absolute bottom-6 flex items-center gap-2 text-[10px] font-medium tracking-wider text-indigo-200/35">
        <span className="h-1.5 w-1.5 rounded-full bg-[#fcac20]/70" />
        <span>KISSA GHAR DESKTOP WORKSPACE</span>
        <span>•</span>
        <span className="font-mono">v0.1.0</span>
      </div>
    </div>
  );
}
