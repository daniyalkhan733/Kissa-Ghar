"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Download,
  Film,
  FolderKanban,
  FolderPlus,
  Gauge,
  Globe2,
  HardDrive,
  ImagePlus,
  Keyboard,
  Layers,
  Menu,
  Play,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { BrandLogo, BrandSplash } from "@/components/BrandSplash";
import { ProjectModal } from "@/components/ProjectModal";
import { ProjectsHub } from "@/components/ProjectsHub";
import { StoryBox } from "@/components/StoryBox";
import { ShortcutsModal } from "@/components/ShortcutsModal";
import { UsageMeterCard } from "@/components/UsageModal";
import { Stage1Script } from "@/components/Stage1Script";
import { Stage2Assets } from "@/components/Stage2Assets";
import { Stage3Generate } from "@/components/Stage3Generate";
import { Stage4Preview } from "@/components/Stage4Preview";
import { StudioToolsPage, type StudioToolsTab } from "@/components/StudioToolsPage";
import { useToast } from "@/components/ToastProvider";
import {
  createDemoProject,
  DEFAULT_PREFERENCES,
  getStyle,
} from "@/lib/constants";
import { prepareCastArt, vaultCharacterToAsset } from "@/lib/cast";
import { formatUsd, sumProjectSpend } from "@/lib/cost";
import { nowMs, safeFilename, triggerDownload, uid } from "@/lib/media";
import type { GlobalCharacter, Project, StudioPreferences, StudioStage } from "@/lib/schemas";
import {
  buildProjectExportJson,
  deleteProject,
  loadAllProjects,
  loadPreferences,
  markDemoSeeded,
  parseImportedProjectJson,
  savePreferences,
  saveProject,
} from "@/lib/storage";
import type { ProjectTemplate } from "@/lib/templates";

const STAGES: Array<{
  id: StudioStage;
  step: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "script", step: "1", label: "Script & Shots", shortLabel: "Script", icon: Clapperboard },
  { id: "assets", step: "2", label: "Assets & Refs", shortLabel: "Assets", icon: Layers },
  { id: "generate", step: "3", label: "Generate & Edit", shortLabel: "Generate", icon: Sparkles },
  { id: "preview", step: "4", label: "Preview & Export", shortLabel: "Export", icon: Play },
];

type WorkspaceView = "projects" | "studio" | "tools";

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
  const [view, setView] = useState<WorkspaceView>("projects");
  const [toolsTab, setToolsTab] = useState<StudioToolsTab>("assets");
  const [stage, setStage] = useState<StudioStage>("script");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [storyText, setStoryText] = useState("");
  /** Project whose clips should start by themselves when the Generate page opens */
  const [autoMakeId, setAutoMakeId] = useState<string>();
  const screenRef = useRef({ view, stage, activeProjectId });
  useEffect(() => {
    screenRef.current = { view, stage, activeProjectId };
  }, [view, stage, activeProjectId]);

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    mode: "create" | "edit";
    targetId?: string;
    template?: ProjectTemplate;
  }>({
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

      const minSplashMs = 900;
      const remaining = Math.max(120, minSplashMs - (Date.now() - startedAt));
      exitTimer = window.setTimeout(() => {
        if (!alive) return;
        setSplashExiting(true);
        doneTimer = window.setTimeout(() => {
          if (alive) setSplashDone(true);
        }, 460);
      }, remaining);
    })();
    return () => {
      alive = false;
      if (exitTimer) window.clearTimeout(exitTimer);
      if (doneTimer) window.clearTimeout(doneTimer);
    };
  }, []);

  const activeProject = projects.find((p) => p.id === activeProjectId);
  const modalTargetProject =
    projectModal.mode === "edit"
      ? projects.find((p) => p.id === (projectModal.targetId ?? activeProjectId))
      : undefined;
  const isPro = prefs.uiMode === "pro";

  const handleUpdatePrefs = useCallback((next: StudioPreferences) => {
    setPrefs(next);
    savePreferences(next);
  }, []);

  const handleUpdateProject = useCallback(
    (updater: (prev: Project) => Project) => {
      setProjects((prevList) =>
        prevList.map((p) => {
          if (p.id !== activeProjectId) return p;
          const updated = { ...updater(p), updatedAt: nowMs() };
          saveProject(updated).catch(() => {});
          return updated;
        })
      );
    },
    [activeProjectId]
  );

  const openTools = (nextTab: StudioToolsTab) => {
    setToolsTab(nextTab);
    setView("tools");
    setSidebarOpen(false);
  };

  // Desktop keyboard shortcuts (Alt+1..4, Alt+P, Alt+L, Alt+N, Alt+U, Alt+,, ?, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setProjectModal((prev) => ({ ...prev, open: false }));
        setSidebarOpen(false);
        return;
      }

      if (isTyping) return;

      if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === "1") {
          e.preventDefault();
          setView("studio");
          setStage("script");
        } else if (lower === "2") {
          e.preventDefault();
          setView("studio");
          setStage("assets");
        } else if (lower === "3") {
          e.preventDefault();
          setView("studio");
          setStage("generate");
        } else if (lower === "4") {
          e.preventDefault();
          setView("studio");
          setStage("preview");
        } else if (lower === "p") {
          e.preventDefault();
          setView("projects");
        } else if (lower === "n") {
          e.preventDefault();
          setProjectModal({ open: true, mode: "create" });
        } else if (lower === "l") {
          e.preventDefault();
          setToolsTab("assets");
          setView("tools");
        } else if (lower === "u") {
          e.preventDefault();
          setToolsTab("usage");
          setView("tools");
        } else if (e.key === ",") {
          e.preventDefault();
          setToolsTab("settings");
          setView("tools");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleOpenProject = (projectId: string) => {
    setActiveProjectId(projectId);
    handleUpdatePrefs({ ...prefs, activeProjectId: projectId });
    setView("studio");
    setSidebarOpen(false);
  };

  const handleCreateFromTemplate = (template: ProjectTemplate) => {
    setProjectModal({ open: true, mode: "create", template });
  };

  const handleSaveProjectModal = async (draft: Project, vaultCast: GlobalCharacter[]) => {
    const imported: Project["assets"] = [];
    for (const char of vaultCast) imported.push(await vaultCharacterToAsset(char));
    const project: Project = { ...draft, assets: [...imported, ...draft.assets] };
    await saveProject(project);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === project.id);
      return exists ? prev.map((p) => (p.id === project.id ? project : p)) : [project, ...prev];
    });
    setActiveProjectId(project.id);
    handleUpdatePrefs({ ...prefs, activeProjectId: project.id });
    if (projectModal.mode === "create") {
      setStage("script");
      setView("studio");
    }
    pushToast({
      kind: "success",
      title: projectModal.mode === "create" ? "Project created" : "Style Bible updated",
      message: `${project.title} • ${getStyle(project.styleBible.preset).label}`,
    });

    await addCastArt(project);
  };

  /** Draws the cast in the chosen style straight away, without holding up the page */
  const addCastArt = async (project: Project) => {
    const patches = await prepareCastArt(project, prefs);
    if (Object.keys(patches).length === 0) return;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== project.id) return p;
        const updated = { ...p, assets: p.assets.map((a) => ({ ...a, ...patches[a.id] })) };
        saveProject(updated).catch(() => {});
        return updated;
      })
    );
  };

  /** Opens a project made from the story box, ready to draw or already drawing */
  const handleStoryReady = async (project: Project, { makeClips }: { makeClips: boolean }) => {
    await saveProject(project);
    setProjects((prev) => [project, ...prev]);
    setActiveProjectId(project.id);
    handleUpdatePrefs({ ...prefs, activeProjectId: project.id });
    setAutoMakeId(makeClips ? project.id : undefined);
    setStage(makeClips ? "generate" : "script");
    setView("studio");
    setStoryText("");
    pushToast({
      kind: "success",
      title: `${project.title} is ready to film`,
      message: `${project.scenes.length} shots in ${getStyle(project.styleBible.preset).label} style.${makeClips ? " The clips are being made now." : ""}`,
    });
    await addCastArt(project);
  };

  const handleAutoFinished = (projectId: string) => {
    // Only move on if the user is still watching this page
    const now = screenRef.current;
    if (now.view === "studio" && now.stage === "generate" && now.activeProjectId === projectId) setStage("preview");
  };

  const handleDuplicateProject = async (projectId: string) => {
    const source = projects.find((p) => p.id === projectId);
    if (!source) return;
    const now = nowMs();
    const copy: Project = {
      ...source,
      id: uid("proj"),
      title: `${source.title} (Copy)`,
      isDemo: false,
      createdAt: now,
      updatedAt: now,
    };
    await saveProject(copy);
    setProjects((prev) => [copy, ...prev]);
    pushToast({ kind: "success", title: "Project duplicated", message: copy.title });
  };

  const handleExportProjectJson = (project: Project) => {
    triggerDownload(
      new Blob([buildProjectExportJson(project)], { type: "application/json" }),
      `${safeFilename(project.title)}-backup.json`
    );
  };

  const handleDeleteProjectById = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    if (!window.confirm(`Delete "${target.title}" and all its local media?`)) return;
    markDemoSeeded();
    await deleteProject(target.id);
    const remaining = projects.filter((p) => p.id !== target.id);
    setProjects(remaining);
    if (remaining.length === 0) {
      setActiveProjectId("");
      handleUpdatePrefs({ ...prefs, activeProjectId: undefined });
      setView("projects");
    } else if (activeProjectId === target.id) {
      setActiveProjectId(remaining[0].id);
      handleUpdatePrefs({ ...prefs, activeProjectId: remaining[0].id });
    }
    pushToast({ kind: "info", title: "Project deleted", message: target.title });
  };

  const handleLoadDemoProject = async () => {
    const demo = createDemoProject();
    await saveProject(demo);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === demo.id);
      return exists ? prev : [demo, ...prev];
    });
    setActiveProjectId(demo.id);
    handleUpdatePrefs({ ...prefs, activeProjectId: demo.id });
    setStage("script");
    setView("studio");
    pushToast({ kind: "success", title: "Sample demo loaded", message: demo.title });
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
      setView("studio");
      setStage("script");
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

  // Live step status calculations for sidebar & guided footer bar
  const sceneCount = activeProject?.scenes.length ?? 0;
  const assetCount = activeProject?.assets.length ?? 0;
  const completedClips =
    activeProject?.scenes.filter((s) => s.takes.some((t) => t.status === "completed")).length ?? 0;
  const stageIndex = STAGES.findIndex((s) => s.id === stage);

  const stageMeta: Record<StudioStage, { subtitle: string; done: boolean }> = {
    script: {
      subtitle: sceneCount > 0 ? `${sceneCount} scenes` : "Write idea",
      done: sceneCount > 0,
    },
    assets: {
      subtitle: assetCount > 0 ? `${assetCount} assets` : "Optional refs",
      done: assetCount > 0,
    },
    generate: {
      subtitle:
        sceneCount > 0 ? `${completedClips}/${sceneCount} clips ready` : "Needs script",
      done: sceneCount > 0 && completedClips === sceneCount,
    },
    preview: {
      subtitle: completedClips > 0 ? "Ready to export" : "Awaiting clips",
      done: sceneCount > 0 && completedClips === sceneCount,
    },
  };

  const guidedHint = (() => {
    if (stage === "script") {
      return sceneCount === 0
        ? "Write a short story idea and click Generate Script to build your shot list."
        : `${sceneCount} scenes ready. Next, attach characters or jump straight to generating clips.`;
    }
    if (stage === "assets") {
      return assetCount === 0
        ? "Add character or style references for consistency — or skip ahead to Generate."
        : `${assetCount} reference assets attached. Move to Generate when ready.`;
    }
    if (stage === "generate") {
      return sceneCount === 0
        ? "Create scenes in Script & Shots first before rendering clips."
        : completedClips < sceneCount
          ? `${completedClips} of ${sceneCount} clips rendered. Render remaining shots, then preview.`
          : "All scenes have completed takes! Head to Preview & Export to assemble your final video.";
    }
    return completedClips > 0
      ? "Review pacing, captions, and voiceover — then export your finished MP4/WebM."
      : "No rendered clips yet. Go back to Generate & Edit to create your first take.";
  })();

  const prevStage = stageIndex > 0 ? STAGES[stageIndex - 1] : null;
  const nextStage = stageIndex < STAGES.length - 1 ? STAGES[stageIndex + 1] : null;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0b0a1b]">
      {/* Top: Brand + Navigation */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 short:space-y-2.5 short:px-3 short:py-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => {
              setView("projects");
              setSidebarOpen(false);
            }}
            className="text-left transition hover:opacity-90"
            title="Go to Projects Hub (Alt+P)"
          >
            <BrandLogo />
          </button>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-indigo-200/60 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Projects Home */}
        <div>
          <button
            onClick={() => {
              setView("projects");
              setSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition short:py-1.5 ${
              view === "projects"
                ? "bg-[#fcac20]/15 text-[#fcac20] ring-1 ring-[#fcac20]/30"
                : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <FolderKanban className="h-4 w-4" />
              Projects Hub
            </span>
            <span className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200/70">
              {projects.length}
            </span>
          </button>
        </div>

        {/* Workflow Steps */}
        <div className="space-y-1.5 short:space-y-1">
          <p className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-200/40">
            Workflow
          </p>
          <nav className="space-y-1 short:space-y-0.5">
            {STAGES.map(({ id, step, label, icon: Icon }) => {
              const active = view === "studio" && stage === id;
              const meta = stageMeta[id];
              return (
                <button
                  key={id}
                  onClick={() => {
                    if (!activeProject) {
                      setView("projects");
                      setSidebarOpen(false);
                      pushToast({
                        kind: "info",
                        title: "Create or open a project first",
                        message: "Pick a template or click New Project in Projects Hub.",
                      });
                      return;
                    }
                    setView("studio");
                    setStage(id);
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition short:gap-2 short:py-1 short:pr-2 ${
                    active
                      ? "bg-[#fcac20] text-[#141130] shadow-md shadow-[#fcac20]/20"
                      : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold short:h-5 short:w-5 ${
                      active
                        ? "bg-[#141130]/15 text-[#141130]"
                        : meta.done
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-white/[0.06] text-indigo-200/70"
                    }`}
                  >
                    {meta.done && !active ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      step
                    )}
                  </span>
                  <span className="min-w-0 flex-1 short:flex short:items-center short:justify-between short:gap-1.5">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold leading-tight short:shrink-0">
                      <Icon className="h-3 w-3 shrink-0 opacity-80 short:hidden" />
                      <span className="truncate">{label}</span>
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-[10px] short:mt-0 short:text-[9.5px] ${
                        active ? "text-[#141130]/75" : "text-indigo-200/50"
                      }`}
                    >
                      {meta.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Studio Tools (Full Pages) */}
        <div className="space-y-1.5 short:space-y-1">
          <p className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-200/40">
            Studio Tools
          </p>
          <div className="space-y-0.5">
            <button
              onClick={() => openTools("assets")}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs transition short:py-1 ${
                view === "tools" && toolsTab === "assets"
                  ? "bg-[#fcac20]/15 font-semibold text-[#fcac20] ring-1 ring-[#fcac20]/30"
                  : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <ImagePlus className="h-4 w-4 text-[#fcac20]" />
                Project Assets
              </span>
              {activeProject && (
                <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200/70">
                  {assetCount}
                </span>
              )}
            </button>
            <button
              onClick={() => openTools("characters")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition short:py-1 ${
                view === "tools" && toolsTab === "characters"
                  ? "bg-[#fcac20]/15 font-semibold text-[#fcac20] ring-1 ring-[#fcac20]/30"
                  : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              <Users className="h-4 w-4 text-emerald-400" />
              Character Vault
            </button>
            <button
              onClick={() => openTools("world")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition short:py-1 ${
                view === "tools" && toolsTab === "world"
                  ? "bg-[#fcac20]/15 font-semibold text-[#fcac20] ring-1 ring-[#fcac20]/30"
                  : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              <Globe2 className="h-4 w-4 text-sky-400" />
              World Bible
            </button>
            <button
              onClick={() => openTools("settings")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition short:py-1 ${
                view === "tools" && toolsTab === "settings"
                  ? "bg-[#fcac20]/15 font-semibold text-[#fcac20] ring-1 ring-[#fcac20]/30"
                  : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              <Settings className="h-4 w-4 text-indigo-200/65" />
              Models & Settings
            </button>
            <button
              onClick={() => openTools("usage")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition short:py-1 ${
                view === "tools" && toolsTab === "usage"
                  ? "bg-[#fcac20]/15 font-semibold text-[#fcac20] ring-1 ring-[#fcac20]/30"
                  : "text-indigo-100/80 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              <Gauge className="h-4 w-4 text-indigo-200/65" />
              Usage & Quotas
            </button>
            <button
              onClick={() => {
                setShortcutsOpen(true);
                setSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs text-indigo-100/80 transition short:py-1 hover:bg-white/[0.05] hover:text-white"
            >
              <span className="flex items-center gap-2.5">
                <Keyboard className="h-4 w-4 text-indigo-200/65" />
                Shortcuts
              </span>
              <kbd className="rounded border border-indigo-200/15 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-indigo-200/60">
                ?
              </kbd>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom: Usage Meter + Easy/Pro Switch + Engine Status */}
      <div className="shrink-0 space-y-2.5 border-t border-indigo-200/10 p-4 short:space-y-1.5 short:p-2.5">
        <UsageMeterCard onClick={() => openTools("usage")} />

        {/* Easy vs Pro Mode */}
        <div className="flex rounded-xl border border-indigo-200/10 bg-[#121028] p-1">
          {(["easy", "pro"] as const).map((modeVal) => {
            const active = (prefs.uiMode ?? "easy") === modeVal;
            return (
              <button
                key={modeVal}
                onClick={() => handleUpdatePrefs({ ...prefs, uiMode: modeVal })}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-semibold capitalize transition short:py-1 ${
                  active
                    ? "bg-[#fcac20]/20 text-[#fcac20] ring-1 ring-[#fcac20]/35"
                    : "text-indigo-200/55 hover:text-white"
                }`}
              >
                {modeVal === "easy" ? "Easy Mode" : "Pro Mode"}
              </button>
            );
          })}
        </div>

        {/* Engine & API Summary */}
        <button
          onClick={() => openTools("settings")}
          className="flex w-full items-center justify-between rounded-xl border border-indigo-200/10 bg-[#110f26] px-3 py-2.5 text-left transition hover:border-[#fcac20]/40 short:py-1.5"
        >
          <div className="min-w-0 short:flex short:flex-1 short:items-center short:justify-between short:gap-2 short:pr-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white short:shrink-0">
              <span
                className={`h-2 w-2 rounded-full ${
                  prefs.validationStatus === "invalid"
                    ? "bg-rose-500"
                    : keyConnected
                      ? "bg-emerald-400"
                      : "bg-[#fcac20]"
                }`}
              />
              <span>
                {prefs.generationMode === "free" ? "Free $0 Engine" : "Omni HD Engine"}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[9.5px] text-indigo-200/50 short:mt-0">
              {isPro
                ? prefs.generationMode === "free"
                  ? prefs.textModel
                  : prefs.videoModel
                : keyConnected
                  ? "API Ready"
                  : "Add API key"}
            </p>
          </div>
          <Film className="h-3.5 w-3.5 shrink-0 text-[#fcac20]/80" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="studio-grid-bg flex h-dvh overflow-hidden bg-[#090814] text-[#f4f5fc]">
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

      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-indigo-200/10 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 border-r border-indigo-200/10 shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Minimal Window Titlebar */}
        <header className="relative z-20 shrink-0 border-b border-indigo-200/10 bg-[#0b0a1a]/85 backdrop-blur-xl">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#fcac20]/40 to-transparent" />
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100 hover:bg-white/10 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </button>

              {view === "projects" ? (
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-white sm:text-base">
                    Projects Hub
                  </h2>
                </div>
              ) : view === "tools" ? (
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="truncate text-sm font-bold text-white sm:text-base">
                    Studio Tools
                  </h2>
                  <span className="hidden rounded-md border border-[#fcac20]/30 bg-[#fcac20]/10 px-1.5 py-0.5 text-[10px] font-medium capitalize text-[#fcac20] sm:inline-flex">
                    {toolsTab}
                  </span>
                </div>
              ) : activeProject ? (
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="truncate text-sm font-bold text-white sm:text-base">
                    {activeProject.title}
                  </h2>
                  <span className="hidden shrink-0 rounded-md border border-indigo-200/15 bg-[#121028] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200/80 sm:inline-flex">
                    {activeProject.aspectRatio}
                  </span>
                  <span className="hidden shrink-0 rounded-md border border-[#fcac20]/30 bg-[#fcac20]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#fcac20] md:inline-flex">
                    {getStyle(activeProject.styleBible.preset).label}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {view === "studio" && activeProject && isPro && (
                <span
                  className="hidden rounded-lg border border-indigo-200/10 bg-[#121028] px-2.5 py-1 font-mono text-[11px] text-[#fcac20]/90 md:inline-flex"
                  title="Estimated cumulative project spend"
                >
                  {formatUsd(sumProjectSpend(activeProject.spendLedger))}
                </span>
              )}

              {view === "studio" && activeProject && (
                <>
                  <button
                    onClick={() =>
                      setProjectModal({
                        open: true,
                        mode: "edit",
                        targetId: activeProject.id,
                      })
                    }
                    className="rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100/80 transition hover:bg-white/10"
                    title="Edit project & Style Bible"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>
                  {isPro && (
                    <button
                      onClick={() => handleExportProjectJson(activeProject)}
                      className="hidden rounded-lg border border-indigo-200/10 bg-white/[0.04] p-1.5 text-indigo-100/80 transition hover:bg-white/10 sm:inline-flex"
                      title="Export project JSON backup"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  )}
                </>
              )}

              {view === "projects" ? (
                <button
                  onClick={() => setProjectModal({ open: true, mode: "create" })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#fcac20] px-3 py-1.5 text-xs font-bold text-[#141130] transition hover:brightness-105"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New Project</span>
                </button>
              ) : view === "tools" ? (
                activeProject && (
                  <button
                    onClick={() => setView("studio")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to Studio</span>
                  </button>
                )
              ) : (
                nextStage && (
                  <button
                    onClick={() => setStage(nextStage.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#fcac20] px-3 py-1.5 text-xs font-bold text-[#141130] transition hover:brightness-105"
                  >
                    <span className="hidden sm:inline">Next:</span>
                    <span>{nextStage.shortLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 short:py-4">
          <div className="mx-auto max-w-6xl 2xl:max-w-[1560px]">
            {hydrated && view === "projects" && (
              <ProjectsHub
                projects={projects}
                activeProjectId={activeProjectId}
                isPro={isPro}
                onOpenProject={handleOpenProject}
                onCreateBlank={() => setProjectModal({ open: true, mode: "create" })}
                onCreateFromTemplate={handleCreateFromTemplate}
                onEditProject={(id) => setProjectModal({ open: true, mode: "edit", targetId: id })}
                onDuplicateProject={handleDuplicateProject}
                onExportProject={handleExportProjectJson}
                onDeleteProject={handleDeleteProjectById}
                onImportClick={() => importRef.current?.click()}
                onLoadDemo={handleLoadDemoProject}
                storyBox={
                  <StoryBox
                    text={storyText}
                    onTextChange={setStoryText}
                    prefs={prefs}
                    keyConnected={keyConnected && prefs.validationStatus !== "invalid"}
                    onOpenSettings={() => openTools("settings")}
                    onProjectReady={handleStoryReady}
                  />
                }
              />
            )}

            {hydrated && view === "tools" && (
              <StudioToolsPage
                tab={toolsTab}
                onChangeTab={setToolsTab}
                project={activeProject}
                prefs={prefs}
                hasEnvKey={hasEnvKey}
                onChangePrefs={handleUpdatePrefs}
                onUpdateProject={handleUpdateProject}
              />
            )}

            {hydrated && view === "studio" && activeProject && (
              <>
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
                    onOpenAssetLibrary={() => openTools("assets")}
                    onNextStage={() => setStage("generate")}
                  />
                )}

                {stage === "generate" && (
                  <Stage3Generate
                    project={activeProject}
                    prefs={prefs}
                    onUpdateProject={handleUpdateProject}
                    onNextStage={() => setStage("preview")}
                    autoStart={autoMakeId === activeProject.id}
                    onAutoStarted={() => setAutoMakeId(undefined)}
                    onAutoFinished={() => handleAutoFinished(activeProject.id)}
                  />
                )}

                {stage === "preview" && (
                  <Stage4Preview
                    project={activeProject}
                    prefs={prefs}
                    onUpdateProject={handleUpdateProject}
                  />
                )}
              </>
            )}
          </div>
        </main>

        {/* Guided Bottom Action Bar (Studio Stages Only) */}
        {hydrated && view === "studio" && activeProject && (
          <div className="shrink-0 border-t border-indigo-200/10 bg-[#0d0b1f]/95 px-4 py-2.5 backdrop-blur sm:px-6 short:py-1.5">
            <div className="mx-auto flex max-w-6xl items-center 2xl:max-w-[1560px] justify-between gap-3">
              <button
                onClick={() => (prevStage ? setStage(prevStage.id) : setView("projects"))}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-indigo-100/85 transition hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{prevStage ? prevStage.shortLabel : "Projects"}</span>
              </button>

              <p className="hidden truncate text-center text-xs text-indigo-200/65 md:block">
                {guidedHint}
              </p>

              {nextStage ? (
                <button
                  onClick={() => setStage(nextStage.id)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#fcac20] px-3.5 py-1.5 text-xs font-bold text-[#141130] shadow shadow-[#fcac20]/15 transition hover:brightness-105"
                >
                  <span>Next: {nextStage.label}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  onClick={() => setView("projects")}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>All Projects</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Slim Software Status Bar */}
        <footer className="shrink-0 border-t border-indigo-200/10 bg-[#090816]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1 text-[10px] text-indigo-200/50 sm:px-6">
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#fcac20]" />
              <span className="font-semibold tracking-wide text-indigo-100/80">
                Kissa <span className="text-[#fcac20]">Ghar</span>
              </span>
              <span className="font-mono text-indigo-200/35">v0.1.0</span>
              <span className="hidden text-indigo-200/25 sm:inline">|</span>
              <span className="hidden uppercase tracking-wider text-indigo-200/45 sm:inline">
                {isPro ? "Pro" : "Easy"} UI
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setShortcutsOpen(true)}
                className="hidden items-center gap-1 transition hover:text-[#fcac20] sm:inline-flex"
              >
                <Keyboard className="h-3 w-3" />
                <span>Shortcuts (?)</span>
              </button>
              <span className="hidden items-center gap-1 sm:inline-flex">
                <HardDrive className="h-3 w-3 text-indigo-200/40" />
                <span className="font-mono">Local workspace</span>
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
                    ? "API error"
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
      </div>

      {/* Modals (Unique Keys) */}
      <ProjectModal
        key={
          projectModal.open
            ? `project-${projectModal.mode}-${modalTargetProject?.id ?? projectModal.template?.id ?? "new"}`
            : "project-closed"
        }
        open={projectModal.open}
        mode={projectModal.mode}
        initial={modalTargetProject}
        template={projectModal.template}
        onClose={() => setProjectModal({ open: false, mode: "create" })}
        onSave={handleSaveProjectModal}
      />

      <ShortcutsModal
        key="shortcuts-modal"
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}
