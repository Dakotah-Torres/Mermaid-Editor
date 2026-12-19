// Diagram rendering, pan/zoom (mouse, trackpad, touch pinch) and export.

import mermaid from "mermaid";

export const DIAGRAM_THEMES = [
  { id: "mermade", label: "Mermade", bg: "#0b0d12" },
  { id: "dark", label: "Dark", bg: "#1a1a1a" },
  { id: "default", label: "Light", bg: "#ffffff" },
  { id: "neutral", label: "Neutral", bg: "#ffffff" },
  { id: "forest", label: "Forest", bg: "#ffffff" },
];

const MERMADE_VARS = {
  darkMode: true,
  background: "#0b0d12",
  fontFamily: "Inter, system-ui, sans-serif",
  primaryColor: "#181c26",
  primaryBorderColor: "#3a4156",
  primaryTextColor: "#e8eaf0",
  secondaryColor: "#1c2130",
  secondaryBorderColor: "#4a5268",
  secondaryTextColor: "#e8eaf0",
  tertiaryColor: "#11141b",
  tertiaryBorderColor: "#2b3144",
  tertiaryTextColor: "#e8eaf0",
  lineColor: "#7d879c",
  textColor: "#e8eaf0",
  mainBkg: "#181c26",
  nodeBorder: "#3a4156",
  clusterBkg: "#11141b",
  clusterBorder: "#2b3144",
  edgeLabelBackground: "#11141b",
  noteBkgColor: "#1c2130",
  noteBorderColor: "#ff3d77",
  noteTextColor: "#e8eaf0",
  actorBkg: "#181c26",
  actorBorder: "#3a4156",
  actorTextColor: "#e8eaf0",
  signalColor: "#9aa3b5",
  signalTextColor: "#e8eaf0",
  labelBoxBkgColor: "#181c26",
  labelTextColor: "#e8eaf0",
  loopTextColor: "#e8eaf0",
  activationBkgColor: "#1c2130",
  sectionBkgColor: "#181c26",
  altSectionBkgColor: "#11141b",
  taskBkgColor: "#ff3d77",
  taskBorderColor: "#ff7a9c",
  taskTextColor: "#1a0610",
  taskTextLightColor: "#e8eaf0",
  activeTaskBkgColor: "#7aa2ff",
  gridColor: "#2b3144",
  todayLineColor: "#ffd479",
  pie1: "#ff3d77",
  pie2: "#7aa2ff",
  pie3: "#7ee0a8",
  pie4: "#ffd479",
  pie5: "#c4a7ff",
  pie6: "#5ad1e6",
  pieStrokeColor: "#0b0d12",
  pieTitleTextColor: "#e8eaf0",
  pieSectionTextColor: "#0b0d12",
  pieLegendTextColor: "#e8eaf0",
  git0: "#ff3d77",
  git1: "#7aa2ff",
  git2: "#7ee0a8",
  git3: "#ffd479",
};

let currentTheme = localStorage.getItem("mermade-diagram-theme") || "mermade";

function configure() {
  const custom = currentTheme === "mermade";
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: custom ? "base" : currentTheme,
    themeVariables: custom ? MERMADE_VARS : undefined,
    fontFamily: "Inter, system-ui, sans-serif",
    // SVG text instead of HTML labels so PNG export can draw the SVG to a canvas.
    htmlLabels: false,
    flowchart: { htmlLabels: false },
  });
}
configure();

// mermaid can't run two renders at once; every render goes through this queue.
let queue = Promise.resolve();
let renderSeq = 0;
function renderOne(source) {
  const run = queue.then(async () => {
    const id = `mmd-${++renderSeq}`;
    try {
      return await mermaid.render(id, source);
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  });
  queue = run.catch(() => {});
  return run;
}

/** Diagram sources in a document, with the line each starts on (0-based). */
export function diagramSources(text, isMarkdown) {
  if (!isMarkdown) return [{ source: text, offset: 0 }];
  const out = [];
  const re = /```mermaid[^\n]*\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text))) {
    const offset = text.slice(0, m.index).split("\n").length; // line after the fence
    out.push({ source: m[1], offset });
  }
  return out;
}

function errorText(err) {
  const msg = err?.message || err?.str || String(err);
  const lines = msg.split("\n").map((l) => l.trim()).filter(Boolean);
  const first = lines.find((l) => /error/i.test(l)) || lines[0] || "Unknown error";
  const last = lines[lines.length - 1];
  return last && last !== first && last.length < 160 ? `${first} ${last}` : first;
}

function errorLineOf(err) {
  const loc = err?.hash?.loc?.first_line ?? err?.hash?.line;
  if (typeof loc === "number") return loc + (err.hash?.loc ? 0 : 1);
  const m = String(err?.message || err?.str || "").match(/line (\d+)/i);
  return m ? Number(m[1]) : null;
}

/** Render a small standalone SVG string for a thumbnail, or null on error. */
export async function renderThumbnail(text, isMarkdown) {
  const [first] = diagramSources(text, isMarkdown);
  if (!first || !first.source.trim()) return null;
  try {
    const { svg } = await renderOne(first.source);
    return svg;
  } catch {
    return null;
  }
}

export function setDiagramTheme(id) {
  currentTheme = id;
  localStorage.setItem("mermade-diagram-theme", id);
  configure();
}
export const getDiagramTheme = () => currentTheme;

/**
 * @param {HTMLElement} viewport  the clipping element that receives gestures
 * @param {HTMLElement} content   the element that is transformed
 * @param {(z: number) => void} onZoom
 */
export function createPreview(viewport, content, onZoom) {
  let x = 0;
  let y = 0;
  let scale = 1;
  let lastKey = null;
  let renderToken = 0;

  const apply = () => {
    content.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    onZoom(scale);
  };

  function zoomAt(px, py, factor) {
    const next = Math.min(Math.max(scale * factor, 0.1), 8);
    x = px - (px - x) * (next / scale);
    y = py - (py - y) * (next / scale);
    scale = next;
    apply();
  }

  function fit() {
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const cw = content.offsetWidth;
    const ch = content.offsetHeight;
    if (!cw || !ch || !vw || !vh) return;
    scale = Math.min((vw - 64) / cw, (vh - 96) / ch, 1.6);
    scale = Math.max(scale, 0.1);
    x = (vw - cw * scale) / 2;
    y = (vh - ch * scale) / 2 - 16;
    apply();
  }

  // ---- gestures
  const pointers = new Map();
  let pinch = null;

  viewport.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, select, .no-pan")) return;
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewport.classList.add("grabbing");
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  });
  viewport.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, cur);
    if (pointers.size === 1) {
      x += cur.x - prev.x;
      y += cur.y - prev.y;
      apply();
    } else if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = viewport.getBoundingClientRect();
      const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      // pan with the midpoint, zoom with the spread
      x += (cur.x - prev.x) / 2;
      y += (cur.y - prev.y) / 2;
      zoomAt(mid.x, mid.y, dist / pinch.dist);
      pinch.dist = dist;
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) viewport.classList.remove("grabbing");
  };
  viewport.addEventListener("pointerup", end);
  viewport.addEventListener("pointercancel", end);
  viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.01));
      } else {
        x -= e.deltaX;
        y -= e.deltaY;
        apply();
      }
    },
    { passive: false }
  );
  // Safari trackpad pinch
  let gestureStart = 1;
  viewport.addEventListener("gesturestart", (e) => {
    e.preventDefault();
    gestureStart = scale;
  });
  viewport.addEventListener("gesturechange", (e) => {
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, (gestureStart * e.scale) / scale);
  });

  function placeholder(text) {
    content.innerHTML = "";
    const p = document.createElement("p");
    p.className = "preview-placeholder";
    p.textContent = text;
    content.appendChild(p);
  }

  return {
    /**
     * Render a document. `key` identifies it; switching keys refits the view.
     * Resolves to { ok, ms, error?, errorLine? }.
     */
    async render(text, isMarkdown, key) {
      const token = ++renderToken;
      const sources = diagramSources(text, isMarkdown);
      const t0 = performance.now();
      if (!sources.length || !sources.some((s) => s.source.trim())) {
        placeholder(isMarkdown ? "No ```mermaid blocks in this doc yet." : "Start typing a diagram.");
        return { ok: true, ms: 0, empty: true };
      }
      const svgs = [];
      for (const s of sources) {
        try {
          svgs.push((await renderOne(s.source)).svg);
        } catch (err) {
          if (token !== renderToken) return { stale: true };
          const line = errorLineOf(err);
          return { ok: false, error: errorText(err), errorLine: line != null ? line + s.offset : null };
        }
      }
      if (token !== renderToken) return { stale: true };
      content.innerHTML = "";
      for (const svg of svgs) {
        const block = document.createElement("div");
        block.className = "preview-block";
        block.innerHTML = svg;
        content.appendChild(block);
      }
      if (key !== lastKey) {
        lastKey = key;
        requestAnimationFrame(fit);
      }
      return { ok: true, ms: Math.round(performance.now() - t0) };
    },
    fit,
    zoomBy(f) {
      zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, f);
    },
    reset() {
      lastKey = null;
    },
    svgs: () => [...content.querySelectorAll(".preview-block > svg")],
  };
}

/* --------------------------------------------------------------- export */

function standaloneSvg(svgEl) {
  const clone = svgEl.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const box = svgEl.viewBox?.baseVal;
  const w = box?.width || svgEl.getBoundingClientRect().width;
  const h = box?.height || svgEl.getBoundingClientRect().height;
  clone.setAttribute("width", w);
  clone.setAttribute("height", h);
  clone.style.maxWidth = "";
  return { text: new XMLSerializer().serializeToString(clone), w, h };
}

function download(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function exportSvg(svgEl, filename) {
  const { text } = standaloneSvg(svgEl);
  download(new Blob([text], { type: "image/svg+xml" }), filename);
}

export async function svgToPngBlob(svgEl, scaleFactor = 2) {
  const { text, w, h } = standaloneSvg(svgEl);
  const img = new Image();
  img.decoding = "async";
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Could not draw the diagram as an image"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(w * scaleFactor);
    canvas.height = Math.ceil(h * scaleFactor);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = DIAGRAM_THEMES.find((t) => t.id === currentTheme)?.bg || "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPng(svgEl, filename) {
  download(await svgToPngBlob(svgEl), filename);
}

export async function copyPng(svgEl) {
  // Safari wants the ClipboardItem to be created synchronously with a promise.
  const item = new ClipboardItem({ "image/png": svgToPngBlob(svgEl) });
  await navigator.clipboard.write([item]);
}

export { download };
