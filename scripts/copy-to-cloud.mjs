// Copies the projects, characters and media in studio-data/ to the online studio.
// Run: npm run cloud:copy        It asks for the address and the studio password.
// Safe to run again: files that are already online are skipped, newer online work is kept.
import { promises as fs } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { uploadPresigned } from "@vercel/blob/client";
import { cloudPath, projectMediaKeys } from "../src/lib/cloudPaths.ts";

const DATA = path.join(import.meta.dirname, "..", "studio-data");
const TYPES = {
  ".mp4": "video/mp4", ".webm": "video/webm", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
};
const LIMIT_BYTES = 1024 ** 3; // free Vercel plan
const mb = (n) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
/** Ends the script by itself: on Windows, process.exit() right after a request can crash Node. */
class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};
process.on("uncaughtException", (err) => {
  console.error(`\n${err instanceof Stop ? err.message : `Something went wrong: ${err.message}`}`);
  process.exitCode = 1;
});

async function askHidden(question) {
  process.stdout.write(question);
  if (!process.stdin.isTTY) return (await createInterface({ input: process.stdin }).question("")).trim();
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let text = "";
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") {
          process.stdin.off("data", onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write("\n");
          return resolve(text.trim());
        }
        if (c === "\u0003") process.exit(1);
        if (c === "\u0008" || c === "\u007f") {
          if (text) process.stdout.write("\b \b");
          text = text.slice(0, -1);
        } else if (c >= " ") {
          text += c;
          process.stdout.write("*");
        }
      }
    };
    process.stdin.on("data", onData);
  });
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Finds each stored file by its key, e.g. take:abc → media/takes/abc.mp4 */
async function indexFolder(folder) {
  const found = new Map();
  const dir = path.join(DATA, folder);
  for (const name of await fs.readdir(dir).catch(() => [])) {
    const { name: id, ext } = path.parse(name);
    if (TYPES[ext.toLowerCase()]) found.set(`${folder}/${id}`, { file: path.join(dir, name), type: TYPES[ext.toLowerCase()] });
  }
  return found;
}

// --- where to
let address = process.argv[2];
if (!address) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  address = (await rl.question("Address of the online studio (for example https://my-studio.vercel.app): ")).trim();
  rl.close();
}
if (!/^https?:\/\//.test(address)) address = `https://${address}`;
const base = new URL(address).origin;
if (!base.startsWith("https://") && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base)) {
  stop("Use an https:// address, so your password is not sent in the open.");
}

const info = await fetch(`${base}/api/login`).then((r) => r.json()).catch(() => null);
if (!info) stop(`${base} did not answer as a Kissa Ghar studio. Check the address, and that the newest version is deployed.`);
if (!info.configured) stop("The online studio has no password yet. Add STUDIO_PASSWORD in Vercel, redeploy, then run this again.");

const password = await askHidden("Studio password: ");
const login = await fetch(`${base}/api/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ password }),
});
if (!login.ok) stop("That password was not accepted.");
const headers = { cookie: login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") };

const stored = await fetch(`${base}/api/storage/upload`, { headers }).then((r) => r.json()).catch(() => null);
if (stored?.mode === "none") stop("The online studio has no storage yet. Create a private Blob store in Vercel, redeploy, then run this again.");
if (!stored?.ok) stop("The online storage could not be read. Check in Vercel that the Blob store is connected to this project.");
const online = new Map(stored.files.map((f) => [f.path, f]));

// --- what to send
const upload = (key, body, type, ifMatch) =>
  uploadPresigned(cloudPath(key), body, {
    access: "private",
    handleUploadUrl: `${base}/api/storage/upload`,
    headers,
    contentType: type,
    clientPayload: JSON.stringify({ key, ifMatch }),
  });

const projects = [];
for (const name of await fs.readdir(path.join(DATA, "projects")).catch(() => [])) {
  const project = name.endsWith(".json") ? await readJson(path.join(DATA, "projects", name)) : null;
  if (project?.id && project?.title) projects.push(project);
}
const characters = await readJson(path.join(DATA, "vault", "characters.json"), []);
const world = await readJson(path.join(DATA, "vault", "world.json"), []);

const files = new Map();
for (const folder of ["media/assets", "media/takes", "media/audio", "vault/images", "vault/world"]) {
  for (const [k, v] of await indexFolder(folder)) files.set(k, v);
}
const keys = new Set([
  ...projects.flatMap(projectMediaKeys),
  ...characters.map((c) => `vault:${c.id}`),
  ...world.map((w) => `world:${w.id}`),
]);
const media = [];
let missing = 0;
let already = 0;
for (const key of keys) {
  const found = files.get(cloudPath(key));
  if (!found) {
    if (!/^(vault|world):/.test(key)) missing++;
    continue;
  }
  const { size } = await fs.stat(found.file);
  if (online.get(cloudPath(key))?.size === size) already++;
  else media.push({ key, size, ...found });
}

const sendBytes = media.reduce((n, m) => n + m.size, 0);
const onlineBytes = stored.files.reduce((n, f) => n + f.size, 0);
console.log(`\n${projects.length} projects, ${characters.length} characters, ${world.length} World Bible entries.`);
console.log(`${media.length} files to send (${mb(sendBytes)}), ${already} already online.`);
if (missing) console.log(`${missing} files are used by a project but are not in studio-data, so they are left out.`);
if (onlineBytes + sendBytes > LIMIT_BYTES * 0.9) {
  stop(`That would fill the free 1 GB of Vercel storage (now ${mb(onlineBytes)}). Delete some projects first.`);
}

// --- send
let failed = 0;
let sent = 0;
const queue = [...media];
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      try {
        await upload(m.key, new Blob([await fs.readFile(m.file)], { type: m.type }), m.type);
        console.log(`  [${++sent}/${media.length}] ${path.basename(m.file)} ${mb(m.size)}`);
      } catch (err) {
        failed++;
        console.log(`  Not sent: ${path.basename(m.file)} (${err.message})`);
      }
    }
  })
);

// Projects go last, so an online project never points at a clip that is not there yet
for (const project of projects) {
  const existing = online.get(cloudPath(`project:${project.id}`));
  try {
    if (existing) {
      const res = await fetch(`${base}/api/storage/projects?id=${encodeURIComponent(project.id)}`, { headers });
      if (!res.ok) throw new Error("the online version could not be read");
      if (((await res.json()).updatedAt || 0) >= (project.updatedAt || 0)) {
        console.log(`  Kept the online version of "${project.title}" (same or newer)`);
        continue;
      }
    }
    const body = new Blob([JSON.stringify(project)], { type: "application/json" });
    await upload(`project:${project.id}`, body, "application/json", existing?.etag);
    console.log(`  Project "${project.title}"`);
  } catch (err) {
    failed++;
    console.log(`  Not sent: project "${project.title}" (${err.message})`);
  }
}

async function sendList(route, listName, bodyName, items) {
  const current = await fetch(`${base}/api/storage/${route}`, { headers }).then((r) => r.json()).catch(() => ({}));
  const have = new Map((current[listName] ?? []).map((i) => [i.id, i.updatedAt || 0]));
  // Oldest first, so the newest ends up on top as it is here
  for (const item of [...items].reverse()) {
    if (have.has(item.id) && have.get(item.id) >= (item.updatedAt || 0)) continue;
    const res = await fetch(`${base}/api/storage/${route}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ [bodyName]: item }),
    }).catch(() => null);
    const answer = await res?.json().catch(() => null);
    if (res?.ok) console.log(`  ${bodyName === "character" ? "Character" : "World Bible entry"} "${item.name ?? item.id}"`);
    else {
      failed++;
      console.log(`  Not sent: "${item.name ?? item.id}" (${answer?.error ?? "no answer"})`);
    }
  }
}
await sendList("vault", "characters", "character", characters);
await sendList("world", "items", "item", world);

if (failed) stop(`${failed} could not be sent. Run this again: it carries on where it stopped.`);
console.log(`\nDone. Open ${base} to see everything. Your files here were not changed.`);
