"use client";

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { FileText, KeyRound, Loader2, Palette, Sparkles, Wand2, X } from "lucide-react";
import { StylePicker } from "@/components/StylePicker";
import { useToast } from "@/components/ToastProvider";
import { getStyle } from "@/lib/constants";
import type { AspectRatio, GlobalCharacter, Project, StudioPreferences, StylePreset } from "@/lib/schemas";
import { buildStoryProject, draftStory, matchVault, understandStory } from "@/lib/storyBuilder";
import { directStory, totalSeconds } from "@/lib/storyDirector";
import { loadVaultCharacters } from "@/lib/storage";

const FORMAT_LABELS = { script: "Script", chat: "Chat", scenes: "Scene list", story: "Story", idea: "Idea" } as const;
const LENGTHS = [15, 30, 45, 60, 90, 120];
const MAX_CHARS = 40000;
/** The free Gemini voice makes about three lines a minute */
const SECONDS_PER_VOICE = 20;

const EXAMPLES: Array<{ label: string; text: string }> = [
  {
    label: "Script",
    text: `Title: The Last Samosa
Setting: An office pantry

Raj: Who ate the last samosa?!
Neha (chewing): What samosa?
Raj: The one with my NAME on it!
Everyone goes silent.
Neha: Oh... I thought it was a brand.`,
  },
  {
    label: "Story",
    text: `Once upon a time, a little girl named Tara found a talking crow in the forest. "Why are you crying?" asked Tara. "I lost my song," said the crow. Tara smiled and said, "Then let us find it together!"`,
  },
  {
    label: "Chat",
    text: `Rahul: Bhai kal exam hai, kuch padha?
Amit: Exam? Kaunsa exam?? 😂
Rahul: Maths ka! Syllabus dekha bhi hai?
Amit: Challenge accepted!`,
  },
  { label: "Idea", text: "A lazy cat becomes the king of a block city and bans Mondays, 30 seconds, funny" },
];

interface StoryBoxProps {
  /** Kept by the page, so a trip to Settings does not lose the story */
  text: string;
  onTextChange: (text: string) => void;
  prefs: StudioPreferences;
  keyConnected: boolean;
  onOpenSettings: () => void;
  onProjectReady: (project: Project, options: { makeClips: boolean }) => Promise<void>;
}

const selectClass =
  "rounded-lg border border-indigo-200/15 bg-[#0d0b20] px-2.5 py-2 text-xs text-indigo-50 focus:border-[#fcac20]/60 focus:outline-none";

export function StoryBox({ text, onTextChange: setText, prefs, keyConnected, onOpenSettings, onProjectReady }: StoryBoxProps) {
  const { pushToast } = useToast();
  const [preset, setPreset] = useState<StylePreset | undefined>();
  const [pickingStyle, setPickingStyle] = useState(false);
  const [length, setLength] = useState<number | undefined>();
  const [aspectRatio, setAspectRatio] = useState<AspectRatio | undefined>();
  const [makeClips, setMakeClips] = useState(true);
  const [vault, setVault] = useState<GlobalCharacter[]>([]);
  const [skipVault, setSkipVault] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    loadVaultCharacters()
      .then((list) => alive && setVault(list))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const free = prefs.generationMode === "free";
  const steady = useDeferredValue(text);
  const reading = useMemo(() => {
    if (steady.trim().length < 3) return null;
    const { story, direction } = understandStory(steady, { preset, targetSec: length, aspectRatio });
    if (!story.shots.some((s) => /[\p{L}\p{N}]/u.test(`${s.text}${s.direction}`))) return null;
    const draft = directStory(story, direction, { targetSec: length ?? story.durationSec, everything: steady });
    return {
      story,
      direction,
      seconds: totalSeconds(draft),
      shots: draft.shots.length,
      wanted: length ?? story.durationSec,
      voices: draft.shots.filter((s) => s.line).length,
      saved: matchVault(story.characters.map((c) => c.name), vault),
    };
  }, [steady, preset, length, aspectRatio, vault]);

  const usedVault = reading?.saved.filter((v) => !skipVault.includes(v.id)) ?? [];
  // Without a key the words are staged exactly as written, so a bare idea stays very short
  const needsWriter = Boolean(reading && !keyConnected && reading.story.format === "idea");
  const runsLong = Boolean(reading?.wanted && reading.seconds > reading.wanted + 3 && !(keyConnected && reading.story.format !== "script" && reading.story.format !== "chat"));

  const openFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 400_000 || /\.(docx?|pdf|rtf|odt)$/i.test(file.name)) {
      pushToast({ kind: "error", title: "That file cannot be opened here", message: "Use a plain text file such as .txt, .md, .srt or .fountain, or copy and paste the text." });
      return;
    }
    setText((await file.text()).slice(0, MAX_CHARS));
  };

  const handleMake = async () => {
    if (busy || !reading) return;
    setBusy(keyConnected ? "Gemini is directing your story. This can take up to a minute" : "Reading your story");
    // Lets the button show its new state before the drawing work starts
    await new Promise((r) => setTimeout(r, 30));
    try {
      const chosenVault = vault.filter((v) => !skipVault.includes(v.id));
      const { draft, direction, note } = await draftStory({
        raw: text,
        choices: { preset, targetSec: length, aspectRatio },
        vault: chosenVault,
        prefs,
        useAi: keyConnected,
      });
      const project = await buildStoryProject({ raw: text, draft, aspectRatio: direction.aspectRatio, vault: chosenVault, onProgress: setBusy });
      if (note) pushToast({ kind: "info", title: "About your story", message: note });
      await onProjectReady(project, { makeClips: makeClips && free });
    } catch (err) {
      pushToast({ kind: "error", title: "The story could not be made", message: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setBusy("");
    }
  };

  const clipMinutes = reading && keyConnected && (prefs.enableFreeVoiceover ?? true) && reading.voices > 1 ? Math.ceil((reading.voices * SECONDS_PER_VOICE) / 60) : 0;

  return (
    <section aria-labelledby="story-box-title" className="rounded-2xl border border-[#fcac20]/25 bg-gradient-to-br from-[#16133a] via-[#100e26] to-[#0c0a1d] p-5 sm:p-7 short:px-6 short:py-4">
      <h2 id="story-box-title" className="text-xl font-bold tracking-tight text-white sm:text-2xl short:text-xl">
        What story are we making today?
      </h2>
      <p className="mt-1 max-w-4xl text-xs leading-relaxed text-indigo-200/70 sm:text-sm short:mt-0.5 short:text-xs">
        Paste a script, chat, scene list, story or idea in any language. You get a finished cast, staged shots and a matching animation style.
      </p>

      <div className="relative mt-4 short:mt-2.5">
        <label htmlFor="story-input" className="sr-only">
          Your story
        </label>
        <textarea
          id="story-input"
          value={text}
          maxLength={MAX_CHARS}
          disabled={Boolean(busy)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleMake();
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            openFile(e.dataTransfer.files[0]);
          }}
          rows={text.length > 400 ? 14 : 7}
          placeholder={"Boss: Why are you late?\nRaju (sleepy): Sir, traffic... in my dream.\n\nor simply: a shy robot learns to dance at an Indian wedding"}
          className={`block w-full resize-y rounded-xl border border-indigo-200/15 bg-[#0a0819] p-4 pr-11 text-sm leading-relaxed text-white placeholder:text-indigo-200/35 focus:border-[#fcac20]/60 focus:outline-none disabled:opacity-60 short:py-3 ${
            text.length > 400 ? "short:h-52" : "short:h-[7.5rem]"
          }`}
        />
        {text && !busy && (
          <button type="button" aria-label="Clear the story" onClick={() => setText("")} className="absolute right-3 top-3 rounded-md p-1 text-indigo-200/60 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {!text && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-indigo-200/60">
          Try an example:
          {EXAMPLES.map((ex) => (
            <button key={ex.label} type="button" onClick={() => setText(ex.text)} className="rounded-full border border-indigo-200/15 px-2.5 py-1 text-indigo-100 transition hover:border-[#fcac20]/50 hover:text-[#fcac20]">
              {ex.label}
            </button>
          ))}
        </div>
      )}

      {reading && (
        <div className="mt-3 space-y-2 rounded-xl border border-indigo-200/10 bg-black/25 p-3.5 text-xs text-indigo-100" aria-live="polite">
          <p data-testid="story-reading">
            <strong className="text-white">{FORMAT_LABELS[reading.story.format]}</strong>
            {reading.story.format === "idea" && keyConnected
              ? ". Gemini will write the scenes and dialogue."
              : `, ${reading.shots} shot${reading.shots === 1 ? "" : "s"}, about ${Math.round(reading.seconds)} seconds. `}
            {reading.story.characters.length > 0 && (
              <>
                {" "}
                Characters: <span className="text-white">{reading.story.characters.map((c) => c.name).join(", ")}</span>.
              </>
            )}
          </p>
          <p>
            Style: <strong className="text-[#fcac20]">{getStyle(reading.direction.preset).label}</strong>
            {reading.direction.asked || !keyConnected ? `, because ${reading.direction.asked ? reading.direction.reason : `this looks like ${reading.direction.reason}`}.` : ". Gemini may suggest a better match once it has read the story."}
          </p>
          {reading.saved.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              From your Character Vault:
              {reading.saved.map((v) => {
                const on = !skipVault.includes(v.id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSkipVault((s) => (on ? [...s, v.id] : s.filter((id) => id !== v.id)))}
                    className={`rounded-full border px-2.5 py-0.5 ${on ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-200" : "border-indigo-200/15 text-indigo-200/50 line-through"}`}
                  >
                    {v.name}
                  </button>
                );
              })}
              <span className="text-indigo-200/50">{usedVault.length ? "Same face and voice as before. Click to turn off." : "Turned off, so new looks will be made."}</span>
            </div>
          )}
          {runsLong && (
            <p className="text-amber-200">
              Your words need about {Math.round(reading.seconds)} seconds, which is longer than the {reading.wanted} seconds asked for. Every line is kept.
            </p>
          )}
          {reading.story.leftOut > 0 && (
            <p className="text-amber-200">
              This is longer than one episode. The first {reading.story.shots.length} moments are used and the last {reading.story.leftOut} are left out. Paste the rest again as the next episode.
            </p>
          )}
          {needsWriter && (
            <p className="text-amber-200">
              This is only an idea, so the video will be very short. Add a free Gemini key and the full story and dialogue will be written for you.
            </p>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-3 short:mt-2.5">
        <div className="text-[11px] text-indigo-200/60">
          <span className="mb-1 block">Animation style</span>
          <button type="button" aria-expanded={pickingStyle} onClick={() => setPickingStyle((v) => !v)} className={`${selectClass} inline-flex items-center gap-1.5`}>
            <Palette className="h-3.5 w-3.5 text-[#fcac20]" />
            {preset ? getStyle(preset).label : "Auto (fits the story)"}
          </button>
        </div>
        <label className="text-[11px] text-indigo-200/60">
          <span className="mb-1 block">Length</span>
          <select value={length ?? ""} onChange={(e) => setLength(e.target.value ? Number(e.target.value) : undefined)} className={selectClass}>
            <option value="">Auto</option>
            {LENGTHS.map((s) => (
              <option key={s} value={s}>
                {s} seconds
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-indigo-200/60">
          <span className="mb-1 block">Shape</span>
          <select value={aspectRatio ?? ""} onChange={(e) => setAspectRatio((e.target.value || undefined) as AspectRatio | undefined)} className={selectClass}>
            <option value="">Auto</option>
            <option value="9:16">Tall 9:16 (Shorts, Reels)</option>
            <option value="16:9">Wide 16:9 (YouTube)</option>
            <option value="1:1">Square 1:1</option>
          </select>
        </label>
        <input ref={fileRef} type="file" accept=".txt,.md,.srt,.fountain,text/plain" className="hidden" onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)} className={`${selectClass} inline-flex items-center gap-1.5`}>
          <FileText className="h-3.5 w-3.5" />
          Open a text file
        </button>

        <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:ml-auto sm:w-auto sm:justify-end">
          {free ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-indigo-100">
              <input type="checkbox" checked={makeClips} onChange={(e) => setMakeClips(e.target.checked)} className="h-4 w-4 accent-[#fcac20]" />
              Make the clips straight away ($0)
            </label>
          ) : (
            <span className="max-w-56 text-[11px] text-indigo-200/60">Paid Omni is on, so clips wait for you to press Generate.</span>
          )}
          <button
            type="button"
            onClick={handleMake}
            disabled={Boolean(busy) || !reading}
            className="inline-flex items-center gap-2 rounded-xl bg-[#fcac20] px-5 py-3 short:py-2.5 text-sm font-bold text-[#141130] shadow-lg shadow-[#fcac20]/20 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {busy ? "Working..." : "Make my video"}
          </button>
        </div>
      </div>

      <div className="mt-2 text-right text-[11px] text-indigo-200/60" role="status">
        {busy ? `${busy}...` : clipMinutes > 1 && makeClips && free ? `Voices are free but limited to about 3 lines a minute, so allow at least ${clipMinutes} minutes.` : ""}
      </div>

      {pickingStyle && (
        <div className="mt-4 rounded-xl border border-indigo-200/10 bg-black/25 p-4">
          <button
            type="button"
            aria-pressed={!preset}
            onClick={() => {
              setPreset(undefined);
              setPickingStyle(false);
            }}
            className={`mb-4 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${!preset ? "border-[#fcac20] bg-[#fcac20]/10 text-[#fcac20]" : "border-white/10 text-indigo-100 hover:border-white/30"}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto: choose the style from the story
          </button>
          <StylePicker
            value={preset ?? ("" as StylePreset)}
            onChange={(next) => {
              setPreset(next);
              setPickingStyle(false);
            }}
          />
        </div>
      )}

      {!keyConnected && (
        <p className="mt-3 flex flex-wrap items-center gap-1.5 border-t short:mt-1 border-indigo-200/10 pt-3 text-[11px] text-indigo-200/65">
          <KeyRound className="hidden h-3.5 w-3.5 text-[#fcac20] sm:block" />
          No Gemini key yet: scripts, chats and stories still work, with music, lip movement and captions but no voices.
          <button type="button" onClick={onOpenSettings} className="font-semibold text-[#fcac20] underline-offset-2 hover:underline">
            Add a free key
          </button>
          for voices and AI-written stories.
        </p>
      )}
    </section>
  );
}
