"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  Film,
  FolderOpen,
  FolderPlus,
  Layers,
  Play,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { getStyle } from "@/lib/constants";
import { formatUsd, sumProjectSpend } from "@/lib/cost";
import type { Project } from "@/lib/schemas";
import { PROJECT_TEMPLATES, type ProjectTemplate } from "@/lib/templates";

interface ProjectsHubProps {
  projects: Project[];
  activeProjectId: string;
  isPro: boolean;
  onOpenProject: (projectId: string) => void;
  onCreateBlank: () => void;
  onCreateFromTemplate: (template: ProjectTemplate) => void;
  onEditProject: (projectId: string) => void;
  onDuplicateProject: (projectId: string) => void;
  onExportProject: (project: Project) => void;
  onDeleteProject: (projectId: string) => void;
  onImportClick: () => void;
  onLoadDemo: () => void;
}

export function ProjectsHub({
  projects,
  activeProjectId,
  isPro,
  onOpenProject,
  onCreateBlank,
  onCreateFromTemplate,
  onEditProject,
  onDuplicateProject,
  onExportProject,
  onDeleteProject,
  onImportClick,
  onLoadDemo,
}: ProjectsHubProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        getStyle(p.styleBible.preset).label.toLowerCase().includes(q)
    );
  }, [projects, query]);

  return (
    <div className="space-y-8 pb-6">
      {/* Studio Welcome Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-indigo-200/12 bg-gradient-to-br from-[#16133a] via-[#100e26] to-[#0c0a1d] p-6 sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-[#fcac20]/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#fcac20]/30 bg-[#fcac20]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#fcac20]">
              <Sparkles className="h-3 w-3" />
              Projects Workspace
            </div>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-white">
              What story are we making today?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-indigo-200/65 sm:text-sm">
              Pick a one-click starter template below or open an existing project. Everything saves
              automatically to your local workspace.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <button
              onClick={onImportClick}
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-200/15 bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-indigo-100 transition hover:bg-white/10"
            >
              <Upload className="h-4 w-4" />
              Import Backup
            </button>
            <button
              onClick={onCreateBlank}
              className="inline-flex items-center gap-2 rounded-xl bg-[#fcac20] px-4 py-2.5 text-xs font-bold text-[#141130] shadow-lg shadow-[#fcac20]/20 transition hover:brightness-105"
            >
              <FolderPlus className="h-4 w-4" />
              New Project
            </button>
          </div>
        </div>
      </section>

      {/* One-Click Starter Templates */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Quick-Start Templates</h3>
            <p className="text-[11px] text-indigo-200/55">
              Fills in the format, tone and starter idea. You then choose the animation style and cast.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {PROJECT_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => onCreateFromTemplate(tpl)}
              className="group relative flex flex-col justify-between rounded-2xl border border-indigo-200/10 bg-[#110f26]/90 p-4 text-left transition hover:-translate-y-0.5 hover:border-[#fcac20]/50 hover:bg-[#171436]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: `${tpl.accent}20`,
                      color: tpl.accent,
                    }}
                  >
                    {tpl.badge}
                  </span>
                  <span className="font-mono text-[10px] text-indigo-200/50">
                    {tpl.aspectRatio}
                  </span>
                </div>
                <p className="mt-3 text-sm font-semibold text-white group-hover:text-[#fcac20]">
                  {tpl.title}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-indigo-200/60">
                  {tpl.subtitle}
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between text-[10px] text-indigo-200/45">
                <span>{tpl.targetDurationSec}s target</span>
                <span className="font-semibold text-[#fcac20] opacity-0 transition group-hover:opacity-100">
                  Start →
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Saved Projects Library */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Your Projects{" "}
              <span className="ml-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200/70">
                {projects.length}
              </span>
            </h3>
            <p className="text-[11px] text-indigo-200/55">
              Click any card to continue editing right where you left off.
            </p>
          </div>
          {projects.length >= 2 && (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-indigo-200/40" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects..."
                className="w-full rounded-xl border border-indigo-200/10 bg-[#110f26] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-indigo-200/35 focus:border-[#fcac20]/50 focus:outline-none"
              />
            </div>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-indigo-200/15 bg-[#100e24]/60 px-6 py-12 text-center">
            <FolderOpen className="h-7 w-7 text-indigo-200/35" />
            <p className="mt-2 text-sm font-medium text-indigo-100">
              {projects.length === 0 ? "No projects yet" : "No matching projects"}
            </p>
            <p className="mt-1 text-xs text-indigo-200/50">
              {projects.length === 0
                ? "Create a new story from a template above, or load the sample demo anytime."
                : "Try a different search or create a new story from a template above."}
            </p>
            {projects.length === 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={onCreateBlank}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#fcac20] px-3.5 py-2 text-xs font-bold text-[#141130] transition hover:brightness-105"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Create New Project
                </button>
                <button
                  onClick={onLoadDemo}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/15 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-indigo-100 transition hover:bg-white/10"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#fcac20]" />
                  Load Sample Demo
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((proj) => {
              const isActive = proj.id === activeProjectId;
              const completedClips = proj.scenes.filter((s) =>
                s.takes.some((t) => t.status === "completed")
              ).length;
              const totalSec = proj.scenes.reduce((sum, s) => sum + s.durationSec, 0);
              const allReady = proj.scenes.length > 0 && completedClips === proj.scenes.length;

              return (
                <div
                  key={proj.id}
                  className={`group flex flex-col justify-between rounded-2xl border p-4 transition ${
                    isActive
                      ? "border-[#fcac20]/45 bg-[#151233]"
                      : "border-indigo-200/10 bg-[#100e24] hover:border-indigo-200/25 hover:bg-[#14122d]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200/80">
                            {proj.aspectRatio}
                          </span>
                          <span className="rounded-md bg-[#fcac20]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#fcac20]">
                            {getStyle(proj.styleBible.preset).label}
                          </span>
                          {proj.isDemo && (
                            <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                              Demo
                            </span>
                          )}
                          {isActive && (
                            <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                              Current
                            </span>
                          )}
                        </div>
                        <h4 className="mt-2 truncate text-base font-semibold text-white">
                          {proj.title}
                        </h4>
                      </div>
                    </div>

                    <p className="mt-1 line-clamp-2 min-h-[2.25rem] text-xs text-indigo-200/60">
                      {proj.description || proj.idea || "No description yet."}
                    </p>

                    {/* Compact Progress Pills */}
                    <div className="mt-4 flex flex-wrap items-center gap-3 text-[11px] text-indigo-200/65">
                      <span className="inline-flex items-center gap-1">
                        <Clapperboard className="h-3.5 w-3.5 text-indigo-300/60" />
                        {proj.scenes.length} scenes
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Layers className="h-3.5 w-3.5 text-indigo-300/60" />
                        {proj.assets.length} assets
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          allReady ? "text-emerald-400" : ""
                        }`}
                      >
                        {allReady ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Film className="h-3.5 w-3.5 text-indigo-300/60" />
                        )}
                        {completedClips}/{proj.scenes.length} clips
                      </span>
                      {totalSec > 0 && (
                        <span className="font-mono text-indigo-200/50">{totalSec}s</span>
                      )}
                      {isPro && (
                        <span className="ml-auto font-mono text-[10px] text-[#fcac20]/85">
                          {formatUsd(sumProjectSpend(proj.spendLedger))}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-indigo-200/10 pt-3">
                    <button
                      onClick={() => onOpenProject(proj.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#fcac20] px-3 py-1.5 text-xs font-bold text-[#141130] transition hover:brightness-105"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Open Studio
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onEditProject(proj.id)}
                        className="rounded-lg border border-indigo-200/10 bg-white/[0.03] p-1.5 text-indigo-200/70 transition hover:bg-white/10 hover:text-white"
                        title="Edit project & Style Bible"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onDuplicateProject(proj.id)}
                        className="rounded-lg border border-indigo-200/10 bg-white/[0.03] p-1.5 text-indigo-200/70 transition hover:bg-white/10 hover:text-white"
                        title="Duplicate project"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onExportProject(proj)}
                        className="rounded-lg border border-indigo-200/10 bg-white/[0.03] p-1.5 text-indigo-200/70 transition hover:bg-white/10 hover:text-white"
                        title="Export JSON backup"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteProject(proj.id)}
                        className="rounded-lg border border-indigo-200/10 bg-white/[0.03] p-1.5 text-indigo-200/60 transition hover:bg-rose-500/20 hover:text-rose-300"
                        title="Delete project"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
