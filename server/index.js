// mermade server: serves the built app and a small JSON API over a data
// directory of plain folders.
//
//   DATA_DIR/
//     <project>/              one folder per project (any folder not starting with ".")
//       .mermade.json         optional: { name, color, description, created }
//       onboarding.mmd        diagrams and markdown docs, flat
//       .history/<file>/      snapshots: <stamp>~<auto|named>~<device>~<label>.<ext>
//     .trash/                 deleted projects and files land here, never unlinked

import http from "node:http";
import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildZip } from "./zip.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, "..", "data"));
const DIST_DIR = path.resolve(process.env.DIST_DIR || path.join(here, "..", "dist"));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";

const AUTO_SNAPSHOT_MS = 5 * 60 * 1000; // at most one autosave snapshot per 5 minutes
const MAX_AUTO_SNAPSHOTS = 60;
const MAX_BODY = 5 * 1024 * 1024;
const DOC_EXT = new Set(["mmd", "mermaid", "md", "markdown"]);
const META = ".mermade.json";
const HISTORY = ".history";
const COLORS = ["#ff3d77", "#7aa2ff", "#7ee0a8", "#ffd479", "#c4a7ff", "#5ad1e6"];

/* ------------------------------------------------------------- helpers */

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function slugify(name) {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "project"
  );
}

function checkProjectId(id) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,99}$/.test(id) || id.includes("..")) {
    throw new HttpError(400, "Invalid project id");
  }
  return id;
}

function extOf(name) {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i + 1).toLowerCase();
}

function checkFileName(name) {
  if (
    typeof name !== "string" ||
    !name ||
    name.length > 160 ||
    /[\\/\0]/.test(name) ||
    name.startsWith(".") ||
    !DOC_EXT.has(extOf(name))
  ) {
    throw new HttpError(400, "File names need a .mmd, .mermaid, .md or .markdown extension and no slashes");
  }
  return name;
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readJson(p, fallback) {
  try {
    return JSON.parse(await fs.readFile(p, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeAtomic(p, data) {
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, p);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}

function send(res, status, body, headers = {}) {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(data);
}

// The first real line of a diagram names its type; a markdown doc is typed by
// how many ```mermaid fences it holds.
function describe(name, text) {
  const ext = extOf(name);
  if (ext === "md" || ext === "markdown") {
    const count = (text.match(/```mermaid/g) || []).length;
    return { kind: "markdown", diagrams: count };
  }
  const first =
    text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("%%") && l !== "---") || "";
  const keyword = first.split(/[\s:{]/)[0] || "empty";
  return { kind: keyword, diagrams: 1 };
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

function parseStamp(s) {
  const m = s.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`).toISOString() : null;
}

function deviceOf(req) {
  const raw = String(req.headers["x-device"] || "").slice(0, 40);
  return raw.replace(/[^A-Za-z0-9 ._-]/g, "") || "unknown";
}

/* ------------------------------------------------------------ projects */

const projectDir = (id) => path.join(DATA_DIR, checkProjectId(id));

async function requireProject(id) {
  const dir = projectDir(id);
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) throw new HttpError(404, "Project not found");
  return dir;
}

async function projectMeta(id) {
  const dir = projectDir(id);
  const meta = await readJson(path.join(dir, META), {});
  return {
    id,
    name: meta.name || id,
    color: meta.color || COLORS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length],
    description: meta.description || "",
    created: meta.created || null,
  };
}

async function listFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith(".") || !DOC_EXT.has(extOf(e.name))) continue;
    const full = path.join(dir, e.name);
    const [stat, text] = await Promise.all([fs.stat(full), fs.readFile(full, "utf8")]);
    files.push({ name: e.name, mtime: stat.mtimeMs, size: stat.size, ...describe(e.name, text) });
  }
  files.sort((a, b) => b.mtime - a.mtime);
  return files;
}

async function listProjects() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true });
  const projects = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    try {
      const meta = await projectMeta(e.name);
      const files = await listFiles(path.join(DATA_DIR, e.name));
      projects.push({ ...meta, count: files.length, updated: files[0]?.mtime ?? null });
    } catch {
      // A folder name the API would refuse; leave it alone.
    }
  }
  projects.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0) || a.name.localeCompare(b.name));
  return projects;
}

async function createProject({ name, color, description }) {
  name = String(name || "").trim();
  if (!name) throw new HttpError(400, "A project needs a name");
  await fs.mkdir(DATA_DIR, { recursive: true });
  const base = slugify(name);
  let id = base;
  for (let i = 2; await exists(path.join(DATA_DIR, id)); i++) id = `${base}-${i}`;
  const dir = path.join(DATA_DIR, id);
  await fs.mkdir(dir);
  const meta = { name, color: color || COLORS[Math.floor(Math.random() * COLORS.length)], description: description || "", created: new Date().toISOString() };
  await writeAtomic(path.join(dir, META), JSON.stringify(meta, null, 2));
  return { id, ...meta, count: 0, updated: null };
}

async function updateProject(id, patch) {
  const dir = await requireProject(id);
  const metaPath = path.join(dir, META);
  const meta = await readJson(metaPath, {});
  for (const key of ["name", "color", "description"]) {
    if (typeof patch[key] === "string") meta[key] = patch[key].trim().slice(0, 500);
  }
  await writeAtomic(metaPath, JSON.stringify(meta, null, 2));
  return projectMeta(id);
}

async function moveToTrash(src, label) {
  const trash = path.join(DATA_DIR, ".trash");
  await fs.mkdir(trash, { recursive: true });
  const dest = path.join(trash, `${stamp()}~${label}`);
  await fs.rename(src, dest);
}

/* --------------------------------------------------------------- files */

async function requireFile(id, name) {
  const dir = await requireProject(id);
  const full = path.join(dir, checkFileName(name));
  const stat = await fs.stat(full).catch(() => null);
  if (!stat?.isFile()) throw new HttpError(404, "File not found");
  return { dir, full, stat };
}

async function readFileInfo(full, name) {
  const [stat, content] = await Promise.all([fs.stat(full), fs.readFile(full, "utf8")]);
  return { name, content, mtime: stat.mtimeMs, ...describe(name, content) };
}

async function snapshots(dir, name) {
  const hdir = path.join(dir, HISTORY, name);
  const entries = await fs.readdir(hdir).catch(() => []);
  return entries
    .map((file) => {
      const base = file.slice(0, file.length - extOf(file).length - 1);
      const [s, kind, device = "", label = ""] = base.split("~");
      const at = parseStamp(s);
      if (!at || (kind !== "auto" && kind !== "named")) return null;
      return { id: file, at, kind, device: decodeURIComponent(device), label: decodeURIComponent(label) };
    })
    .filter(Boolean)
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

async function snapshot(dir, name, content, { kind, device, label = "" }) {
  const hdir = path.join(dir, HISTORY, name);
  await fs.mkdir(hdir, { recursive: true });
  const file = `${stamp()}~${kind}~${encodeURIComponent(device)}~${encodeURIComponent(label).replace(/~/g, "%7E")}.${extOf(name)}`;
  await fs.writeFile(path.join(hdir, file), content);

  if (kind === "auto") {
    const autos = (await snapshots(dir, name)).filter((s) => s.kind === "auto");
    for (const old of autos.slice(MAX_AUTO_SNAPSHOTS)) await fs.rm(path.join(hdir, old.id), { force: true });
  }
  return file;
}

async function maybeAutoSnapshot(dir, name, content, device) {
  const latest = (await snapshots(dir, name)).find((s) => s.kind === "auto");
  if (latest && Date.now() - Date.parse(latest.at) < AUTO_SNAPSHOT_MS) return;
  await snapshot(dir, name, content, { kind: "auto", device });
}

async function createFile(id, { name, content = "" }, device) {
  const dir = await requireProject(id);
  const full = path.join(dir, checkFileName(String(name || "").trim()));
  if (await exists(full)) throw new HttpError(409, `“${name}” already exists in this project`);
  await writeAtomic(full, String(content));
  await snapshot(dir, name, String(content), { kind: "auto", device });
  return readFileInfo(full, name);
}

async function saveFile(id, name, { content, baseMtime, force }, device) {
  if (typeof content !== "string") throw new HttpError(400, "content must be a string");
  const { dir, full, stat } = await requireFile(id, name);
  // Another device wrote since this client last loaded: refuse unless forced,
  // so a laptop and an iPad never silently overwrite each other.
  if (!force && typeof baseMtime === "number" && stat.mtimeMs > baseMtime + 1) {
    const current = await readFileInfo(full, name);
    throw new HttpError(409, "Changed on another device", { current });
  }
  await writeAtomic(full, content);
  await maybeAutoSnapshot(dir, name, content, device);
  const after = await fs.stat(full);
  return { name, mtime: after.mtimeMs, ...describe(name, content) };
}

async function renameFile(id, name, newName) {
  const { dir, full } = await requireFile(id, name);
  checkFileName(newName);
  const dest = path.join(dir, newName);
  if (newName !== name && (await exists(dest))) throw new HttpError(409, `“${newName}” already exists`);
  await fs.rename(full, dest);
  const hsrc = path.join(dir, HISTORY, name);
  if (await exists(hsrc)) await fs.rename(hsrc, path.join(dir, HISTORY, newName)).catch(() => {});
  return readFileInfo(dest, newName);
}

async function exportZip(id) {
  const dir = await requireProject(id);
  const meta = await projectMeta(id);
  const files = await listFiles(dir);
  const entries = await Promise.all(
    files.map(async (f) => ({
      name: `${id}/${f.name}`,
      data: await fs.readFile(path.join(dir, f.name)),
      date: new Date(f.mtime),
    }))
  );
  return { zip: buildZip(entries), filename: `${slugify(meta.name)}.zip` };
}

/* --------------------------------------------------------------- router */

async function api(req, res, parts) {
  const method = req.method;
  const device = deviceOf(req);
  const [, resource, id, sub, fileName, action] = parts; // ["api", "projects", id, "files", name, action]

  if (resource !== "projects") throw new HttpError(404, "Not found");

  if (!id) {
    if (method === "GET") return send(res, 200, await listProjects());
    if (method === "POST") return send(res, 201, await createProject(await readBody(req)));
  } else if (!sub) {
    if (method === "GET") {
      const dir = await requireProject(id);
      return send(res, 200, { ...(await projectMeta(id)), files: await listFiles(dir) });
    }
    if (method === "PATCH") return send(res, 200, await updateProject(id, await readBody(req)));
    if (method === "DELETE") {
      await moveToTrash(await requireProject(id), id);
      return send(res, 200, { ok: true });
    }
  } else if (sub === "export.zip" && method === "GET") {
    const { zip, filename } = await exportZip(id);
    return send(res, 200, zip, {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
    });
  } else if (sub === "files") {
    if (!fileName) {
      if (method === "GET") return send(res, 200, await listFiles(await requireProject(id)));
      if (method === "POST") return send(res, 201, await createFile(id, await readBody(req), device));
    } else if (!action) {
      if (method === "GET") {
        const { full } = await requireFile(id, fileName);
        return send(res, 200, await readFileInfo(full, fileName));
      }
      if (method === "PUT") return send(res, 200, await saveFile(id, fileName, await readBody(req), device));
      if (method === "PATCH") {
        const body = await readBody(req);
        return send(res, 200, await renameFile(id, fileName, String(body.name || "").trim()));
      }
      if (method === "DELETE") {
        const { full } = await requireFile(id, fileName);
        await moveToTrash(full, `${id}~${fileName}`);
        return send(res, 200, { ok: true });
      }
    } else if (action === "history") {
      const { dir, full } = await requireFile(id, fileName);
      if (method === "GET") {
        const versionId = parts[6];
        if (versionId) {
          if (/[\\/]/.test(versionId) || versionId.startsWith(".")) throw new HttpError(400, "Bad version id");
          const content = await fs.readFile(path.join(dir, HISTORY, fileName, versionId), "utf8").catch(() => null);
          if (content === null) throw new HttpError(404, "Version not found");
          return send(res, 200, { id: versionId, content });
        }
        return send(res, 200, await snapshots(dir, fileName));
      }
      if (method === "POST") {
        const body = await readBody(req);
        const label = String(body.label || "").trim().slice(0, 80) || "Named version";
        const content = await fs.readFile(full, "utf8");
        const versionId = await snapshot(dir, fileName, content, { kind: "named", device, label });
        return send(res, 201, { id: versionId });
      }
    }
  }
  throw new HttpError(405, "Method not allowed");
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname).replace(/^\/+/, "");
  let full = path.join(DIST_DIR, rel);
  if (!full.startsWith(DIST_DIR)) return send(res, 400, "Bad path");
  let stat = await fs.stat(full).catch(() => null);
  if (!stat?.isFile()) {
    // Single-page app: unknown paths get index.html.
    full = path.join(DIST_DIR, "index.html");
    stat = await fs.stat(full).catch(() => null);
    if (!stat) return send(res, 404, "App not built. Run `npm run build`.");
  }
  const ext = path.extname(full);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  });
  createReadStream(full).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const parts = url.pathname
    .split("/")
    .filter(Boolean)
    .map((p) => decodeURIComponent(p));
  try {
    if (parts[0] === "api") {
      if (parts[1] === "health") return send(res, 200, { ok: true, dataDir: DATA_DIR });
      return await api(req, res, parts);
    }
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed");
    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    send(res, status, { error: err.message || "Server error", ...(err.extra || {}) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`mermade listening on http://${HOST}:${PORT}  data: ${DATA_DIR}`);
});
