// Ctrl+K command palette: one search box over templates, diagrams, projects
// and commands.

import { h, icon, badge } from "./ui.js";

let current = null;

function matches(item, words) {
  const hay = `${item.label} ${item.hint || ""} ${item.keywords || ""} ${item.section}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * @param {{ section: string, label: string, hint?: string, kbd?: string, keywords?: string,
 *           icon?: string, badge?: object, run: () => void }[]} items
 */
export function openPalette(items, { placeholder = "Search diagrams, templates, commands", query = "", only } = {}) {
  closePalette();
  let selected = 0;
  let visible = [];

  const input = h("input", {
    class: "palette-input",
    placeholder,
    value: query,
    "aria-label": "Search",
    autocomplete: "off",
    spellcheck: "false",
  });
  const list = h("div", { class: "palette-list", role: "listbox" });
  const box = h(
    "div",
    { class: "palette", role: "dialog", "aria-label": "Command palette" },
    h("div", { class: "palette-search" }, icon("search", 17), input, h("kbd", {}, "Esc")),
    list
  );
  const overlay = h("div", { class: "palette-overlay", onpointerdown: (e) => e.target === overlay && closePalette() }, box);

  const source = only ? items.filter((i) => only.includes(i.section)) : items;

  function draw() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    visible = source.filter((i) => matches(i, words)).slice(0, 60);
    selected = Math.min(selected, Math.max(visible.length - 1, 0));
    list.innerHTML = "";
    let lastSection = null;
    visible.forEach((item, i) => {
      if (item.section !== lastSection) {
        lastSection = item.section;
        list.append(h("div", { class: "palette-section" }, item.section));
      }
      const row = h(
        "button",
        {
          type: "button",
          role: "option",
          class: `palette-row${i === selected ? " selected" : ""}`,
          "aria-selected": i === selected ? "true" : "false",
          onpointermove: () => {
            if (selected !== i) {
              selected = i;
              mark();
            }
          },
          onclick: () => run(item),
        },
        h("span", { class: "palette-icon" }, item.badge ? badge(item.badge) : icon(item.icon || "chevronRight")),
        h("span", { class: "palette-text" }, h("span", { class: "palette-label" }, item.label), item.hint ? h("span", { class: "palette-hint" }, item.hint) : null),
        item.kbd ? h("kbd", {}, item.kbd) : null
      );
      list.append(row);
    });
    if (!visible.length) list.append(h("p", { class: "palette-empty" }, "Nothing matches."));
  }

  function mark() {
    list.querySelectorAll(".palette-row").forEach((row, i) => {
      row.classList.toggle("selected", i === selected);
      row.setAttribute("aria-selected", i === selected ? "true" : "false");
      if (i === selected) row.scrollIntoView({ block: "nearest" });
    });
  }

  function run(item) {
    closePalette();
    // Next tick, so the Enter that picked the item can't land in a dialog it opens.
    setTimeout(() => item.run(), 0);
  }

  input.addEventListener("input", () => {
    selected = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") selected = Math.min(selected + 1, visible.length - 1);
    else if (e.key === "ArrowUp") selected = Math.max(selected - 1, 0);
    else if (e.key === "Enter") return visible[selected] && run(visible[selected]);
    else if (e.key === "Escape") return closePalette();
    else return;
    e.preventDefault();
    mark();
  });

  document.body.append(overlay);
  current = overlay;
  draw();
  input.focus();
}

export function closePalette() {
  current?.remove();
  current = null;
}

export const paletteOpen = () => !!current;
