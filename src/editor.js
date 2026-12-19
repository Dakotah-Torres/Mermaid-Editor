// CodeMirror 6 editor with a small mermaid highlighter (and markdown files
// that hold ```mermaid fences), plus an error-line marker.

import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  Decoration,
  highlightSpecialChars,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { StreamLanguage, HighlightStyle, syntaxHighlighting, indentUnit, bracketMatching } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

const DIAGRAM_KEYWORDS =
  /^(flowchart|graph|sequenceDiagram|classDiagram(-v2)?|stateDiagram(-v2)?|erDiagram|gantt|pie|mindmap|gitGraph|C4\w+|architecture-beta|kanban|requirementDiagram|quadrantChart|timeline|journey|sankey(-beta)?|xychart(-beta)?|block(-beta)?|packet(-beta)?|radar(-beta)?)\b/;

const KEYWORDS = new Set(
  (
    "TD TB BT RL LR participant actor as note Note over left of right loop alt else end opt par and rect critical break " +
    "class classDef style linkStyle click subgraph direction title section dateFormat axisFormat excludes includes " +
    "state commit branch checkout merge cherry-pick accTitle accDescr autonumber activate deactivate box " +
    "x-axis y-axis quadrant-1 quadrant-2 quadrant-3 quadrant-4 group service junction in requirement element " +
    "satisfies traces contains derives refines verifies copies showData"
  ).split(" ")
);

const OPEN = { "[": "]", "(": ")", "{": "}" };

function mermaidToken(stream, state) {
  if (state.inLabel) {
    // Inside |label| on an edge.
    if (stream.skipTo("|")) {
      if (stream.pos === stream.start) {
        stream.next();
        state.inLabel = false;
      }
      return "labelName";
    }
    stream.skipToEnd();
    return "labelName";
  }

  if (state.closers.length) {
    // Node text: [Text], (Text), {Text}, ((Text)), [/Text/] …
    const closer = state.closers[state.closers.length - 1];
    const ch = stream.peek();
    if (ch === closer) {
      stream.next();
      state.closers.pop();
      return "bracket";
    }
    if (OPEN[ch] && stream.pos === stream.start && state.justOpened) {
      stream.next();
      state.closers.push(OPEN[ch]);
      return "bracket";
    }
    state.justOpened = false;
    while (!stream.eol() && stream.peek() !== closer) stream.next();
    return "string";
  }

  if (stream.sol()) state.lineStart = true;
  if (stream.eatSpace()) return null;

  if (stream.match("%%")) {
    stream.skipToEnd();
    return "comment";
  }

  if (state.lineStart && stream.match(DIAGRAM_KEYWORDS)) {
    state.lineStart = false;
    return "keyword";
  }
  state.lineStart = false;

  if (stream.match(/^"[^"]*"?/)) return "string";
  if (stream.match(/^<?(?:[-=.~]{2,}|-)(?:>>|>|x\b|o\b|\))/) || stream.match(/^<?[-=.~]{2,}/) || stream.match(/^\|\|--|^\}o--|^o\{|^\|\{|^\}\|/)) {
    return "operator";
  }
  if (stream.peek() === "|") {
    stream.next();
    state.inLabel = true;
    return "labelName";
  }
  const ch = stream.peek();
  if (OPEN[ch]) {
    stream.next();
    state.closers.push(OPEN[ch]);
    state.justOpened = true;
    return "bracket";
  }
  if (stream.match(/^\d+(\.\d+)?(%|d|h|w|ms|s)?\b/)) return "number";
  if (stream.match(/^#[0-9a-fA-F]{3,8}\b/)) return "number";
  if (stream.match(/^[A-Za-z_][\w-]*/)) {
    const word = stream.current();
    return KEYWORDS.has(word) ? "keyword" : "variableName";
  }
  if (stream.match(/^[:;,]/)) return "punctuation";
  stream.next();
  return null;
}

const mermaidLang = StreamLanguage.define({
  name: "mermaid",
  startState: () => ({ closers: [], inLabel: false, lineStart: true, justOpened: false }),
  copyState: (s) => ({ ...s, closers: [...s.closers] }),
  token: mermaidToken,
  blankLine: (s) => {
    s.closers = [];
    s.inLabel = false;
  },
  languageData: { commentTokens: { line: "%%" } },
});

// Markdown: headings and fences, with mermaid highlighting inside ```mermaid.
const markdownLang = StreamLanguage.define({
  name: "markdown-mermaid",
  startState: () => ({ fence: null, inner: null }),
  copyState: (s) => ({ fence: s.fence, inner: s.inner ? { ...s.inner, closers: [...s.inner.closers] } : null }),
  token(stream, state) {
    if (stream.sol() && stream.match(/^```/)) {
      if (state.fence) {
        state.fence = null;
        state.inner = null;
      } else {
        const lang = stream.match(/^\s*([\w-]*)/)?.[1] || "";
        state.fence = lang || "code";
        state.inner = lang === "mermaid" ? { closers: [], inLabel: false, lineStart: true, justOpened: false } : null;
      }
      stream.skipToEnd();
      return "meta";
    }
    if (state.fence) {
      if (state.inner) {
        if (stream.sol()) {
          state.inner.closers = [];
          state.inner.inLabel = false;
        }
        return mermaidToken(stream, state.inner);
      }
      stream.skipToEnd();
      return "monospace";
    }
    if (stream.sol() && stream.match(/^#{1,6}\s.*/)) return "heading";
    if (stream.match(/^\*\*[^*]+\*\*/)) return "strong";
    if (stream.match(/^`[^`]+`/)) return "monospace";
    if (stream.match(/^\[[^\]]*\]\([^)]*\)/)) return "link";
    stream.next();
    return null;
  },
});

const highlight = HighlightStyle.define([
  { tag: t.keyword, color: "#c4a7ff" },
  { tag: t.string, color: "#7ee0a8" },
  { tag: t.operator, color: "#ff7a9c" },
  { tag: t.labelName, color: "#ffd479" },
  { tag: t.number, color: "#ffd479" },
  { tag: t.comment, color: "#6b7488", fontStyle: "italic" },
  { tag: t.bracket, color: "#9aa3b5" },
  { tag: t.punctuation, color: "#9aa3b5" },
  { tag: t.variableName, color: "#e8eaf0" },
  { tag: t.heading, color: "#e8eaf0", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.monospace, color: "#9aa3b5" },
  { tag: t.link, color: "#7aa2ff" },
  { tag: t.meta, color: "#6b7488" },
]);

const theme = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "var(--editor-bg)", color: "var(--fg)", fontSize: "var(--code-size)" },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.75" },
    ".cm-content": { padding: "14px 0 40vh", caretColor: "var(--accent)" },
    ".cm-gutters": { backgroundColor: "var(--editor-bg)", color: "#6b7488", border: "none", paddingLeft: "8px" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 14px 0 6px", minWidth: "32px" },
    ".cm-activeLine": { backgroundColor: "#ffffff06" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "#c9cedb" },
    ".cm-cursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "#ff3d7733 !important" },
    ".cm-selectionMatch": { backgroundColor: "#7aa2ff22" },
    "&.cm-focused": { outline: "none" },
    ".cm-error-line": { backgroundColor: "#ff3d7714", boxShadow: "inset 2px 0 0 var(--accent)" },
    ".cm-panels": { backgroundColor: "var(--panel)", color: "var(--fg)", borderColor: "var(--border)" },
    ".cm-textfield": { backgroundColor: "var(--raised)", border: "1px solid var(--border-strong)", color: "var(--fg)", borderRadius: "6px" },
    ".cm-button": { backgroundImage: "none", backgroundColor: "var(--raised)", border: "1px solid var(--border-strong)", color: "var(--fg)", borderRadius: "6px" },
    ".cm-matchingBracket": { backgroundColor: "#ffffff14", outline: "none" },
  },
  { dark: true }
);

const setErrorLine = StateEffect.define();
const errorLineField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setErrorLine)) continue;
      if (e.value == null || e.value < 1 || e.value > tr.state.doc.lines) return Decoration.none;
      const line = tr.state.doc.line(e.value);
      return Decoration.set([Decoration.line({ class: "cm-error-line" }).range(line.from)]);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * @param {HTMLElement} parent
 * @param {{ onChange: (text: string) => void, onCursor: (line: number, col: number) => void, keys?: any[] }} hooks
 */
export function createEditor(parent, hooks) {
  let silent = false;

  const extensions = (lang) => [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    bracketMatching(),
    indentUnit.of("  "),
    EditorState.tabSize.of(2),
    lang,
    syntaxHighlighting(highlight),
    theme,
    errorLineField,
    EditorView.lineWrapping,
    keymap.of([...(hooks.keys || []), indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !silent) hooks.onChange(u.state.doc.toString());
      if (u.selectionSet || u.docChanged) {
        const head = u.state.selection.main.head;
        const line = u.state.doc.lineAt(head);
        hooks.onCursor(line.number, head - line.from + 1);
      }
    }),
  ];

  const view = new EditorView({ parent, state: EditorState.create({ doc: "", extensions: extensions(mermaidLang) }) });

  // One EditorState per open tab keeps undo history and cursor per document.
  const states = new Map();

  return {
    view,
    /** Show a document; reuses its saved state (undo, cursor) if it was open before. */
    open(key, text, isMarkdown) {
      silent = true;
      let state = states.get(key);
      if (!state || state.doc.toString() !== text) {
        state = EditorState.create({ doc: text, extensions: extensions(isMarkdown ? markdownLang : mermaidLang) });
      }
      view.setState(state);
      silent = false;
    },
    stash(key) {
      states.set(key, view.state);
    },
    forget(key) {
      states.delete(key);
    },
    rename(oldKey, newKey) {
      if (states.has(oldKey)) {
        states.set(newKey, states.get(oldKey));
        states.delete(oldKey);
      }
    },
    getText: () => view.state.doc.toString(),
    /** Replace the whole text as one undoable edit (used by Restore). */
    replaceAll(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    },
    insert(text) {
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true });
      view.focus();
    },
    setErrorLine(line) {
      view.dispatch({ effects: setErrorLine.of(line) });
    },
    focus: () => view.focus(),
  };
}
