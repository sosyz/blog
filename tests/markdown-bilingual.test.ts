import { describe, expect, test } from "bun:test";
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import {
  bilingualOriginals,
  parseTerm,
  plainTermNotes,
  termNotes,
} from "../src/lib/markdown/bilingual";
import {
  cjkStrong,
  highlightMarks,
  shikiConfig,
} from "../src/lib/markdown/plugins";
import { feedTerms } from "../src/lib/seo/feed-html";

const FILE = new URL("file:///blog/src/posts/demo-note.md");
const FENCE = "```";

const renderer = createSatteriMarkdownProcessor({
  features: { gfm: { footnotes: { backLabel: "回到", label: "注释" } } },
  hastPlugins: [bilingualOriginals, termNotes],
  mdastPlugins: [cjkStrong, highlightMarks],
  shikiConfig,
  syntaxHighlight: { excludeLangs: ["math", "mermaid"], type: "shiki" },
});

const render = async (markdown: string) => {
  const { code } = await (await renderer).render(markdown, { fileURL: FILE });
  return code;
};

describe("bilingualOriginals", () => {
  test("a [!en] quote becomes the original, with lang and no comments", async () => {
    const html = await render(
      "译文。\n\n> [!en]\n> The *original*.\n>\n> Second.\n"
    );
    expect(html).toContain(
      '<blockquote class="orig" data-no-annotate="" lang="en"><p>The <em>original</em>.</p><p>Second.</p></blockquote>'
    );
    expect(html).not.toContain("[!en]");
  });

  test("text on the marker line is kept (a heading's original)", async () => {
    const html = await render("## 标题\n\n> [!en] A heading\n");
    expect(html).toContain('lang="en"><p>A heading</p></blockquote>');
  });

  test("a note with originals starts with the hidden reader bar", async () => {
    const html = await render("译文。\n\n> [!en]\n> Original.\n");
    expect(
      html.startsWith(
        '<div class="bi-bar" data-no-annotate="" hidden><span aria-label="原文" class="bi-seg" role="group"><span aria-hidden="true" class="bi-seg-label">原文</span><button aria-pressed="true" class="bi-opt" data-pairs="show" type="button">显示</button><button aria-pressed="false" class="bi-opt" data-pairs="blur" type="button">模糊</button><button aria-pressed="false" class="bi-opt" data-pairs="hide" type="button">隐藏</button></span><button aria-pressed="false" class="bi-toggle" data-reader="gloss" type="button">词义</button></div>'
      )
    ).toBe(true);
  });

  test("ordinary quotes and notes without originals are left alone", async () => {
    const html = await render("> just a quote\n");
    expect(html).toContain("<blockquote>");
    expect(html).not.toContain("bi-bar");
  });
});

describe("termNotes", () => {
  test("a term becomes a button with its note", async () => {
    const html = await render(
      "这是[认知投降]{cognitive surrender | 把判断交出去}。\n"
    );
    expect(html).toContain(
      '<span class="term"><button aria-controls="term-1" aria-describedby="term-1" aria-expanded="false" class="term-btn" data-gloss="cognitive surrender" type="button">认知投降</button><span class="term-pop" id="term-1" role="tooltip"><b lang="en">cognitive surrender</b> 把判断交出去</span>。</span>'
    );
  });

  test("code and links keep the syntax as written", async () => {
    const html = await render(
      `\`[a]{b}\` 和 [**[c]{d}**](https://example.com)\n\n${FENCE}md\n这是[术语]{English | 解释}\n${FENCE}\n`
    );
    expect(html).toContain("<code>[a]{b}</code>");
    expect(html).toContain("[c]{d}");
    // Shiki splits the fence into tokens, but the braces stay.
    expect(html).toContain("{English | 解释}");
    expect(html).not.toContain("term-btn");
  });

  test("a glossary of every term goes before the footnotes", async () => {
    const html = await render(
      "[甲]{alpha | 一}，[乙]{只有解释}，又是[甲]{alpha}。[^1]\n\n[^1]: 注\n"
    );
    const glossary = html.indexOf('<section aria-labelledby="glossary"');
    expect(glossary).toBeGreaterThan(0);
    expect(glossary).toBeLessThan(html.indexOf("data-footnotes"));
    expect(html).toContain(
      '<dl><div><dt>甲</dt><dd class="gl-en" lang="en">alpha</dd><dd class="gl-note">一</dd></div><div><dt>乙</dt><dd class="gl-note">只有解释</dd></div></dl>'
    );
    // Ids stay unique when a term is used twice.
    expect(html).toContain('id="term-3"');
  });

  test("only terms with the other language carry a gloss", async () => {
    const html = await render("[甲]{alpha | 一}和[乙]{只有解释}。\n");
    expect(html).toContain('data-gloss="alpha"');
    expect(html.match(/data-gloss=/g)).toHaveLength(1);
  });

  test("no glossary without terms", async () => {
    expect(await render("普通段落。\n")).not.toContain("glossary");
  });
});

describe("bold terms", () => {
  test("[**术语**]{…} is a term whose word is bold", async () => {
    const html = await render(
      "最上端是[**认知卸载**]{cognitive offloading | 一}：甲。中间是[**顺从**]{deferral | 二}：乙。\n"
    );
    expect(html).toContain(
      '<p>最上端是<span class="term"><button aria-controls="term-1" aria-describedby="term-1" aria-expanded="false" class="term-btn" data-gloss="cognitive offloading" type="button"><strong>认知卸载</strong></button>'
    );
    expect(html).toContain("</span>：</span>甲。中间是<span");
    expect(html).toContain("<strong>顺从</strong></button>");
    expect(html).not.toContain("[");
    expect(html).not.toContain("**");
    expect(html).toContain("<dt>认知卸载</dt>");
  });

  test("bold terms and plain terms share the order and the ids", async () => {
    const html = await render("[甲]{一}和[**乙**]{二}，再[丙]{三}。\n");
    expect(html.indexOf('id="term-1"')).toBeLessThan(
      html.indexOf("<strong>乙")
    );
    expect(html).toContain('id="term-3"');
    expect(html).toContain(
      '<dl><div><dt>甲</dt><dd class="gl-note">一</dd></div><div><dt>乙</dt>'
    );
  });

  test("a bold word not followed by ]{…} stays bold text", async () => {
    const html = await render("见 [**这里**] 和 **那里**。\n");
    expect(html).toContain("[<strong>这里</strong>]");
    expect(html).not.toContain("term-btn");
  });
});

describe("cjkStrong", () => {
  test("bold that ends in punctuation before a Chinese character", async () => {
    const html = await render("**我先有假设了吗？**在让智能体动手之前。\n");
    expect(html).toContain("<p><strong>我先有假设了吗？</strong>在让");
  });

  test("ordinary bold, code and lone asterisks are unchanged", async () => {
    const html = await render(
      "这是**正常**的。`a ** b ** c` 和 2 * 3 * 4，还有 ** 空格 **。\n"
    );
    expect(html).toContain("<strong>正常</strong>");
    expect(html).toContain("<code>a ** b ** c</code>");
    expect(html).toContain("2 * 3 * 4");
    expect(html).toContain("** 空格 **");
  });

  test("==marks== inside repaired bold still highlight", async () => {
    const html = await render("**要==注意==。**然后\n");
    expect(html).toContain("<strong>要<mark>注意</mark>。</strong>然后");
  });
});

describe("parseTerm", () => {
  test("English and note, either separator", () => {
    expect(parseTerm("词", "en | 解释")).toEqual({
      en: "en",
      note: "解释",
      term: "词",
    });
    expect(parseTerm("词", "en｜解释")).toEqual({
      en: "en",
      note: "解释",
      term: "词",
    });
  });

  test("no separator: all note; empty note: English only", () => {
    expect(parseTerm("词", "解释")).toEqual({
      en: "",
      note: "解释",
      term: "词",
    });
    expect(parseTerm("词", "en |")).toEqual({ en: "en", note: "", term: "词" });
  });
});

describe("plainTermNotes", () => {
  test("terms read as plain text in the .md copy", () => {
    expect(
      plainTermNotes("这是[认知投降]{cognitive surrender | 交出去}。")
    ).toBe("这是认知投降（cognitive surrender：交出去）。");
    expect(plainTermNotes("[乙]{只有解释}")).toBe("乙（只有解释）");
    expect(plainTermNotes("是[**甲**]{alpha | 一}：")).toBe(
      "是**甲**（alpha：一）："
    );
  });

  test("code is left as written", () => {
    const fenced = `${FENCE}ts\nconst a = [x]{y};\n${FENCE}`;
    expect(plainTermNotes(fenced)).toBe(fenced);
    expect(plainTermNotes("`[a]{b}` 和 [甲]{一}")).toBe("`[a]{b}` 和 甲（一）");
  });
});

describe("feedTerms", () => {
  test("terms become the word with the note in parentheses", async () => {
    const html = await render(
      "译文。\n\n> [!en]\n> Original.\n\n[甲]{alpha | 一}和[乙]{二}。\n"
    );
    const feed = feedTerms(html);
    expect(feed).toContain("甲（alpha：一）和乙（二）。");
    expect(feed).not.toContain("term-btn");
    expect(feed).not.toContain("bi-bar");
    expect(feed).toContain('<blockquote class="orig"');
    expect(feedTerms(await render("是[**甲**]{alpha | 一}：乙\n"))).toContain(
      "是<strong>甲</strong>（alpha：一）：乙"
    );
  });
});

describe("English notes: > [!zh]", () => {
  const note =
    "Offloading is [fine]{没问题 | 可以接受}. **Bold.**\n\n> [!zh]\n> 卸载**没问题。**然后\n";

  test("a [!zh] quote is the translation, and the English gets lang", async () => {
    const html = await render(note);
    expect(html).toContain(
      '<blockquote class="trans" data-no-annotate="" lang="zh-CN"><p>卸载<strong>没问题。</strong>然后</p></blockquote>'
    );
    expect(html).toContain('<p lang="en">Offloading is <span class="term">');
    expect(html).toContain('<span aria-label="译文" class="bi-seg"');
  });

  test("an English term's note and glossary row are marked Chinese", async () => {
    const html = await render(note);
    expect(html).toContain('<b lang="zh-CN">没问题</b> 可以接受');
    expect(html).toContain(
      '<dt lang="en">fine</dt><dd class="gl-en" lang="zh-CN">没问题</dd>'
    );
    expect(plainTermNotes("is [fine]{没问题 | 可以}.")).toBe(
      "is fine（没问题：可以）."
    );
    expect(feedTerms(html)).toContain(
      "Offloading is fine（没问题：可以接受）."
    );
  });

  test("Chinese blocks and a Chinese note keep their language", async () => {
    const html = await render("中文段落。\n\n> [!zh]\n> 译文\n\n## Heading\n");
    expect(html).toContain("<p>中文段落。</p>");
    expect(html).toContain('<h2 lang="en" id="heading">');
    const chinese = await render("译文。\n\n> [!en]\n> Original.\n");
    expect(chinese).toContain('<span aria-label="原文" class="bi-seg"');
    expect(chinese).not.toContain('<p lang="en">');
  });
});
