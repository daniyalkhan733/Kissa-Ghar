# Kissa Ghar — Technical Architecture & Generation Pipelines

> Complete engineering reference for how **Kissa Ghar** (`kissa-ghar` v0.1.0) plans scripts, builds visual assets, synthesizes voiceovers and procedural SFX/ambience, renders animated clips (Free Tier & Paid Omni), stitches final videos, and persists media.

---

## 1. High-Level System Architecture

Kissa Ghar is a **Next.js App Router** application designed around a **dual-mode generation engine**:

1. **Free Tier Mode (`generationMode: "free"`, default, `$0.00`):** Uses Gemini Flash text models for scripts & SVG scene art, Gemini Flash TTS for voiceovers (with automatic fallback), and **100% client-side HTML5 Canvas + Web Audio API + MediaRecorder** to animate, lip-sync, mix audio, and encode playable `.webm` clips.
2. **Paid Omni Mode (`generationMode: "omni"`):** Uses **Gemini Omni 1.2 Flash** (`gemini-omni-1.2-flash`) via the asynchronous **Interactions API** (`background: true`, `store: true`) for native AI video + audio generation, multi-turn editing, extension, and upscaling (`360p` / `720p` / `1080p` / `4K`), plus **Nano Banana** image models for raster character turnaround sheets.

```mermaid
flowchart TD
    UI["Next.js 16 + React 19 Client UI\n(4-Stage Studio + Hubs)"]
    API["Next.js API Route Handlers\n(/api/*, maxDuration = 60s)"]
    Gemini["Google Gemini API\n(@google/genai SDK)"]
    Canvas["In-Browser Render Engine\n(Canvas 2D + Web Audio + MediaRecorder)"]
    FFmpeg["Export & Transcode Layer\n(Native MP4 / ffmpeg.wasm / ZIP + CLI Scripts)"]
    Disk["Local Disk Store\n(studio-data/ JSON + Media Files)"]
    IDB["Browser Fallback\n(IndexedDB via idb + localStorage prefs)"]

    UI -->|"x-gemini-api-key header"| API
    API --> Gemini
    UI --> Canvas
    Canvas --> FFmpeg
    UI <-->|"Primary (local)"| Disk
    UI <-->|"Cache & Serverless Fallback"| IDB
```

---

## 2. Core Tech Stack (`package.json`)

| Layer | Technology / Package | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Framework** | `next` (App Router + Turbopack) | `16.5.3` | UI shell, API Route Handlers, serverless compatibility |
| **UI Runtime** | `react` / `react-dom` | `19.3.1` | Interactive 4-stage studio (`babel-plugin-react-compiler`) |
| **Language** | `typescript` | `^5` | End-to-end strict typing across schemas, APIs & renderers |
| **Styling** | `tailwindcss` + `@tailwindcss/turbopack` | `4.3.3` | Responsive studio styling |
| **Icons** | `lucide-react` | `^1.96.0` | UI iconography |
| **AI SDK** | `@google/genai` | `^3.12.0` | Gemini text, structured JSON, TTS (`v1beta`), image & video Interactions API |
| **Validation** | `zod` | `^4.6.7` | Request/response schema validation for all API routes |
| **Browser DB** | `idb` | `^8.0.4` | IndexedDB wrapper (`kissa-ghar-studio`, v2) for blobs, projects & vault |
| **Video Transcode** | `@ffmpeg/ffmpeg` + `@ffmpeg/util` | `^0.13.0` | Single-threaded `ffmpeg.wasm` WebM → H.264/AAC MP4 fallback |
| **Bundling** | `jszip` | `^3.10.2` | One-click project export ZIP (`clips/`, `assets/`, `audio/`, `.srt`, `stitch.sh`, `stitch.ps1`) |

---

## 3. AI Models & Fallback Chains

### 3.1 Text, Script, SVG Art & Critique (`src/lib/gemini.ts`)
- **Default:** `gemini-2.5-flash` (override via `GEMINI_TEXT_MODEL` env var or Settings).
- **Available Options:** `gemini-2.5-flash`, `gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-3.8-flash`.
- **Automatic Fallback (`generateTextWithFallback`):** On transient `503`, `429`, `RESOURCE_EXHAUSTED`, `unavailable`, `high demand`, `overloaded`, or `not found`, waits `600ms` and cycles through:
  ```text
  primaryModel → gemini-2.5-flash → gemini-3.5-flash-lite → gemini-3.5-flash → gemini-3.8-flash
  ```
- **JSON Safety:** Uses `responseMimeType: "application/json"` + Gemini `responseSchema` (`Type.OBJECT`), stripped defensively with `parseJsonLoose()` and validated against Zod schemas.

### 3.2 Voiceover / TTS (`src/app/api/audio/tts/route.ts`)
- **Endpoint Version:** Explicitly uses `httpOptions: { apiVersion: "v1beta" }` (required for `speechConfig`).
- **Model Fallback Lineup:**
  1. `gemini-3.8-flash-tts` *(supports `speechMetadata: { style }`)*
  2. `gemini-3.8-flash-lite-tts` *(supports `speechMetadata: { style }`)*
  3. `gemini-2.5-flash-preview-tts` *(fallback; retires Jan 30, 2027)*
- **Available Voices (`TTS_VOICE_OPTIONS`):**
  - `Kore` — Warm Storyteller *(default)*
  - `Aoede` — Gentle / Female Lead / HR
  - `Charon` — Boss / Deep Authority (`Lalaji`, `Manager`, `Dr. Doom`)
  - `Puck` — Fresher / Energetic Comic
  - `Fenrir` — Senior / Bold Satire (`Purana Khiladi`)
- **Quota Handling:** Tracks per-model `429` / `PerDay` exhaustion and parses `retryDelay` & `quotaValue` to surface reset time accurately. Free-tier daily TTS limit is reported as `10/day per model`.

### 3.3 Video Generation — Paid Omni Mode (`src/lib/constants.ts`, `/api/video/*`)
- **Default:** `gemini-omni-1.2-flash` (override via `GEMINI_VIDEO_MODEL`).
- **Published Cost Estimator Rates (`VIDEO_RATE_PER_SEC`, video + native audio):**
  - `360p` (Draft): `$0.0232 / sec`
  - `720p` (Standard): `$0.0695 / sec`
  - `1080p` (HD Final): `$0.1043 / sec`
  - `4k` (Cinema): `$0.2085 / sec`

### 3.4 Image / Asset Generation — Paid Omni Mode (`/api/assets/generate`)
- **Default:** `gemini-nano-banana-3` (override via `GEMINI_IMAGE_MODEL`).
- **Alternatives:** `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`.
- Tries `ai.interactions.create(...)` first; falls back to `ai.models.generateContent` with `responseModalities: ["IMAGE"]`.

---

## 4. Audio Generation & Mixing Pipeline

Audio in Kissa Ghar combines **AI Voiceover TTS**, **procedural Web Audio API synthesis**, **RMS frame-level lip-sync**, and **real-time Web Audio bus mixing**.

### 4.1 Voiceover Synthesis (`/api/audio/tts`)
1. Sends **clean spoken dialogue only** in `text` (tone/delivery instructions are never placed in `text` because Gemini TTS reads `text` verbatim; `3.8` models receive delivery style via `speechMetadata.style`).
2. Receives raw audio bytes (`audio/L16;rate=24000` PCM by default).
3. If the MIME type is not already `wav`/`mp3`/`mpeg`/`ogg`, **`wrapPcmAsWav()`** prepends a standard **44-byte RIFF/WAV header** (16-bit signed little-endian PCM, mono, parsed sample rate default `24000 Hz`).
4. Returns `{ base64, mimeType: "audio/wav", voiceName }` to the browser, where it can be stored as a `Blob` under `scenevo:<id>` or `vo:<projectId>`.

### 4.2 Procedural Ambient Soundscape (`src/lib/freeRender.ts`)
Zero external audio files are required for Free Tier scenes. `scheduleAmbientBed()` synthesizes scene-matched beds inside an `AudioContext` routed to `MediaStreamAudioDestinationNode`:
- **Rain:** Filtered white noise (`bandpass` at `1400 Hz`, `Q: 0.6`, soft pink-smoothed buffer).
- **Snow / Wind:** Low-passed noise (`lowpass` at `420 Hz`).
- **Cinematic Drone Pad:** 3 layered sine oscillators low-passed at `480 Hz` (`embers`: A open fifth `[110, 164.81, 220] Hz`; `rain`: moody `[130.81, 196, 246.94] Hz`; default: dreamy D `[146.83, 220, 293.66] Hz`).
- **Magic Chimes:** Triangle-wave notes (`[587.33, 659.25, 880, 783.99, 523.25] Hz`) for `fireflies` / `dust` scenes.
- **Auto-Ducking:** Master ambient gain automatically ducks from `0.28` down to `0.14` whenever a voiceover buffer is present.

### 4.3 Sitcom Ambience & Deterministic Lip-Sync (`src/lib/sitcomRenderer.ts`)
- **Office Bed (`scheduleOfficeAmbience`):** Subtle low-passed AC hum (`320 Hz`) + comedic triangle-wave pizzicato bass plucks (`[146.83, 196.0, 174.61, 130.81] Hz` every `0.95s`), ducked from `0.18` to `0.09` under VO.
- **Exact Frame-Level Lip-Sync (`buildLipSyncEnvelope`):**
  1. Decodes the TTS `AudioBuffer` via `audioCtx.decodeAudioData(...)`.
  2. Slices channel 0 into chunks matching `sampleRate / 24fps` starting at the `0.2s` VO offset.
  3. Computes RMS energy per frame, normalizes against peak loudness (`* 1.45`), and applies exponential smoothing (`prev * 0.35 + norm * 0.65`) for natural cartoon mouth/vent movement with zero drift.
  4. Automatically extends clip duration (`Math.max(durationSec, voBuffer.duration + 0.55)`) so narration never clips mid-sentence.

### 4.4 Full-Video Audio Bus (`src/lib/exportFullVideo.ts`)
During final stitching, every playable `<video>` element and optional project-wide `bgmTrack` (looped) / `voiceoverTrack` is routed via `createMediaElementSource()` → per-scene `GainNode` (honoring `nativeAudioMuted` & `nativeAudioVolume`) → `audioDest` (`MediaStreamAudioDestinationNode`) merged straight into `MediaRecorder`.

---

## 5. Video Generation & Rendering Pipelines

Kissa Ghar supports **three distinct video creation engines**, selected automatically by mode and style preset:

### Pipeline A — Free-Tier Illustrated Motion (`freeRender.ts` + `/api/video/free-scene`)
```mermaid
flowchart LR
    A["Scene Prompt +\nStyle Bible"] --> B["/api/video/free-scene\n(Gemini Flash JSON)"]
    B --> C["Sanitized Layered SVG\n+ camera + particles + accentColor"]
    C --> D["HTML5 Canvas 2D\n(24fps Ken Burns + Particles\n+ Vignette + Fade)"]
    E["Optional TTS WAV\n+ Web Audio Ambient Bed"] --> F["MediaRecorder\n(VP9/VP8 + Opus .webm)"]
    D --> F
```
- **SVG Security:** `sanitizeSvg()` strips `<script>`, inline `on*` handlers, and `javascript:` `href` attributes. Falls back to a clean gradient SVG if generation fails.
- **Camera Modes:** `zoom-in`, `zoom-out`, `pan-left`, `pan-right`, `tilt-up`, `tilt-down`, `drift` (cosine-eased).
- **Particle Systems:** `fireflies`, `rain`, `embers`, `snow`, `dust`, `none`.
- **Output Dimensions (`getDimensions`):** Short side scales as `360p → 360px`, `720p → 540px`, `1080p → 720px`, `4k → 1080px` at `24fps` (`900 kbps` at `360p`, `2 Mbps` higher).

### Pipeline B — Free-Tier Articulated 2D Sitcom (`src/lib/sitcomRenderer.ts`)
Used when `styleBible.preset === "office-sitcom"`. Draws everything procedurally on Canvas 2D at `24fps`:
- **Built-in Character Rigs (`SitcomCharacterId`):** `lalaji`, `doom`, `fresher`, `senior`, `hr`.
- **Active-Speaker Spotlight Trick:** Speaking character gets a vivid radial glow + talking bounce + lip-sync mouth/mask-vent animation + gesturing arm; listener renders desaturated/dimmed (`grayscale(38%) brightness(0.76)`).
- **Environment:** Modular Indian corporate office with venetian blinds, rotating witty posters (*WE ARE FAMILY = SUNDAY WORK*, *MAX HIKE: 3%*, *PROFIT: ₹0.00*), 7:45 PM overtime clock with sweeping second hand, animated Excel laptop chart, and steaming chai cup.
- **Moods & FX:** `smug`, `shocked`, `angry`, `panicked`, `deadpan`, `happy` driving eye size, eyebrow tilt, sweat drops, camera punch-in shake, and pop-in reaction emojis.
- **Overlays (composited at export in `exportFullVideo.ts`):** Emerald top pill banner (`#16a34a`), dark slate HUD gag card (`rgba(20,26,36,0.9)` + `#38bdf8` border + `#facc15` badge), and 4-word yellow karaoke captions (`#FFD000` active word with heavy black stroke).

### Pipeline C — Paid Gemini Omni Interactions API (`/api/video/generate`, `/edit`, `/status`)
```mermaid
sequenceDiagram
    participant UI as Browser Queue (1-2 concurrent)
    participant Gen as POST /api/video/generate
    participant Stat as POST /api/video/status
    participant Edit as POST /api/video/edit
    participant API as Gemini Interactions API

    UI->>Gen: prompt, duration(3-15s), res, refs(≤6), start/end frames
    Gen->>API: interactions.create(background: true, store: true)
    API-->>Gen: interactionId (status: in_progress)
    Gen-->>UI: interactionId
    loop Poll until completed
        UI->>Stat: interactionId
        Stat->>API: interactions.get(interactionId)
        API-->>Stat: video base64 OR video.uri (proxied server-side)
    end
    UI->>Edit: previousInteractionId + mode (edit | extend | upscale)
    Edit->>API: interactions.create(previous_interaction_id)
```
- **Multimodal Continuity:** Supports up to **6 raster reference images** (`png/jpeg/webp/gif/bmp/heic/heif/tiff`) plus optional `startFrame` / `endFrame` interpolation (clamped to `3–10s`). Note: non-raster SVGs are filtered out before calling Omni.
- **Multi-Turn Branching:** Every take retains its `interactionId` and `parentTakeId` to form a version history edit tree (supporting A/B synced comparison + prompt diff in `ABCompareModal.tsx`).
- **Async Non-Blocking Design:** `background: true` keeps route execution well inside serverless timeouts (`maxDuration = 60`). If Gemini returns a remote `video.uri`, `/api/video/status` proxies it server-side appending the API key so keys are never leaked in client URLs.

---

## 6. Final Stitching & Export Architecture

Kissa Ghar provides **three export paths** in Stage 4:

1. **In-Browser Fast Stitch (`src/lib/exportFullVideo.ts`)**
   - Plays each starred take on an offscreen `<canvas>` at `24fps` (`2.8 Mbps`), applying non-destructive `trimStartSec` / `trimEndSec`, `cut` or `crossfade` (`0.35s` fade), audio mixing, sitcom banners/HUD cards, and optional burned-in captions (`karaoke` or standard).
   - **Native MP4 Fast Path:** Checks `MediaRecorder.isTypeSupported(...)` for H.264/AAC MP4 first — if supported by the browser, exports `.mp4` instantly with zero WASM wait.
   - **FFmpeg WASM Fallback:** Otherwise records `.webm` and transcodes in-browser using single-threaded **`@ffmpeg/core@0.12.6`** loaded from `unpkg.com` (`libx264 -preset ultrafast -tune zerolatency -crf 26 -r 24 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart`) — no COOP/COEP `SharedArrayBuffer` headers required. Gracefully falls back to downloading `.webm` if WASM fails.
2. **Individual Downloads:** Per-scene `.mp4`/`.webm`, `script.md`, `project.json` (`schema: "kissa-ghar-project-v2"`), `captions.srt`, and `captions.vtt`.
3. **One-Click ZIP Bundle (`src/lib/ffmpeg.ts` + `JSZip`)**
   - Packs `project.json`, `script.md`, `captions.srt`, `captions.vtt`, `clips/`, `assets/`, `audio/`, `README-EXPORT.txt`, plus ready-to-run **`stitch.sh`** (macOS/Linux) and **`stitch.ps1`** (Windows PowerShell) scripts honoring every trim point, audio level/mute, and optional `subtitles=captions.srt` burn-in.

---

## 7. Complete API Route Inventory

| Route | Method(s) | Purpose | Key Input / Model |
| :--- | :--- | :--- | :--- |
| `/api/validate` | `POST` | Live Gemini API key validation | `x-gemini-api-key` or `GEMINI_API_KEY` |
| `/api/script` | `POST` | Generate 4–10 scene storyboard (or Hinglish sitcom) | `ScriptRequestSchema` → Flash JSON |
| `/api/critique` | `POST` | AI Director critique (hook, pacing, continuity, audio) | `CritiqueRequestSchema` → Flash JSON |
| `/api/refine` | `POST` | Optimize a scene's prompt with Style Bible + assets | `RefineRequestSchema` → Flash |
| `/api/assets/generate` | `POST` | Generate character/location/prop art | Free: Flash SVG · Omni: Nano Banana |
| `/api/assets/enhance` | `POST` | Enhance asset description/prompt | Gemini Flash |
| `/api/audio/tts` | `POST` | Text-to-Speech narration (`audio/wav` wrapped) | `gemini-3.8-flash-tts` fallback chain |
| `/api/video/free-scene` | `POST` | Generate/edit layered SVG + motion metadata | `FreeSceneRequestSchema` → Flash JSON |
| `/api/video/generate` | `POST` | Start async Omni video generation job | `gemini-omni-1.2-flash` (`background: true`) |
| `/api/video/edit` | `POST` | Multi-turn edit, extend (`+3–10s`), or upscale | `previous_interaction_id` |
| `/api/video/status` | `POST` | Poll async interaction & proxy URI bytes | `ai.interactions.get(interactionId)` |
| `/api/storage/projects` | `GET`/`POST`/`DELETE` | CRUD local JSON projects in `studio-data/projects/` | `sanitizeId()` path guard |
| `/api/storage/media` | `GET`/`POST`/`DELETE` | Binary media storage (clips, assets, audio) | Multipart `FormData` + key prefix map |
| `/api/storage/vault` | `GET`/`POST`/`DELETE` | Global reusable Character Vault (`characters.json`) | Local disk + IDB sync |
| `/api/storage/world` | `GET`/`POST`/`DELETE` | Global reusable World Bible (`world.json`) | Locations, props, style refs |

---

## 8. Persistence & Storage Architecture (`diskStore.ts` + `storage.ts`)

Kissa Ghar uses a **local-disk-first, IndexedDB-fallback** hybrid storage layer to avoid the ~5 MB `localStorage` quota crash:

### 8.1 On-Disk Layout (`studio-data/`, gitignored)
```text
studio-data/
├── projects/     # <projectId>.json
├── vault/
│   ├── characters.json
│   ├── world.json
│   ├── images/   # vault:<id>.<ext>
│   └── world/    # world:<id>.<ext>
└── media/
    ├── assets/   # asset:<id>.<ext>
    ├── takes/    # take:<id>.<webm|mp4>
    └── audio/    # vo-<projectId>.*, bgm-<projectId>.*, scenevo:<id>.*
```
- **Auto-Migration:** On first load when local disk storage responds, `loadAllProjects()` automatically migrates existing browser IndexedDB projects and blobs into `studio-data/`.
- **Path-Traversal Guard:** `sanitizeId()` strips everything outside `[a-zA-Z0-9_-]`.

### 8.2 Browser Storage (`idb` + `localStorage`)
- **IndexedDB (`kissa-ghar-studio`, v2):** Three object stores: `projects` (indexed by `by-updated`), `vault` (indexed by `by-updated`), and `blobs` (keyed by prefix strings like `take:<id>`, `asset:<id>`, `vo:<id>`, `bgm:<id>`). Used as cache locally and primary store on read-only serverless deployments (e.g., Vercel).
- **`localStorage`:** Stores only lightweight preferences (`kissa_ghar_prefs_v1`, `kissa_ghar_demo_seeded_v1`, and World Bible fallback `kissa_ghar_world_v1`).

---

## 9. Security, BYOK Key Flow & Environment Variables

- **Zero Key Leakage:** User Gemini API keys are stored only in browser `localStorage` (`StudioPreferences.apiKey`), sent per request in the **`x-gemini-api-key`** HTTP header, never committed to `studio-data/`, and **stripped/omitted** from exported project JSON/ZIP files.
- **Fallback Env Vars (`.env.local`):**
  ```env
  GEMINI_API_KEY=your_gemini_api_key_here
  # Optional overrides:
  # GEMINI_TEXT_MODEL=gemini-3.8-flash
  # GEMINI_VIDEO_MODEL=gemini-omni-1.2-flash
  # GEMINI_IMAGE_MODEL=gemini-nano-banana-3
  ```
- **Key Resolution Order (`resolveApiKey`):** `x-gemini-api-key` header → `process.env.GEMINI_API_KEY` → error.
- **SVG Hardening:** All AI-generated SVGs pass through `sanitizeSvg()` before rendering/storing.

---

## 10. UI Studio Map (`src/components/`)

| Stage / Screen | Main Components | Responsibility |
| :--- | :--- | :--- |
| **Hub & Navigation** | `ProjectsHub.tsx`, `BrandSplash.tsx`, `ProjectModal.tsx` | Templates (`Office Sitcom`, `Folk Tale`, `Mystery Reel`, `Promo`), project CRUD, import/export |
| **Stage 1 — Script** | `Stage1Script.tsx` | AI Director structured storyboard, Hinglish sitcom mode, Director Critique |
| **Stage 2 — Assets** | `Stage2Assets.tsx`, `AssetLibraryDrawer.tsx` | Reference library (up to 6/scene), SVG/image generation, start/end frames, last-frame canvas extraction |
| **Stage 3 — Generate** | `Stage3Generate.tsx`, `ABCompareModal.tsx` | Concurrency queue (`1–2`), pause/resume, free vs Omni render, multi-turn edit tree, A/B diff |
| **Stage 4 — Preview** | `Stage4Preview.tsx` | Horizontal timeline, non-destructive trim, audio ducking/mute, karaoke captions, MP4/WebM/ZIP export |
| **Utilities** | `StudioSettingsPage.tsx`, `SettingsDrawer.tsx`, `StudioToolsPage.tsx`, `UsageModal.tsx`, `ShortcutsModal.tsx`, `ToastProvider.tsx` | BYOK key validator, model & TTS voice selection, Character Vault / World Bible managers, spend ledger |

---

## 11. Deployment Notes & Known Constraints

- **Vercel / Serverless Hosting:**
  - Paid video routes use `background: true` + client polling to avoid gateway timeouts (`maxDuration = 60`).
  - Read-only serverless filesystems automatically fall back to **IndexedDB** (`diskAvailable = false`).
  - Large inline `1080p`/`4K` base64 video payloads can hit Vercel Hobby's ~`4.5 MB` response body cap; local runtime or URI/object storage is recommended for high-resolution exports.
- **Browser Rendering Requirements:**
  - Canvas + `MediaRecorder` + `AudioContext` encoding (Free Tier clips & in-browser stitching) requires a modern desktop browser (Chrome/Edge recommended for native VP9/Opus or H.264/AAC MP4 recording).
  - If a browser lacks native MP4 recording, `ffmpeg.wasm` fetches `@ffmpeg/core@0.12.6` from `unpkg.com` on first transcode — requiring internet access (or falling back to `.webm` / local `stitch.sh` / `stitch.ps1`).
- **Free Tier Quotas:** Gemini TTS free tier enforces daily request limits (`~10/day per model`), which Kissa Ghar mitigates across its 3-model TTS fallback lineup.
