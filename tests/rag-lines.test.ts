// biome-ignore-all lint/style/noMagicNumbers: test fixtures and expected values
import { describe, expect, test } from "bun:test";
import {
  BOX,
  breakPenalty,
  setLines,
  splitUnits,
} from "../src/components/post/rag-lines";

const pieces = (text: string) =>
  splitUnits(text).map((unit) => text.slice(unit.start, unit.end));

/** Sets text in a font where every character is `em` wide. */
const set = (text: string, measure: number, lines: number, em = 10) => {
  const units = splitUnits(text);
  const texts = units.map((unit) => text.slice(unit.start, unit.end));
  const breaks = setLines({
    gaps: units.map((unit) => (unit.space ? em : 0)),
    lines,
    measure,
    texts,
    widths: texts.map((value) => value.length * em),
  });
  if (!breaks) {
    return null;
  }
  const out: string[] = [];
  let from = 0;
  for (const end of [...breaks, units.length - 1]) {
    out.push(
      units
        .slice(from, end + 1)
        .map(
          (unit, index, all) =>
            text.slice(unit.start, unit.end) +
            (unit.space && index < all.length - 1 ? " " : "")
        )
        .join("")
    );
    from = end + 1;
  }
  return out;
};

describe("splitUnits", () => {
  test("splits English at white space", () => {
    expect(pieces("Back in  the\nday")).toEqual(["Back", "in", "the", "day"]);
  });

  test("splits Chinese after every character", () => {
    expect(pieces("帮你守住")).toEqual(["帮", "你", "守", "住"]);
  });

  test("keeps closing punctuation with the character before", () => {
    expect(pieces("好的。再说，")).toEqual(["好", "的。", "再", "说，"]);
  });

  test("keeps opening punctuation with the character after", () => {
    expect(pieces("学“批判”（注）")).toEqual(["学", "“批", "判”", "（注）"]);
  });

  test("keeps a Latin word whole next to Chinese", () => {
    expect(pieces("用Cloudflare部署")).toEqual([
      "用",
      "Cloudflare",
      "部",
      "署",
    ]);
  });

  test("records which units are followed by a space", () => {
    expect(splitUnits("a 中文b").map((unit) => unit.space)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  test("a non-breaking space and an inline box do not split", () => {
    expect(pieces(`12\u00A0pt ${BOX}, ok`)).toEqual([
      "12\u00A0pt",
      `${BOX},`,
      "ok",
    ]);
  });

  test("may end a line after the hyphen inside a word, like the browser", () => {
    expect(pieces("my day-to-day work")).toEqual([
      "my",
      "day-",
      "to-",
      "day",
      "work",
    ]);
    expect(pieces("from -1 to x- y")).toEqual(["from", "-1", "to", "x-", "y"]);
  });

  test("does not split a surrogate pair", () => {
    expect(pieces("字𠮷字")).toEqual(["字", "𠮷", "字"]);
  });
});

describe("breakPenalty", () => {
  const at = (text: string, word: string) => {
    const texts = text.split(" ");
    return breakPenalty(texts, texts.indexOf(word));
  };

  test("avoids ending a line on an article, and less so on a preposition", () => {
    const article = at("take the day off", "the");
    const preposition = at("a dose of doubt", "of");
    expect(preposition).toBeGreaterThan(0);
    expect(article).toBeGreaterThan(preposition);
  });

  test("avoids ending inside a hyphenated word", () => {
    expect(breakPenalty(["day-", "to-", "day"], 0)).toBeGreaterThan(0);
  });

  test("likes ending after a sentence or a clause", () => {
    expect(at("It works. Still true", "works.")).toBeLessThan(0);
    expect(at("Still true, but no", "true,")).toBeLessThan(0);
    expect(breakPenalty(["好", "的。", "再"], 1)).toBeLessThan(0);
  });

  test("never starts a line with a dash", () => {
    expect(at("skepticism - take in", "skepticism")).toBeGreaterThan(
      at("take the day off", "the")
    );
  });

  test("has no opinion about the last word or plain words", () => {
    expect(at("plain words here", "here")).toBe(0);
    expect(at("plain words here", "plain")).toBe(0);
  });
});

describe("setLines", () => {
  test("keeps the number of lines", () => {
    const text =
      "The more you use agentic workflows, the more difficult it becomes to keep looking closely at what comes back.";
    expect(set(text, 300, 4)).toHaveLength(4);
  });

  test("does not leave one word on the last line", () => {
    // Filled greedily: "aaaa bbbb cccc dddd" / "eeee ffff gggg hhhh" / "iiii".
    const text = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii";
    const lines = set(text, 200, 3);
    expect(lines?.at(-1)?.split(" ").length).toBeGreaterThan(1);
  });

  test("does not end a line on an article when the hole is small", () => {
    // Filled greedily the first line would end on "the".
    const text = "word word word word word the thing word word word word word";
    expect(set(text, 285, 3)?.[0]).toBe("word word word word word");
  });

  test("pulls characters down so a Chinese last line is not one character", () => {
    const text = "一二三四五六七八九十一二三四五六七八九十一";
    const lines = set(text, 101, 3);
    expect(lines).toHaveLength(3);
    expect(lines?.at(-1)?.length).toBeGreaterThan(1);
  });

  test("evens out the lines", () => {
    const text = "aaaaaaaa bb cccccccc dddddddd ee ffffffff gggggggg";
    // Greedy: "aaaaaaaa bb cccccccc" (200), "dddddddd ee" (110), …
    const lines = set(text, 205, 3) ?? [];
    const lengths = lines.slice(0, -1).map((line) => line.length);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(9);
  });

  test("gives up when the text cannot fit", () => {
    expect(set("aaaaaaaaaaaa bbbb cccc", 100, 2)).toBeNull();
    expect(set("one line", 500, 1)).toBeNull();
  });

  test("leaves room for the first-line indent", () => {
    const text = "aaaa bbbb cccc dddd";
    const units = splitUnits(text);
    const breaks = setLines({
      firstIndent: 60,
      gaps: units.map((unit) => (unit.space ? 10 : 0)),
      lines: 2,
      measure: 141,
      texts: pieces(text),
      widths: units.map(() => 40),
    });
    expect(breaks).toEqual([0]);
  });
});
