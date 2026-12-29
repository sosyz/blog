import { describe, expect, test } from "bun:test";
import {
  cleanAlt,
  findMissingAlts,
  findPictures,
  isRemote,
  noteTitle,
  withAlt,
} from "../scripts/alt-scan";

const NOTE = `---
title: "Web 安全入门"
heroImage: "../assets/covers/x.png"
---

CSRF 是借用用户身份发请求。

![](../assets/posts/web/csrf.png)

![SQL 注入流程](../assets/posts/web/sql.png)

\`\`\`md
![](../not-a-picture.png)
\`\`\`

写成代码的 \`![](inline.png)\` 也不算。

> [!en]
> ![ ](<../assets/posts/web/with space.png> "title")
`;

describe("findPictures", () => {
  test("finds pictures outside code, in order, with their alt", () => {
    expect(findPictures(NOTE).map((p) => [p.line, p.alt, p.src])).toEqual([
      [8, "", "../assets/posts/web/csrf.png"],
      [10, "SQL 注入流程", "../assets/posts/web/sql.png"],
      [19, " ", "../assets/posts/web/with space.png"],
    ]);
  });

  test("a fence closes only with the same marker", () => {
    const md = "````\n```\n![](a.png)\n````\n![](b.png)";
    expect(findPictures(md).map((p) => p.src)).toEqual(["b.png"]);
  });
});

describe("findMissingAlts", () => {
  test("lists empty and blank alt text, with the prose above", () => {
    const missing = findMissingAlts(NOTE);
    expect(missing.map((p) => p.line)).toEqual([8, 19]);
    expect(missing[0]?.context).toBe("CSRF 是借用用户身份发请求。");
    expect(missing[0]?.markup).toBe("![](../assets/posts/web/csrf.png)");
  });
});

describe("noteTitle", () => {
  test("reads the frontmatter title without quotes", () => {
    expect(noteTitle(NOTE)).toBe("Web 安全入门");
    expect(noteTitle("no frontmatter")).toBeUndefined();
  });
});

describe("cleanAlt", () => {
  test("one line, no wrapping quotes, prefix or end punctuation", () => {
    expect(cleanAlt("「CSS 盒模型示意：margin\n与 padding」。")).toBe(
      "CSS 盒模型示意：margin 与 padding"
    );
    expect(cleanAlt("替代文字：数组 a[0] 指向首元素")).toBe(
      "数组 a［0］ 指向首元素"
    );
  });
});

describe("withAlt", () => {
  test("writes alt into that picture only, keeping title and brackets", () => {
    const [first, , last] = findPictures(NOTE);
    if (!(first && last)) {
      throw new Error("fixture changed");
    }
    const once = withAlt(NOTE, first, "转账请求带上 cookie $&");
    expect(once).toContain(
      "![转账请求带上 cookie $&](../assets/posts/web/csrf.png)"
    );
    const twice = withAlt(once, last, "带空格的文件");
    expect(twice).toContain(
      '> ![带空格的文件](<../assets/posts/web/with space.png> "title")'
    );
    expect(twice).toContain("![](../not-a-picture.png)");
  });

  test("refuses when the line no longer holds the picture", () => {
    expect(() =>
      withAlt("changed", { line: 1, markup: "![](a.png)" }, "x")
    ).toThrow();
  });
});

describe("isRemote", () => {
  test("only scheme URLs are remote", () => {
    expect(isRemote("https://example.com/a.png")).toBe(true);
    expect(isRemote("data:image/png;base64,AAAA")).toBe(true);
    expect(isRemote("../assets/a.png")).toBe(false);
  });
});
