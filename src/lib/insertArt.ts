import { createRigStage, type RigActor } from "./rig3d";
import { ScenePlanSchema, type AspectRatio, type ScenePlan, type StoryInsert } from "./schemas";
import type { StyleMeta } from "./styles";

const FONT = '"Segoe UI","Nirmala UI","Noto Sans Devanagari",system-ui,sans-serif';
const INK = "#1b2130";
const RED = "#e11d2e";

type Ctx = CanvasRenderingContext2D;
const font = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;

function wrap(ctx: Ctx, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...lines, line] : lines;
}

/** Draws text as large as its box allows and returns the height used. */
function fitText(ctx: Ctx, text: string, box: { x: number; y: number; w: number; h: number }, o: { weight: number; max: number; color: string; align?: "left" | "center"; middle?: boolean; stroke?: number }): number {
  let size = o.max;
  let lines: string[] = [];
  for (; size > 14; size *= 0.94) {
    ctx.font = font(o.weight, size);
    lines = wrap(ctx, text, box.w);
    if (lines.length * size * 1.22 <= box.h && lines.every((l) => ctx.measureText(l).width <= box.w)) break;
  }
  const step = size * 1.22;
  const used = lines.length * step;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = "middle";
  const x = o.align === "center" ? box.x + box.w / 2 : box.x;
  const top = box.y + (o.middle ? (box.h - used) / 2 : 0) + step / 2;
  lines.forEach((l, i) => {
    if (o.stroke) {
      ctx.lineJoin = "round";
      ctx.lineWidth = o.stroke;
      ctx.strokeStyle = "#12182a";
      ctx.strokeText(l, x, top + i * step);
    }
    ctx.fillStyle = o.color;
    ctx.fillText(l, x, top + i * step);
  });
  return used;
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[], color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function still(style: StyleMeta, plan: Partial<ScenePlan>, actors: RigActor[], speaker: string | undefined, w: number, h: number, t = 0.6): HTMLCanvasElement {
  const full = ScenePlanSchema.parse({ camera: "static", ...plan });
  const cast = full.actors.flatMap((a) => actors.find((x) => x.name === a.name) ?? []);
  const stage = createRigStage({ plan: full, actors: cast, speaker, style, width: w, height: h, durationSec: 2, seed: "insert" });
  try {
    stage.draw(t, 0);
    const copy = document.createElement("canvas");
    copy.width = w;
    copy.height = h;
    copy.getContext("2d")?.drawImage(stage.canvas, 0, 0);
    return copy;
  } finally {
    stage.dispose();
  }
}

/**
 * Draws the picture a story cuts to when no character is on screen: what a computer shows, a loud
 * pop-up message, or the end card. It uses the project's own cast, place and style.
 */
export async function drawInsert(options: {
  insert: StoryInsert;
  plan: ScenePlan;
  cast: RigActor[];
  /** Whose screen it is */
  owner?: string;
  title: string;
  tagline: string;
  style: StyleMeta;
  aspectRatio: AspectRatio;
}): Promise<Blob> {
  const { insert, plan, cast, style, aspectRatio } = options;
  const [W, H] = aspectRatio === "9:16" ? [1404, 2496] : aspectRatio === "1:1" ? [1600, 1600] : [2496, 1404];
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser could not draw the picture.");
  const u = Math.min(W, H) / 1404;

  if (insert.kind === "end") {
    ctx.drawImage(still(style, { ...plan, shot: "wide", beats: [] }, cast, undefined, W, H), 0, 0);
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, "rgba(12,18,34,.86)");
    shade.addColorStop(0.34, "rgba(12,18,34,.3)");
    shade.addColorStop(0.5, "rgba(12,18,34,0)");
    shade.addColorStop(0.68, "rgba(12,18,34,.1)");
    shade.addColorStop(0.84, "rgba(12,18,34,.85)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
    const tall = aspectRatio === "9:16";
    fitText(ctx, insert.text, { x: W * 0.06, y: H * (tall ? 0.12 : 0.05), w: W * 0.88, h: H * (tall ? 0.16 : 0.2) }, { weight: 900, max: 230 * u, color: "#ffd23f", align: "center", middle: true, stroke: 30 * u });
    fitText(ctx, options.title, { x: W * 0.08, y: H * (tall ? 0.77 : 0.8), w: W * 0.84, h: H * (tall ? 0.09 : 0.12) }, { weight: 800, max: 100 * u, color: "#ffffff", align: "center", middle: true });
    return toJpeg(canvas);
  }

  const room = still(style, { ...plan, shot: "medium", actors: [], beats: [], props: [], effect: "none" }, [], undefined, Math.round(W / 2), Math.round(H / 2));
  ctx.filter = `blur(${14 * u}px)`;
  ctx.drawImage(room, -60, -60, W + 120, H + 120);
  ctx.filter = "none";
  ctx.fillStyle = "rgba(20,28,45,.28)";
  ctx.fillRect(0, 0, W, H);

  // Desk and monitor
  const tall = H > W;
  const mw = tall ? W * 0.883 : aspectRatio === "1:1" ? W * 0.88 : W * 0.7;
  const mh = tall ? mw * 0.95 : aspectRatio === "1:1" ? H * 0.7 : H * 0.76;
  const mx = (W - mw) / 2;
  const my = tall ? H * 0.224 : H * 0.07;
  const deskY = my + mh + 220 * u * (tall ? 1 : 0.45);
  box(ctx, 0, deskY, W, H - deskY, 0, "#eef1f5");
  box(ctx, 0, deskY, W, 16 * u, 0, "#cfd6df");
  box(ctx, W / 2 - 82 * u, my + mh - 10, 164 * u, deskY - my - mh, 0, "#2b3444");
  box(ctx, W / 2 - 262 * u, deskY - 45 * u, 524 * u, 58 * u, 26 * u, "#2b3444");
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.45)";
  ctx.shadowBlur = 60 * u;
  ctx.shadowOffsetY = 24 * u;
  box(ctx, mx, my, mw, mh, 44 * u, "#141a24");
  ctx.restore();
  const pad = 36 * u;
  const L = mx + pad;
  const T = my + pad;
  const R = mw - pad * 2;
  const B = mh - pad * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(L, T, R, B, 18 * u);
  ctx.clip();
  box(ctx, L, T, R, B, 0, "#ffffff");
  box(ctx, L, T, R, 62 * u, 0, "#d8dde5");
  const video = /\b(video|youtube|tutorial|watch|how to|episode|movie|reel|song|trailer|netflix)\b/i.test(`${insert.text} ${options.tagline}`);
  // A row of browser tabs
  const tabs = Math.floor((R - 16 * u) / (video ? 77 * u : 210 * u));
  for (let i = 0; i < tabs; i++) {
    const w = (R - 16 * u) / tabs;
    const x = L + 8 * u + i * w;
    box(ctx, x, T + 12 * u, w - 6 * u, 60 * u, 12 * u, i === (video ? 6 % tabs : 0) ? "#ffffff" : "#c2c9d4");
    box(ctx, x + 18 * u, T + 24 * u, 28 * u, 22 * u, 7 * u, video ? RED : ["#2563eb", "#16a34a", "#f59e0b", "#7c3aed"][i % 4]);
  }
  box(ctx, L, T + 62 * u, R, 70 * u, 0, "#ffffff");
  box(ctx, L + 24 * u, T + 72 * u, R - 48 * u, 48 * u, 24 * u, "#eef1f5");
  const top = T + 146 * u;
  const owner = cast.find((c) => c.name === options.owner) ?? cast[0];

  if (video && owner) {
    const textH = 190 * u;
    const vw = R - 48 * u;
    const vh = B - (top - T) - textH - 24 * u;
    const face = still(style, { ...plan, shot: "close", props: [], effect: "none", beats: [], actors: [{ name: owner.name, x: 0, facing: "camera", action: "idle", emotion: "surprised" }] }, [owner], owner.name, Math.round(vw / 2) * 2, Math.round(vh / 2) * 2);
    // Cropped in on the face, because small pictures need big expressions
    const zoom = 0.72;
    ctx.drawImage(face, (face.width * (1 - zoom)) / 2, face.height * (1 - zoom) * 0.3, face.width * zoom, face.height * zoom, L + 24 * u, top, vw, vh);
    box(ctx, L + 24 * u, top + vh - 54 * u, vw, 54 * u, 0, "rgba(0,0,0,.55)");
    box(ctx, L + 24 * u, top + vh - 60 * u, vw * 0.72, 10 * u, 0, RED);
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(L + 24 * u + vw * 0.72, top + vh - 55 * u, 14 * u, 0, Math.PI * 2);
    ctx.fill();
    fitText(ctx, "▶   7:42 / 10:00", { x: L + 48 * u, y: top + vh - 50 * u, w: vw * 0.5, h: 46 * u }, { weight: 600, max: 28 * u, color: "#ffffff", middle: true });
    if (insert.kind === "screen") fitText(ctx, insert.text.replace(/\.$/, ""), { x: L + 28 * u, y: top + vh + 14 * u, w: vw - 8 * u, h: textH }, { weight: 800, max: 70 * u, color: "#0f1115", middle: true });
  } else {
    box(ctx, L, top - 14 * u, R, B, 0, "#f6f8fb");
    // A pop-up covers the page, so its words are only drawn once
    if (insert.kind === "screen") fitText(ctx, insert.text, { x: L + 70 * u, y: top, w: R - 140 * u, h: B - (top - T) - 20 * u }, { weight: 800, max: 130 * u, color: "#0f1115", align: "center", middle: true });
  }
  if (insert.kind === "notice") box(ctx, L, T, R, B, 0, "rgba(10,14,24,.62)");
  ctx.restore();

  if (insert.kind === "notice") {
    // The first short sentence shouts from the red bar, and a number such as "8 hours" fills the card
    const [, head, rest] = insert.text.match(/^([^.!?।:]{2,28}[.!?।:])\s+(.+)$/) ?? ["", "", insert.text];
    const amount = rest.match(/\d[\d,.]*\s*(?:%|[\p{L}\p{M}]+)?/u)?.[0]?.trim();
    const cw = tall ? W * 0.926 : mw * 0.82;
    const ch = tall ? cw * 0.68 : mh * 0.86;
    const cx = (W - cw) / 2;
    const cy = my + (mh - ch) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.5)";
    ctx.shadowBlur = 70 * u;
    box(ctx, cx, cy, cw, ch, 56 * u, "#ffffff");
    ctx.restore();
    const bar = ch * 0.24;
    box(ctx, cx, cy, cw, bar, [56 * u, 56 * u, 0, 0], RED);
    fitText(ctx, (head || "New notification").replace(/:$/, ""), { x: cx + 50 * u, y: cy + 10 * u, w: cw - 100 * u, h: bar - 20 * u }, { weight: 900, max: 108 * u, color: "#ffffff", align: "center", middle: true });
    const inner = { x: cx + 60 * u, w: cw - 120 * u };
    const body = { ...inner, y: cy + bar + 24 * u, h: ch - bar - 48 * u };
    if (amount && amount.length < rest.length) {
      const [before, after] = [rest.slice(0, rest.indexOf(amount)).trim(), rest.slice(rest.indexOf(amount) + amount.length).trim()];
      const small = { weight: 700, max: 66 * u, color: INK, align: "center" as const, middle: true };
      if (before) fitText(ctx, before, { ...inner, y: body.y, h: body.h * 0.26 }, small);
      fitText(ctx, amount, { ...inner, y: body.y + body.h * (before ? 0.25 : 0.05), h: body.h * 0.46 }, { weight: 900, max: 250 * u, color: RED, align: "center", middle: true });
      if (after) fitText(ctx, after, { ...inner, y: body.y + body.h * 0.73, h: body.h * 0.26 }, small);
    } else {
      fitText(ctx, rest, body, { weight: 800, max: 130 * u, color: INK, align: "center", middle: true });
    }
  }
  return toJpeg(canvas);
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This browser could not save the picture."))), "image/jpeg", 0.92)
  );
}
