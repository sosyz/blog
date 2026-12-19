/*
 * Calm right edges for the article body: every paragraph and list item is
 * set as a whole (rag-lines.ts) in the same number of lines the browser
 * used, so nothing moves up or down; only where lines end changes.
 *
 * A line ends at an empty <span class="rag-br">, whose ::before is a line
 * break (prose.css). The text itself is untouched: copying, inline comments
 * and the .md version see the same characters. Without JavaScript the
 * browser's own lines stay (with `text-wrap: pretty` where supported).
 *
 * Paragraphs on screen are set at once; the rest in idle time. They are set
 * again when their width changes, when web fonts arrive and when an inline
 * comment's mark is added or removed. `rag:set` fires on the body when lines
 * moved, for code that drew something over the text.
 */
import { onDrawerRendered } from "@/scripts/canvas/api";
import { BOX, setLines, splitUnits, type Unit } from "./rag-lines";

/** Fired on the article body after lines moved. */
export const RAG_SET = "rag:set";

const BODY = "[data-post-body]";
const BLOCKS = "p, li, dd";
const BREAK = "rag-br";
/** Blocks that are not running text, or hold other blocks. */
const NOT_TEXT =
  "br, p, ul, ol, dl, pre, figure, blockquote, div, table, details";
const OUTSIDE = "pre, figure, table, .bi-bar, .term-pop, .ann-pop, .pic";
/** Floats that take room from the lines next to them. */
const FLOATS = ".aside-sticky";
const REPLACED = new Set(["IMG", "SVG", "VIDEO", "CANVAS", "INPUT", "BUTTON"]);
const NO_WRAP = new Set(["nowrap", "pre"]);

/** Lines may be off by this much (px) and still count as the same. */
const EPSILON = 1;
/** Tried in turn when the lines came out longer than planned. */
const SLACKS = [0, 3] as const;
const FALLBACK_SPACE = 0.25;
/** How long one idle step may run (ms), and how many blocks at a time. */
const STEP_BUDGET = 6;
const STEP_BLOCKS = 6;
const IDLE_TIMEOUT = 600;

interface Piece {
  /** Offset in the flattened text. */
  at: number;
  length: number;
  /** A text node, or an inline box that stands for one character. */
  node: Text | HTMLElement;
}

interface Flow {
  pieces: Piece[];
  text: string;
}

interface Box {
  left: number;
  right: number;
}

interface Measured {
  block: HTMLElement;
  flow: Flow;
  height: number;
  paragraph: Parameters<typeof setLines>[0];
  units: Unit[];
}

interface State {
  /** Where the lines end now, to tell whether a new setting moved them. */
  breaks: string;
  dirty: boolean;
}

interface Bound {
  blocks: HTMLElement[];
  body: HTMLElement;
  mutations: MutationObserver;
  resize: ResizeObserver;
}

const states = new WeakMap<HTMLElement, State>();
const bound = new Map<HTMLElement, Bound>();

/* ---------- reading a block ---------- */

/** How an element takes part in its line: its children flow ("in"), it is
 * one box ("box"), or it is not on the line at all ("out"). */
const roleOf = (element: HTMLElement) => {
  if (element.classList.contains(BREAK)) {
    return "out";
  }
  const style = getComputedStyle(element);
  if (
    style.display === "none" ||
    style.position === "absolute" ||
    style.position === "fixed"
  ) {
    return "out";
  }
  const flows = style.display === "inline" || style.display === "contents";
  if (
    !flows ||
    REPLACED.has(element.tagName.toUpperCase()) ||
    NO_WRAP.has(style.whiteSpace)
  ) {
    return "box";
  }
  return "in";
};

/** The block's text as the line breaker sees it. */
const flowOf = (block: HTMLElement): Flow => {
  const flow: Flow = { pieces: [], text: "" };
  const walk = (parent: Node) => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        flow.pieces.push({ at: flow.text.length, length: node.length, node });
        flow.text += node.data;
        continue;
      }
      if (!(node instanceof HTMLElement || node instanceof SVGElement)) {
        continue;
      }
      const element = node as HTMLElement;
      const role = roleOf(element);
      if (role === "in") {
        walk(element);
      } else if (role === "box") {
        flow.pieces.push({ at: flow.text.length, length: 1, node: element });
        flow.text += BOX;
      }
    }
  };
  walk(block);
  return flow;
};

const pieceAt = (flow: Flow, offset: number, from = 0) => {
  let index = from;
  while (index < flow.pieces.length - 1) {
    const piece = flow.pieces[index];
    if (piece && offset < piece.at + piece.length) {
      break;
    }
    index += 1;
  }
  return index;
};

/** Where each unit sits on the page, or null when one is hidden or wraps. */
const boxesOf = (flow: Flow, units: readonly Unit[]): Box[] | null => {
  const range = document.createRange();
  const boxes: Box[] = [];
  let index = 0;
  for (const unit of units) {
    index = pieceAt(flow, unit.start, index);
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let top: number | undefined;
    for (let i = index; i < flow.pieces.length; i += 1) {
      const piece = flow.pieces[i];
      if (!piece || piece.at >= unit.end) {
        break;
      }
      let rects: Iterable<DOMRect>;
      if (piece.node instanceof Text) {
        range.setStart(piece.node, Math.max(0, unit.start - piece.at));
        range.setEnd(piece.node, Math.min(piece.length, unit.end - piece.at));
        rects = range.getClientRects();
      } else {
        rects = piece.node.getClientRects();
      }
      for (const rect of rects) {
        if (rect.width === 0) {
          continue;
        }
        top ??= rect.top;
        // One unit on two lines: the browser broke inside a word.
        if (Math.abs(rect.top - top) > rect.height) {
          return null;
        }
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
      }
    }
    if (top === undefined) {
      return null;
    }
    boxes.push({ left, right });
  }
  return boxes;
};

const median = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

const besideFloat = (block: HTMLElement, rect: DOMRect) => {
  const body = block.closest(BODY);
  for (const float of body?.querySelectorAll<HTMLElement>(FLOATS) ?? []) {
    const other = float.getBoundingClientRect();
    const floats = getComputedStyle(float).float !== "none";
    if (floats && other.top < rect.bottom && other.bottom > rect.top) {
      return true;
    }
  }
  return false;
};

/** Whether the block's lines are plain left-aligned lines of one width. */
const isPlain = (
  block: HTMLElement,
  rect: DOMRect,
  style: CSSStyleDeclaration
) =>
  rect.width > 0 &&
  block.offsetWidth > 0 &&
  (style.textAlign === "start" || style.textAlign === "left") &&
  style.direction === "ltr" &&
  style.whiteSpace === "normal" &&
  !besideFloat(block, rect);

/**
 * How the browser set the units: how many lines, and the gap after each
 * unit (NaN where a line ends, so the gap could not be seen). Null when a
 * line does not start at the left edge.
 */
const layoutOf = (boxes: readonly Box[], edgeLeft: number) => {
  let lines = 1;
  const gaps: number[] = [];
  for (const [index, box] of boxes.entries()) {
    const next = boxes[index + 1];
    if (!next) {
      gaps.push(0);
    } else if (next.left + EPSILON >= box.right) {
      gaps.push(next.left - box.right);
    } else if (Math.abs(next.left - edgeLeft) > EPSILON) {
      return null;
    } else {
      lines += 1;
      gaps.push(Number.NaN);
    }
  }
  return { gaps, lines };
};

/** Fills in the gaps at line ends: a typical space, or nothing. */
const fillGaps = (gaps: number[], units: readonly Unit[], fallback: number) => {
  const seen = gaps.filter(
    (gap, index) => units[index]?.space && !Number.isNaN(gap)
  );
  const space = median(seen) ?? fallback;
  return gaps.map((gap, index) => {
    if (!Number.isNaN(gap)) {
      return gap;
    }
    return units[index]?.space ? space : 0;
  });
};

/** Reads everything needed to set a block. Null leaves it to the browser. */
const measure = (block: HTMLElement): Measured | null => {
  const rect = block.getBoundingClientRect();
  const style = getComputedStyle(block);
  if (!isPlain(block, rect, style)) {
    return null;
  }
  const flow = flowOf(block);
  const units = splitUnits(flow.text);
  const boxes = units.length > 1 ? boxesOf(flow, units) : null;
  const first = boxes?.[0];
  if (!(boxes && first)) {
    return null;
  }
  // Everything is measured in client rects, so a scaled drawer still agrees.
  const scale = rect.width / block.offsetWidth;
  const px = (value: string) => (Number.parseFloat(value) || 0) * scale;
  const edgeLeft =
    rect.left + px(style.borderLeftWidth) + px(style.paddingLeft);
  const edgeRight =
    rect.right - px(style.borderRightWidth) - px(style.paddingRight);
  const layout = layoutOf(boxes, edgeLeft);
  if (!layout || layout.lines < 2) {
    return null;
  }
  return {
    block,
    flow,
    height: rect.height,
    paragraph: {
      firstIndent: Math.max(0, first.left - edgeLeft),
      gaps: fillGaps(layout.gaps, units, px(style.fontSize) * FALLBACK_SPACE),
      lines: layout.lines,
      measure: edgeRight - edgeLeft,
      texts: units.map((unit) => flow.text.slice(unit.start, unit.end)),
      widths: boxes.map((box) => box.right - box.left),
    },
    units,
  };
};

/* ---------- writing the breaks ---------- */

const unset = (block: HTMLElement) => {
  for (const mark of block.querySelectorAll(`.${BREAK}`)) {
    const parent = mark.parentNode;
    mark.remove();
    parent?.normalize();
  }
};

const breakBefore = (flow: Flow, offset: number) => {
  const piece = flow.pieces[pieceAt(flow, offset)];
  if (!piece) {
    return;
  }
  const mark = document.createElement("span");
  mark.className = BREAK;
  const inside = offset - piece.at;
  const target =
    piece.node instanceof Text && inside > 0
      ? piece.node.splitText(inside)
      : piece.node;
  target.parentNode?.insertBefore(mark, target);
};

/** Ends lines after the given units. Later breaks first, so the offsets of
 * the earlier ones still point into the same text nodes. */
const write = (measured: Measured, breaks: readonly number[]) => {
  for (const index of [...breaks].reverse()) {
    const next = measured.units[index + 1];
    if (next) {
      breakBefore(measured.flow, next.start);
    }
  }
};

const sameHeight = (measured: Measured) =>
  Math.abs(measured.block.getBoundingClientRect().height - measured.height) <
  EPSILON;

/**
 * Sets some blocks. Reads and writes are batched so the page is laid out a
 * fixed number of times, not once per block. Returns whether lines moved.
 */
const setBlocks = (blocks: readonly HTMLElement[]) => {
  for (const block of blocks) {
    unset(block);
  }
  /** Where each block's lines end now; empty for the browser's own. */
  const set = new Map<HTMLElement, string>();
  let todo = blocks.map((block) => measure(block));
  for (const slack of SLACKS) {
    const written: Measured[] = [];
    for (const measured of todo) {
      const breaks = measured && setLines({ ...measured.paragraph, slack });
      if (measured && breaks) {
        write(measured, breaks);
        written.push(measured);
        set.set(
          measured.block,
          breaks.map((index) => measured.units[index + 1]?.start).join()
        );
      }
    }
    // A line came out longer than planned: take the breaks out and try
    // once more with less room, then leave the block to the browser.
    const failed = written.filter((measured) => !sameHeight(measured));
    for (const { block } of failed) {
      unset(block);
      set.delete(block);
    }
    todo = failed.map(({ block }) => measure(block));
  }
  let moved = false;
  for (const block of blocks) {
    const state = states.get(block);
    const breaks = set.get(block) ?? "";
    if (state && state.breaks !== breaks) {
      state.breaks = breaks;
      moved = true;
    }
  }
  return moved;
};

/* ---------- when ---------- */

const isText = (block: HTMLElement) =>
  !(block.closest(OUTSIDE) || block.querySelector(NOT_TEXT));

const onScreen = (block: HTMLElement) => {
  const rect = block.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight;
};

const flush = (entry: Bound, blocks: readonly HTMLElement[]) => {
  for (const block of blocks) {
    const state = states.get(block);
    if (state) {
      state.dirty = false;
    }
  }
  const moved = setBlocks(blocks);
  // Our own changes are not news.
  entry.mutations.takeRecords();
  if (moved) {
    entry.body.dispatchEvent(new CustomEvent(RAG_SET, { bubbles: true }));
  }
};

const dirtyBlocks = (entry: Bound) =>
  entry.blocks.filter((block) => states.get(block)?.dirty);

let idle = 0;

const later = (run: () => void) => {
  if (typeof window.requestIdleCallback === "function") {
    return window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT });
  }
  return window.setTimeout(run, 0);
};

/** Sets what is left over, a few blocks at a time. */
const step = () => {
  idle = 0;
  const started = performance.now();
  for (const entry of bound.values()) {
    let rest = dirtyBlocks(entry);
    while (rest.length > 0) {
      if (performance.now() - started > STEP_BUDGET) {
        idle = later(step);
        return;
      }
      flush(entry, rest.slice(0, STEP_BLOCKS));
      rest = rest.slice(STEP_BLOCKS);
    }
  }
};

/** Sets the dirty blocks on screen now and the others when idle. */
const settle = (entry: Bound) => {
  if (document.fonts.status === "loading") {
    // Widths are about to change; `loadingdone` comes back here.
    return;
  }
  const dirty = dirtyBlocks(entry);
  const visible = dirty.filter(onScreen);
  if (visible.length > 0) {
    flush(entry, visible);
  }
  if (dirty.length > visible.length && idle === 0) {
    idle = later(step);
  }
};

const markDirty = (entry: Bound, blocks: Iterable<HTMLElement>) => {
  for (const block of blocks) {
    const state = states.get(block);
    if (state) {
      state.dirty = true;
    }
  }
  settle(entry);
};

const release = (entry: Bound) => {
  entry.resize.disconnect();
  entry.mutations.disconnect();
  bound.delete(entry.body);
};

const bind = (body: HTMLElement) => {
  for (const entry of bound.values()) {
    if (!entry.body.isConnected) {
      release(entry);
    }
  }
  if (bound.has(body)) {
    return;
  }
  const blocks = [...body.querySelectorAll<HTMLElement>(BLOCKS)].filter(isText);
  const widths = new WeakMap<Element, number>();
  const entry: Bound = {
    blocks,
    body,
    // An inline comment's mark changes what fits on a line.
    mutations: new MutationObserver((records) => {
      const changed = new Set<HTMLElement>();
      for (const record of records) {
        const target =
          record.target instanceof Element
            ? record.target
            : record.target.parentElement;
        const block = target?.closest<HTMLElement>(BLOCKS);
        if (block) {
          changed.add(block);
        }
      }
      markDirty(entry, changed);
    }),
    resize: new ResizeObserver((records) => {
      const changed: HTMLElement[] = [];
      for (const record of records) {
        const { width } = record.contentRect;
        const known = widths.get(record.target);
        widths.set(record.target, width);
        // The first report is the width the block was just set at.
        if (known !== undefined && known !== width) {
          changed.push(record.target as HTMLElement);
        }
      }
      markDirty(entry, changed);
    }),
  };
  bound.set(body, entry);
  for (const block of blocks) {
    states.set(block, { breaks: "", dirty: true });
    entry.resize.observe(block);
  }
  entry.mutations.observe(body, { childList: true, subtree: true });
  settle(entry);
};

/**
 * Sets the lines around some elements right now, for code that is about to
 * measure them (marks.ts draws highlights over the text).
 */
export const settleRagAround = (elements: Iterable<Element>) => {
  for (const entry of bound.values()) {
    const blocks = new Set<HTMLElement>();
    for (const element of elements) {
      const block = element.closest<HTMLElement>(BLOCKS);
      if (block && states.get(block)?.dirty && entry.body.contains(block)) {
        blocks.add(block);
      }
    }
    if (blocks.size > 0) {
      flush(entry, [...blocks]);
    }
  }
};

const bindAll = () => {
  for (const body of document.querySelectorAll<HTMLElement>(BODY)) {
    bind(body);
  }
};

const resetAll = () => {
  for (const entry of bound.values()) {
    markDirty(entry, entry.blocks);
  }
};

onDrawerRendered(({ bodyEl }) => bind(bodyEl));
document.addEventListener("astro:page-load", bindAll);
// Web fonts change every width; the font slices arrive in several batches.
document.fonts.addEventListener("loadingdone", resetAll);
bindAll();
