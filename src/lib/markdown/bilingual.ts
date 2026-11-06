/*
 * Bilingual notes: each paragraph with its pair right under it (the
 * original under a translation, or the translation under an English
 * original), and term notes that open on hover, focus or tap.
 *
 * Loaded by astro.config.mjs (through ./config.ts), so imports stay relative.
 * See ./README.md (「双语对照与术语注解」) for the syntax and the HTML.
 *
 * Every block stays a direct child of the post body, so inline comments
 * (`:scope > p` in src/scripts/interact/inline.ts) still land on the main
 * text. The paired blocks, the toggle and the glossary carry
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

const textOf = (node: ElementContent): string => {
  if (node.type === "text") {
    return node.value;
  }
  return node.type === "element" ? node.children.map(textOf).join("") : "";
};

/* ---------- paired blocks: > [!en] and > [!zh] ---------- */

// `> [!en]` (or `> [!zh]`) on the first line of a blockquote. Text after the
// marker on the same line is part of the block (handy for a heading's pair).
const PAIR_MARKER = /^[ \t]*\[!(en|zh)\][ \t]*\n?/i;
export const ORIGINAL_LABEL = "原文";
export const TRANSLATION_LABEL = "译文";
/** How the paired blocks show: 显示, 模糊 (blurred until opened), 隐藏. */
const PAIR_MODES = [
  ["show", "显示"],
  ["blur", "模糊"],
  ["hide", "隐藏"],
] as const;
/** Reader options the toggle bar switches on and off (off by default). */
const READER_OPTIONS = [["gloss", "词义"]] as const;
/** The page's own language (src/layouts/Base.astro). */
const PAGE_LANG = "zh-CN";

/** Chinese characters and full-width punctuation. */
const CJK = /[\p{Script=Han}\u3000-\u303f\uff01-\uff60]/u;
const LATIN = /[A-Za-z]/;
/** Brace parts of term syntax, which hold the other language. */
const TERM_BRACES = /\]\{[^{}\n]*\}/g;
/** Top-level blocks that may be written in English. */
const PROSE_BLOCKS = new Set([
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ol",
  "p",
  "table",
  "ul",
]);

/** The language of a short piece of text: Chinese if it has any. */
export const langOf = (value: string) => (CJK.test(value) ? PAGE_LANG : "en");

const PAIRS = {
  en: { className: ["orig"], lang: "en" },
  zh: { className: ["trans"], lang: PAGE_LANG },
} as const;

/** English top-level blocks, each with a copy marked `lang="en"`. */
const englishBlocks = (root: Readonly<Root>) => {
  const marked = new Map<RootContent, Element>();
  for (const block of root.children) {
    if (
      block.type !== "element" ||
      !PROSE_BLOCKS.has(block.tagName) ||
      block.properties?.lang !== undefined
    ) {
      continue;
    }
    const words = textOf(block).replace(TERM_BRACES, "]");
    if (LATIN.test(words) && !CJK.test(words)) {
      marked.set(block, {
        ...block,
        properties: { ...block.properties, lang: "en" },
      });
    }
  }
  return marked;
};

/**
 * The reader bar, first in the body and hidden until
 * src/components/post/bilingual.ts wires it up (and hides the options a note
 * has no use for):
 * <div class="bi-bar" data-no-annotate hidden>
 *   <span class="bi-seg" role="group" aria-label="译文">
 *     <span class="bi-seg-label" aria-hidden="true">译文</span>
 *     <button type="button" class="bi-opt" data-pairs="show" aria-pressed="true">显示</button>
 *     …模糊, 隐藏
 *   </span>
 *   <button type="button" class="bi-toggle" data-reader="gloss" aria-pressed="false">词义</button>
 * </div>
 */
const readerBar = (label: string): Element =>
  element("div", { className: ["bi-bar"], dataNoAnnotate: "", hidden: true }, [
    element(
      "span",
      { ariaLabel: label, className: ["bi-seg"], role: "group" },
      [
        element("span", { ariaHidden: "true", className: ["bi-seg-label"] }, [
          text(label),
        ]),
        ...PAIR_MODES.map(([mode, name]) =>
          element(
            "button",
            {
              ariaPressed: String(mode === "show"),
              className: ["bi-opt"],
              dataPairs: mode,
              type: "button",
            },
            [text(name)]
          )
        ),
      ]
    ),
    ...READER_OPTIONS.map(([option, name]) =>
      element(
        "button",
        {
          ariaPressed: "false",
          className: ["bi-toggle"],
          dataReader: option,
          type: "button",
        },
        [text(name)]
      )
    ),
  ]);

/**
 * A blockquote that starts with `[!en]` is the original of the block right
 * before it, and one that starts with `[!zh]` is its translation (a note
 * written in English, translated underneath):
 * <blockquote class="orig" lang="en" data-no-annotate>…</blockquote>
 * <blockquote class="trans" lang="zh-CN" data-no-annotate>…</blockquote>
 * When a note has any, the reader bar (readerBar) goes first in the body,
 * labelled 译文 when the note has more translations than originals.
 * In a note with translations, the English blocks get `lang="en"`.
 */
export const bilingualOriginals = (): HastPlugin => {
  const count = { en: 0, zh: 0 };
  return {
    after(root, ctx) {
      if (count.en + count.zh === 0) {
        return;
      }
      if (count.zh > 0) {
        for (const [block, marked] of englishBlocks(root)) {
          ctx.replaceNode(block, marked);
        }
      }
      const label = count.zh > count.en ? TRANSLATION_LABEL : ORIGINAL_LABEL;
      const bar = readerBar(label);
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
          lead?.type === "text" ? PAIR_MARKER.exec(lead.value) : null;
        if (!(first && lead?.type === "text" && match)) {
          return;
        }
        const kind = match[1]?.toLowerCase() === "zh" ? "zh" : "en";
        count[kind] += 1;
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
        const { className, lang } = PAIRS[kind];
        ctx.replaceNode(
          quote,
          element(
            "blockquote",
            { className: [...className], dataNoAnnotate: "", lang },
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
// inside. A bold term is written `[**认知投降**]{…}` (termsIn).
const TERM = /\[([^[\]\n]+)\]\{([^{}\n]+)\}/g;
const TERM_HINT = "]{";
const SEPARATOR = /[|｜]/;
/** Punctuation that must not start a line (kept with the term before it). */
const CLOSING_PUNCTUATION = /^[。，、；：！？）」』”’》〉】…—,.;:!?)]+/;
/** Text inside these is never turned into a term note. */
const NO_TERMS = new Set([
  "a",
  "button",
  "code",
  "kbd",
  "pre",
  "script",
  "style",
  "svg",
]);

export const GLOSSARY_TITLE = "术语对照";
export const GLOSSARY_ID = "glossary";

export interface Term {
  /**
   * The word in the other language, e.g. "cognitive surrender" for 认知投降
   * (or 认知投降 for "cognitive surrender" in an English note); may be empty.
   */
  readonly en: string;
  /** A one-line explanation; may be empty. */
  readonly note: string;
  /** The word as it reads in the text. */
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

/** The note under a term: the other language in bold, then the explanation. */
const termNote = ({ en, note }: Term): ElementContent[] => [
  ...(en === "" ? [] : [element("b", { lang: langOf(en) }, [text(en)])]),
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
const termElement = (
  found: Term,
  id: string,
  word: ElementContent[],
  trailing = ""
): Element =>
  element("span", { className: ["term"] }, [
    element(
      "button",
      {
        ariaControls: [id],
        ariaDescribedBy: [id],
        ariaExpanded: "false",
        className: ["term-btn"],
        // The 词义 option shows this above the word (prose.css).
        ...(found.en === "" ? {} : { dataGloss: found.en }),
        type: "button",
      },
      word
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
    element("dt", langOf(found.term) === "en" ? { lang: "en" } : {}, [
      text(found.term),
    ]),
    ...(found.en === ""
      ? []
      : [
          element("dd", { className: ["gl-en"], lang: langOf(found.en) }, [
            text(found.en),
          ]),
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

// The tail of `[**术语**]{…}` after the bold: `]{…}` at the start of a text.
const BOLD_TERM_TAIL = /^\]\{([^{}\n]+)\}/;
/** A term may be wrapped in these inside the brackets: `[**术语**]{…}`. */
const TERM_WRAPPERS = new Set(["b", "em", "i", "strong"]);

interface TermState {
  readonly nextId: () => string;
  /** Called once per term, in document order. */
  readonly seen: (found: Term) => void;
}

/** Plain text and term notes from one text value (no bold terms). */
const splitTerms = (value: string, state: TermState): ElementContent[] => {
  const parts: ElementContent[] = [];
  let last = 0;
  for (const match of value.matchAll(TERM)) {
    const start = match.index ?? 0;
    if (start > last) {
      parts.push(text(value.slice(last, start)));
    }
    const found = parseTerm(match[1] ?? "", match[2] ?? "");
    state.seen(found);
    const end = start + match[0].length;
    const trailing = CLOSING_PUNCTUATION.exec(value.slice(end))?.[0] ?? "";
    parts.push(
      termElement(found, state.nextId(), [text(found.term)], trailing)
    );
    last = end + trailing.length;
  }
  if (last < value.length) {
    parts.push(text(value.slice(last)));
  }
  return parts;
};

/** Drop one trailing `[` from the last text in `out`, if it ends with one. */
const takeOpenBracket = (out: ElementContent[]) => {
  const last = out.at(-1);
  if (!(last?.type === "text" && last.value.endsWith("["))) {
    return false;
  }
  const rest = last.value.slice(0, -1);
  if (rest === "") {
    out.pop();
  } else {
    out[out.length - 1] = text(rest);
  }
  return true;
};

/**
 * Terms in a list of children, recursing into elements (but never into code,
 * links or buttons). `[**术语**]{…}` arrives as three nodes: text ending in
 * `[`, the <strong>, and text starting with `]{…}`; that is a term whose
 * word is the bold. Pure: returns new nodes, and `changed` when any term was
 * made.
 */
export const termsIn = (
  children: readonly ElementContent[],
  state: TermState
): { changed: boolean; nodes: ElementContent[] } => {
  const out: ElementContent[] = [];
  let changed = false;
  const queue = [...children];
  for (let index = 0; index < queue.length; index += 1) {
    const child = queue[index] as ElementContent;
    const rest = boldTerm(child, queue[index + 1], out, state);
    if (rest === null) {
      changed = readChild(child, out, state) || changed;
    } else {
      // What follows may hold more terms; read it as the next child.
      queue[index + 1] = text(rest);
      changed = true;
    }
  }
  return { changed, nodes: changed ? out : [...children] };
};

/**
 * `child` is the bold of `[**术语**]{…}` when the output so far ends in `[`
 * and `next` starts with `]{…}`: push the term and return the rest of
 * `next`. Otherwise null, and nothing is pushed.
 */
const boldTerm = (
  child: ElementContent,
  next: ElementContent | undefined,
  out: ElementContent[],
  state: TermState
): string | null => {
  const isWrapper =
    child.type === "element" && TERM_WRAPPERS.has(child.tagName);
  const tail =
    isWrapper && next?.type === "text" ? BOLD_TERM_TAIL.exec(next.value) : null;
  if (!(tail && next?.type === "text" && takeOpenBracket(out))) {
    return null;
  }
  const found = parseTerm(textOf(child), tail[1] ?? "");
  state.seen(found);
  const rest = next.value.slice(tail[0].length);
  const trailing = CLOSING_PUNCTUATION.exec(rest)?.[0] ?? "";
  out.push(termElement(found, state.nextId(), [child], trailing));
  return rest.slice(trailing.length);
};

/** Push `child` with its terms made; true when any term was made. */
const readChild = (
  child: ElementContent,
  out: ElementContent[],
  state: TermState
): boolean => {
  if (child.type === "text") {
    if (!child.value.includes(TERM_HINT)) {
      if (child.value !== "") {
        out.push(child);
      }
      return false;
    }
    const parts = splitTerms(child.value, state);
    out.push(...parts);
    return parts.some((part) => part.type === "element");
  }
  if (child.type !== "element" || NO_TERMS.has(child.tagName)) {
    out.push(child);
    return false;
  }
  const inner = termsIn(child.children, state);
  out.push(inner.changed ? { ...child, children: inner.nodes } : child);
  return inner.changed;
};

/** Term ids and the glossary for one document. */
const collector = () => {
  let count = 0;
  const glossary = new Map<string, Term>();
  const state: TermState = {
    nextId: () => {
      count += 1;
      return `term-${count}`;
    },
    seen: (found) => {
      const known = glossary.get(found.term);
      // Keep the first entry, but fill in parts a later mention adds.
      glossary.set(found.term, {
        en: known?.en || found.en,
        note: known?.note || found.note,
        term: found.term,
      });
    },
  };
  return { glossary, state };
};

const glossarySection = (terms: Iterable<Term>): Element =>
  element(
    "section",
    {
      ariaLabelledBy: [GLOSSARY_ID],
      className: ["glossary"],
      dataNoAnnotate: "",
    },
    [
      element("h2", { id: GLOSSARY_ID }, [text(GLOSSARY_TITLE)]),
      element("dl", {}, [...terms].map(glossaryRow)),
    ]
  );

/** Top-level blocks that hold terms, mapped to their rewritten versions. */
const rewriteBlocks = (root: Readonly<Root>, state: TermState) => {
  const replaced = new Map<RootContent, ElementContent>();
  for (const block of root.children) {
    if (block.type !== "element" || NO_TERMS.has(block.tagName)) {
      continue;
    }
    const { changed, nodes } = termsIn([block], state);
    const [only] = nodes;
    if (changed && only) {
      replaced.set(block, only);
    }
  }
  return replaced;
};

/**
 * `[术语]{English | 解释}` (or `[**术语**]{…}` for a bold term) → a term
 * note (see termElement), and a glossary of every term in order of first
 * use at the end of the note, before the footnotes:
 * <section class="glossary" aria-labelledby="glossary" data-no-annotate>
 *   <h2 id="glossary">术语对照</h2><dl><div><dt>…</dt><dd>…</dd></div></dl>
 * </section>
 * The h2 is inside the section, so prose.css gives it no section number.
 * It works on whole top-level blocks in `after` (one replacement per
 * block), because a bold term spans three sibling nodes.
 */
export const termNotes = (): HastPlugin => ({
  after(root: Readonly<Root>, ctx) {
    const { glossary, state } = collector();
    const replaced = rewriteBlocks(root, state);
    const footnotes = root.children.find(isFootnotes);
    for (const [block, node] of replaced) {
      if (block !== footnotes) {
        ctx.replaceNode(block, node);
      }
    }
    const section =
      glossary.size > 0 ? glossarySection(glossary.values()) : null;
    const newFootnotes = footnotes ? replaced.get(footnotes) : undefined;
    if (footnotes && newFootnotes) {
      ctx.replaceNode(
        footnotes,
        section ? [section, newFootnotes] : newFootnotes
      );
    } else if (section && footnotes) {
      ctx.insertBefore(footnotes, section);
    } else if (section) {
      ctx.appendChild(root, section);
    }
  },
  name: "journal-term-notes",
});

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
