"use client";

import React from "react";
import { STYLE_GROUPS, STYLE_PRESETS } from "@/lib/constants";
import type { StylePreset } from "@/lib/schemas";

/** Styles without a character preview picture show their colours instead. */
const NO_PREVIEW: StylePreset[] = ["motion-graphics", "custom"];

export function StylePicker({
  value,
  onChange,
}: {
  value: StylePreset;
  onChange: (next: StylePreset) => void;
}) {
  const keys = Object.keys(STYLE_PRESETS) as StylePreset[];
  return (
    <div className="space-y-4">
      {STYLE_GROUPS.map((group) => (
        <div key={group} role="group" aria-label={`${group} styles`}>
          <p className="mb-1.5 text-[11px] font-medium text-zinc-400">{group}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {keys
              .filter((key) => STYLE_PRESETS[key].group === group)
              .map((key) => {
                const style = STYLE_PRESETS[key];
                const active = value === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange(key)}
                    className={`overflow-hidden rounded-lg border text-left transition ${
                      active
                        ? "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/50"
                        : "border-white/10 bg-zinc-950 hover:border-white/30"
                    }`}
                  >
                    {NO_PREVIEW.includes(key) ? (
                      <div className="flex aspect-[3/2] w-full">
                        {style.swatch.map((c) => (
                          <span key={c} className="flex-1" style={{ backgroundColor: c }} />
                        ))}
                      </div>
                    ) : (
                      <div
                        className="aspect-[3/2] w-full bg-zinc-900 bg-cover bg-center"
                        style={{ backgroundImage: `url(/styles/${key}.jpg)` }}
                      />
                    )}
                    <div className="px-2.5 py-2">
                      <p className={`text-xs font-semibold ${active ? "text-amber-200" : "text-zinc-200"}`}>
                        {style.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">{style.blurb}</p>
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}
