/**
 * Feed-only rewrites of a rendered note (rss.xml.ts). Pure, so bun test can
 * import it (render.ts needs astro:container).
 *
 * Mermaid diagrams are inline hand-drawn SVGs on the page (up to ~80 KB
 * each, src/lib/markdown/diagrams.ts). Feed readers often drop inline SVG,
 * and the feed should stay small, so each diagram becomes a line pointing to
 * the note plus the diagram's text version (the Mermaid source).
 *
 * Term notes (src/lib/markdown/bilingual.ts) are a button and a hidden note
 * on the page; feed readers drop the styles, so the word and its note would
 * run together. Each becomes the word with its note in parentheses, and the
 * 对照原文 toggle (useless without the page's script) is removed.
 */

const DIAGRAM_FIGURE = /<figure class="diagram"[\s\S]*?<\/figure>/g;
const DIAGRAM_SOURCE = /<pre data-diagram-source[^>]*>([\s\S]*?)<\/pre>/;

/** Replaces every drawn diagram with a link to `pageUrl` and its source. */
export const feedDiagrams = (html: string, pageUrl: string) =>
  html.replace(DIAGRAM_FIGURE, (figure) => {
    const source = DIAGRAM_SOURCE.exec(figure)?.[1];
    const note = `<p><em>这里有一张流程图，见<a href="${pageUrl}">原文</a>。</em></p>`;
    return source ? `${note}<pre>${source}</pre>` : note;
  });

// Both shapes are written by bilingual.ts; the note never nests elements
// other than one <b>.
// The span may end with the punctuation that followed the term.
const TERM_NOTE =
  /<span class="term"><button[^>]*>([\s\S]*?)<\/button><span class="term-pop"[^>]*>([\s\S]*?)<\/span>([^<]*)<\/span>/g;
/** The other language's word, first in the note (English or Chinese). */
const NOTE_WORD = /^<b lang="[^"]*">([\s\S]*?)<\/b>\s*/;
const TOGGLE_BAR = /<div class="bi-bar"[^>]*>[\s\S]*?<\/div>/g;

/** Term notes become `word（English：note）`; the 对照原文 toggle goes. */
export const feedTerms = (html: string) =>
  html
    .replace(TOGGLE_BAR, "")
    .replace(TERM_NOTE, (_all, word, note, trailing) => {
      const other = NOTE_WORD.exec(note)?.[1] ?? "";
      const rest = note.replace(NOTE_WORD, "").trim();
      const inside = [other, rest].filter((part) => part !== "").join("：");
      return `${inside === "" ? word : `${word}（${inside}）`}${trailing}`;
    });
