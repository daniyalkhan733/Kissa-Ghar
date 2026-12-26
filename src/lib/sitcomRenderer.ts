import type { AspectRatio, SceneItem, VideoResolution } from "./schemas";

export type SitcomCharacterId = "lalaji" | "doom" | "fresher" | "senior" | "hr";
export type SitcomMood = "smug" | "shocked" | "angry" | "panicked" | "deadpan" | "happy";

function getDimensions(aspectRatio: AspectRatio, resolution: VideoResolution): [number, number] {
  const shortSide =
    resolution === "4k" ? 1080 : resolution === "1080p" ? 720 : resolution === "720p" ? 540 : 360;
  if (aspectRatio === "9:16") {
    return [shortSide, Math.round((shortSide * 16) / 9 / 2) * 2];
  }
  if (aspectRatio === "1:1") {
    return [shortSide, shortSide];
  }
  return [Math.round((shortSide * 16) / 9 / 2) * 2, shortSide];
}

function pickMimeType(withAudio: boolean): string {
  const candidates = withAudio
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) {
      return m;
    }
  }
  return "video/webm";
}

export function resolveCharacterId(speaker?: string, fallbackText = ""): SitcomCharacterId {
  const s = `${speaker || ""}`.toLowerCase();
  if (s.includes("doom") || s.includes("villain") || s.includes("mask")) return "doom";
  if (s.includes("lala") || s.includes("boss") || s.includes("manager")) return "lalaji";
  if (s.includes("senior") || s.includes("purana") || s.includes("khiladi") || s.includes("bro") || s.includes("uncle")) return "senior";
  if (s.includes("female") || s.includes("hr") || s.includes("admin") || s.includes("woman") || s.includes("girl")) return "hr";
  if (s.includes("fresher") || s.includes("intern") || s.includes("junior") || s.includes("emp")) return "fresher";

  const t = fallbackText.toLowerCase();
  if (t.includes("doom") || t.includes("villain")) return "doom";
  if (t.includes("lala") || t.includes("boss")) return "lalaji";
  if (t.includes("hr")) return "hr";
  if (t.includes("senior") || t.includes("khiladi")) return "senior";
  return "fresher";
}

function pickListenerCharacter(
  speakerId: SitcomCharacterId,
  sceneContext: string
): SitcomCharacterId {
  const lower = sceneContext.toLowerCase();
  const hasDoom = lower.includes("doom") || lower.includes("villain") || lower.includes("doomsday");
  if (speakerId === "lalaji") return hasDoom ? "doom" : "fresher";
  if (speakerId === "doom") return "lalaji";
  if (speakerId === "senior") return hasDoom ? "doom" : "fresher";
  if (speakerId === "hr") return hasDoom ? "doom" : "lalaji";
  return "lalaji";
}

function detectMood(text: string, speakerId: SitcomCharacterId): SitcomMood {
  const t = text.toLowerCase();
  if (t.includes("!") && (t.includes("kya") || t.includes("shock") || t.includes("ruko") || t.includes("nahi") || t.includes("cancel") || t.includes("baith"))) {
    return "shocked";
  }
  if (t.includes("angry") || t.includes("urgent") || t.includes("sunday") || t.includes("deadline") || t.includes("gussa")) {
    return "angry";
  }
  if (t.includes("notice") || t.includes("probation") || t.includes("trap") || t.includes("90") || t.includes("panic") || t.includes("darr")) {
    return speakerId === "lalaji" || speakerId === "senior" ? "smug" : "panicked";
  }
  if (t.includes("family") || t.includes("chai") || t.includes("hike") || t.includes("award") || t.includes("safe")) {
    return speakerId === "lalaji" || speakerId === "senior" ? "smug" : "deadpan";
  }
  if (speakerId === "lalaji" || speakerId === "senior") return "smug";
  if (speakerId === "doom") return "shocked";
  return "panicked";
}

function pickReactionEmoji(mood: SitcomMood, text: string): string {
  const t = text.toLowerCase();
  if (t.includes("chai")) return "☕";
  if (t.includes("excel") || t.includes("hike") || t.includes("3%")) return "📉";
  if (t.includes("doom") || t.includes("fire")) return "💀";
  if (mood === "angry") return "😤";
  if (mood === "shocked") return "😳";
  if (mood === "panicked") return "😰";
  if (mood === "smug") return "😏";
  return "📊";
}

/**
 * Computes a deterministic 0..1 loudness envelope per video frame from an AudioBuffer
 * so character mouth lip-sync matches every syllable with zero drift.
 */
function buildLipSyncEnvelope(buffer: AudioBuffer | null, fps: number, totalFrames: number): number[] {
  const env = new Array<number>(totalFrames).fill(0);
  if (!buffer) return env;
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const samplesPerFrame = Math.max(1, Math.floor(sampleRate / fps));
  const offsetFrames = Math.round(0.2 * fps); // VO starts at 0.2s

  let peak = 0.01;
  const raw = new Array<number>(totalFrames).fill(0);
  for (let f = offsetFrames; f < totalFrames; f++) {
    const start = (f - offsetFrames) * samplesPerFrame;
    if (start >= data.length) break;
    const end = Math.min(data.length, start + samplesPerFrame);
    let sum = 0;
    for (let i = start; i < end; i++) {
      sum += data[i] * data[i];
    }
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    raw[f] = rms;
    if (rms > peak) peak = rms;
  }

  // Smooth lightly for natural cartoon mouth motion
  for (let f = 0; f < totalFrames; f++) {
    const norm = Math.min(1, (raw[f] / peak) * 1.45);
    const prev = f > 0 ? env[f - 1] : 0;
    env[f] = norm > 0.14 ? prev * 0.35 + norm * 0.65 : prev * 0.4;
  }
  return env;
}

function buildNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.03 * w) / 1.03;
    d[i] = last * 2.2;
  }
  return buf;
}

function scheduleOfficeAmbience(
  ctx: AudioContext,
  dest: AudioNode,
  durationSec: number,
  duckedForVo: boolean
) {
  const master = ctx.createGain();
  const baseVol = duckedForVo ? 0.09 : 0.18;
  master.gain.setValueAtTime(0.0001, ctx.currentTime);
  master.gain.linearRampToValueAtTime(baseVol, ctx.currentTime + 0.3);
  master.gain.setValueAtTime(baseVol, ctx.currentTime + Math.max(0.4, durationSec - 0.35));
  master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
  master.connect(dest);

  // Subtle office AC hum + warm sitcom bed
  const ac = ctx.createBufferSource();
  ac.buffer = buildNoiseBuffer(ctx, Math.max(2, Math.ceil(durationSec)));
  ac.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 320;
  ac.connect(lp).connect(master);
  ac.start(ctx.currentTime);
  ac.stop(ctx.currentTime + durationSec);

  // Playful pizzicato-like subtle comedic bass plucks
  const notes = [146.83, 196.0, 174.61, 130.81];
  let step = 0;
  for (let t = 0.08; t < durationSec - 0.25; t += 0.95) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = notes[step++ % notes.length];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
    g.gain.linearRampToValueAtTime(0.18, ctx.currentTime + t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.28);
    osc.connect(g).connect(master);
    osc.start(ctx.currentTime + t);
    osc.stop(ctx.currentTime + t + 0.3);
  }
}

/* -------------------------------------------------------------------------- */
/* Crisp Modular Indian Office Background                                     */
/* -------------------------------------------------------------------------- */

const POSTERS = [
  { line1: "LALA CORP", line2: "PVT. LTD. • EST 2025", bg: "#1e293b", accent: "#facc15" },
  { line1: "WE ARE FAMILY", line2: "= SUNDAY WORK", bg: "#3f1d2e", accent: "#fb7185" },
  { line1: "APPRAISAL 2026", line2: "MAX HIKE: 3%", bg: "#132a24", accent: "#34d399" },
  { line1: "UNICORN SOON", line2: "PROFIT: ₹0.00", bg: "#1e1b4b", accent: "#38bdf8" },
];

function drawOfficeBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tSec: number,
  sceneSeed: number
) {
  // Wall gradient
  const wallGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  wallGrad.addColorStop(0, "#cfd4dc");
  wallGrad.addColorStop(1, "#e5e3de");
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal paneling / molding
  ctx.fillStyle = "rgba(100,116,139,0.16)";
  ctx.fillRect(0, h * 0.44, w, Math.max(4, h * 0.008));

  // Window with venetian blinds (left side)
  const winX = w * 0.06;
  const winY = h * 0.14;
  const winW = w * 0.38;
  const winH = h * 0.28;
  ctx.save();
  ctx.fillStyle = "#bae6fd";
  ctx.beginPath();
  ctx.roundRect(winX, winY, winW, winH, 8);
  ctx.fill();
  ctx.clip();

  // Warm city sky gradient inside window
  const sky = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  sky.addColorStop(0, "#7dd3fc");
  sky.addColorStop(1, "#fde68a");
  ctx.fillStyle = sky;
  ctx.fillRect(winX, winY, winW, winH);

  // Venetian blinds slats
  ctx.fillStyle = "rgba(255,255,255,0.68)";
  const slats = 11;
  for (let i = 0; i < slats; i++) {
    ctx.fillRect(winX, winY + (i * winH) / slats, winW, winH / slats * 0.42);
  }
  ctx.restore();
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = Math.max(3, w * 0.008);
  ctx.strokeRect(winX, winY, winW, winH);

  // Witty framed office poster (right side)
  const poster = POSTERS[sceneSeed % POSTERS.length];
  const pX = w * 0.54;
  const pY = h * 0.17;
  const pW = w * 0.38;
  const pH = h * 0.19;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.fillRect(pX + 5, pY + 7, pW, pH);
  ctx.fillStyle = poster.bg;
  ctx.beginPath();
  ctx.roundRect(pX, pY, pW, pH, 6);
  ctx.fill();
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = Math.max(4, w * 0.01);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = poster.accent;
  ctx.font = `900 ${Math.round(w * 0.036)}px system-ui, sans-serif`;
  ctx.fillText(poster.line1, pX + pW / 2, pY + pH * 0.4);
  ctx.fillStyle = "#f8fafc";
  ctx.font = `700 ${Math.round(w * 0.025)}px ui-monospace, monospace`;
  ctx.fillText(poster.line2, pX + pW / 2, pY + pH * 0.68);
  ctx.restore();

  // Cubicle glass partition behind desks
  ctx.fillStyle = "rgba(148,163,184,0.22)";
  ctx.fillRect(0, h * 0.47, w, h * 0.18);
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(0, h * 0.468, w, Math.max(4, h * 0.006));
  ctx.fillRect(w * 0.495, h * 0.47, Math.max(3, w * 0.008), h * 0.22);

  // Wall clock positioned cleanly below top pill banner zone (late office overtime!)
  const clkX = w * 0.49;
  const clkY = h * 0.25;
  const clkR = Math.max(14, w * 0.042);
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = Math.max(2, w * 0.005);
  ctx.beginPath();
  ctx.arc(clkX, clkY, clkR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Hour & minute fixed near 7:45 PM (late office overtime!)
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(clkX, clkY);
  ctx.lineTo(clkX - clkR * 0.4, clkY + clkR * 0.25);
  ctx.moveTo(clkX, clkY);
  ctx.lineTo(clkX - clkR * 0.65, clkY - clkR * 0.1);
  ctx.stroke();
  // Sweeping red second hand
  const secAng = tSec * 1.6;
  ctx.strokeStyle = "#ef4444";
  ctx.lineWidth = Math.max(1.5, w * 0.003);
  ctx.beginPath();
  ctx.moveTo(clkX, clkY);
  ctx.lineTo(clkX + Math.sin(secAng) * clkR * 0.72, clkY - Math.cos(secAng) * clkR * 0.72);
  ctx.stroke();
  ctx.restore();

  // Floor / lower cubicle wall
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(0, h * 0.65, w, h * 0.35);

  // Soft sunlit beam across background
  ctx.save();
  const beam = ctx.createLinearGradient(0, h * 0.12, w * 0.75, h * 0.68);
  beam.addColorStop(0, "rgba(255, 251, 235, 0.26)");
  beam.addColorStop(1, "rgba(255, 251, 235, 0)");
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(winX, winY);
  ctx.lineTo(winX + winW, winY);
  ctx.lineTo(w * 0.92, h * 0.72);
  ctx.lineTo(w * 0.12, h * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawOfficeDeskForeground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tSec: number
) {
  const deskY = h * 0.64;

  // Crisp white office desk top
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, deskY, w, h * 0.045);
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, deskY + h * 0.045, w, h * 0.32);
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(0, deskY, w, Math.max(3, h * 0.004));

  // Laptop showing a mini Excel chart on left side of desk
  const lapX = w * 0.09;
  const lapY = deskY - h * 0.078;
  const lapW = w * 0.24;
  const lapH = h * 0.08;
  ctx.save();
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.roundRect(lapX, lapY, lapW, lapH, 6);
  ctx.fill();
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(lapX + 5, lapY + 5, lapW - 10, lapH - 12);
  // Tiny green Excel cells / bars
  const bars = [0.45, 0.75, 0.35, 0.92, 0.55];
  bars.forEach((b, i) => {
    const bh = (lapH - 22) * b * (0.85 + 0.15 * Math.sin(tSec * 2 + i));
    ctx.fillStyle = i === 3 ? "#facc15" : "#22c55e";
    ctx.fillRect(
      lapX + 12 + i * ((lapW - 24) / bars.length),
      lapY + lapH - 12 - bh,
      (lapW - 38) / bars.length,
      bh
    );
  });
  ctx.restore();

  // Steaming chai cup on right side of desk
  const cupX = w * 0.81;
  const cupY = deskY - h * 0.036;
  const cupW = w * 0.068;
  const cupH = h * 0.04;
  ctx.save();
  ctx.fillStyle = "#fef3c7";
  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cupX, cupY, cupW, cupH, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#92400e";
  ctx.fillRect(cupX + 3, cupY + 5, cupW - 6, 4);
  // Handle
  ctx.beginPath();
  ctx.arc(cupX + cupW, cupY + cupH * 0.5, cupH * 0.28, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  // Animated rising steam wisps
  ctx.strokeStyle = "rgba(255,255,255,0.68)";
  ctx.lineWidth = Math.max(1.8, w * 0.004);
  ctx.lineCap = "round";
  for (let i = 0; i < 2; i++) {
    const sx = cupX + cupW * (0.35 + i * 0.35);
    const wave = Math.sin(tSec * 3.2 + i * 1.8) * 6;
    const rise = ((tSec * 18 + i * 16) % 24);
    ctx.globalAlpha = Math.max(0, 1 - rise / 24);
    ctx.beginPath();
    ctx.moveTo(sx, cupY - 4 - rise * 0.3);
    ctx.quadraticCurveTo(sx + wave, cupY - 14 - rise * 0.6, sx - wave * 0.5, cupY - 26 - rise * 0.9);
    ctx.stroke();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Expressive Layered Cartoon Character Rigs                                  */
/* -------------------------------------------------------------------------- */

function drawCharacter(
  ctx: CanvasRenderingContext2D,
  id: SitcomCharacterId,
  cx: number,
  baseY: number,
  scale: number,
  tSec: number,
  mouthOpen: number,
  mood: SitcomMood,
  isSpeaker: boolean,
  facing: 1 | -1
) {
  // Breathing + snappy talking bounce
  const breathe = Math.sin(tSec * 2.4 + (isSpeaker ? 0 : 1.7)) * 4;
  const talkBounce = isSpeaker ? mouthOpen * 9 : 0;
  const headBob = isSpeaker ? Math.sin(tSec * 9.5) * mouthOpen * 0.045 : 0;
  const blinkPhase = (tSec + (id === "doom" ? 1.1 : id === "lalaji" ? 0.3 : 2.1)) % 3.6;
  const isBlinking = blinkPhase > 3.45;

  ctx.save();
  ctx.translate(cx, baseY + breathe - talkBounce);
  ctx.scale(scale, scale);

  // Active speaker spotlight glow ring vs softly dimmed listener (@lalajipromax trick!)
  if (isSpeaker) {
    const glow = ctx.createRadialGradient(0, -140, 20, 0, -140, 175);
    glow.addColorStop(0, id === "doom" ? "rgba(34,197,94,0.38)" : "rgba(251,191,36,0.4)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -140, 175, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.filter = "grayscale(38%) brightness(0.76)";
  }

  // Flip gently horizontally to face partner
  ctx.scale(facing, 1);

  /* ---- 1. Torso / Outfit ---- */
  if (id === "lalaji") {
    // Maroon Nehru blazer over beige kurta + gold chain
    ctx.fillStyle = "#e7d5b8";
    ctx.beginPath();
    ctx.roundRect(-64, -108, 128, 140, 34);
    ctx.fill();
    ctx.fillStyle = "#7f1d1d";
    ctx.beginPath();
    ctx.roundRect(-72, -106, 54, 142, 24);
    ctx.roundRect(18, -106, 54, 142, 24);
    ctx.fill();
    // Gold chain medallion
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, -96, 26, 0.25, Math.PI - 0.25);
    ctx.stroke();
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(0, -68, 7, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === "doom") {
    // Dramatic emerald cloak + silver chest clasps
    ctx.fillStyle = "#14532d";
    ctx.beginPath();
    ctx.moveTo(-88, 36);
    ctx.quadraticCurveTo(-84, -110, -48, -124);
    ctx.lineTo(48, -124);
    ctx.quadraticCurveTo(84, -110, 88, 36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#15803d";
    ctx.beginPath();
    ctx.roundRect(-52, -108, 104, 138, 22);
    ctx.fill();
    // Silver metallic armor shoulder discs
    ctx.fillStyle = "#94a3b8";
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-44, -92, 16, 0, Math.PI * 2);
    ctx.arc(44, -92, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-30, -92);
    ctx.lineTo(30, -92);
    ctx.stroke();
  } else if (id === "senior") {
    // Black tee + heavy gold chain
    ctx.fillStyle = "#18181b";
    ctx.beginPath();
    ctx.roundRect(-66, -108, 132, 142, 30);
    ctx.fill();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, -96, 26, 0.25, Math.PI - 0.25);
    ctx.stroke();
  } else if (id === "hr") {
    // Teal kurti + ID lanyard
    ctx.fillStyle = "#0f766e";
    ctx.beginPath();
    ctx.roundRect(-58, -108, 116, 142, 28);
    ctx.fill();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-18, -106);
    ctx.lineTo(0, -64);
    ctx.lineTo(18, -106);
    ctx.stroke();
    ctx.fillStyle = "#facc15";
    ctx.fillRect(-11, -64, 22, 28);
  } else {
    // Fresher: cobalt/indigo hoodie
    ctx.fillStyle = "#1d4ed8";
    ctx.beginPath();
    ctx.roundRect(-60, -108, 120, 142, 30);
    ctx.fill();
    ctx.strokeStyle = "#dbeafe";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, -98);
    ctx.lineTo(-14, -56);
    ctx.moveTo(12, -98);
    ctx.lineTo(14, -56);
    ctx.stroke();
  }

  /* ---- 2. Talking Arm Gesture ---- */
  const gestureAng = isSpeaker ? -0.35 - Math.sin(tSec * 8) * 0.28 * (0.35 + mouthOpen) : 0.2;
  ctx.save();
  ctx.translate(62, -74);
  ctx.rotate(gestureAng);
  ctx.fillStyle =
    id === "doom" ? "#166534" : id === "lalaji" ? "#7f1d1d" : id === "hr" ? "#0f766e" : id === "senior" ? "#18181b" : "#1d4ed8";
  ctx.beginPath();
  ctx.roundRect(-14, -10, 28, 72, 14);
  ctx.fill();
  ctx.fillStyle = id === "doom" ? "#cbd5e1" : "#f1c27d";
  ctx.beginPath();
  ctx.arc(0, 62, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* ---- 3. Head + Neck ---- */
  ctx.save();
  ctx.translate(0, -112);
  ctx.rotate(headBob);

  // Neck
  ctx.fillStyle = id === "doom" ? "#475569" : "#d9a066";
  ctx.fillRect(-16, -24, 32, 32);

  if (id === "doom") {
    // Hood back
    ctx.fillStyle = "#14532d";
    ctx.beginPath();
    ctx.arc(0, -76, 76, 0, Math.PI * 2);
    ctx.fill();

    // Brushed metallic steel mask
    const metal = ctx.createLinearGradient(-48, -120, 48, -20);
    metal.addColorStop(0, "#cbd5e1");
    metal.addColorStop(0.5, "#f1f5f9");
    metal.addColorStop(1, "#64748b");
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.roundRect(-50, -128, 100, 114, 42);
    ctx.fill();
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Glowing cyan/emerald eye slits
    const eyeH = isBlinking ? 3 : mood === "shocked" ? 18 : 11;
    ctx.fillStyle = mood === "angry" ? "#f97316" : "#38bdf8";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.roundRect(-34, -84 - eyeH / 2, 24, eyeH, 5);
    ctx.roundRect(10, -84 - eyeH / 2, 24, eyeH, 5);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Mask mouth vent slots (pulsing with voice lip-sync!)
    const ventOpen = 1 + mouthOpen * 0.9;
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(-24, -42, 48, 14 * ventOpen, 6);
    ctx.fill();
    ctx.strokeStyle = mood === "angry" ? "#fb923c" : "#38bdf8";
    ctx.lineWidth = 2;
    for (let vx = -14; vx <= 14; vx += 14) {
      ctx.beginPath();
      ctx.moveTo(vx, -40);
      ctx.lineTo(vx, -40 + 10 * ventOpen);
      ctx.stroke();
    }

    // Hood rim over forehead
    ctx.fillStyle = "#166534";
    ctx.beginPath();
    ctx.arc(0, -84, 62, Math.PI * 1.04, Math.PI * 1.96);
    ctx.lineTo(74, -12);
    ctx.lineTo(54, -8);
    ctx.lineTo(50, -96);
    ctx.quadraticCurveTo(0, -130, -50, -96);
    ctx.lineTo(-54, -8);
    ctx.lineTo(-74, -12);
    ctx.closePath();
    ctx.fill();
  } else {
    // Expressive cartoon skin head
    const skin = id === "lalaji" ? "#e5a972" : id === "hr" ? "#e6b48a" : id === "senior" ? "#d99f6c" : "#eab88d";
    ctx.fillStyle = skin;
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-52, -132, 104, 118, 48);
    ctx.fill();
    ctx.stroke();

    // Ears
    ctx.beginPath();
    ctx.arc(-53, -76, 12, 0, Math.PI * 2);
    ctx.arc(53, -76, 12, 0, Math.PI * 2);
    ctx.fill();

    // Hair & distinctive accessories
    if (id === "lalaji") {
      // Side white hair tufts + red tilak
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.arc(-48, -104, 15, 0, Math.PI * 2);
      ctx.arc(48, -104, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#dc2626";
      ctx.beginPath();
      ctx.roundRect(-4, -118, 8, 18, 4);
      ctx.fill();
    } else if (id === "senior") {
      // Dark hair + beard + cool shades
      ctx.fillStyle = "#18181b";
      ctx.beginPath();
      ctx.arc(0, -110, 50, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(-44, -50, 88, 34, 18);
      ctx.fill();
    } else if (id === "hr") {
      // Bob hair
      ctx.fillStyle = "#1c1917";
      ctx.beginPath();
      ctx.arc(0, -102, 56, Math.PI * 0.92, Math.PI * 0.08);
      ctx.lineTo(58, -32);
      ctx.lineTo(42, -32);
      ctx.lineTo(40, -96);
      ctx.quadraticCurveTo(0, -124, -40, -96);
      ctx.lineTo(-42, -32);
      ctx.lineTo(-58, -32);
      ctx.closePath();
      ctx.fill();
    } else {
      // Fresher messy spiky hair
      ctx.fillStyle = "#18181b";
      ctx.beginPath();
      ctx.moveTo(-50, -96);
      ctx.lineTo(-40, -138);
      ctx.lineTo(-16, -122);
      ctx.lineTo(4, -148);
      ctx.lineTo(22, -122);
      ctx.lineTo(44, -138);
      ctx.lineTo(52, -96);
      ctx.quadraticCurveTo(0, -120, -50, -96);
      ctx.fill();
    }

    // Eyes / Glasses
    const eyeY = -82;
    const eyeH = isBlinking ? 3 : mood === "shocked" || mood === "panicked" ? 19 : 13;
    if (id === "senior") {
      // Amber sunglasses
      ctx.fillStyle = "#09090b";
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-38, eyeY - 11, 32, 22, 6);
      ctx.roundRect(6, eyeY - 11, 32, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-6, eyeY);
      ctx.lineTo(6, eyeY);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(-20, eyeY, 12, eyeH / 2 + 2, 0, 0, Math.PI * 2);
      ctx.ellipse(20, eyeY, 12, eyeH / 2 + 2, 0, 0, Math.PI * 2);
      ctx.fill();
      if (!isBlinking) {
        const pupilR = mood === "shocked" || mood === "panicked" ? 3.5 : 5;
        ctx.fillStyle = "#09090b";
        ctx.beginPath();
        ctx.arc(-18, eyeY, pupilR, 0, Math.PI * 2);
        ctx.arc(22, eyeY, pupilR, 0, Math.PI * 2);
        ctx.fill();
      }
      if (id === "hr") {
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-36, eyeY - 11, 32, 22, 5);
        ctx.roundRect(4, eyeY - 11, 32, 22, 5);
        ctx.stroke();
      }
    }

    // Expressive eyebrows
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = id === "lalaji" ? 5 : 3.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (mood === "angry") {
      ctx.moveTo(-34, eyeY - 22);
      ctx.lineTo(-10, eyeY - 14);
      ctx.moveTo(34, eyeY - 22);
      ctx.lineTo(10, eyeY - 14);
    } else if (mood === "shocked" || mood === "panicked") {
      ctx.moveTo(-32, eyeY - 24);
      ctx.quadraticCurveTo(-20, eyeY - 30, -8, eyeY - 22);
      ctx.moveTo(8, eyeY - 22);
      ctx.quadraticCurveTo(20, eyeY - 30, 32, eyeY - 24);
    } else {
      ctx.moveTo(-32, eyeY - 18);
      ctx.lineTo(-10, eyeY - 21);
      ctx.moveTo(10, eyeY - 19);
      ctx.lineTo(32, eyeY - 26); // smug raised eyebrow!
    }
    ctx.stroke();

    // Animated lip-synced mouth!
    const mY = -42;
    const mOpenPx = 3 + mouthOpen * 20;
    ctx.fillStyle = mouthOpen > 0.2 ? "#450a0a" : "#7c2d12";
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (mood === "shocked" || mood === "panicked") {
      ctx.ellipse(0, mY + 2, 13, Math.max(8, mOpenPx * 0.72), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.roundRect(-18, mY - mOpenPx * 0.3, 36, Math.max(5, mOpenPx), 10);
      ctx.fill();
      ctx.stroke();
      if (mouthOpen > 0.25) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(-13, mY - mOpenPx * 0.22, 26, Math.min(6, mOpenPx * 0.3));
      }
    }

    // Lalaji's iconic huge curled mustache!
    if (id === "lalaji") {
      ctx.strokeStyle = "#18181b";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.quadraticCurveTo(-24, -56, -40, -64);
      ctx.moveTo(0, -52);
      ctx.quadraticCurveTo(24, -56, 40, -64);
      ctx.stroke();
    }

    // Nervous sweat drop for panicked fresher
    if (mood === "panicked") {
      const sy = -100 + ((tSec * 22) % 18);
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.moveTo(38, sy - 8);
      ctx.quadraticCurveTo(45, sy + 2, 38, sy + 6);
      ctx.quadraticCurveTo(31, sy + 2, 38, sy - 8);
      ctx.fill();
    }
  }

  ctx.restore(); // head
  ctx.restore(); // char
}

/* -------------------------------------------------------------------------- */
/* Public Render Entry Point                                                  */
/* -------------------------------------------------------------------------- */

export async function renderSitcomAnimatedClip(options: {
  scene: SceneItem;
  durationSec: number;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  voiceoverBlob?: Blob;
  enableAmbient?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<{
  blob: Blob;
  mimeType: string;
  posterDataUrl: string;
  actualDurationSec: number;
  hasAudio: boolean;
}> {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("In-browser sitcom animation requires a modern desktop browser.");
  }

  const [width, height] = getDimensions(options.aspectRatio, options.resolution);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");

  // Decode TTS audio for exact frame-by-frame lip-sync + muxing
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let voBuffer: AudioBuffer | null = null;

  try {
    const wantAudio = Boolean(options.voiceoverBlob) || Boolean(options.enableAmbient);
    if (wantAudio && typeof AudioContext !== "undefined") {
      try {
        audioCtx = new AudioContext();
        if (audioCtx.state === "suspended") await audioCtx.resume().catch(() => {});
        audioDest = audioCtx.createMediaStreamDestination();
        if (options.voiceoverBlob) {
          voBuffer = await audioCtx.decodeAudioData(await options.voiceoverBlob.arrayBuffer());
        }
      } catch {
        audioDest = null;
      }
    }

    const actualDurationSec = voBuffer
      ? Math.max(options.durationSec, Number((voBuffer.duration + 0.55).toFixed(1)))
      : options.durationSec;

    const fps = 24;
    const totalFrames = Math.max(24, Math.ceil(actualDurationSec * fps));
    const envelope = buildLipSyncEnvelope(voBuffer, fps, totalFrames);

    const contextText = `${options.scene.title} ${options.scene.visualDescription} ${options.scene.voiceover}`;
    const speakerId = resolveCharacterId(options.scene.speaker, contextText);
    const listenerId = pickListenerCharacter(speakerId, contextText);
    const mood = detectMood(options.scene.voiceover || options.scene.title, speakerId);
    const emoji = pickReactionEmoji(mood, contextText);

    const videoStream = canvas.captureStream(fps);
    const hasAudio = Boolean(audioCtx && audioDest && (voBuffer || options.enableAmbient));
    const stream =
      hasAudio && audioDest
        ? new MediaStream([...videoStream.getVideoTracks(), ...audioDest.stream.getAudioTracks()])
        : videoStream;

    const mimeType = pickMimeType(hasAudio);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: options.resolution === "360p" ? 1_200_000 : 2_600_000,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      recorder.onerror = () => reject(new Error("MediaRecorder failed encoding sitcom clip."));
    });

    const isVertical = options.aspectRatio === "9:16";
    const charScale = isVertical ? (width / 360) * 0.72 : (height / 360) * 0.78;
    const baseY = height * 0.65;

    const drawFrame = (progress: number, elapsedSec: number) => {
      const frameIdx = Math.min(totalFrames - 1, Math.floor(elapsedSec * fps));
      const mouthOpen = envelope[frameIdx] ?? (0.2 + 0.25 * Math.abs(Math.sin(elapsedSec * 7)));

      // Snappy sitcom punch-in zoom on the first 0.25s + gentle drift
      const punchIn = Math.min(1, elapsedSec / 0.22);
      const camScale = 1.0 + (1 - punchIn) * 0.06 + progress * 0.04;
      const shake =
        (mood === "angry" || mood === "shocked") && elapsedSec < 0.45
          ? Math.sin(elapsedSec * 52) * 4 * (1 - elapsedSec / 0.45)
          : 0;

      ctx.save();
      ctx.translate(width / 2 + shake, height / 2);
      ctx.scale(camScale, camScale);
      ctx.translate(-width / 2, -height / 2);

      // 1. Background Indian corporate office
      drawOfficeBackground(ctx, width, height, elapsedSec, options.scene.order);

      // 2. Listener (dimmed desaturated background focus trick!)
      drawCharacter(
        ctx,
        listenerId,
        width * 0.74,
        baseY + 8,
        charScale * 0.88,
        elapsedSec,
        0,
        listenerId === "lalaji" ? "smug" : "shocked",
        false,
        -1
      );

      // 3. Active Speaker (full vivid color spotlight + live TTS lip-sync!)
      drawCharacter(
        ctx,
        speakerId,
        width * 0.34,
        baseY,
        charScale * 1.06,
        elapsedSec,
        mouthOpen,
        mood,
        true,
        1
      );

      // 4. White office desk + glowing Excel laptop + steaming chai cup
      drawOfficeDeskForeground(ctx, width, height, elapsedSec);

      // 5. Floating pop-in comedy emoji positioned cleanly beside the active speaker
      const pop = Math.min(1, Math.max(0, (elapsedSec - 0.15) / 0.22));
      const emojiY = height * 0.36 + Math.sin(elapsedSec * 4.5) * 7;
      ctx.save();
      ctx.font = `${Math.round(Math.max(28, width * 0.1) * (0.6 + pop * 0.4))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.globalAlpha = pop;
      ctx.fillText(emoji, width * 0.17, emojiY);
      ctx.restore();

      ctx.restore();

      // Crisp short fade-in/out for snappy sitcom cuts
      const fadeIn = Math.min(1, elapsedSec / 0.12);
      const fadeOut = Math.min(1, (actualDurationSec - elapsedSec) / 0.12);
      const fadeAlpha = Math.max(0, 1 - Math.min(fadeIn, fadeOut));
      if (fadeAlpha > 0.01) {
        ctx.fillStyle = `rgba(9,9,11,${fadeAlpha})`;
        ctx.fillRect(0, 0, width, height);
      }
    };

    // Poster frame
    drawFrame(0.4, actualDurationSec * 0.4);
    const posterDataUrl = canvas.toDataURL("image/jpeg", 0.9);

    recorder.start();
    if (audioCtx && audioDest) {
      if (options.enableAmbient) {
        scheduleOfficeAmbience(audioCtx, audioDest, actualDurationSec, Boolean(voBuffer));
      }
      if (voBuffer) {
        const voSrc = audioCtx.createBufferSource();
        voSrc.buffer = voBuffer;
        const voGain = audioCtx.createGain();
        voGain.gain.value = 1.05;
        voSrc.connect(voGain).connect(audioDest);
        voSrc.start(audioCtx.currentTime + 0.2);
      }
    }

    const totalMs = Math.max(1500, actualDurationSec * 1000);
    const startTs = performance.now();
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const elapsedMs = Math.min(totalMs, now - startTs);
        drawFrame(elapsedMs / totalMs, elapsedMs / 1000);
        options.onProgress?.(Math.round((elapsedMs / totalMs) * 100));
        if (elapsedMs < totalMs) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });

    recorder.stop();
    const blob = await donePromise;
    return { blob, mimeType, posterDataUrl, actualDurationSec, hasAudio };
  } finally {
    if (audioCtx) audioCtx.close().catch(() => {});
  }
}
