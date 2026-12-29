/**
 * Pure helpers for scripts/fill-alts.ts: find the Markdown pictures in a note
 * that have no alt text, and write alt text back into the note.
 *
 * Only `![alt](src "title")` outside fenced code blocks and inline code counts:
 * the `<img>` tags in notes are code examples. Line numbers are 1-based.
 */

export interface MissingAlt {
  /** Nearby prose (the closest text line above), to give the model context. */
  context: string;
  line: number;
  /** The picture exactly as written, e.g. `![](../assets/posts/x/y.png)`. */
  markup: string;
  /** The path as written, without angle brackets. */
  src: string;
}

export interface Picture {
  alt: string;
  line: number;
  markup: string;
  src: string;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const PICTURE = /!\[([^\]]*)\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const INLINE_CODE = /(`+)[\s\S]*?\1/g;
const FRONTMATTER_EDGE = /^---\s*$/;
const TITLE = /^title:\s*(.+?)\s*$/;
const QUOTED = /^(["'])(.*)\1$/;
const MARKDOWN_MARKS = /[>#*_`~=|-]+/g;
const SPACES = /\s+/g;
const MAX_CONTEXT = 200;
const REMOTE = /^[a-z][a-z0-9+.-]*:/i;
const ALT_SLOT = /^!\[[^\]]*\]/;

/** Wrapping quotes, a leading 「替代文字：」, and end punctuation the model adds. */
const ALT_START = /^["'“”‘’「」『』\s]+/;
const ALT_PREFIX = /^(?:替代文字|图片描述|描述|alt)\s*[:：]\s*/i;
const ALT_END = /["'“”‘’「」『』。．.！!\s]+$/;

/** Lines that are prose: not inside frontmatter or fences. */
const proseLines = (markdown: string) => {
  const lines = markdown.split("\n");
  const prose: { index: number; text: string }[] = [];
  let index = 0;
  if (FRONTMATTER_EDGE.test(lines[0] ?? "")) {
    const end = lines.findIndex(
      (text, at) => at > 0 && FRONTMATTER_EDGE.test(text)
    );
    index = end === -1 ? 0 : end + 1;
  }
  let fence: { char: string; length: number } | null = null;
  for (; index < lines.length; index += 1) {
    const text = lines[index] ?? "";
    const marker = FENCE.exec(text)?.[1];
    if (fence) {
      if (
        marker &&
        marker[0] === fence.char &&
        marker.length >= fence.length &&
        text.trim() === marker
      ) {
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = { char: marker[0] ?? "`", length: marker.length };
      continue;
    }
    prose.push({ index, text });
  }
  return prose;
};

/** Every picture in a note, in order. */
export const findPictures = (markdown: string): Picture[] => {
  const pictures: Picture[] = [];
  for (const { index, text } of proseLines(markdown)) {
    // Blank out inline code so a picture written as code is not matched;
    // same length, so match positions still point into `text`.
    const searchable = text.replace(INLINE_CODE, (code) =>
      " ".repeat(code.length)
    );
    for (const match of searchable.matchAll(PICTURE)) {
      const at = match.index ?? 0;
      const raw = match[2] ?? "";
      pictures.push({
        alt: match[1] ?? "",
        line: index + 1,
        markup: text.slice(at, at + match[0].length),
        src: raw.startsWith("<") ? raw.slice(1, -1) : raw,
      });
    }
  }
  return pictures;
};

const contextAbove = (lines: string[], line: number) => {
  for (let index = line - 2; index >= 0; index -= 1) {
    const text = (lines[index] ?? "")
      .replace(PICTURE, " ")
      .replace(MARKDOWN_MARKS, " ")
      .replace(SPACES, " ")
      .trim();
    if (text.length > 0) {
      return [...text].slice(0, MAX_CONTEXT).join("");
    }
  }
  return "";
};

/** Pictures whose alt text is empty or only spaces. */
export const findMissingAlts = (markdown: string): MissingAlt[] => {
  const lines = markdown.split("\n");
  return findPictures(markdown)
    .filter((picture) => picture.alt.trim() === "")
    .map(({ line, markup, src }) => ({
      context: contextAbove(lines, line),
      line,
      markup,
      src,
    }));
};

/** Remote pictures (https:, data:) are skipped: notes keep pictures local. */
export const isRemote = (src: string) => REMOTE.test(src);

/** The note's title from its frontmatter, without quotes. */
export const noteTitle = (markdown: string) => {
  const lines = markdown.split("\n");
  if (!FRONTMATTER_EDGE.test(lines[0] ?? "")) {
    return;
  }
  for (const text of lines.slice(1)) {
    if (FRONTMATTER_EDGE.test(text)) {
      return;
    }
    const value = TITLE.exec(text)?.[1];
    if (value) {
      return value.replace(QUOTED, "$2");
    }
  }
};

/**
 * One line of alt text that is safe inside `![…]`: no line breaks, no
 * brackets (they would end the alt), no wrapping quotes or end punctuation.
 */
export const cleanAlt = (text: string) =>
  text
    .replace(SPACES, " ")
    .trim()
    .replace(ALT_PREFIX, "")
    .replace(ALT_START, "")
    .replace(ALT_END, "")
    .replaceAll("[", "［")
    .replaceAll("]", "］");

/**
 * The note with `alt` written into the picture `markup` on `line`. Throws if
 * that line no longer holds the picture (the note changed meanwhile).
 */
export const withAlt = (
  markdown: string,
  picture: Pick<MissingAlt, "line" | "markup">,
  alt: string
) => {
  const lines = markdown.split("\n");
  const index = picture.line - 1;
  const text = lines[index];
  if (text === undefined || !text.includes(picture.markup)) {
    throw new Error(`第 ${picture.line} 行找不到 ${picture.markup}`);
  }
  // Function replacers: a `$` in the alt text must stay literal.
  const filled = picture.markup.replace(ALT_SLOT, () => `![${alt}]`);
  lines[index] = text.replace(picture.markup, () => filled);
  return lines.join("\n");
};
