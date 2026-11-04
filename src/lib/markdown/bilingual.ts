/*
 * Bilingual notes: original-language paragraphs under their translation, and
 * term notes that open on hover, focus or tap.
 *
 * Loaded by astro.config.mjs (through ./config.ts), so imports stay relative.
 * See ./README.md (「双语对照与术语注解」) for the syntax and the HTML.
 *
 * Every block stays a direct child of the post body, so inline comments
 * (`:scope > p` in src/scripts/interact/inline.ts) still land on the
 * translated paragraphs. Originals, the toggle and the glossary carry
 * `data-no-annotate`.
 */
import type { SatteriProcessorOptions } from "@astrojs/markdown-satteri";
import type { Element, ElementContent, Root, RootContent, Text } from "hast";

type Entry<T> = T extends readonly (infer E)[] ? E : never;
type HastPlugin = Extract<
  Entry<NonNullable<SatteriProcessorOptions["hastPlugins"]>>,
  { name: string }
>;

/* ---------- small hast builders ---------- */

const text = (value: string): Text => ({ type: "text", value });

const element = (
  tagName: string,
  properties: Element["properties"],
  children: ElementContent[] = []
): Element => ({ children, properties, tagName, type: "element" });

const classList = (node: Readonly<Element>): string[] => {
  const value: unknown = node.properties?.className;
  if (Array.isArray(value)) {
    return value.map(String);
  }
  return typeof value === "string" ? value.split(" ") : [];
};

const isBlankText = (node: ElementContent) =>
  node.type === "text" && node.value.trim() === "";

const isEmptyParagraph = (node: ElementContent) =>
  node.type === "element" &&
  node.tagName === "p" &&
  node.children.every(isBlankText);

/* ---------- originals: > [!en] ---------- */

// `> [!en]` on the first line of a blockquote. Text after the marker on the
// same line is part of the original (handy for a heading's original).
const ORIGINAL_MARKER = /^[ \t]*\[!en\][ \t]*\n?/i;
export const ORIGINAL_LABEL = "原文";
export const TOGGLE_LABEL = "对照原文";

/**
 * A blockquote that starts with `[!en]` is the original of the block right
 * before it:
 * <blockquote class="orig" lang="en" data-no-annotate>…</blockquote>
 * When a note has any, a toggle goes first in the body (hidden until
 * src/components/post/bilingual.ts wires it up):
 * <div class="bi-bar" data-no-annotate hidden>
 *   <button type="button" class="bi-toggle" aria-pressed="true">对照原文</button>
 * </div>
 */
export const bilingualOriginals = (): HastPlugin => {
  let originals = 0;
  return {
    after(root, ctx) {
      if (originals === 0) {
        return;
      }
      const bar = element(
        "div",
        { className: ["bi-bar"], dataNoAnnotate: "", hidden: true },
        [
          element(
            "button",
            { ariaPressed: "true", className: ["bi-toggle"], type: "button" },
            [text(TOGGLE_LABEL)]
          ),
        ]
      );
      ctx.prependChild(root, bar);
    },
    element: {
      filter: ["blockquote"],
      visit(quote, ctx) {
        const first = quote.children.find(
          (child): child is Element => child.type === "element"
        );
        const lead = first?.tagName === "p" ? first.children.at(0) : undefined;
        const match =
          lead?.type === "text" ? ORIGINAL_MARKER.exec(lead.value) : null;
        if (!(first && lead?.type === "text" && match)) {
          return;
        }
        originals += 1;
        const rest = lead.value.slice(match[0].length);
        const paragraph: Element = {
          ...first,
          children: [
            ...(rest === "" ? [] : [text(rest)]),
            ...first.children.slice(1),
          ],
        };
        const children = quote.children
          .map((child) => (child === first ? paragraph : child))
          .filter((child) => !(isBlankText(child) || isEmptyParagraph(child)));
        ctx.replaceNode(
          quote,
          element(
            "blockquote",
            { className: ["orig"], dataNoAnnotate: "", lang: "en" },
            children
          )
        );
      },
    },
    name: "journal-bilingual-originals",
  };
};

/* ---------- term notes: [术语]{English | 解释} ---------- */

// `[认知投降]{cognitive surrender | 解释}`. One line, no brackets or braces
// inside. Only plain text in one text node is matched (not across **bold**).
const TERM = /\[([^[\]\n]+)\]\{([^{}\n]+)\}/g;
const TERM_HINT = "]{";
const SEPARATOR = /[|｜]/;
/** Punctuation that must not start a line (kept with the term before it). */
const CLOSING_PUNCTUATION = /^[。，、；：！？）」』”’》〉】…—,.;:!?)]+/;
/** Text inside these is never turned into a term note. */
const NO_TERMS = new Set(["a", "button", "code", "kbd", "pre", "script"]);

export const GLOSSARY_TITLE = "术语对照";
export const GLOSSARY_ID = "glossary";

export interface Term {
  /** The original wording, e.g. "cognitive surrender"; may be empty. */
  readonly en: string;
  /** A one-line explanation; may be empty. */
  readonly note: string;
  /** The word as it reads in the translation. */
  readonly term: string;
}

/**
 * Split the inside of `{…}`: `English | 解释` → both; with no separator the
 * whole thing is the explanation.
 */
export const parseTerm = (term: string, inside: string): Term => {
  const parts = inside.split(SEPARATOR);
  if (parts.length === 1) {
    return { en: "", note: inside.trim(), term: term.trim() };
  }
  const [en = "", ...note] = parts;
  return { en: en.trim(), note: note.join("|").trim(), term: term.trim() };
};

/** The note under a term: the original wording in bold, then the explanation. */
const termNote = ({ en, note }: Term): ElementContent[] => [
  ...(en === "" ? [] : [element("b", { lang: "en" }, [text(en)])]),
  ...(en !== "" && note !== "" ? [text(" ")] : []),
  ...(note === "" ? [] : [text(note)]),
];

/**
 * <span class="term">
 *   <button type="button" class="term-btn" aria-expanded="false"
 *     aria-controls="term-1" aria-describedby="term-1">认知投降</button>
 *   <span class="term-pop" id="term-1" role="tooltip">
 *     <b lang="en">cognitive surrender</b> 解释
 *   </span>。
 * </span>
 * A button lays out as an inline block, so closing punctuation right after
 * the term moves into the span (prose.css keeps .term on one line); it would
 * start the next line otherwise.
 */
const termElement = (found: Term, id: string, trailing = ""): Element =>
  element("span", { className: ["term"] }, [
    element(
      "button",
      {
        ariaControls: [id],
        ariaDescribedBy: [id],
        ariaExpanded: "false",
        className: ["term-btn"],
        type: "button",
      },
      [text(found.term)]
    ),
    element(
      "span",
      { className: ["term-pop"], id, role: "tooltip" },
      termNote(found)
    ),
    ...(trailing === "" ? [] : [text(trailing)]),
  ]);

/** The glossary row for one term: <dt>, then the English and the note. */
const glossaryRow = (found: Term): Element =>
  element("div", {}, [
    element("dt", {}, [text(found.term)]),
    ...(found.en === ""
      ? []
      : [
          element("dd", { className: ["gl-en"], lang: "en" }, [text(found.en)]),
        ]),
    ...(found.note === ""
      ? []
      : [element("dd", { className: ["gl-note"] }, [text(found.note)])]),
  ]);

const isFootnotes = (node: RootContent) =>
  node.type === "element" &&
  node.tagName === "section" &&
  (node.properties?.dataFootnotes !== undefined ||
    classList(node).includes("footnotes"));

/** Split a text node into plain text and term notes; null when none match. */
const splitTerms = (
  value: string,
  nextId: () => string,
  seen: (found: Term) => void
): ElementContent[] | null => {
  const parts: ElementContent[] = [];
  let last = 0;
  for (const match of value.matchAll(TERM)) {
    const start = match.index ?? 0;
    if (start > last) {
      parts.push(text(value.slice(last, start)));
    }
    const found = parseTerm(match[1] ?? "", match[2] ?? "");
    seen(found);
    const end = start + match[0].length;
    const trailing = CLOSING_PUNCTUATION.exec(value.slice(end))?.[0] ?? "";
    parts.push(termElement(found, nextId(), trailing));
    last = end + trailing.length;
  }
  if (parts.length === 0) {
    return null;
  }
  if (last < value.length) {
    parts.push(text(value.slice(last)));
  }
  return parts;
};

/**
 * `[术语]{English | 解释}` → a term note (see termElement), and a glossary
 * of every term in order of first use at the end of the note, before the
 * footnotes:
 * <section class="glossary" aria-labelledby="glossary" data-no-annotate>
 *   <h2 id="glossary">术语对照</h2><dl><div><dt>…</dt><dd>…</dd></div></dl>
 * </section>
 * The h2 is inside the section, so prose.css gives it no section number.
 */
export const termNotes = (): HastPlugin => {
  let count = 0;
  const glossary = new Map<string, Term>();
  const nextId = () => {
    count += 1;
    return `term-${count}`;
  };
  const seen = (found: Term) => {
    const known = glossary.get(found.term);
    // Keep the first entry, but fill in parts a later mention adds.
    glossary.set(found.term, {
      en: known?.en || found.en,
      note: known?.note || found.note,
      term: found.term,
    });
  };
  return {
    after(root: Readonly<Root>, ctx) {
      if (glossary.size === 0) {
        return;
      }
      const section = element(
        "section",
        {
          ariaLabelledBy: [GLOSSARY_ID],
          className: ["glossary"],
          dataNoAnnotate: "",
        },
        [
          element("h2", { id: GLOSSARY_ID }, [text(GLOSSARY_TITLE)]),
          element("dl", {}, [...glossary.values()].map(glossaryRow)),
        ]
      );
      const footnotes = root.children.find(isFootnotes);
      if (footnotes) {
        ctx.insertBefore(footnotes, section);
      } else {
        ctx.appendChild(root, section);
      }
    },
    name: "journal-term-notes",
    text(node, ctx) {
      if (!node.value.includes(TERM_HINT)) {
        return;
      }
      // Shiki wraps code text in spans, so look at every ancestor.
      for (
        let parent = ctx.parent(node);
        parent?.type === "element";
        parent = ctx.parent(parent)
      ) {
        if (NO_TERMS.has(parent.tagName)) {
          return;
        }
      }
      const parts = splitTerms(node.value, nextId, seen);
      if (parts) {
        ctx.replaceNode(node, parts);
      }
    },
  };
};

/* ---------- plain Markdown: /notes/<slug>.md and llms-full.txt ---------- */

const FENCE_LINE = /^\s*(`{3,}|~{3,})/;
const INLINE_CODE = /(`+)[\s\S]*?\1/g;

const plainTerm = (_all: string, word: string, inside: string) => {
  const { en, note } = parseTerm(word, inside);
  const parts = [en, note].filter((part) => part !== "");
  return parts.length === 0
    ? word.trim()
    : `${word.trim()}（${parts.join("：")}）`;
};

/** One prose line: rewrite between inline code spans only. */
const plainLine = (line: string) => {
  let out = "";
  let last = 0;
  for (const code of line.matchAll(INLINE_CODE)) {
    const start = code.index ?? 0;
    out += line.slice(last, start).replace(TERM, plainTerm) + code[0];
    last = start + code[0].length;
  }
  return out + line.slice(last).replace(TERM, plainTerm);
};

/**
 * Term notes as plain text, `[术语]{English | 解释}` → `术语（English：解释）`,
 * for the Markdown copies of a note (src/lib/seo/markdown.ts). Fenced and
 * inline code stay as written.
 */
export const plainTermNotes = (markdown: string) => {
  let fence: string | null = null;
  const lines: string[] = [];
  for (const line of markdown.split("\n")) {
    const opener = FENCE_LINE.exec(line)?.[1];
    if (opener) {
      if (fence === null) {
        fence = opener;
      } else if (opener.startsWith(fence)) {
        fence = null;
      }
      lines.push(line);
    } else if (fence === null && line.includes(TERM_HINT)) {
      lines.push(plainLine(line));
    } else {
      lines.push(line);
    }
  }
  return lines.join("\n");
};
