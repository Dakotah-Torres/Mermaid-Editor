import { api, DEVICE } from "./api.js";
import { createEditor } from "./editor.js";
import {
  createPreview,
  renderThumbnail,
  exportSvg,
  exportPng,
  copyPng,
  setDiagramTheme,
  getDiagramTheme,
  DIAGRAM_THEMES,
  download,
} from "./preview.js";
import { TEMPLATES, kindInfo, kindOfSource, docsUrl } from "./templates.js";
import { h, icon, badge, showMenu, closeMenu, promptDialog, confirmDialog, toast, relTime, clockTime } from "./ui.js";
import { openPalette, closePalette, paletteOpen } from "./palette.js";

/* ================================================================ state */

const S = {
  projects: [],
  project: null, // { id, name, color, description, files: [] }
  view: "home", // home | overview | editor
  tabs: [],
  active: null,
  docs: new Map(), // file name -> { content, saved, mtime, status, savedAt, timer, saving, again }
  filter: "all",
  layout: localStorage.getItem("mermade-layout") || "split",
  online: true,
  versionPreview: null,
};

const $ = (id) => document.getElementById(id);
const app = $("app");
const sidebar = $("sidebar");
const main = $("main");
const crumbs = $("crumbs");
const statusbar = $("statusbar");
const saveStatusBtn = $("save-status");
const exportBtn = $("export-btn");

const isMarkdownName = (name) => /\.(md|markdown)$/i.test(name || "");
const stem = (name) => name.replace(/\.(mmd|mermaid|md|markdown)$/i, "");
const pendingKey = (pid, name) => `mermade-pending:${pid}/${name}`;
const activeDoc = () => (S.active ? S.docs.get(S.active) : null);
const fileEntry = (name) => S.project?.files.find((f) => f.name === name);
const narrow = () => window.matchMedia("(max-width: 1000px)").matches;

/* =============================================================== routing */

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}
const projectHash = (id) => `#/p/${encodeURIComponent(id)}`;
const fileHash = (id, name) => `#/p/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;

async function route() {
  closePalette();
  closeMenu();
  const [, kind, pid, file] = location.hash.replace(/^#/, "").split("/").map(decodeURIComponent);

  if (kind !== "p" || !pid) {
    await refreshProjects();
    const last = localStorage.getItem("mermade-last-project");
    const target = S.projects.find((p) => p.id === last) || S.projects[0];
    if (target) return go(projectHash(target.id));
    S.project = null;
    return showView("home");
  }

  if (S.project?.id !== pid) {
    const ok = await loadProject(pid);
    if (!ok) return;
  }

  if (file) {
    if (!fileEntry(file)) {
      toast(`“${file}” isn’t in this project`, "error");
      return go(projectHash(pid));
    }
    await openFile(file);
    showView("editor");
  } else {
    showView("overview");
  }
}

async function refreshProjects() {
  try {
    S.projects = await api.projects();
    setOnline(true);
  } catch (err) {
    handleNetError(err);
  }
}

async function loadProject(pid) {
  await flushAll();
  let project;
  try {
    project = await api.project(pid);
    setOnline(true);
  } catch (err) {
    if (err.status === 404) {
      toast("That project no longer exists", "error");
      localStorage.removeItem("mermade-last-project");
      go("#/");
    } else handleNetError(err);
    return false;
  }
  for (const name of S.docs.keys()) editor.forget(name);
  S.docs.clear();
  S.project = project;
  S.filter = "all";
  S.tabs = JSON.parse(localStorage.getItem(`mermade-tabs:${pid}`) || "[]").filter((n) => fileEntry(n));
  S.active = null;
  localStorage.setItem("mermade-last-project", pid);
  refreshProjects().then(renderSidebar);
  return true;
}

async function reloadFileList() {
  if (!S.project) return;
  try {
    const p = await api.project(S.project.id);
    S.project.files = p.files;
    S.project.name = p.name;
    S.project.color = p.color;
    S.project.description = p.description;
  } catch (err) {
    handleNetError(err);
  }
}

function showView(view) {
  S.view = view;
  app.dataset.view = view;
  workspace.el.hidden = view !== "editor";
  overviewEl.hidden = view !== "overview";
  homeEl.hidden = view !== "home";
  if (view === "overview") renderOverview();
  if (view === "home") renderHome();
  if (narrow()) setSidebar(false);
  renderSidebar();
  renderCrumbs();
  renderSaveStatus();
  renderStatusbar();
  exportBtn.classList.toggle("hidden", view === "home");
  if (view === "editor") requestAnimationFrame(() => editor.focus());
}

/* ============================================================ documents */

async function openFile(name) {
  if (S.active === name && S.docs.has(name)) return;
  if (S.active) editor.stash(S.active);

  let doc = S.docs.get(name);
  if (!doc) {
    let info;
    try {
      info = await api.file(S.project.id, name);
      setOnline(true);
    } catch (err) {
      handleNetError(err);
      const pending = readPending(name);
      if (!pending) {
        toast("Couldn’t load that diagram", "error");
        return;
      }
      info = { content: pending.content, mtime: pending.baseMtime };
    }
    doc = { content: info.content, saved: info.content, mtime: info.mtime, status: "saved", savedAt: info.mtime };
    S.docs.set(name, doc);

    // Edits that never reached the server (offline, closed tab) win if the
    // server copy hasn't moved on since; otherwise ask.
    const pending = readPending(name);
    if (pending && pending.content !== info.content) {
      if (!(info.mtime > pending.baseMtime + 1)) {
        doc.content = pending.content;
        doc.status = "dirty";
        scheduleSave(name, 50);
      } else {
        doc.conflict = { content: info.content, mtime: info.mtime };
        doc.content = pending.content;
        doc.mtime = pending.baseMtime;
        doc.status = "conflict";
      }
    } else if (pending) clearPending(name);
  }

  if (!S.tabs.includes(name)) S.tabs.push(name);
  S.active = name;
  persistTabs();
  S.versionPreview = null;
  editor.open(name, doc.content, isMarkdownName(name));
  preview.reset();
  renderTabs();
  renderDoc();
  if (doc.status === "conflict") resolveConflict(name);
}

function onEdit(text) {
  const name = S.active;
  const doc = activeDoc();
  if (!doc) return;
  doc.content = text;
  if (S.versionPreview) {
    S.versionPreview = null;
    renderVersionBanner();
  }
  if (doc.status !== "conflict") doc.status = text === doc.saved ? "saved" : "dirty";
  writePending(name, doc);
  scheduleSave(name);
  scheduleRender();
  renderSaveStatus();
  renderTabs();
}

function scheduleSave(name, delay = 800) {
  const doc = S.docs.get(name);
  if (!doc) return;
  clearTimeout(doc.timer);
  doc.timer = setTimeout(() => saveDoc(name), delay);
}

async function saveDoc(name, { force = false } = {}) {
  const doc = S.docs.get(name);
  if (!doc || !S.project) return;
  clearTimeout(doc.timer);
  if (doc.status === "conflict" && !force) return;
  if (doc.content === doc.saved && !force) {
    doc.status = "saved";
    clearPending(name);
    renderSaveStatus();
    return;
  }
  if (doc.saving) {
    doc.again = true;
    return;
  }
  const pid = S.project.id;
  const content = doc.content;
  doc.saving = true;
  doc.status = "saving";
  renderSaveStatus();
  try {
    const res = await api.saveFile(pid, name, content, doc.mtime, force);
    if (S.project?.id !== pid) return;
    doc.mtime = res.mtime;
    doc.saved = content;
    doc.savedAt = Date.now();
    doc.conflict = null;
    doc.status = doc.content === content ? "saved" : "dirty";
    if (doc.status === "saved") clearPending(name);
    const entry = fileEntry(name);
    if (entry) Object.assign(entry, { mtime: res.mtime, kind: res.kind, diagrams: res.diagrams });
    setOnline(true);
    renderSidebar();
  } catch (err) {
    if (err.status === 409 && err.body?.current) {
      doc.status = "conflict";
      doc.conflict = err.body.current;
      resolveConflict(name);
    } else {
      doc.status = "offline";
      handleNetError(err);
      scheduleSave(name, 5000);
    }
  } finally {
    doc.saving = false;
    renderSaveStatus();
    renderTabs();
    if (doc.again || (doc.status === "dirty" && doc.content !== doc.saved)) {
      doc.again = false;
      scheduleSave(name, 300);
    }
  }
}

async function flushAll() {
  await Promise.all([...S.docs.keys()].map((name) => S.docs.get(name).content !== S.docs.get(name).saved && saveDoc(name)));
}

async function resolveConflict(name) {
  const doc = S.docs.get(name);
  if (!doc?.conflict || doc.resolving) return;
  doc.resolving = true;
  const choice = await confirmDialog({
    title: "Changed on another device",
    message: `“${stem(name)}” was saved from another device while you were editing here. Keep your version here, or load the other one? Either way, the version you don't keep stays in version history.`,
    confirm: "Keep mine",
    alt: "Load the other version",
    cancel: "Decide later",
  });
  doc.resolving = false;
  if (choice === true) {
    doc.mtime = doc.conflict.mtime;
    doc.status = "dirty";
    await saveDoc(name, { force: true });
  } else if (choice === "alt") {
    // Keep what was typed here as a named version before replacing it.
    try {
      await api.saveFile(S.project.id, name, doc.content, null, true);
      await api.nameVersion(S.project.id, name, `Unsaved edits from ${DEVICE}`);
      await api.saveFile(S.project.id, name, doc.conflict.content, null, true);
      const fresh = await api.file(S.project.id, name);
      Object.assign(doc, { content: fresh.content, saved: fresh.content, mtime: fresh.mtime, status: "saved", conflict: null });
    } catch (err) {
      handleNetError(err);
      return;
    }
    clearPending(name);
    editor.forget(name);
    if (S.active === name) {
      editor.open(name, doc.content, isMarkdownName(name));
      renderDoc();
    }
  }
  renderSaveStatus();
}

function readPending(name) {
  try {
    return JSON.parse(localStorage.getItem(pendingKey(S.project.id, name)));
  } catch {
    return null;
  }
}
function writePending(name, doc) {
  try {
    localStorage.setItem(pendingKey(S.project.id, name), JSON.stringify({ content: doc.content, baseMtime: doc.mtime, at: Date.now() }));
  } catch {
    /* storage full: the server save still runs */
  }
}
function clearPending(name) {
  if (S.project) localStorage.removeItem(pendingKey(S.project.id, name));
}

function persistTabs() {
  if (S.project) localStorage.setItem(`mermade-tabs:${S.project.id}`, JSON.stringify(S.tabs));
}

function closeTab(name) {
  const i = S.tabs.indexOf(name);
  if (i === -1) return;
  const doc = S.docs.get(name);
  if (doc && doc.content !== doc.saved) saveDoc(name);
  S.tabs.splice(i, 1);
  persistTabs();
  if (S.active === name) {
    S.active = null;
    const next = S.tabs[i] || S.tabs[i - 1];
    go(next ? fileHash(S.project.id, next) : projectHash(S.project.id));
  } else renderTabs();
}

/* ================================================================ network */

function setOnline(online) {
  if (S.online === online) return;
  S.online = online;
  renderSaveStatus();
  renderSidebar();
  if (online) for (const [name, doc] of S.docs) if (doc.status === "offline") scheduleSave(name, 100);
}

function handleNetError(err) {
  if (err.offline || err.status >= 500) setOnline(false);
  else toast(err.message, "error");
}

window.addEventListener("online", () => {
  setOnline(true);
  for (const [name, doc] of S.docs) if (doc.content !== doc.saved) scheduleSave(name, 100);
});

// Coming back to this tab (say, after editing on the iPad): pick up changes.
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "hidden") {
    for (const [name, doc] of S.docs) if (doc.content !== doc.saved) writePending(name, doc);
    return;
  }
  if (!S.project) return;
  await reloadFileList();
  const doc = activeDoc();
  const entry = fileEntry(S.active);
  if (doc && entry && doc.status === "saved" && entry.mtime > doc.mtime + 1) {
    try {
      const fresh = await api.file(S.project.id, S.active);
      Object.assign(doc, { content: fresh.content, saved: fresh.content, mtime: fresh.mtime, savedAt: fresh.mtime });
      editor.forget(S.active);
      editor.open(S.active, fresh.content, isMarkdownName(S.active));
      renderDoc();
      toast("Updated with changes from another device");
    } catch (err) {
      handleNetError(err);
    }
  }
  if (S.view === "overview") renderOverview();
  renderSidebar();
});

window.addEventListener("beforeunload", (e) => {
  for (const [name, doc] of S.docs) {
    if (doc.content !== doc.saved) {
      writePending(name, doc);
      e.preventDefault();
    }
  }
});

/* ============================================================ top bar UI */

function renderCrumbs() {
  crumbs.innerHTML = "";
  if (!S.project) return;
  crumbs.append(
    h("span", { class: "crumb-sep" }, "/"),
    h("a", { class: "crumb", href: projectHash(S.project.id) }, S.project.name)
  );
  if (S.view === "editor" && S.active) {
    crumbs.append(h("span", { class: "crumb-sep" }, "/"), h("span", { class: "crumb current" }, stem(S.active)));
  }
}

function renderSaveStatus() {
  const doc = S.view === "editor" ? activeDoc() : null;
  saveStatusBtn.classList.toggle("hidden", !doc);
  if (!doc) return;
  let ic = "cloudCheck";
  let text = `Saved · ${relTime(doc.savedAt)}`;
  let cls = "ok";
  if (!S.online || doc.status === "offline") {
    ic = "cloudOff";
    text = "Offline · kept on this device";
    cls = "warn";
  } else if (doc.status === "conflict") {
    ic = "alert";
    text = "Changed on another device";
    cls = "error";
  } else if (doc.status === "saving" || doc.status === "dirty") {
    ic = "cloudUp";
    text = "Saving…";
    cls = "busy";
  }
  saveStatusBtn.className = `save-status ${cls}`;
  saveStatusBtn.replaceChildren(icon(ic), h("span", {}, text));
}
setInterval(renderSaveStatus, 30_000);

saveStatusBtn.addEventListener("click", () => {
  const doc = activeDoc();
  if (doc?.status === "conflict") resolveConflict(S.active);
  else toggleHistory();
});

/* ============================================================== sidebar */

function setSidebar(open) {
  app.classList.toggle("sidebar-closed", !open);
  if (!narrow()) localStorage.setItem("mermade-sidebar", open ? "1" : "0");
}
function toggleSidebar() {
  setSidebar(app.classList.contains("sidebar-closed"));
}
$("sidebar-toggle").addEventListener("click", toggleSidebar);
$("scrim").addEventListener("click", () => setSidebar(false));
setSidebar(narrow() ? false : localStorage.getItem("mermade-sidebar") !== "0");

function projectAvatar(p, size = "") {
  return h("span", { class: `avatar ${size}`, style: { background: p.color } }, (p.name || "?").trim()[0]?.toUpperCase() || "?");
}

function renderSidebar() {
  sidebar.innerHTML = "";
  const p = S.project;

  if (p) {
    const docs = p.files.filter((f) => f.kind === "markdown").length;
    const switcher = h(
      "button",
      { class: "project-switch", type: "button", onclick: (e) => projectMenu(e.currentTarget) },
      projectAvatar(p),
      h(
        "span",
        { class: "project-switch-text" },
        h("strong", {}, p.name),
        h("small", {}, `${p.files.length - docs} diagram${p.files.length - docs === 1 ? "" : "s"}${docs ? ` · ${docs} doc${docs === 1 ? "" : "s"}` : ""}`)
      ),
      icon("updown", 14)
    );
    sidebar.append(switcher);

    sidebar.append(
      h(
        "div",
        { class: "side-heading" },
        h("span", {}, "Diagrams"),
        h("button", { class: "ib sm", "aria-label": "New diagram", title: "New diagram (Alt+N)", onclick: newDiagramPicker }, icon("plus"))
      )
    );
    const list = h("div", { class: "side-list" });
    const files = [...p.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const f of files) {
      const info = kindInfo(f.kind);
      const doc = S.docs.get(f.name);
      const unsaved = doc && doc.content !== doc.saved;
      const row = h(
        "div",
        { class: `side-row${S.view === "editor" && S.active === f.name ? " active" : ""}` },
        h(
          "a",
          { class: "side-link", href: fileHash(p.id, f.name), title: f.name },
          badge(info),
          h(
            "span",
            { class: "side-text" },
            h("span", { class: "side-name" }, stem(f.name)),
            h("span", { class: "side-meta" }, f.kind === "markdown" ? `Markdown · ${f.diagrams} diagram${f.diagrams === 1 ? "" : "s"}` : info.label)
          ),
          unsaved ? h("span", { class: "dot", title: "Saving" }) : null
        ),
        h("button", { class: "ib sm side-more", "aria-label": `Actions for ${stem(f.name)}`, onclick: (e) => fileMenu(e.currentTarget, f.name) }, icon("more"))
      );
      list.append(row);
    }
    if (!files.length) list.append(h("p", { class: "side-empty" }, "No diagrams yet."));
    sidebar.append(list);
  }

  const others = S.projects.filter((x) => x.id !== p?.id);
  if (others.length || !p) {
    sidebar.append(h("div", { class: "side-heading" }, h("span", {}, p ? "Other projects" : "Projects")));
    const plist = h("div", { class: "side-list" });
    for (const o of others.slice(0, 8)) {
      plist.append(
        h(
          "div",
          { class: "side-row" },
          h("a", { class: "side-link compact", href: projectHash(o.id) }, projectAvatar(o, "sm"), h("span", { class: "side-name" }, o.name), h("span", { class: "side-count" }, o.count))
        )
      );
    }
    sidebar.append(plist);
  }
  sidebar.append(
    h(
      "button",
      { class: "side-new-project", type: "button", onclick: newProject },
      icon("plus", 14),
      "New project"
    )
  );

  sidebar.append(
    h(
      "div",
      { class: "side-footer" },
      h("span", { class: `conn ${S.online ? "on" : "off"}` }),
      h("span", { class: "side-footer-text" }, S.online ? `${location.hostname || "server"} · connected` : "Server unreachable"),
      h("span", { class: "side-device" }, DEVICE)
    )
  );
}

function projectMenu(anchor) {
  const items = [{ heading: "Switch project" }];
  for (const p of S.projects) {
    items.push({ label: p.name, swatch: p.color, swatchText: p.name[0]?.toUpperCase(), hint: String(p.count), active: p.id === S.project?.id, run: () => go(projectHash(p.id)) });
  }
  items.push("-", { label: "New project", icon: "plus", run: newProject }, { label: "Import folder as project", icon: "folder", run: () => $("import-folder").click() });
  if (S.project) {
    items.push(
      "-",
      { label: "Rename project", icon: "edit", run: renameProject },
      { label: "Export project (.zip)", icon: "zip", run: exportProjectZip },
      { label: "Delete project", icon: "trash", danger: true, run: deleteProject }
    );
  }
  showMenu(anchor, items);
}

function fileMenu(anchor, name) {
  showMenu(
    anchor,
    [
      { label: "Open", icon: "chevronRight", run: () => go(fileHash(S.project.id, name)) },
      { label: "Rename", icon: "edit", run: () => renameFile(name) },
      { label: "Duplicate", icon: "copy", run: () => duplicateFile(name) },
      "-",
      { label: "Delete", icon: "trash", danger: true, run: () => deleteFile(name) },
    ],
    { align: "right" }
  );
}

/* ====================================================== project actions */

async function newProject() {
  const name = await promptDialog({ title: "New project", label: "Project name", value: "", confirm: "Create project" });
  if (!name) return;
  try {
    const p = await api.createProject({ name });
    await refreshProjects();
    go(projectHash(p.id));
  } catch (err) {
    handleNetError(err);
  }
}

async function renameProject() {
  const name = await promptDialog({ title: "Rename project", label: "Project name", value: S.project.name, confirm: "Rename" });
  if (!name || name === S.project.name) return;
  try {
    await api.updateProject(S.project.id, { name });
    S.project.name = name;
    await refreshProjects();
    renderSidebar();
    renderCrumbs();
    if (S.view === "overview") renderOverview();
  } catch (err) {
    handleNetError(err);
  }
}

async function editDescription() {
  const description = await promptDialog({ title: "Project description", label: "Description", value: S.project.description, confirm: "Save" });
  if (description === null) return;
  try {
    await api.updateProject(S.project.id, { description });
    S.project.description = description;
    renderOverview();
  } catch (err) {
    handleNetError(err);
  }
}

async function deleteProject() {
  const p = S.project;
  const ok = await confirmDialog({
    title: `Delete “${p.name}”?`,
    message: `Its ${p.files.length} file${p.files.length === 1 ? "" : "s"} move to the server's .trash folder, so they can still be recovered from there.`,
    confirm: "Delete project",
    danger: true,
  });
  if (!ok) return;
  try {
    await api.deleteProject(p.id);
    localStorage.removeItem(`mermade-tabs:${p.id}`);
    localStorage.removeItem("mermade-last-project");
    S.project = null;
    S.docs.clear();
    go("#/");
  } catch (err) {
    handleNetError(err);
  }
}

function exportProjectZip() {
  const a = h("a", { href: api.exportUrl(S.project.id), download: "" });
  document.body.append(a);
  a.click();
  a.remove();
}

/* ========================================================= file actions */

function uniqueName(base, ext) {
  const taken = new Set(S.project.files.map((f) => f.name.toLowerCase()));
  let name = `${base}.${ext}`;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}.${ext}`;
  return name;
}

function cleanBase(text) {
  return text.replace(/[\\/\0]/g, "-").replace(/^\.+/, "").replace(/\.(mmd|mermaid|md|markdown)$/i, "").trim().slice(0, 120);
}

function newDiagramPicker() {
  openPalette(paletteItems(), { only: ["New from template"], placeholder: "Pick a diagram type…" });
}

async function createFromTemplate(t) {
  if (!S.project) {
    toast("Create a project first", "error");
    return newProject();
  }
  const defaultName = t.id === "markdown" ? "Notes" : t.name.replace(/ diagram$| chart$/i, "");
  const input = await promptDialog({ title: `New ${t.name.toLowerCase()}`, label: "Name", value: uniqueName(defaultName, t.ext || "mmd").replace(/\.\w+$/, ""), confirm: "Create" });
  if (!input) return;
  const base = cleanBase(input);
  if (!base) return;
  const name = uniqueName(base, t.ext || "mmd");
  try {
    const info = await api.createFile(S.project.id, name, t.source);
    S.project.files.unshift({ name: info.name, mtime: info.mtime, size: t.source.length, kind: info.kind, diagrams: info.diagrams });
    go(fileHash(S.project.id, name));
  } catch (err) {
    handleNetError(err);
  }
}

async function renameFile(name) {
  const ext = name.slice(name.lastIndexOf(".") + 1);
  const input = await promptDialog({ title: "Rename diagram", label: "Name", value: stem(name), confirm: "Rename" });
  if (!input) return;
  const newName = `${cleanBase(input)}.${ext}`;
  if (newName === name) return;
  try {
    const doc = S.docs.get(name);
    if (doc && doc.content !== doc.saved) await saveDoc(name);
    const info = await api.renameFile(S.project.id, name, newName);
    const entry = fileEntry(name);
    if (entry) entry.name = info.name;
    if (doc) {
      S.docs.delete(name);
      S.docs.set(newName, doc);
      editor.rename(name, newName);
      localStorage.removeItem(pendingKey(S.project.id, name));
    }
    S.tabs = S.tabs.map((n) => (n === name ? newName : n));
    persistTabs();
    if (S.active === name) {
      S.active = newName;
      history.replaceState(null, "", fileHash(S.project.id, newName));
    }
    renderSidebar();
    renderTabs();
    renderCrumbs();
    if (S.view === "overview") renderOverview();
  } catch (err) {
    handleNetError(err);
  }
}

async function duplicateFile(name) {
  try {
    const src = S.docs.get(name)?.content ?? (await api.file(S.project.id, name)).content;
    const ext = name.slice(name.lastIndexOf(".") + 1);
    const copy = uniqueName(`${stem(name)} copy`, ext);
    const info = await api.createFile(S.project.id, copy, src);
    S.project.files.unshift({ name: info.name, mtime: info.mtime, kind: info.kind, diagrams: info.diagrams });
    renderSidebar();
    if (S.view === "overview") renderOverview();
    toast(`Made “${stem(copy)}”`);
  } catch (err) {
    handleNetError(err);
  }
}

async function deleteFile(name) {
  const ok = await confirmDialog({
    title: `Delete “${stem(name)}”?`,
    message: "It moves to the server's .trash folder, so it can still be recovered from there.",
    confirm: "Delete",
    danger: true,
  });
  if (!ok) return;
  try {
    await api.deleteFile(S.project.id, name);
    S.project.files = S.project.files.filter((f) => f.name !== name);
    S.docs.delete(name);
    editor.forget(name);
    clearPending(name);
    if (S.tabs.includes(name)) closeTab(name);
    renderSidebar();
    if (S.view === "overview") renderOverview();
  } catch (err) {
    handleNetError(err);
  }
}

/* ============================================================== import */

const IGNORED_DIRS = /(^|\/)(node_modules|\.git|dist|build|\.cache|\.venv|__pycache__)(\/|$)/;
const DOC_FILE = /\.(mmd|mermaid|md|markdown|txt)$/i;

async function importFiles(list, { projectName } = {}) {
  const files = list.filter((f) => DOC_FILE.test(f.name) && !IGNORED_DIRS.test(f.path || ""));
  if (!files.length) return toast("No .mmd or .md files found", "error");

  try {
    if (projectName || !S.project) {
      const p = await api.createProject({ name: projectName || "Imported" });
      await loadProject(p.id);
    }
    let count = 0;
    for (const f of files) {
      const text = await f.file.text();
      // Keep subfolders visible in the flat name: "sub/flow.mmd" -> "sub - flow.mmd"
      const rel = (f.path || f.name).split("/").slice(projectName ? 1 : 0);
      let base = cleanBase(rel.join(" - ").replace(/\.(txt)$/i, ""));
      let ext = (f.name.match(/\.(\w+)$/)?.[1] || "mmd").toLowerCase();
      if (ext === "txt") ext = "mmd";
      const name = uniqueName(base || "Imported", ext);
      const info = await api.createFile(S.project.id, name, text);
      S.project.files.unshift({ name: info.name, mtime: info.mtime, kind: info.kind, diagrams: info.diagrams });
      count++;
    }
    await refreshProjects();
    toast(`Imported ${count} file${count === 1 ? "" : "s"}`);
    go(projectHash(S.project.id));
    renderSidebar();
    if (S.view === "overview") renderOverview();
  } catch (err) {
    handleNetError(err);
  }
}

$("import-files").addEventListener("change", (e) => {
  importFiles([...e.target.files].map((file) => ({ file, name: file.name })));
  e.target.value = "";
});
$("import-folder").addEventListener("change", (e) => {
  const files = [...e.target.files].map((file) => ({ file, name: file.name, path: file.webkitRelativePath }));
  const folder = files[0]?.path.split("/")[0] || "Imported";
  importFiles(files, { projectName: folder });
  e.target.value = "";
});

async function walkEntry(entry, prefix = "") {
  if (entry.isFile) {
    const file = await new Promise((res, rej) => entry.file(res, rej));
    return [{ file, name: file.name, path: prefix + file.name }];
  }
  if (!entry.isDirectory || IGNORED_DIRS.test(prefix + entry.name)) return [];
  const reader = entry.createReader();
  const out = [];
  for (;;) {
    const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    for (const e of batch) out.push(...(await walkEntry(e, `${prefix}${entry.name}/`)));
  }
  return out;
}

window.addEventListener("dragover", (e) => {
  if ([...(e.dataTransfer?.types || [])].includes("Files")) {
    e.preventDefault();
    app.classList.add("dropping");
  }
});
window.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) app.classList.remove("dropping");
});
window.addEventListener("drop", async (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  app.classList.remove("dropping");
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length === 1 && entries[0].isDirectory) {
    importFiles(await walkEntry(entries[0]), { projectName: entries[0].name });
  } else {
    const files = [];
    for (const en of entries) files.push(...(await walkEntry(en)));
    importFiles(files.length ? files : [...e.dataTransfer.files].map((file) => ({ file, name: file.name })));
  }
});

/* ============================================================ overview */

const overviewEl = h("section", { class: "overview", hidden: true });
const homeEl = h("section", { class: "home", hidden: true });
main.append(overviewEl, homeEl);

const thumbCache = new Map(); // `${project}/${name}@${mtime}` -> svg | null
let overviewToken = 0;

function renderOverview() {
  const p = S.project;
  if (!p) return;
  const token = ++overviewToken;
  overviewEl.innerHTML = "";

  const kinds = new Map();
  for (const f of p.files) {
    const label = kindInfo(f.kind).label;
    kinds.set(label, (kinds.get(label) || 0) + 1);
  }
  if (S.filter !== "all" && !kinds.has(S.filter)) S.filter = "all";

  overviewEl.append(
    h(
      "div",
      { class: "ov-head" },
      h(
        "div",
        { class: "ov-title" },
        h("h1", {}, h("button", { class: "ov-name", type: "button", title: "Rename project", onclick: renameProject }, p.name)),
        h("button", { class: "ov-desc", type: "button", onclick: editDescription }, p.description || "Add a description")
      ),
      h(
        "div",
        { class: "ov-actions" },
        h("button", { class: "btn", type: "button", onclick: () => $("import-files").click() }, icon("upload", 15), "Import"),
        h("button", { class: "btn", type: "button", onclick: exportProjectZip }, icon("zip", 15), "Export .zip"),
        h("button", { class: "btn primary", type: "button", onclick: newDiagramPicker }, icon("plus", 15), "New diagram")
      )
    )
  );

  const chips = h("div", { class: "chips", role: "group", "aria-label": "Filter by type" });
  const chip = (label, count, value) =>
    h(
      "button",
      {
        class: `chip${S.filter === value ? " on" : ""}`,
        type: "button",
        "aria-pressed": S.filter === value ? "true" : "false",
        onclick: () => {
          S.filter = value;
          renderOverview();
        },
      },
      `${label} ${count}`
    );
  chips.append(chip("All", p.files.length, "all"));
  for (const [label, count] of [...kinds].sort((a, b) => b[1] - a[1])) chips.append(chip(label, count, label));
  if (p.files.length) overviewEl.append(chips);

  const grid = h("div", { class: "grid" });
  const files = p.files.filter((f) => S.filter === "all" || kindInfo(f.kind).label === S.filter);
  const pendingThumbs = [];
  for (const f of files) {
    const info = kindInfo(f.kind);
    const thumb = h("div", { class: "card-thumb" }, h("span", { class: "thumb-loading" }));
    const card = h(
      "div",
      { class: "card" },
      h(
        "a",
        { class: "card-link", href: fileHash(p.id, f.name) },
        thumb,
        h(
          "div",
          { class: "card-body" },
          badge(info),
          h(
            "div",
            { class: "card-text" },
            h("span", { class: "card-name" }, stem(f.name)),
            h("span", { class: "card-meta" }, `${f.kind === "markdown" ? `Markdown · ${f.diagrams} diagrams` : info.label} · ${relTime(f.mtime)}`)
          )
        )
      ),
      h("button", { class: "ib sm card-more", "aria-label": `Actions for ${stem(f.name)}`, onclick: (e) => fileMenu(e.currentTarget, f.name) }, icon("more"))
    );
    grid.append(card);
    pendingThumbs.push({ f, thumb });
  }
  grid.append(
    h(
      "button",
      { class: "card new-card", type: "button", onclick: newDiagramPicker },
      icon("plus", 22),
      h("span", {}, "New diagram from template"),
      h("small", {}, "or drop .mmd / .md files anywhere")
    )
  );
  overviewEl.append(grid);

  (async () => {
    for (const { f, thumb } of pendingThumbs) {
      if (token !== overviewToken) return;
      const key = `${p.id}/${f.name}@${f.mtime}`;
      let svg = thumbCache.get(key);
      if (svg === undefined) {
        try {
          const text = S.docs.get(f.name)?.content ?? (await api.file(p.id, f.name)).content;
          svg = await renderThumbnail(text, isMarkdownName(f.name));
        } catch {
          svg = null;
        }
        thumbCache.set(key, svg);
      }
      if (token !== overviewToken) return;
      thumb.innerHTML = svg || '<span class="thumb-error">Can’t render yet</span>';
    }
  })();
}

function renderHome() {
  homeEl.innerHTML = "";
  const nameInput = h("input", { class: "input", placeholder: "e.g. Homelab rebuild", "aria-label": "Project name" });
  const create = async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return nameInput.focus();
    try {
      const p = await api.createProject({ name });
      await refreshProjects();
      go(projectHash(p.id));
    } catch (err) {
      handleNetError(err);
    }
  };
  homeEl.append(
    h(
      "div",
      { class: "home-card" },
      h("h1", {}, "Start a project"),
      h("p", {}, "A project holds as many diagrams as you need, of any type. Everything saves to the server as you type."),
      h("form", { class: "home-form", onsubmit: create }, nameInput, h("button", { class: "btn primary", type: "submit" }, "Create project")),
      h(
        "div",
        { class: "home-alt" },
        h("button", { class: "btn", type: "button", onclick: () => $("import-folder").click() }, icon("folder", 15), "Import a folder"),
        h("span", {}, "or drop a folder of .mmd / .md files here")
      )
    )
  );
  if (!S.online) homeEl.append(h("p", { class: "home-offline" }, "Can’t reach the server right now."));
  requestAnimationFrame(() => nameInput.focus());
}

/* ============================================================ workspace */

const workspace = (() => {
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const layoutSwitch = h(
    "div",
    { class: "segmented", role: "group", "aria-label": "Layout" },
    ["code", "split", "preview"].map((mode) =>
      h("button", { type: "button", "data-mode": mode, onclick: () => setLayout(mode) }, mode[0].toUpperCase() + mode.slice(1))
    )
  );
  const cmHost = h("div", { class: "cm-host" });
  const symbols = h(
    "div",
    { class: "symbol-bar", "aria-label": "Symbol keys" },
    ["Tab", "-->", "->>", "-->>", "---", "[ ]", "{ }", "( )", "|", ":", "%%", '" "'].map((s) =>
      h(
        "button",
        {
          type: "button",
          onpointerdown: (e) => e.preventDefault(), // keep the keyboard up
          onclick: () => {
            if (s === "Tab") editor.insert("  ");
            else if (s.length === 3 && s[1] === " ") {
              editor.insert(s[0] + s[2]);
              const v = editor.view;
              v.dispatch({ selection: { anchor: v.state.selection.main.head - 1 } });
            } else editor.insert(s);
          },
        },
        s
      )
    )
  );
  const editorPane = h("section", { class: "editor-pane" }, cmHost, symbols);
  const gutter = h("div", { class: "gutter", title: "Drag to resize, double-click to reset" });

  const canvas = h("div", { class: "canvas" });
  const viewport = h("div", { class: "viewport" }, canvas);
  const zoomLabel = h("span", { class: "zoom-label" }, "100%");
  const themeSelect = h(
    "select",
    { class: "theme-select no-pan", "aria-label": "Diagram theme" },
    DIAGRAM_THEMES.map((t) => h("option", { value: t.id, selected: t.id === getDiagramTheme() }, t.label))
  );
  const toolbar = h(
    "div",
    { class: "preview-toolbar no-pan" },
    h("button", { class: "ib", type: "button", "aria-label": "Zoom out", onclick: () => preview.zoomBy(1 / 1.25) }, icon("minus")),
    zoomLabel,
    h("button", { class: "ib", type: "button", "aria-label": "Zoom in", onclick: () => preview.zoomBy(1.25) }, icon("plus")),
    h("span", { class: "tb-sep" }),
    h("button", { class: "ib", type: "button", "aria-label": "Fit to screen", title: "Fit (0)", onclick: () => preview.fit() }, icon("fit")),
    h("button", { class: "ib", type: "button", "aria-label": "Copy as image", title: "Copy as PNG", onclick: () => doExport("copy") }, icon("copy")),
    h("span", { class: "tb-sep" }),
    themeSelect
  );
  const errorCard = h("div", { class: "error-card hidden no-pan", role: "alert" });
  const versionBanner = h("div", { class: "version-banner hidden no-pan" });
  const historyPop = h("div", { class: "history-pop hidden no-pan" });
  const previewPane = h("section", { class: "preview-pane" }, viewport, versionBanner, errorCard, toolbar, historyPop);

  const split = h("div", { class: "split" }, editorPane, gutter, previewPane);
  const el = h("div", { class: "workspace", hidden: true }, h("div", { class: "tabs-row" }, tabs, layoutSwitch), split);
  main.append(el);

  themeSelect.addEventListener("change", () => {
    setDiagramTheme(themeSelect.value);
    previewPane.dataset.theme = themeSelect.value;
    thumbCache.clear();
    renderDoc();
  });
  previewPane.dataset.theme = getDiagramTheme();

  // resizable split
  gutter.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    gutter.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    const move = (ev) => {
      const r = split.getBoundingClientRect();
      setEditorWidth(((ev.clientX - r.left) / r.width) * 100);
    };
    const up = () => {
      document.body.classList.remove("resizing");
      gutter.removeEventListener("pointermove", move);
      gutter.removeEventListener("pointerup", up);
    };
    gutter.addEventListener("pointermove", move);
    gutter.addEventListener("pointerup", up);
  });
  gutter.addEventListener("dblclick", () => setEditorWidth(46));

  return { el, tabs, layoutSwitch, cmHost, viewport, canvas, zoomLabel, errorCard, versionBanner, historyPop, previewPane };
})();

function setEditorWidth(pct) {
  const w = Math.min(Math.max(pct, 18), 82);
  document.documentElement.style.setProperty("--editor-w", `${w}%`);
  localStorage.setItem("mermade-editor-w", String(w));
}
setEditorWidth(Number(localStorage.getItem("mermade-editor-w")) || 46);

function setLayout(mode) {
  S.layout = mode;
  localStorage.setItem("mermade-layout", mode);
  workspace.el.dataset.layout = mode;
  workspace.layoutSwitch.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode ? "true" : "false"));
  if (mode !== "code") requestAnimationFrame(() => preview.fit());
}
setLayout(S.layout);

const cursor = { line: 1, col: 1 };
const editor = createEditor(workspace.cmHost, {
  onChange: onEdit,
  onCursor: (line, col) => {
    cursor.line = line;
    cursor.col = col;
    renderCursor();
  },
});

const preview = createPreview(workspace.viewport, workspace.canvas, (z) => {
  workspace.zoomLabel.textContent = `${Math.round(z * 100)}%`;
});

function renderTabs() {
  workspace.tabs.innerHTML = "";
  for (const name of S.tabs) {
    const doc = S.docs.get(name);
    const unsaved = doc && doc.content !== doc.saved;
    const tab = h(
      "div",
      { class: `tab${name === S.active ? " active" : ""}`, role: "tab", "aria-selected": name === S.active ? "true" : "false" },
      h(
        "a",
        {
          class: "tab-link",
          href: fileHash(S.project.id, name),
          onauxclick: (e) => {
            if (e.button === 1) {
              e.preventDefault();
              closeTab(name);
            }
          },
        },
        badge(kindInfo(fileEntry(name)?.kind), "xs"),
        stem(name)
      ),
      h(
        "button",
        { class: `tab-close${unsaved ? " unsaved" : ""}`, type: "button", "aria-label": `Close ${stem(name)}`, onclick: () => closeTab(name) },
        icon("x", 12)
      )
    );
    workspace.tabs.append(tab);
  }
  workspace.tabs.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

let renderTimer;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderDoc, 250);
}

let lastRender = { ok: true, ms: 0 };
async function renderDoc() {
  const name = S.active;
  const doc = activeDoc();
  if (!doc) return;
  const text = S.versionPreview ? S.versionPreview.content : doc.content;
  const result = await preview.render(text, isMarkdownName(name), S.versionPreview ? `v:${S.versionPreview.id}` : name);
  if (result.stale || name !== S.active) return;
  lastRender = result;
  const card = workspace.errorCard;
  if (result.ok || S.versionPreview) {
    card.classList.add("hidden");
    editor.setErrorLine(null);
  } else {
    card.replaceChildren(
      icon("alert"),
      h("div", {}, h("strong", {}, result.errorLine ? `Line ${result.errorLine}` : "Can’t render"), h("span", {}, result.error))
    );
    card.classList.remove("hidden");
    editor.setErrorLine(result.errorLine);
  }
  const entry = fileEntry(name);
  if (entry && !isMarkdownName(name)) {
    const kind = kindOfSource(doc.content);
    if (entry.kind !== kind) {
      entry.kind = kind;
      renderSidebar();
      renderTabs();
    }
  }
  renderStatusbar();
}

/* ========================================================== statusbar */

const statusCursor = h("span", { class: "sb-mono" });
function renderCursor() {
  statusCursor.textContent = `Ln ${cursor.line}, Col ${cursor.col}`;
}

function renderStatusbar() {
  statusbar.innerHTML = "";
  if (S.view !== "editor" || !activeDoc()) {
    statusbar.append(
      h("span", {}, S.project ? `${S.project.files.length} file${S.project.files.length === 1 ? "" : "s"} in ${S.project.name}` : "mermade"),
      h("span", { class: "sb-push" }, `${DEVICE} · ${S.online ? "connected" : "offline"}`)
    );
    return;
  }
  const doc = activeDoc();
  const kind = isMarkdownName(S.active) ? "Markdown" : kindInfo(kindOfSource(doc.content)).label;
  statusbar.append(
    h(
      "span",
      { class: "sb-render" },
      h("span", { class: `conn ${lastRender.ok ? "on" : "err"}` }),
      lastRender.ok ? (lastRender.empty ? "Nothing to render" : `Rendered in ${lastRender.ms} ms`) : "Syntax error"
    ),
    h("span", {}, kind),
    h("span", { class: "sb-push" }),
    statusCursor,
    h("span", {}, "2 spaces"),
    h("button", { class: "sb-link", type: "button", onclick: toggleHistory }, doc.savedAt ? `Autosaved ${clockTime(doc.savedAt)}` : "Version history")
  );
  renderCursor();
}

/* ========================================================== history */

async function toggleHistory() {
  const pop = workspace.historyPop;
  if (!pop.classList.contains("hidden")) return pop.classList.add("hidden");
  if (!S.active) return;
  if (S.layout === "code") setLayout("split");
  pop.classList.remove("hidden");
  pop.replaceChildren(h("div", { class: "hp-head" }, h("strong", {}, "Version history")), h("p", { class: "hp-empty" }, "Loading…"));
  const name = S.active;
  await saveDoc(name);
  let versions;
  try {
    versions = await api.history(S.project.id, name);
  } catch (err) {
    handleNetError(err);
    pop.classList.add("hidden");
    return;
  }
  if (name !== S.active) return;
  const list = h("div", { class: "hp-list" });
  list.append(
    h(
      "div",
      { class: `hp-row${S.versionPreview ? "" : " current"}` },
      h("span", { class: "hp-dot ok" }),
      h(
        "button",
        { class: "hp-main", type: "button", onclick: () => previewVersion(null) },
        h("span", { class: "hp-label" }, "Current"),
        h("span", { class: "hp-meta" }, `Autosaved ${relTime(activeDoc().savedAt)} · ${DEVICE}`)
      )
    )
  );
  for (const v of versions) {
    list.append(
      h(
        "div",
        { class: `hp-row${S.versionPreview?.id === v.id ? " current" : ""}` },
        h("span", { class: `hp-dot ${v.kind}` }),
        h(
          "button",
          { class: "hp-main", type: "button", title: "Preview this version", onclick: () => previewVersion(v) },
          h("span", { class: "hp-label" }, v.kind === "named" ? v.label : "Autosave"),
          h("span", { class: "hp-meta" }, `${v.kind === "named" ? "Named · " : ""}${relTime(Date.parse(v.at))} · ${v.device || "unknown"}`)
        ),
        h("button", { class: "btn xs", type: "button", onclick: () => restoreVersion(v) }, "Restore")
      )
    );
  }
  if (!versions.length) list.append(h("p", { class: "hp-empty" }, "No earlier versions yet. Autosaves are kept every few minutes while you work."));
  pop.replaceChildren(
    h(
      "div",
      { class: "hp-head" },
      h("strong", {}, "Version history"),
      h("button", { class: "btn xs", type: "button", onclick: nameVersion }, "Name this version"),
      h("button", { class: "ib sm", type: "button", "aria-label": "Close", onclick: () => pop.classList.add("hidden") }, icon("x", 14))
    ),
    list
  );
}

async function previewVersion(v) {
  if (!v) {
    S.versionPreview = null;
  } else {
    try {
      const { content } = await api.version(S.project.id, S.active, v.id);
      S.versionPreview = { ...v, content };
    } catch (err) {
      return handleNetError(err);
    }
  }
  renderVersionBanner();
  renderDoc();
  workspace.historyPop.querySelectorAll(".hp-row").forEach((row) => row.classList.remove("current"));
}

function renderVersionBanner() {
  const b = workspace.versionBanner;
  const v = S.versionPreview;
  b.classList.toggle("hidden", !v);
  if (!v) return;
  b.replaceChildren(
    h("span", {}, `Previewing ${v.kind === "named" ? `“${v.label}”` : "an autosave"} from ${relTime(Date.parse(v.at))}`),
    h("button", { class: "btn xs primary", type: "button", onclick: () => restoreVersion(v) }, "Restore"),
    h("button", { class: "btn xs", type: "button", onclick: () => previewVersion(null) }, "Back to current")
  );
}

async function restoreVersion(v) {
  try {
    const content = v.content ?? (await api.version(S.project.id, S.active, v.id)).content;
    await api.nameVersion(S.project.id, S.active, "Before restore");
    S.versionPreview = null;
    renderVersionBanner();
    editor.replaceAll(content); // undoable, and autosaves like any edit
    workspace.historyPop.classList.add("hidden");
    toast("Restored. Ctrl+Z undoes it.");
  } catch (err) {
    handleNetError(err);
  }
}

async function nameVersion() {
  if (!S.active) return;
  const name = S.active;
  await saveDoc(name);
  const label = await promptDialog({ title: "Name this version", label: "Version name", value: "", confirm: "Save version", hint: "Your work already autosaves. Named versions are kept forever, so you can return to them." });
  if (!label) return;
  try {
    await api.nameVersion(S.project.id, name, label);
    toast(`Saved version “${label}”`);
    if (!workspace.historyPop.classList.contains("hidden")) {
      workspace.historyPop.classList.add("hidden");
      toggleHistory();
    }
  } catch (err) {
    handleNetError(err);
  }
}

/* ============================================================ export */

async function doExport(kind) {
  if (kind === "zip") return exportProjectZip();
  if (S.view !== "editor") return toast("Open a diagram to export it");
  const svgs = preview.svgs();
  const base = stem(S.active);
  try {
    if (kind === "source") {
      await navigator.clipboard.writeText(activeDoc().content);
      return toast("Copied source");
    }
    if (kind === "md") {
      const doc = activeDoc();
      const text = isMarkdownName(S.active) ? doc.content : "```mermaid\n" + doc.content.trimEnd() + "\n```\n";
      await navigator.clipboard.writeText(text);
      return toast("Copied as a Markdown block");
    }
    if (!svgs.length || !lastRender.ok) return toast("Fix the diagram before exporting", "error");
    const suffix = (i) => (svgs.length > 1 ? `-${i + 1}` : "");
    if (kind === "svg") svgs.forEach((s, i) => exportSvg(s, `${base}${suffix(i)}.svg`));
    if (kind === "png") for (const [i, s] of svgs.entries()) await exportPng(s, `${base}${suffix(i)}.png`);
    if (kind === "source-file") download(new Blob([activeDoc().content], { type: "text/plain" }), S.active);
    if (kind === "copy") {
      await copyPng(svgs[0]);
      toast("Copied image");
    }
  } catch (err) {
    toast(err.message || "Export failed", "error");
  }
}

exportBtn.addEventListener("click", () => {
  const inEditor = S.view === "editor";
  showMenu(
    exportBtn,
    [
      ...(inEditor
        ? [
            { label: "Download SVG", icon: "download", hint: "Ctrl Shift E", run: () => doExport("svg") },
            { label: "Download PNG", icon: "image", run: () => doExport("png") },
            { label: "Copy as image", icon: "copy", run: () => doExport("copy") },
            { label: "Copy as Markdown block", icon: "code", run: () => doExport("md") },
            { label: `Download ${S.active}`, icon: "download", run: () => doExport("source-file") },
            "-",
          ]
        : []),
      { label: "Export project (.zip)", icon: "zip", run: exportProjectZip },
    ],
    { align: "right" }
  );
});

$("docs-btn").addEventListener("click", () => {
  const doc = activeDoc();
  const kind = S.view === "editor" && doc && !isMarkdownName(S.active) ? kindOfSource(doc.content) : null;
  window.open(docsUrl(kind), "_blank", "noopener");
});

/* ============================================================ palette */

function paletteItems() {
  const items = [];
  for (const t of TEMPLATES) {
    const info = t.id === "markdown" ? kindInfo("markdown") : kindInfo(kindOfSource(t.source));
    items.push({ section: "New from template", label: t.name, hint: t.description, badge: info, keywords: "new create template", run: () => createFromTemplate(t) });
  }
  if (S.project) {
    for (const f of S.project.files) {
      const info = kindInfo(f.kind);
      items.push({ section: "Diagrams", label: stem(f.name), hint: `${info.label} · ${relTime(f.mtime)}`, badge: info, keywords: f.name, run: () => go(fileHash(S.project.id, f.name)) });
    }
  }
  for (const p of S.projects) {
    if (p.id === S.project?.id) continue;
    items.push({ section: "Projects", label: p.name, hint: `${p.count} files`, icon: "folder", keywords: "project switch go", run: () => go(projectHash(p.id)) });
  }
  const cmd = (label, run, extra = {}) => items.push({ section: "Commands", label, run, icon: "chevronRight", ...extra });
  cmd("New project", newProject, { icon: "plus" });
  if (S.project) {
    cmd("Project overview", () => go(projectHash(S.project.id)), { icon: "folder" });
    cmd("Import files into this project", () => $("import-files").click(), { icon: "upload" });
    cmd("Export project (.zip)", exportProjectZip, { icon: "zip" });
    cmd("Rename project", renameProject, { icon: "edit" });
  }
  cmd("Import folder as new project", () => $("import-folder").click(), { icon: "folder" });
  if (S.view === "editor" && S.active) {
    cmd("Export diagram as SVG", () => doExport("svg"), { icon: "download", kbd: "Ctrl Shift E" });
    cmd("Export diagram as PNG", () => doExport("png"), { icon: "image" });
    cmd("Copy diagram as image", () => doExport("copy"), { icon: "copy" });
    cmd("Name this version", nameVersion, { icon: "bookmark", kbd: "Ctrl S" });
    cmd("Version history", toggleHistory, { icon: "history" });
    cmd("Rename diagram", () => renameFile(S.active), { icon: "edit" });
    cmd("Duplicate diagram", () => duplicateFile(S.active), { icon: "copy" });
    cmd("Fit diagram to screen", () => preview.fit(), { icon: "fit" });
    cmd("Layout: code only", () => setLayout("code"), { icon: "code" });
    cmd("Layout: split", () => setLayout("split"), { icon: "sidebar" });
    cmd("Layout: preview only", () => setLayout("preview"), { icon: "image" });
    for (const t of DIAGRAM_THEMES) {
      cmd(`Diagram theme: ${t.label}`, () => {
        setDiagramTheme(t.id);
        workspace.previewPane.dataset.theme = t.id;
        workspace.previewPane.querySelector(".theme-select").value = t.id;
        thumbCache.clear();
        renderDoc();
      }, { icon: "palette" });
    }
  }
  cmd("Toggle sidebar", toggleSidebar, { icon: "sidebar", kbd: "Ctrl B" });
  cmd("Mermaid documentation", () => $("docs-btn").click(), { icon: "book" });
  return items;
}

function showPalette() {
  if (paletteOpen()) return closePalette();
  openPalette(paletteItems());
}
$("search-btn").addEventListener("click", showPalette);

/* ============================================================ keyboard */

window.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === "k") {
    e.preventDefault();
    showPalette();
  } else if (mod && key === "s") {
    e.preventDefault();
    nameVersion();
  } else if (mod && key === "b") {
    e.preventDefault();
    toggleSidebar();
  } else if (mod && e.shiftKey && key === "e") {
    e.preventDefault();
    doExport("svg");
  } else if (e.altKey && key === "n") {
    e.preventDefault();
    newDiagramPicker();
  } else if (key === "escape") {
    workspace.historyPop.classList.add("hidden");
    if (narrow()) setSidebar(false);
  } else if (key === "0" && !mod && S.view === "editor" && !e.target.closest?.(".cm-editor, input, textarea")) {
    preview.fit();
  }
});

window.addEventListener("resize", () => {
  if (S.layout !== "code") preview.fit();
});

/* ================================================================ boot */

window.addEventListener("hashchange", route);
route();
