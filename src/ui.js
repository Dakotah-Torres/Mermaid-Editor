// Small DOM helpers: element builder, icons, menus, dialogs, toasts.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") el.innerHTML = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  updown: '<path d="m7 9 5-5 5 5M7 15l5 5 5-5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  upload: '<path d="M12 15V3M8 7l4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  download: '<path d="M12 3v12M8 11l4 4 4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  cloudCheck: '<path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/><path d="m9.5 13 2 2 3.5-3.5"/>',
  cloudUp: '<path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/><path d="M12 16v-5M9.5 13.5 12 11l2.5 2.5"/>',
  cloudOff: '<path d="M3 3l18 18M8 8.6A6 6 0 0 0 6.4 8 5 5 0 0 0 7 18h10M18 9a4.5 4.5 0 0 1 2.3 7.6"/>',
  alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  fit: '<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="16" cy="10" r="1.2"/>',
  zip: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M11 3v2M13 5v2M11 7v2M13 9v2M11 13h2v3h-2z"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
};

export function icon(name, size = 16) {
  const span = document.createElement("span");
  span.className = "icon";
  span.innerHTML = `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ""}</svg>`;
  return span.firstChild;
}

export function badge(info, size = "") {
  return h("span", { class: `badge ${size}`, style: { color: info.color } }, info.badge);
}

/* ---------------------------------------------------------------- menus */

let openMenu = null;
export function closeMenu() {
  openMenu?.remove();
  openMenu = null;
}
document.addEventListener("pointerdown", (e) => {
  if (openMenu && !openMenu.contains(e.target)) closeMenu();
});

/** items: { label, icon?, hint?, danger?, run } | "-" | { heading } */
export function showMenu(anchor, items, { align = "left" } = {}) {
  closeMenu();
  const menu = h(
    "div",
    { class: "menu", role: "menu" },
    items.map((it) => {
      if (it === "-") return h("div", { class: "menu-sep" });
      if (it.heading) return h("div", { class: "menu-heading" }, it.heading);
      return h(
        "button",
        {
          class: `menu-item${it.danger ? " danger" : ""}${it.active ? " active" : ""}`,
          role: "menuitem",
          type: "button",
          onclick: () => {
            closeMenu();
            it.run();
          },
        },
        it.swatch ? h("span", { class: "swatch", style: { background: it.swatch } }, it.swatchText || "") : it.icon ? icon(it.icon) : h("span", { class: "icon-space" }),
        h("span", { class: "menu-label" }, it.label),
        it.hint ? h("span", { class: "menu-hint" }, it.hint) : null
      );
    })
  );
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = align === "right" ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  openMenu = menu;
  menu.querySelector(".menu-item")?.focus();
  menu.addEventListener("keydown", (e) => {
    const list = [...menu.querySelectorAll(".menu-item")];
    const i = list.indexOf(document.activeElement);
    if (e.key === "ArrowDown") list[(i + 1) % list.length]?.focus();
    else if (e.key === "ArrowUp") list[(i - 1 + list.length) % list.length]?.focus();
    else if (e.key === "Escape") {
      closeMenu();
      anchor.focus();
    } else return;
    e.preventDefault();
  });
  return menu;
}

/* -------------------------------------------------------------- dialogs */

function baseDialog(title, body, buttons) {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: "dialog" });
    // A hidden first submit button makes Enter mean "ok", whatever order the visible buttons are in.
    const form = h(
      "form",
      { method: "dialog" },
      h("button", { type: "submit", value: "ok", hidden: true, tabindex: "-1", "aria-hidden": "true" }),
      h("h2", {}, title),
      body,
      h("div", { class: "dialog-actions" }, buttons)
    );
    dlg.append(form);
    document.body.append(dlg);
    dlg.addEventListener("close", () => {
      resolve(dlg.returnValue);
      dlg.remove();
    });
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close("cancel");
    });
    dlg.returnValue = "cancel";
    dlg.showModal();
  });
}

export async function promptDialog({ title, label, value = "", confirm = "Create", hint, select }) {
  const input = h("input", { class: "input", value, "aria-label": label, autocomplete: "off", spellcheck: "false" });
  const body = h("label", { class: "field" }, h("span", {}, label), input, hint ? h("small", {}, hint) : null);
  const p = baseDialog(title, body, [
    h("button", { class: "btn", type: "button", onclick: (e) => e.target.closest("dialog").close("cancel") }, "Cancel"),
    h("button", { class: "btn primary", value: "ok", type: "submit" }, confirm),
  ]);
  // showModal() already ran inside baseDialog, so the input is in the document.
  input.focus();
  if (select) input.setSelectionRange(0, select === true ? value.length : select);
  else input.select();
  const result = await p;
  const text = input.value.trim();
  return result === "ok" && text ? text : null;
}

export async function confirmDialog({ title, message, confirm = "OK", danger = false, cancel = "Cancel", alt }) {
  // The confirm button is the form's default: Enter confirms, Esc cancels.
  const ok = h("button", { class: `btn ${danger ? "danger" : "primary"}`, value: "ok", type: "submit" }, confirm);
  const buttons = [h("button", { class: "btn", type: "button", onclick: (e) => e.target.closest("dialog").close("cancel") }, cancel)];
  if (alt) buttons.push(h("button", { class: "btn", value: "alt", type: "submit" }, alt));
  buttons.push(ok);
  const result = await baseDialog(title, h("p", { class: "dialog-text" }, message), buttons);
  return result === "ok" ? true : result === "alt" ? "alt" : false;
}

/* ---------------------------------------------------------------- toast */

let toastTimer;
export function toast(message, kind = "") {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = "toast"), 2600);
}

/* ----------------------------------------------------------------- time */

export function relTime(ms) {
  if (!ms) return "never";
  const diff = Date.now() - ms;
  if (diff < 45_000) return "just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  const d = new Date(ms);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "yesterday";
  if (diff < 6 * 86_400_000) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function clockTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
