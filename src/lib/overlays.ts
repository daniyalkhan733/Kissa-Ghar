import type { ScenePlan } from "./schemas";
import type { StyleMeta } from "./styles";

/** Small seeded generator, so re-rendering a shot gives identical particles and sets. */
export function seededRandom(seedText: string): () => number {
  let s = 2166136261;
  for (let i = 0; i < seedText.length; i++) s = Math.imul(s ^ seedText.charCodeAt(i), 16777619);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
  depth: number;
}

/** Positions are stored as fractions of the frame, so density looks the same at every resolution. */
export function createParticles(kind: ScenePlan["particles"], rand: () => number): Particle[] {
  const count = { rain: 130, snow: 90, embers: 45, fireflies: 38, dust: 46, none: 0 }[kind];
  return Array.from({ length: count }, () => {
    const depth = 0.4 + rand() * 0.6;
    const base = { x: rand(), y: rand(), phase: rand() * Math.PI * 2, depth };
    if (kind === "rain") return { ...base, r: 0.0022 * depth, vx: -0.1 * depth, vy: 1.25 * depth, alpha: 0.18 + 0.4 * depth };
    if (kind === "snow") return { ...base, r: 0.0055 * depth, vx: (rand() - 0.5) * 0.05, vy: 0.09 * depth, alpha: 0.4 + rand() * 0.5 };
    if (kind === "embers") return { ...base, r: 0.0045 * depth, vx: (rand() - 0.5) * 0.06, vy: -0.13 * depth, alpha: 0.4 + rand() * 0.5 };
    if (kind === "fireflies") return { ...base, r: 0.006 * depth, vx: (rand() - 0.5) * 0.05, vy: (rand() - 0.5) * 0.04, alpha: 0.4 + rand() * 0.6 };
    return { ...base, r: 0.0032 * depth, vx: (rand() - 0.5) * 0.03, vy: -0.012, alpha: 0.15 + rand() * 0.35 };
  });
}

const wrap = (v: number) => ((v % 1) + 1) % 1;

export function drawParticles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  kind: ScenePlan["particles"],
  particles: Particle[],
  accent: string
) {
  if (!particles.length) return;
  const short = Math.min(w, h);
  ctx.save();
  for (const p of particles) {
    const sway = kind === "rain" ? 0 : Math.sin(t * 0.9 + p.phase) * 0.012;
    const x = wrap(p.x + p.vx * t + sway) * w;
    const y = wrap(p.y + p.vy * t) * h;
    const r = Math.max(0.7, p.r * short);
    if (kind === "rain") {
      ctx.strokeStyle = `rgba(214,230,255,${p.alpha})`;
      ctx.lineWidth = r;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + p.vx * h * 0.035, y + p.vy * h * 0.035);
      ctx.stroke();
    } else if (kind === "snow") {
      ctx.fillStyle = `rgba(255,255,255,${p.alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const glow = r * (kind === "dust" ? 2 : 4.5);
      const g = ctx.createRadialGradient(x, y, 0, x, y, glow);
      g.addColorStop(0, kind === "dust" ? "#fff7e0" : accent);
      g.addColorStop(1, `${kind === "dust" ? "#fff7e0" : accent}00`);
      ctx.globalAlpha = p.alpha * (0.55 + 0.45 * Math.sin(t * 2.6 + p.phase));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, glow, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Story effects such as a portal or lightning, drawn around a point of interest. */
export function drawEffect(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  effect: ScenePlan["effect"],
  accent: string,
  cx = w / 2,
  cy = h * 0.45
) {
  if (effect === "none") return;
  const s = Math.min(w, h);
  ctx.save();
  if (effect === "portal") {
    const open = Math.min(1, t / 0.7);
    ctx.translate(cx, cy);
    ctx.scale(open, open * 1.15);
    const g = ctx.createRadialGradient(0, 0, s * 0.04, 0, 0, s * 0.42);
    g.addColorStop(0, `${accent}ee`);
    g.addColorStop(0.55, `${accent}77`);
    g.addColorStop(1, `${accent}00`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = "round";
    for (let i = 0; i < 7; i++) {
      ctx.strokeStyle = i % 2 ? "#ffffffaa" : `${accent}dd`;
      ctx.lineWidth = s * (0.004 + i * 0.0012);
      ctx.beginPath();
      const a = t * (2.4 - i * 0.16) + i * 0.95;
      ctx.arc(0, 0, s * (0.12 + i * 0.038), a, a + 1.9);
      ctx.stroke();
    }
  } else if (effect === "lightning") {
    const flash = [0.25, 0.42, 2.1, 2.24, 4.6].reduce((m, at) => Math.max(m, t >= at ? Math.exp(-(t - at) * 9) : 0), 0);
    if (flash > 0.02) {
      ctx.fillStyle = `rgba(226,238,255,${flash * 0.55})`;
      ctx.fillRect(0, 0, w, h);
      const rand = seededRandom(`bolt${Math.floor(t * 1.4)}`);
      let x = w * (0.2 + rand() * 0.6);
      ctx.strokeStyle = `rgba(255,255,255,${flash})`;
      ctx.shadowColor = accent;
      ctx.shadowBlur = s * 0.04;
      ctx.lineWidth = s * 0.008;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      for (let y = 0; y < h * 0.5; y += h * 0.055) {
        x += (rand() - 0.5) * w * 0.14;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (effect === "sparkle") {
    const rand = seededRandom("sparkle");
    for (let i = 0; i < 12; i++) {
      const x = cx + (rand() - 0.5) * s * 0.9;
      const y = cy + (rand() - 0.5) * s * 0.9;
      const k = Math.max(0, Math.sin(t * 2.2 + rand() * 6.3));
      const r = s * 0.028 * k;
      ctx.fillStyle = i % 2 ? "#ffffff" : accent;
      ctx.beginPath();
      for (let j = 0; j < 8; j++) {
        const rr = j % 2 ? r * 0.22 : r;
        ctx.lineTo(x + Math.cos((j * Math.PI) / 4) * rr, y + Math.sin((j * Math.PI) / 4) * rr);
      }
      ctx.fill();
    }
  } else if (effect === "confetti") {
    const rand = seededRandom("confetti");
    const colors = [accent, "#ef4444", "#22c55e", "#3b82f6", "#facc15", "#ec4899"];
    for (let i = 0; i < 70; i++) {
      const x = wrap(rand() + Math.sin(t + i) * 0.02) * w;
      const y = wrap(rand() + t * (0.18 + rand() * 0.2)) * h;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 3 + i);
      ctx.scale(1, Math.cos(t * 6 + i));
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(-s * 0.009, -s * 0.005, s * 0.018, s * 0.011);
      ctx.restore();
    }
  } else if (effect === "speed-lines") {
    const k = Math.max(0, 1 - t / 1.1);
    const rand = seededRandom(`speed${Math.floor(t * 12)}`);
    ctx.strokeStyle = `rgba(255,255,255,${0.65 * k})`;
    for (let i = 0; i < 36; i++) {
      const a = rand() * Math.PI * 2;
      const from = s * (0.48 + rand() * 0.15);
      ctx.lineWidth = s * (0.002 + rand() * 0.006);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * from, cy + Math.sin(a) * from);
      ctx.lineTo(cx + Math.cos(a) * Math.max(w, h), cy + Math.sin(a) * Math.max(w, h));
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength: number) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Time a drawing is held for: stop-motion and sprite styles redraw at a lower rate. */
export function heldTime(t: number, style: StyleMeta): number {
  return style.holdFps ? Math.floor(t * style.holdFps + 1e-4) / style.holdFps : t;
}
