# Kissa Ghar — AI Animated Story Studio

Plan, generate, refine, upscale, and export AI animated short videos end-to-end using your own Gemini API key and **Gemini Omni 1.2 Flash** (`gemini-omni-1.2-flash`).

Built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Lucide Icons**, **Zod**, **IndexedDB (`idb`)**, **JSZip**, and the official **`@google/genai`** SDK.

---

## Features

- **Security & BYOK Key Management:** Enter & validate your Gemini API key in Settings (green/red live status indicator) or set `GEMINI_API_KEY` in `.env.local` as a server-side fallback. User keys are sent per request via `x-gemini-api-key` to Next.js API Route Handlers and never bundled into project exports.
- **IndexedDB Media Persistence:** All generated MP4 clip `Blob`s, reference images, extracted frames, and audio tracks are stored in **IndexedDB** (avoiding the ~5 MB `localStorage` quota crash). Only lightweight preferences live in `localStorage`.
- **Preloaded Demo Storyboard:** Explore the full 4-stage studio right away with **"The Lantern Weaver of Jaipur"** before adding an API key.
- **4-Stage Guided Workflow:**
  1. **Script & Shot List (AI Director):** Structured JSON output (`responseSchema`) into 4–10 scenes with visual, camera/motion, native audio/SFX, and voiceover prompts + **Director Critique** (hook, pacing, continuity).
  2. **Assets & Continuity:** Project **Character & Asset Library** (uploads + AI-generated turnaround sheets), attach **up to 6 reference images per scene**, optional **Start/End frame interpolation**, **Use Previous Shot's Last Frame** (`<canvas>` frame extractor), and **Refine Prompt with Gemini**.
  3. **Generate, Refine & Iterate:** Async non-blocking queue with configurable concurrency (`1–2`), pause/resume, exponential-backoff retry on `429`, **draft (`360p`/`720p`) vs final (`1080p`/`4K`)** resolution selector, live cost estimator, stateful **multi-turn editing & `+3–10s` extension** via the Interactions API (`previous_interaction_id`), version history edit tree, and **A/B synced comparison with prompt diff**.
  4. **Preview, Stitch & Export:** Horizontal timeline with non-destructive trim in/out controls, cut/crossfade toggle, synced preview player with live captions overlay, per-scene native audio mute/volume ducking, optional VO/BGM lanes, batch **Upscale Starred Takes (1080p/4K)**, individual `.mp4`/`.md`/`.json`/`.srt`/`.vtt` exports, copyable FFmpeg concat command, and a **one-click ZIP bundle** containing `clips/`, `assets/`, `captions.srt`, `stitch.sh` (macOS/Linux), and `stitch.ps1` (Windows PowerShell).

---

## Local Setup

```bash
npm install
cp .env.example .env.local   # optional server-side fallback key
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables (`.env.local`)

```env
GEMINI_API_KEY=your_gemini_api_key_here
# Optional model overrides:
# GEMINI_TEXT_MODEL=gemini-3.8-flash
# GEMINI_VIDEO_MODEL=gemini-omni-1.2-flash
# GEMINI_IMAGE_MODEL=gemini-nano-banana-3
```

---

## Local FFmpeg Stitching

When you export the **Full ZIP Bundle** from Stage 4, extract it and run the script for your OS:

- **macOS / Linux:**
  ```bash
  chmod +x stitch.sh && ./stitch.sh
  ```
- **Windows PowerShell:**
  ```powershell
  .\stitch.ps1
  ```

Both scripts honor your non-destructive trim points, native audio levels/mutes, and optional burned-in `captions.srt`.

---

## Deploying to Vercel

1. Push `kissa-ghar` to GitHub and import it into Vercel.
2. *(Optional)* Add `GEMINI_API_KEY` in **Project Settings → Environment Variables** if you want a server-side fallback key (otherwise each user brings their own key in Settings).
3. **Serverless Notes:**
   - All video generation routes use `background: true` on the Interactions API so serverless functions return quickly with an `interactionId` while the browser polls `/api/video/status`.
   - On Vercel Hobby plans, route timeouts are shorter (`maxDuration` is capped per plan) and response payloads above ~4.5 MB may hit serverless body caps for high-res inline `1080p`/`4K` base64 video responses. For large `1080p`/`4K` clips, running locally or using URI/object-storage delivery is recommended.
