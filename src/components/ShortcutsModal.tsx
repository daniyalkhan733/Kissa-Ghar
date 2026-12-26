"use client";

import React from "react";
import { Keyboard, X } from "lucide-react";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["Alt", "P"], label: "Open Projects Hub & Templates" },
  { keys: ["Alt", "1"], label: "Go to Stage 1 — Script & Shots" },
  { keys: ["Alt", "2"], label: "Go to Stage 2 — Assets & Refs" },
  { keys: ["Alt", "3"], label: "Go to Stage 3 — Generate & Edit" },
  { keys: ["Alt", "4"], label: "Go to Stage 4 — Preview & Export" },
  { keys: ["Alt", "N"], label: "Create New Project" },
  { keys: ["Alt", "L"], label: "Open Characters & Assets Library" },
  { keys: ["Alt", "U"], label: "Open API Usage & Quota Meter" },
  { keys: ["Alt", ","], label: "Open Studio Settings" },
  { keys: ["?"], label: "Show / hide Keyboard Shortcuts" },
  { keys: ["Esc"], label: "Close open drawer or dialog" },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-indigo-200/15 bg-[#0e0c21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-indigo-200/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#fcac20]/15 text-[#fcac20]">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Keyboard Shortcuts</h2>
              <p className="text-[11px] text-indigo-200/55">Navigate faster like desktop software</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="rounded-lg p-1.5 text-indigo-200/60 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-indigo-200/10 px-5 py-2">
          {SHORTCUTS.map((s) => (
            <div key={s.label} className="flex items-center justify-between py-2.5 text-xs">
              <span className="text-indigo-100/85">{s.label}</span>
              <span className="flex items-center gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="min-w-[1.5rem] rounded-md border border-indigo-200/20 bg-[#161334] px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold text-[#fcac20]"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>

        <div className="border-t border-indigo-200/10 bg-[#0b091a] px-5 py-3 text-[11px] text-indigo-200/50">
          Tip: In Chrome or Edge, click the address bar install icon to run Kissa Ghar in its own
          desktop window.
        </div>
      </div>
    </div>
  );
}
