"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Clapperboard,
  Download,
  Film,
  FolderPlus,
  HardDrive,
  ImagePlus,
  Layers,
  Play,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { AssetLibraryDrawer } from "@/components/AssetLibraryDrawer";
import { BrandLogo, BrandSplash } from "@/components/BrandSplash";
import { ProjectModal } from "@/components/ProjectModal";
import { SettingsDrawer } from "@/components/SettingsDrawer";
import { Stage1Script } from "@/components/Stage1Script";
import { Stage2Assets } from "@/components/Stage2Assets";
import { Stage3Generate } from "@/components/Stage3Generate";
import { Stage4Preview } from "@/components/Stage4Preview";
import { useToast } from "@/components/ToastProvider";
import {
  createDemoProject,
  DEFAULT_PREFERENCES,
  STYLE_PRESETS,
} from "@/lib/constants";
import { formatUsd, sumProjectSpend } from "@/lib/cost";
import { safeFilename, triggerDownload } from "@/lib/media";
import type { Project, StudioPreferences, StudioStage } from "@/lib/schemas";
import {
  buildProjectExportJson,
  deleteProject,
  loadAllProjects,
  loadPreferences,
  parseImportedProjectJson,
  savePreferences,
  saveProject,
} from "@/lib/storage";

const STAGES: Array<{
  id: StudioStage;
  step: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "script", step: "1", label: "Script & Shots", icon: Clapperboard },
  { id: "assets", step: "2", label: "Assets & Refs", icon: Layers },
  { id: "generate", step: "3", label: "Generate & Edit", icon: Sparkles },
  { id: "preview", step: "4", label: "Preview & Export", icon: Play },
];

export default function KissaGharStudio() {
  const { pushToast } = useToast();
  const [hydrated, setHydrated] = useState(false);
  const [bootProgress, setBootProgress] = useState(14);
  const [bootStatus, setBootStatus] = useState("Initializing workspace...");
  const [splashExiting, setSplashExiting] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [prefs, setPrefs] = useState<StudioPreferences>(DEFAULT_PREFERENCES);
  const [hasEnvKey, setHasEnvKey] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>("");
  const [stage, setStage] = useState<StudioStage>("script");

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);
  const [projectModal, setProjectModal] = useState<{ open: boolean; mode: "create" | "edit" }>({
    open: false,
    mode: "create",
  });

  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    const startedAt = Date.now();
    let exitTimer: number | undefined;
    let doneTimer: number | undefined;

    (async () => {
      const loadedPrefs = loadPreferences();
      if (!alive) return;
      setPrefs(loadedPrefs);
      setBootProgress(34);
      setBootStatus("Checking studio engine...");

      // Probe server env fallback safely (returns only boolean)
      fetch("/api/validate", { method: "GET" })
        .then((r) => r.json())
        .then((j) => {
          if (alive && j?.hasEnvKey) setHasEnvKey(true);
        })
        .catch(() => {});

      await new Promise((r) => window.setTimeout(r, 120));
      if (!alive) return;
      setBootProgress(68);
      setBootStatus("Loading local projects & vault...");

      const loadedList = await loadAllProjects();
      if (!alive) return;

      // Recover any orphaned "generating" / "queued" takes left behind by a reload
      const list = loadedList.map((proj) => {
        let changed = false;
        const scenes = proj.scenes.map((scene) => {
          let sceneChanged = false;
          const takes = scene.takes.map((t) => {
            if (t.status === "generating" || t.status === "queued") {
              changed = true;
              sceneChanged = true;
              return {
                ...t,
                status: "failed" as const,
                error: t.interactionId
                  ? "Polling interrupted by page reload. Job may still finish on Gemini."
                  : "Generation interrupted by page reload. Click Generate Clip to retry.",
              };
            }
            return t;
          });
          return sceneChanged ? { ...scene, takes } : scene;
        });
        if (!changed) return proj;
        const fixed = { ...proj, scenes };
        saveProject(fixed).catch(() => {});
        return fixed;
      });

      setProjects(list);
      const preferredId = loadedPrefs.activeProjectId;
      const found = list.find((p) => p.id === preferredId);
      setActiveProjectId(found ? found.id : list[0]?.id || "");
      setBootProgress(100);
      setBootStatus("Studio ready");
      setHydrated(true);

      const minSplashMs = 950;
      const remaining = Math.max(120, minSplashMs - (Date.now() - startedAt));
      exitTimer = window.setTimeout(() => {
        if (!alive) return;
        setSplashExiting(true);
        doneTimer = window.setTimeout(() => {
          if (alive) setSplashDone(true);
        }, 480);
      }, remaining);
    })();
    return () => {
      alive = false;
      if (exitTimer) window.clearTimeout(exitTimer);
      if (doneTimer) window.clearTimeout(doneTimer);
    };
  }, []);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  const handleUpdatePrefs = useCallback((next: StudioPreferences) => {
    setPrefs(next);
    savePreferences(next);
  }, []);

  const handleUpdateProject = useCallback(
    (updater: (prev: Project) => Project) => {
      setProjects((prevList) =>
        prevList.map((p) => {
          if (p.id !== activeProjectId) return p;
          const updated = { ...updater(p), updatedAt: Date.now() };
          saveProject(updated).catch(() => {});
          return updated;
        })
      );
    },
    [activeProjectId]
  );

  const handleSaveProjectModal = async (project: Project) => {
    await saveProject(project);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === project.id);
      return exists ? prev.map((p) => (p.id === project.id ? project : p)) : [project, ...prev];
    });
    setActiveProjectId(project.id);
    handleUpdatePrefs({ ...prefs, activeProjectId: project.id });
    if (projectModal.mode === "create") setStage("script");
    pushToast({
      kind: "success",
      title: projectModal.mode === "create" ? "Project created" : "Style Bible updated",
      message: project.title,
    });
  };

  const handleDeleteCurrentProject = async () => {
    if (!activeProject) return;
    if (!window.confirm(`Delete "${activeProject.title}" and all its local media?`)) return;
    await deleteProject(activeProject.id);
    const remaining = projects.filter((p) => p.id !== activeProject.id);
    if (remaining.length === 0) {
      const demo = createDemoProject();
      await saveProject(demo);
      setProjects([demo]);
      setActiveProjectId(demo.id);
    } else {
      setProjects(remaining);
      setActiveProjectId(remaining[0].id);
    }
    pushToast({ kind: "info", title: "Project deleted" });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const imported = parseImportedProjectJson(raw);
      await saveProject(imported);
      setProjects((prev) => [imported, ...prev]);
      setActiveProjectId(imported.id);
      pushToast({ kind: "success", title: "Project imported", message: imported.title });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Import failed",
        message: err instanceof Error ? err.message : "Invalid JSON file.",
      });
    } finally {
      e.target.value = "";
    }
  };

  const keyConnected =
    prefs.validationStatus === "valid" ||
    prefs.validationStatus === "env" ||
    (hasEnvKey && !prefs.apiKey) ||
    Boolean(prefs.apiKey.trim());

  return (
    <div className="studio-grid-bg flex min-h-screen flex-col bg-[#090814] text-[#f4f5fc]">
      {!splashDone && (
        <BrandSplash
          progress={bootProgress}
          statusText={bootStatus}
          exiting={splashExiting}
        />
      )}

      <input
        ref={importRef}
        type="file"
        accept="application/json"
        onChange={handleImportJson}
        className="hidden"
      />

      {/* Top Application Chrome */}
      <header className="sticky top-0 z-30 border-b border-indigo-200/10 bg-[#0b0a1a]/85 backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#fcac20]/40 to-transparent" />
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand + Project Switcher */}
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo />

            <span className="hidden h-5 w-px bg-indigo-200/15 sm:inline-block" />

            <div className="flex items-center gap-1.5">
              <select
                value={activeProjectId}
                onChange={(e) => {
                  setActiveProjectId(e.target.value);
                  handleUpdatePrefs({ ...prefs, activeProjectId: e.target.value });
                }}
                className="max-w-[180px] truncate rounded-lg border border-indigo-200/10 bg-[#121028] px-2.5 py-1.5 text-xs font-medium text-[#f4f5fc] focus:border-[#fcac20]/60 focus:outline-none sm:max-w-[240px]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#121028]">
                    {p.title}
                    {p.isDemo ? " (Demo)" : ""}
                  </option>
                ))}
              </select>

              <button
                onClick={() => setProjectModal({ open: true, mode: "create" })}
                className="rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100/80 transition hover:border-[#fcac20]/40 hover:bg-[#fcac20]/15 hover:text-[#fcac20]"
                title="New project"
              >
                <FolderPlus className="h-4 w-4" />
              </button>

              {activeProject && (
                <>
                  <button
                    onClick={() => setProjectModal({ open: true, mode: "edit" })}
                    className="rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100/80 transition hover:bg-white/10"
                    title="Edit project & Style Bible"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>
                  <button
                    onClick={handleDeleteCurrentProject}
                    className="hidden rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-200/60 transition hover:bg-rose-500/20 hover:text-rose-300 sm:inline-flex"
                    title="Delete current project"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right Controls: Models, Spend, Assets, Backup, Settings */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-indigo-200/10 bg-[#121028] px-2.5 py-1 text-[10px] text-indigo-200/65 lg:flex">
              <Film className="h-3 w-3 text-[#fcac20]" />
              <span className="font-mono text-indigo-100">{prefs.textModel}</span>
              <span className="text-indigo-200/30">•</span>
              {prefs.generationMode === "free" ? (
                <span className="font-semibold text-emerald-400">Free $0 Mode</span>
              ) : (
                <span className="font-mono text-[#fcac20]">{prefs.videoModel}</span>
              )}
            </div>

            {activeProject && (
              <span
                className="hidden rounded-full border border-indigo-200/10 bg-[#121028] px-2.5 py-1 font-mono text-[11px] text-indigo-100/90 md:inline-flex"
                title="Cumulative estimated project spend"
              >
                {formatUsd(sumProjectSpend(activeProject.spendLedger))}
              </span>
            )}

            {activeProject && (
              <button
                onClick={() => setAssetDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-indigo-100 transition hover:bg-white/10"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[#fcac20]" />
                <span className="hidden sm:inline">Assets</span>
                <span className="rounded bg-indigo-200/10 px-1 text-[10px]">
                  {activeProject.assets.length}
                </span>
              </button>
            )}

            <button
              onClick={() => importRef.current?.click()}
              className="rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100/80 hover:bg-white/10"
              title="Import project JSON"
            >
              <Upload className="h-4 w-4" />
            </button>

            {activeProject && (
              <button
                onClick={() =>
                  triggerDownload(
                    new Blob([buildProjectExportJson(activeProject)], {
                      type: "application/json",
                    }),
                    `${safeFilename(activeProject.title)}-backup.json`
                  )
                }
                className="rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100/80 hover:bg-white/10"
                title="Export project JSON backup"
              >
                <Download className="h-4 w-4" />
              </button>
            )}

            <button
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-200/15 bg-[#161430] px-3 py-1.5 text-xs font-medium text-white transition hover:border-[#fcac20]/50"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  prefs.validationStatus === "invalid"
                    ? "bg-rose-500"
                    : keyConnected
                      ? "bg-emerald-400"
                      : "bg-[#fcac20]/80"
                }`}
              />
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {keyConnected ? "Settings" : "Add API Key"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      {hydrated && activeProject && (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {/* Project banner + 4-stage stepper */}
          <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-bold tracking-tight text-white">
                  {activeProject.title}
                </h2>
                <span className="rounded-full border border-indigo-200/15 bg-[#121028] px-2 py-0.5 font-mono text-[10px] text-indigo-200/85">
                  {activeProject.aspectRatio}
                </span>
                <span className="rounded-full border border-[#fcac20]/30 bg-[#fcac20]/10 px-2 py-0.5 text-[10px] font-medium text-[#fcac20]">
                  {STYLE_PRESETS[activeProject.styleBible.preset].label}
                </span>
                {activeProject.isDemo && (
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                    Demo Storyboard
                  </span>
                )}
              </div>
              <p className="mt-1 max-w-2xl text-xs text-indigo-200/60">
                {activeProject.description || activeProject.idea}
              </p>
            </div>

            {/* 4-Stage Navigation */}
            <nav className="flex shrink-0 overflow-x-auto rounded-xl border border-indigo-200/10 bg-[#100e26] p-1 shadow-inner shadow-black/30">
              {STAGES.map(({ id, step, label, icon: Icon }) => {
                const active = stage === id;
                return (
                  <button
                    key={id}
                    onClick={() => setStage(id)}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      active
                        ? "bg-[#fcac20] text-[#141130] shadow-md shadow-[#fcac20]/20"
                        : "text-indigo-200/65 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                        active ? "bg-[#141130]/15 text-[#141130]" : "bg-white/10 text-indigo-200/70"
                      }`}
                    >
                      {step}
                    </span>
                    <Icon className="h-3.5 w-3.5" />
                    <span className="whitespace-nowrap">{label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Active Stage Body */}
          {stage === "script" && (
            <Stage1Script
              key={activeProject.id}
              project={activeProject}
              prefs={prefs}
              onUpdateProject={handleUpdateProject}
              onNextStage={() => setStage("assets")}
            />
          )}

          {stage === "assets" && (
            <Stage2Assets
              project={activeProject}
              prefs={prefs}
              onUpdateProject={handleUpdateProject}
              onOpenAssetLibrary={() => setAssetDrawerOpen(true)}
              onNextStage={() => setStage("generate")}
            />
          )}

          {stage === "generate" && (
            <Stage3Generate
              project={activeProject}
              prefs={prefs}
              onUpdateProject={handleUpdateProject}
              onNextStage={() => setStage("preview")}
            />
          )}

          {stage === "preview" && (
            <Stage4Preview
              project={activeProject}
              prefs={prefs}
              onUpdateProject={handleUpdateProject}
            />
          )}
        </main>
      )}

      {/* Sleek Software Status Footer Bar */}
      <footer className="mt-auto border-t border-indigo-200/10 bg-[#0b0a1a]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[10px] text-indigo-200/55 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-[#fcac20]" />
            <span className="font-semibold tracking-wide text-indigo-100/80">
              Kissa <span className="text-[#fcac20]">Ghar</span> Studio
            </span>
            <span className="font-mono text-indigo-200/40">v0.1.0</span>
            {activeProject && (
              <>
                <span className="text-indigo-200/25">|</span>
                <span>{activeProject.scenes.length} scenes</span>
                <span className="text-indigo-200/25">•</span>
                <span>{activeProject.assets.length} assets</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1 sm:inline-flex">
              <HardDrive className="h-3 w-3 text-indigo-200/45" />
              <span className="font-mono">Local studio-data</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  prefs.validationStatus === "invalid"
                    ? "bg-rose-500"
                    : keyConnected
                      ? "bg-emerald-400"
                      : "bg-[#fcac20]"
                }`}
              />
              <span>
                {prefs.validationStatus === "invalid"
                  ? "API key error"
                  : keyConnected
                    ? hasEnvKey && !prefs.apiKey
                      ? "Connected (env)"
                      : "Connected"
                    : "No API key"}
              </span>
            </span>
          </div>
        </div>
      </footer>

      {/* Drawers & Modals */}
      <SettingsDrawer
        key={settingsOpen ? "settings-open" : "settings-closed"}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        prefs={prefs}
        onChangePrefs={handleUpdatePrefs}
        hasEnvKey={hasEnvKey}
      />

      {activeProject && (
        <AssetLibraryDrawer
          open={assetDrawerOpen}
          onClose={() => setAssetDrawerOpen(false)}
          project={activeProject}
          prefs={prefs}
          onUpdateProject={handleUpdateProject}
        />
      )}

      <ProjectModal
        key={
          projectModal.open
            ? `project-${projectModal.mode}-${projectModal.mode === "edit" ? (activeProject?.id ?? "") : "new"}`
            : "project-closed"
        }
        open={projectModal.open}
        mode={projectModal.mode}
        initial={projectModal.mode === "edit" ? activeProject : undefined}
        onClose={() => setProjectModal({ open: false, mode: "create" })}
        onSave={handleSaveProjectModal}
      />
    </div>
  );
}
