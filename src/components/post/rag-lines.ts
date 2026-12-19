/**
 * Choosing where the lines of a paragraph end, so the right edge (the rag)
 * is calm: no deep holes, no staircase, no last line of one word, and no
 * line that ends on "the" or "of".
 *
 * The browser fills each line as far as it goes and never looks back. Here
 * the whole paragraph is set at once, in the same number of lines, so its
 * height never changes. Words are never changed, only where lines end.
 *
 * The cost model follows Good Rag by Jean Chen (MIT,
 * https://goodrag.design): short lines cost the cube of how far they stop
 * from the edge, and breaks that split a phrase cost extra. Chinese is added
 * here: a line may end after any Han character, except where punctuation
 * forbids it.
 *
 * Pure string and number logic (tests/rag-lines.test.ts). The DOM side is
 * rag.ts.
 */

/** One piece of text that never breaks inside: a word, or a Han character
 * with its punctuation. */
export interface Unit {
  /** End offset in the text (exclusive). */
  end: number;
  /** Whether white space follows before the next unit. */
  space: boolean;
  start: number;
}

/** Stands for an inline box (an image, a button) in the text. */
export const BOX = "\uFFFC";

const SPACE = /[ \t\n\r\f]/;
/** Han, kana, bopomofo, hangul, and full-width forms and punctuation. */
const WIDE =
  /[\u2E80-\u303F\u3040-\u30FF\u3100-\u312F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/;
const HIGH_SURROGATE = /[\uD800-\uDBFF]/;
const LOW_SURROGATE = /[\uDC00-\uDFFF]/;
/** Never first on a line. */
const NO_START =
  /[!%),.:;?\]}¢°·’”†‡›℃∶、。〃〆〕〗〞﹚﹜！＂％＇），．：；？］｝～–—•…‥〉》」』】〙〟｠»ー々]/;
/** Never last on a line. */
const NO_END = /[$(£¥‘“〈《「『【〔〖〝﹙﹛＄（［｛￡￥«]/;

/** Whether the text has any Han, kana or hangul. */
export const hasWide = (text: string) => WIDE.test(text);

const LETTER = /[A-Za-z]/;

/** Whether a line may end between two characters with no space between. */
const mayBreakBetween = (text: string, index: number) => {
  const before = text.charAt(index - 1);
  const after = text.charAt(index);
  if (before === "-") {
    // Like the browser: after the hyphen of "day-to-day", not of "-1".
    return LETTER.test(after) && LETTER.test(text.charAt(index - 2));
  }
  if (!(WIDE.test(before) || WIDE.test(after))) {
    return false;
  }
  if (HIGH_SURROGATE.test(before) && LOW_SURROGATE.test(after)) {
    return false;
  }
  return !(NO_START.test(after) || NO_END.test(before));
};

/** Splits text into the pieces a line may end after. A non-breaking space
 * (U+00A0) keeps its neighbours together. */
export const splitUnits = (text: string): Unit[] => {
  const units: Unit[] = [];
  let start = -1;
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (SPACE.test(char)) {
      if (start >= 0) {
        units.push({ end: i, space: true, start });
        start = -1;
      }
      continue;
    }
    if (start < 0) {
      start = i;
      continue;
    }
    if (mayBreakBetween(text, i)) {
      units.push({ end: i, space: false, start });
      start = i;
    }
  }
  if (start >= 0) {
    units.push({ end: text.length, space: false, start });
  }
  return units;
};

/* ---------- what ending a line here costs ---------- */

/*
 * Costs are on the scale of the short-line cost below, (% short)³ × 0.4:
 * a bond is worth leaving its line that much shorter. Good Rag's page
 * settings weigh them the same way (its print defaults forbid them).
 */
/** Starting a line with a dash: worth any hole. */
const BOND_DASH = 3000;
/** "a | party", "Mr. | Smith", "12 | pt": worth a line 12% short. */
const BOND_STRONG = 700;
/** "from | the", "of | records": worth a line 8% short. */
const BOND_PREP = 200;
/** Two Capitalised Words mid-sentence. */
const BOND_NAME = 60;
/** "and | then", "I | am": worth a line 5% short. */
const BOND_MEDIUM = 50;
/** Inside a hyphenated word: "day-to- | day". */
const BOND_HYPHEN = 400;
/** After a full stop is a good place to end a line. */
const GOOD_SENTENCE = -40;
/** So is after a comma. */
const GOOD_CLAUSE = -20;

const words = (list: string) => new Set(list.split(" "));
const STRONG_AFTER = words(
  "a an the this these those every each no mr mrs ms dr st mt vs p pp no. fig"
);
const PREP_AFTER = words(
  "of to in on at by for with from into onto upon about over under than via per like my your his her its our their"
);
const MEDIUM_AFTER = words(
  "and or but nor as if so i we you he she it they is am are was were be been not very more most such"
);

const LEADING_QUOTES = /^[([{"'\u2018\u201C]+/;
const TRAILING_QUOTES = /[)\]}"'\u2019\u201D]+$/;
const ENDS_WITH_PUNCTUATION = /[,;:.!?]$/;
const TITLE = /^(?:mr|mrs|ms|dr|st|mt|no|p|pp|fig)\.$/;
const NUMBER = /^[($£€]?[0-9][0-9.,:/%]*$/;
const LONE_LETTER = /^[A-Za-z&]$/;
const CAPITALISED = /^["'\u2018\u201C(]?[A-Z]/;
const STARTS_WITH_DASH = /^[\u2013\u2014-]/;
/** A piece that ends in a hyphen: splitUnits cut the word there. */
const INSIDE_HYPHENATED = /[A-Za-z0-9]-$/;
const ENDS_SENTENCE = /[.!?。！？][)"'\u2019\u201D」』）]*$/;
const ENDS_CLAUSE = /[,;:，；：、][)"'\u2019\u201D」』）]*$/;

const clean = (word: string) =>
  word.toLowerCase().replace(LEADING_QUOTES, "").replace(TRAILING_QUOTES, "");

const phraseBond = (word: string) => {
  const bare = clean(word);
  if (ENDS_WITH_PUNCTUATION.test(bare)) {
    return TITLE.test(bare) ? BOND_STRONG : 0;
  }
  if (STRONG_AFTER.has(bare) || NUMBER.test(word) || LONE_LETTER.test(word)) {
    return BOND_STRONG;
  }
  if (PREP_AFTER.has(bare)) {
    return BOND_PREP;
  }
  return MEDIUM_AFTER.has(bare) ? BOND_MEDIUM : 0;
};

/**
 * The cost of ending a line after `texts[index]`: positive when it splits a
 * phrase, negative when the sentence pauses there anyway.
 */
export const breakPenalty = (texts: readonly string[], index: number) => {
  const word = texts[index] ?? "";
  const next = texts[index + 1];
  if (next === undefined) {
    return 0;
  }
  if (STARTS_WITH_DASH.test(next)) {
    return BOND_DASH;
  }
  if (INSIDE_HYPHENATED.test(word)) {
    return BOND_HYPHEN;
  }
  const bond = hasWide(word) ? 0 : phraseBond(word);
  if (bond > 0) {
    return bond;
  }
  if (ENDS_SENTENCE.test(word)) {
    return GOOD_SENTENCE;
  }
  if (ENDS_CLAUSE.test(word)) {
    return GOOD_CLAUSE;
  }
  const previous = texts[index - 1];
  const insideSentence =
    previous !== undefined && !ENDS_SENTENCE.test(previous);
  return insideSentence && CAPITALISED.test(word) && CAPITALISED.test(next)
    ? BOND_NAME
    : 0;
};

/* ---------- setting the paragraph ---------- */

const PERCENT = 100;
/** A short line costs (% short of the edge)³ × this: 10% short costs 400. */
const SHORT_SCALE = 0.4;
/** Three lines stepping the same way read as a staircase. */
const STAIR_PENALTY = 250;
/** A step is a change of more than 3% of the measure. */
const STAIR_STEP = 0.03;
/** A last line under 15% of the measure is a runt. */
const LAST_MIN = 0.15;
const RUNT_PENALTY = 3000;
/** A last line of one word or one character: effectively never. */
const LONELY_PENALTY = 2_000_000;
/** Paragraphs this short have no widow to speak of. */
const LONELY_MIN_UNITS = 4;
/** Kept free at the end of every line, in the unit of the widths. */
const SAFETY = 0.5;

export interface Paragraph {
  /** Extra room the first line gives up (text-indent). */
  firstIndent?: number;
  /** The space after each unit when the next one stays on its line. */
  gaps: readonly number[];
  /** How many lines to set: the number the browser used. */
  lines: number;
  /** The line width. */
  measure: number;
  /** Subtracted from the measure, for when measuring was a little off. */
  slack?: number;
  /** The text of each unit. */
  texts: readonly string[];
  /** The width of each unit. */
  widths: readonly number[];
}

interface State {
  cost: number;
  /** Length of this line. */
  length: number;
  /** Length of the line before, or -1 on the first line. */
  previous: number;
  /** Where this line starts. */
  start: number;
}

/** A paragraph prepared for setting. */
interface Setting {
  count: number;
  /** Units a..b-1 with the gaps between them. */
  lengthOf: (from: number, to: number) => number;
  lines: number;
  measure: number;
  penalties: number[];
}

const prefixSums = (values: readonly number[]) => {
  const sums = [0];
  for (const [index, value] of values.entries()) {
    sums.push((sums[index] ?? 0) + value);
  }
  return sums;
};

const lastLineCost = (setting: Setting, from: number, length: number) => {
  const { count, measure } = setting;
  const lonely = count - from === 1 && count >= LONELY_MIN_UNITS;
  const least = LAST_MIN * measure;
  const runt = length < least ? RUNT_PENALTY * (1 - length / least) : 0;
  return runt + (lonely ? LONELY_PENALTY : 0);
};

const lineCost = (
  setting: Setting,
  from: number,
  to: number,
  length: number,
  width: number
) => {
  if (to === setting.count) {
    return lastLineCost(setting, from, length);
  }
  const short = Math.max(0, ((width - length) / setting.measure) * PERCENT);
  return short ** 3 * SHORT_SCALE + (setting.penalties[to - 1] ?? 0);
};

const stairCost = (measure: number, before: State, length: number) => {
  if (before.previous < 0) {
    return 0;
  }
  const first = (before.length - before.previous) / measure;
  const second = (length - before.length) / measure;
  const down = first < -STAIR_STEP && second < -STAIR_STEP;
  const up = first > STAIR_STEP && second > STAIR_STEP;
  return down || up ? STAIR_PENALTY : 0;
};

/**
 * Tries every end for line number `line` starting at `from`, keeping the
 * cheapest way to reach each end in `row`.
 */
const extend = (
  setting: Setting,
  row: Map<number, State>,
  line: { index: number; width: number },
  from: number,
  before: State | undefined
) => {
  const { count, lines } = setting;
  const isLast = line.index === lines - 1;
  // Leave at least one unit for each line still to come.
  const furthest = count - (lines - 1 - line.index);
  for (let to = isLast ? count : from + 1; to <= furthest; to += 1) {
    const length = setting.lengthOf(from, to);
    if (length > line.width) {
      return;
    }
    const stairs =
      before && !isLast ? stairCost(setting.measure, before, length) : 0;
    const cost =
      (before?.cost ?? 0) +
      lineCost(setting, from, to, length, line.width) +
      stairs;
    if (cost < (row.get(to)?.cost ?? Number.POSITIVE_INFINITY)) {
      row.set(to, {
        cost,
        length,
        previous: before?.length ?? -1,
        start: from,
      });
    }
  }
};

/** Walks back from the end of the paragraph along the cheapest lines. */
const trace = (best: readonly Map<number, State>[], count: number) => {
  const breaks: number[] = [];
  let end = count;
  for (let line = best.length - 1; line >= 0; line -= 1) {
    const state = best[line]?.get(end);
    if (!state) {
      return null;
    }
    if (line > 0) {
      breaks.unshift(state.start - 1);
    }
    end = state.start;
  }
  return breaks;
};

/**
 * The best places to end each line: the indexes of the units after which a
 * line ends (one fewer than `lines`). Null when the text does not fit in
 * that many lines, in which case the browser's own lines stay.
 */
export const setLines = (paragraph: Paragraph): number[] | null => {
  const { lines, measure, texts, widths } = paragraph;
  const count = widths.length;
  if (lines < 2 || count < lines) {
    return null;
  }
  const room = measure - (paragraph.slack ?? 0) - SAFETY;
  const widthTo = prefixSums(widths);
  const gapTo = prefixSums(paragraph.gaps);
  const setting: Setting = {
    count,
    lengthOf: (from, to) =>
      (widthTo[to] ?? 0) -
      (widthTo[from] ?? 0) +
      (gapTo[to - 1] ?? 0) -
      (gapTo[from] ?? 0),
    lines,
    measure,
    penalties: texts.map((_, index) => breakPenalty(texts, index)),
  };
  // best[line][end]: the cheapest way to set units 0..end-1 in line+1 lines.
  const best: Map<number, State>[] = [];
  for (let index = 0; index < lines; index += 1) {
    const row = new Map<number, State>();
    const width = index === 0 ? room - (paragraph.firstIndent ?? 0) : room;
    if (index === 0) {
      extend(setting, row, { index, width }, 0, undefined);
    }
    for (const [from, before] of best[index - 1] ?? []) {
      extend(setting, row, { index, width }, from, before);
    }
    best.push(row);
  }
  return trace(best, count);
};
