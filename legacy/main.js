import mermaid from "mermaid";

mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "loose" });

const editor = document.getElementById("editor");
const preview = document.getElementById("preview");
const previewViewport = document.getElementById("preview-viewport");
const filenameEl = document.getElementById("filename");
const openBtn = document.getElementById("open-btn");
const saveBtn = document.getElementById("save-btn");
const saveAsBtn = document.getElementById("save-as-btn");
const examplesList = document.getElementById("examples-list");
const zoomInBtn = document.getElementById("zoom-in");
const zoomOutBtn = document.getElementById("zoom-out");
const zoomResetBtn = document.getElementById("zoom-reset");
const docsBtn = document.getElementById("docs-btn");
const docsModal = document.getElementById("docs-modal");
const docsFrame = document.getElementById("docs-frame");
const docsOpenExternal = document.getElementById("docs-open-external");
const docsClose = document.getElementById("docs-close");
const errorBar = document.getElementById("error-bar");
const mainEl = document.querySelector("main");
const sidebar = document.getElementById("sidebar");
const sidebarToggle = document.getElementById("sidebar-toggle");
const openFolderBtn = document.getElementById("open-folder-btn");
const fileTree = document.getElementById("file-tree");
const newBtn = document.getElementById("new-btn");
const refreshBtn = document.getElementById("refresh-btn");
const gutterSidebar = document.getElementById("gutter-sidebar");
const gutterSplit = document.getElementById("gutter-split");
const splitEl = document.getElementById("split");

let fileHandle = null;
let renderId = 0;
let zoom = 1;
let dirty = false;
let activeRow = null;
let targetRow = null;
let currentName = "untitled.mmd";
let rootDir = null;
let currentDir = null;
let currentDirPath = "";
let activePath = null;
const expandedPaths = new Set();

const EXAMPLES = {
  Flowchart: `flowchart TD
    A[Start] --> B{Decision}
    B -->|Yes| C[Do the thing]
    B -->|No| D[Skip it]
    C --> E[End]
    D --> E
`,
  Sequence: `sequenceDiagram
    participant Alice
    participant Bob
    Alice->>Bob: Hello Bob, how are you?
    Bob-->>Alice: I'm good thanks!
`,
  Class: `classDiagram
    class Animal {
      +String name
      +makeSound()
    }
    Animal <|-- Dog
    Animal <|-- Cat
`,
  State: `stateDiagram-v2
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
    Running --> [*]
`,
  ER: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE_ITEM : contains
`,
  Gantt: `gantt
    title Project Plan
    dateFormat YYYY-MM-DD
    section Design
    Wireframes :a1, 2026-01-01, 5d
    section Build
    Implementation :a2, after a1, 10d
`,
  Pie: `pie title Diagram Types Used
    "Flowchart" : 40
    "Sequence" : 25
    "Class" : 15
    "Other" : 20
`,
  Mindmap: `mindmap
  root((mermade))
    Editor
      Textarea
      Live preview
    Files
      Open
      Save
`,
  Git: `gitGraph
    commit
    branch develop
    checkout develop
    commit
    checkout main
    merge develop
`,
  "C4 Context": `C4Context
    title System Context - Web Application
    Person(user, "User", "A user of the system")
    System(app, "Web App", "Handles core business logic")
    SystemDb(db, "Database", "Stores application data")
    System_Ext(email, "Email Service", "Sends transactional email")
    Rel(user, app, "Uses", "HTTPS")
    Rel(app, db, "Reads/writes", "SQL")
    Rel(app, email, "Sends via", "SMTP")
`,
  Architecture: `architecture-beta
    group api(cloud)[API]

    service server(server)[Server] in api
    service db(database)[Database] in api
    service disk(disk)[Storage] in api

    server:R -- L:db
    server:B -- T:disk
`,
  Kanban: `kanban
  Todo
    task1[Design schema]
    task2[Write API spec]
  InProgress
    task3[Build endpoints]
  Done
    task4[Init repo]
`,
  Requirement: `requirementDiagram
    requirement authReq {
      id: 1
      text: users must authenticate before access
      risk: high
      verifymethod: test
    }

    element authService {
      type: service
    }

    authService - satisfies -> authReq
`,
};

const DOC_LINKS = [
  { test: /^flowchart|^graph\b/i, url: "https://mermaid.js.org/syntax/flowchart.html" },
  { test: /^sequenceDiagram/i, url: "https://mermaid.js.org/syntax/sequenceDiagram.html" },
  { test: /^classDiagram/i, url: "https://mermaid.js.org/syntax/classDiagram.html" },
  { test: /^stateDiagram/i, url: "https://mermaid.js.org/syntax/stateDiagram.html" },
  { test: /^erDiagram/i, url: "https://mermaid.js.org/syntax/entityRelationshipDiagram.html" },
  { test: /^gantt/i, url: "https://mermaid.js.org/syntax/gantt.html" },
  { test: /^pie/i, url: "https://mermaid.js.org/syntax/pie.html" },
  { test: /^mindmap/i, url: "https://mermaid.js.org/syntax/mindmap.html" },
  { test: /^gitGraph/i, url: "https://mermaid.js.org/syntax/gitgraph.html" },
  { test: /^C4(Context|Container|Component|Dynamic|Deployment)/i, url: "https://mermaid.js.org/syntax/c4.html" },
  { test: /^architecture-beta/i, url: "https://mermaid.js.org/syntax/architecture.html" },
  { test: /^kanban/i, url: "https://mermaid.js.org/syntax/kanban.html" },
  { test: /^requirementDiagram/i, url: "https://mermaid.js.org/syntax/requirementDiagram.html" },
  { test: /^quadrantChart/i, url: "https://mermaid.js.org/syntax/quadrantChart.html" },
];
const DOCS_HOME = "https://mermaid.js.org/intro/";

function currentDocsUrl() {
  const first = diagramSources()[0]?.trim().split("\n")[0]?.trim() || "";
  const match = DOC_LINKS.find((d) => d.test.test(first));
  return match ? match.url : DOCS_HOME;
}

for (const [name, src] of Object.entries(EXAMPLES)) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = name;
  btn.addEventListener("click", () => {
    if (!confirmDiscard()) return;
    fileHandle = null;
    activePath = null;
    setActiveRow(null);
    setFilename(`${name.toLowerCase().replace(/\s+/g, "-")}.mmd`);
    editor.value = src;
    setDirty(false);
    render();
    persistSession();
  });
  examplesList.appendChild(btn);
}

editor.value = localStorage.getItem("mermade-last") || EXAMPLES.Flowchart;

function applyZoom() {
  preview.style.transform = `scale(${zoom})`;
}

zoomInBtn.addEventListener("click", () => {
  zoom = Math.min(zoom * 1.2, 5);
  applyZoom();
});
zoomOutBtn.addEventListener("click", () => {
  zoom = Math.max(zoom / 1.2, 0.2);
  applyZoom();
});
zoomResetBtn.addEventListener("click", () => {
  zoom = 1;
  applyZoom();
  previewViewport.scrollTo(0, 0);
});

let isPanning = false;
let panStart = { x: 0, y: 0, left: 0, top: 0 };
previewViewport.addEventListener("mousedown", (e) => {
  isPanning = true;
  previewViewport.classList.add("grabbing");
  panStart = { x: e.clientX, y: e.clientY, left: previewViewport.scrollLeft, top: previewViewport.scrollTop };
});
window.addEventListener("mousemove", (e) => {
  if (!isPanning) return;
  previewViewport.scrollLeft = panStart.left - (e.clientX - panStart.x);
  previewViewport.scrollTop = panStart.top - (e.clientY - panStart.y);
});
window.addEventListener("mouseup", () => {
  isPanning = false;
  previewViewport.classList.remove("grabbing");
});

function formatError(err) {
  const msg = err.message || err.str || String(err);
  const lines = msg.split("\n").map((l) => l.trim()).filter(Boolean);
  const first = lines.find((l) => /^parse error/i.test(l)) || lines[0] || "Unknown error";
  const last = lines[lines.length - 1];
  return last && last !== first ? `${first} ${last}` : first;
}

function showError(err) {
  errorBar.innerHTML = "";
  const icon = document.createElement("span");
  icon.className = "error-icon";
  icon.textContent = "⚠";
  const text = document.createElement("span");
  text.textContent = formatError(err);
  text.title = err.message || String(err);
  errorBar.append(icon, text);
  errorBar.classList.remove("hidden");
}

function hideError() {
  errorBar.classList.add("hidden");
}

// mermaid leaves a scratch element (id `d<renderId>`) attached directly to
// <body> when a render fails, and never cleans it up on its own.
function cleanupStrayMermaidNodes() {
  Array.from(document.body.children).forEach((el) => {
    if (/^dgraph-/.test(el.id)) el.remove();
  });
}

// A markdown doc holds its diagrams in ```mermaid fences; a .mmd file is one
// diagram start to finish.
function diagramSources() {
  if (!isMarkdown()) return [editor.value];
  return [...editor.value.matchAll(/```mermaid[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
}

function showPlaceholder(text) {
  preview.innerHTML = "";
  const p = document.createElement("p");
  p.className = "preview-placeholder";
  p.textContent = text;
  preview.appendChild(p);
}

async function render() {
  const src = editor.value;
  localStorage.setItem("mermade-last", src);
  const sources = diagramSources();

  if (isMarkdown() && sources.length === 0) {
    showPlaceholder("No ```mermaid blocks in this file.");
    hideError();
    return;
  }

  try {
    const svgs = [];
    for (const source of sources) {
      const { svg } = await mermaid.render(`graph-${++renderId}`, source);
      svgs.push(svg);
    }
    preview.innerHTML = "";
    svgs.forEach((svg) => {
      const block = document.createElement("div");
      block.className = "preview-block";
      block.innerHTML = svg;
      preview.appendChild(block);
    });
    applyZoom();
    hideError();
  } catch (err) {
    showError(err);
  } finally {
    cleanupStrayMermaidNodes();
  }
}

let debounce;
editor.addEventListener("input", () => {
  setDirty(true);
  clearTimeout(debounce);
  debounce = setTimeout(render, 300);
});

const INDENT = "  ";

function lineStartOf(value, pos) {
  return value.lastIndexOf("\n", pos - 1) + 1;
}

function indentSelection(outdent) {
  const { selectionStart, selectionEnd, value } = editor;
  const lineStart = lineStartOf(value, selectionStart);
  let lineEnd = value.indexOf("\n", selectionEnd);
  if (lineEnd === -1) lineEnd = value.length;
  const lines = value.slice(lineStart, lineEnd).split("\n");

  let startDelta = 0;
  const newLines = lines.map((line, i) => {
    if (!outdent) {
      if (i === 0) startDelta = INDENT.length;
      return INDENT + line;
    }
    const removed = line.startsWith(INDENT) ? INDENT.length : line.startsWith(" ") ? 1 : 0;
    if (i === 0) startDelta = -removed;
    return line.slice(removed);
  });

  editor.setSelectionRange(lineStart, lineEnd);
  document.execCommand("insertText", false, newLines.join("\n"));

  const newStart = Math.max(lineStart, selectionStart + startDelta);
  const newEnd = lineStart + newLines.join("\n").length;
  editor.setSelectionRange(newStart, selectionStart === selectionEnd ? newStart : newEnd);
}

editor.addEventListener("keydown", (e) => {
  if (e.key === "Tab") {
    e.preventDefault();
    const { selectionStart, selectionEnd } = editor;
    if (!e.shiftKey && selectionStart === selectionEnd) {
      document.execCommand("insertText", false, INDENT);
    } else {
      indentSelection(e.shiftKey);
    }
    return;
  }
  if (e.key === "Enter") {
    const { selectionStart, value } = editor;
    const lineStart = lineStartOf(value, selectionStart);
    const currentLine = value.slice(lineStart, selectionStart);
    const indentMatch = currentLine.match(/^[ \t]*/);
    if (indentMatch && indentMatch[0]) {
      e.preventDefault();
      document.execCommand("insertText", false, "\n" + indentMatch[0]);
    }
  }
});

openBtn.addEventListener("click", async () => {
  if (!confirmDiscard()) return;
  try {
    const [handle] = await window.showOpenFilePicker({
      types: [
        {
          description: "Diagram & docs files",
          accept: { "text/plain": [".mmd", ".mermaid", ".md", ".markdown", ".txt"] },
        },
      ],
    });
    setActiveRow(null);
    await loadFile(handle);
    activePath = null;
  } catch (err) {
    if (err.name !== "AbortError") console.error(err);
  }
});

async function writeToHandle(handle) {
  const writable = await handle.createWritable();
  await writable.write(editor.value);
  await writable.close();
}

function flashSaved() {
  saveBtn.textContent = "Saved";
  clearTimeout(flashSaved.timer);
  flashSaved.timer = setTimeout(() => {
    saveBtn.textContent = "Save";
  }, 1200);
}

// Save always writes back to the file that is open. Creating a file is
// reserved for New and Save As.
saveBtn.addEventListener("click", async () => {
  if (!fileHandle) {
    showError(new Error("No file is open \u2014 use Save As or New to create one."));
    return;
  }
  try {
    if (!(await ensureWritable(fileHandle))) {
      showError(new Error(`Permission to write \u201C${currentName}\u201D was declined.`));
      return;
    }
    await writeToHandle(fileHandle);
    setDirty(false);
    hideError();
    flashSaved();
  } catch (err) {
    showError(err);
  }
});

saveAsBtn.addEventListener("click", async () => {
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: "diagram.mmd",
      types: [{ description: "Mermaid files", accept: { "text/plain": [".mmd"] } }],
    });
    fileHandle = handle;
    activePath = null;
    setFilename(handle.name);
    await writeToHandle(handle);
    setDirty(false);
    flashSaved();
    persistSession();
  } catch (err) {
    if (err.name !== "AbortError") console.error(err);
  }
});

docsBtn.addEventListener("click", () => {
  const url = currentDocsUrl();
  docsFrame.src = url;
  docsOpenExternal.href = url;
  docsModal.classList.remove("hidden");
});
docsClose.addEventListener("click", () => docsModal.classList.add("hidden"));
docsModal.addEventListener("click", (e) => {
  if (e.target === docsModal) docsModal.classList.add("hidden");
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") docsModal.classList.add("hidden");
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    saveBtn.click();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
    e.preventDefault();
    toggleSidebar();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
    e.preventDefault();
    newDocument();
  }
});

window.addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});

/* ---------------------------------------------------------------- document */

function setFilename(name) {
  currentName = name;
  filenameEl.textContent = name;
  filenameEl.title = name;
}

function setDirty(value) {
  dirty = value;
  filenameEl.classList.toggle("dirty", value);
}

function isMarkdown() {
  return /\.(md|markdown|mdx)$/i.test(currentName);
}

function confirmDiscard() {
  if (!dirty) return true;
  return confirm(`"${currentName}" has unsaved changes. Discard them?`);
}

async function loadFile(handle, path = null) {
  const file = await handle.getFile();
  const text = await file.text();
  fileHandle = handle;
  activePath = path;
  setFilename(handle.name);
  editor.value = text;
  setDirty(false);
  zoom = 1;
  render();
  persistSession();
}

/* ------------------------------------------------------ session persistence */

// File handles are not serialisable to localStorage, but IndexedDB can
// structured-clone them. Without this, a reload leaves the document on screen
// (restored from localStorage) with no handle behind it, and Save would have
// to fall back to creating a new file.
const IDB_NAME = "mermade";
const IDB_STORE = "session";

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, fn) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(IDB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(IDB_STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await fn(db.transaction(IDB_STORE, mode).objectStore(IDB_STORE));
  } finally {
    db.close();
  }
}

async function persistSession() {
  try {
    await withStore("readwrite", (store) =>
      idbRequest(
        store.put(
          {
            file: fileHandle,
            root: rootDir,
            name: currentName,
            activePath,
            expanded: [...expandedPaths],
          },
          "session"
        )
      )
    );
  } catch (err) {
    console.warn("Could not persist session", err);
  }
}

async function restoreSession() {
  let saved;
  try {
    saved = await withStore("readonly", (store) => idbRequest(store.get("session")));
  } catch {
    return;
  }
  if (!saved) return;

  if (saved.file) {
    fileHandle = saved.file;
    activePath = saved.activePath ?? null;
    setFilename(saved.name || saved.file.name);
  }
  if (saved.root) {
    rootDir = saved.root;
    currentDir = saved.root;
    currentDirPath = "";
    saved.expanded?.forEach((path) => expandedPaths.add(path));
    showReopenPrompt();
  }
  updateNewBtnHint();
}

// Permission does not survive a reload, and re-requesting it needs a user
// gesture, so the tree waits behind a button instead of rebuilding on boot.
function showReopenPrompt() {
  fileTree.innerHTML = "";
  const note = document.createElement("p");
  note.className = "tree-empty";
  note.textContent = `Last folder: ${rootDir.name}`;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tree-reopen";
  btn.textContent = "Reopen folder";
  btn.addEventListener("click", async () => {
    if (!(await ensureWritable(rootDir))) {
      showError(new Error(`Permission to reopen “${rootDir.name}” was declined.`));
      return;
    }
    try {
      await buildTree();
    } catch (err) {
      showError(err);
    }
  });
  fileTree.append(note, btn);
}

/* ------------------------------------------------------------- file tree */

const IGNORED_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "out", "target",
  ".next", ".nuxt", ".svelte-kit", ".cache", ".venv", "venv", "__pycache__",
]);
const TEXT_EXT = new Set(["mmd", "mermaid", "md", "markdown", "mdx", "txt"]);

function extensionOf(name) {
  return name.slice(name.lastIndexOf(".") + 1).toLowerCase();
}

function joinPath(dir, name) {
  return dir ? `${dir}/${name}` : name;
}

function setActiveRow(row) {
  activeRow?.classList.remove("active");
  activeRow = row;
  activeRow?.classList.add("active");
}

// The folder that "New" writes into: whichever folder was last clicked, or the
// folder holding the file that is currently open.
function setCurrentDir(handle, path, row) {
  currentDir = handle;
  currentDirPath = path;
  targetRow?.classList.remove("dir-target");
  targetRow = row ?? null;
  targetRow?.classList.add("dir-target");
  updateNewBtnHint();
}

function updateNewBtnHint() {
  newBtn.title = rootDir
    ? `New document in ${currentDirPath || rootDir.name}`
    : "New document (no folder open — use Save As to put it on disk)";
}

function makeRow({ label, depth, icon, isDir }) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "tree-row";
  row.style.paddingLeft = `${0.4 + depth * 0.8}rem`;
  row.title = label;

  const twisty = document.createElement("span");
  twisty.className = "tree-twisty";
  twisty.textContent = isDir ? "▶" : "";

  const iconEl = document.createElement("span");
  iconEl.className = "tree-icon";
  iconEl.textContent = icon;

  const text = document.createElement("span");
  text.className = "tree-label";
  text.textContent = label;

  row.append(twisty, iconEl, text);
  if (isDir) row.setAttribute("aria-expanded", "false");
  return row;
}

async function readEntries(dirHandle) {
  const entries = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind === "directory" && IGNORED_DIRS.has(entry.name)) continue;
    entries.push(entry);
  }
  entries.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1
  );
  return entries;
}

// Children are read only when a folder is expanded, so opening a large project
// does not walk the whole tree up front. `expandedPaths` remembers which
// folders were open so the tree can be rebuilt in place after a file is added.
async function renderDir(dirHandle, container, depth, dirPath) {
  const entries = await readEntries(dirHandle);
  for (const entry of entries) {
    const path = joinPath(dirPath, entry.name);

    if (entry.kind === "directory") {
      const row = makeRow({ label: entry.name, depth, icon: "\u{1F4C1}", isDir: true });
      const children = document.createElement("div");
      children.className = "tree-children hidden";
      let loaded = false;

      const expand = async () => {
        row.setAttribute("aria-expanded", "true");
        children.classList.remove("hidden");
        expandedPaths.add(path);
        if (!loaded) {
          loaded = true;
          await renderDir(entry, children, depth + 1, path);
        }
      };

      row.addEventListener("click", async () => {
        setCurrentDir(entry, path, row);
        if (row.getAttribute("aria-expanded") === "true") {
          row.setAttribute("aria-expanded", "false");
          children.classList.add("hidden");
          expandedPaths.delete(path);
        } else {
          await expand();
        }
        persistSession();
      });

      container.append(row, children);
      if (expandedPaths.has(path)) await expand();
      if (path === currentDirPath) setCurrentDir(entry, path, row);
    } else {
      const row = makeRow({ label: entry.name, depth, icon: "\u{1F4C4}", isDir: false });
      if (!TEXT_EXT.has(extensionOf(entry.name))) {
        row.classList.add("unsupported");
        row.disabled = true;
        row.title = `${entry.name} — not a text/diagram file`;
      } else {
        row.addEventListener("click", async () => {
          if (!confirmDiscard()) return;
          try {
            await loadFile(entry, path);
            setActiveRow(row);
            setCurrentDir(dirHandle, dirPath, null);
          } catch (err) {
            showError(err);
          }
        });
        if (path === activePath) setActiveRow(row);
      }
      container.append(row);
    }
  }

  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "tree-empty";
    empty.style.paddingLeft = `${0.4 + depth * 0.8}rem`;
    empty.textContent = "empty";
    container.append(empty);
  }
}

async function buildTree() {
  fileTree.innerHTML = "";
  activeRow = null;
  targetRow = null;

  const root = makeRow({ label: rootDir.name, depth: 0, icon: "\u{1F4C2}", isDir: true });
  root.setAttribute("aria-expanded", "true");
  const children = document.createElement("div");
  children.className = "tree-children";

  root.addEventListener("click", () => {
    setCurrentDir(rootDir, "", root);
    const wasOpen = root.getAttribute("aria-expanded") === "true";
    root.setAttribute("aria-expanded", String(!wasOpen));
    children.classList.toggle("hidden", wasOpen);
  });

  fileTree.append(root, children);
  await renderDir(rootDir, children, 1, "");
  if (currentDirPath === "") setCurrentDir(rootDir, "", root);
}

async function openFolder() {
  try {
    const dirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    rootDir = dirHandle;
    expandedPaths.clear();
    activePath = null;
    currentDirPath = "";
    await buildTree();
    setSidebarCollapsed(false);
    persistSession();
  } catch (err) {
    if (err.name !== "AbortError") showError(err);
  }
}

openFolderBtn.addEventListener("click", openFolder);
refreshBtn.addEventListener("click", () => rootDir && buildTree());

if (!window.showDirectoryPicker) {
  fileTree.innerHTML =
    "<p class='tree-empty'>Folder browsing needs a Chromium-based browser (File System Access API).</p>";
  openFolderBtn.disabled = true;
  refreshBtn.disabled = true;
}

/* ---------------------------------------------------------- new document */

function starterFor(name) {
  const title = name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  if (/\.(md|markdown|mdx)$/i.test(name)) {
    return `# ${title}\n\n\`\`\`mermaid\nflowchart TD\n    A[Start] --> B[End]\n\`\`\`\n`;
  }
  return EXAMPLES.Flowchart;
}

async function ensureWritable(handle) {
  if (!handle.queryPermission) return true;
  const opts = { mode: "readwrite" };
  if ((await handle.queryPermission(opts)) === "granted") return true;
  return (await handle.requestPermission(opts)) === "granted";
}

async function fileExists(dirHandle, name) {
  try {
    await dirHandle.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function newDocument() {
  if (!confirmDiscard()) return;

  const where = rootDir ? `${currentDirPath || rootDir.name}/` : "this session (unsaved)";
  const input = prompt(`New document in ${where}`, "untitled.mmd");
  if (input === null) return;

  let name = input.trim();
  if (!name) return;
  if (/[\\/]/.test(name)) {
    alert("A document name cannot contain slashes.");
    return;
  }
  if (!/\.[a-z0-9]+$/i.test(name)) name += ".mmd";

  const starter = starterFor(name);

  // No folder open: start a scratch document that Save As can place on disk.
  if (!currentDir) {
    fileHandle = null;
    setActiveRow(null);
    setFilename(name);
    editor.value = starter;
    setDirty(true);
    zoom = 1;
    render();
    editor.focus();
    return;
  }

  try {
    if (!(await ensureWritable(currentDir))) {
      showError(new Error("Write permission for that folder was declined."));
      return;
    }
    if (await fileExists(currentDir, name)) {
      alert(`"${name}" already exists in that folder.`);
      return;
    }
    const handle = await currentDir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(starter);
    await writable.close();

    fileHandle = handle;
    activePath = joinPath(currentDirPath, name);
    setFilename(name);
    editor.value = starter;
    setDirty(false);
    zoom = 1;
    render();
    await buildTree();
    activeRow?.scrollIntoView({ block: "nearest" });
    editor.focus();
    persistSession();
  } catch (err) {
    showError(err);
  }
}

newBtn.addEventListener("click", newDocument);

/* --------------------------------------------------------- resizable panes */

const DEFAULT_SIDEBAR_W = 240;
const DEFAULT_EDITOR_W = 50;

function setSidebarWidth(px) {
  const width = Math.min(Math.max(px, 140), 640);
  document.documentElement.style.setProperty("--sidebar-w", `${width}px`);
  localStorage.setItem("mermade-sidebar-w", String(width));
}

function setEditorWidth(pct) {
  const width = Math.min(Math.max(pct, 12), 88);
  document.documentElement.style.setProperty("--editor-w", `${width}%`);
  localStorage.setItem("mermade-editor-w", String(width));
}

function setSidebarCollapsed(collapsed) {
  mainEl.classList.toggle("sidebar-collapsed", collapsed);
  sidebarToggle.setAttribute("aria-pressed", String(!collapsed));
  localStorage.setItem("mermade-sidebar-collapsed", collapsed ? "1" : "0");
}

function toggleSidebar() {
  setSidebarCollapsed(!mainEl.classList.contains("sidebar-collapsed"));
}

sidebarToggle.addEventListener("click", toggleSidebar);

function initResizer(gutter, onMove, onReset) {
  gutter.addEventListener("mousedown", (e) => {
    e.preventDefault();
    gutter.classList.add("dragging");
    document.body.classList.add("resizing");
    const move = (ev) => onMove(ev.clientX);
    const up = () => {
      gutter.classList.remove("dragging");
      document.body.classList.remove("resizing");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  });
  gutter.addEventListener("dblclick", onReset);
}

initResizer(
  gutterSidebar,
  (x) => setSidebarWidth(x - mainEl.getBoundingClientRect().left),
  () => setSidebarWidth(DEFAULT_SIDEBAR_W)
);

initResizer(
  gutterSplit,
  (x) => {
    const rect = splitEl.getBoundingClientRect();
    setEditorWidth(((x - rect.left) / rect.width) * 100);
  },
  () => setEditorWidth(DEFAULT_EDITOR_W)
);

function restoreLayout() {
  setSidebarWidth(Number(localStorage.getItem("mermade-sidebar-w")) || DEFAULT_SIDEBAR_W);
  setEditorWidth(Number(localStorage.getItem("mermade-editor-w")) || DEFAULT_EDITOR_W);
  setSidebarCollapsed(localStorage.getItem("mermade-sidebar-collapsed") === "1");
}

restoreLayout();
await restoreSession();
updateNewBtnHint();

render();
