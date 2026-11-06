/*
 * Bilingual notes on the client (markup from src/lib/markdown/bilingual.ts):
 *
 * - Reader bar: shows the bar the build left `hidden` and applies the
 *   reader's settings to the body: the paired blocks (`blockquote.orig` /
 *   `.trans`) shown, blurred until opened, or hidden (`data-pairs`); 词义,
 *   the other language above each term (`data-gloss`). Settings are kept in
 *   localStorage for every bilingual note; prose.css does the showing.
 * - Term notes: CSS shows a note on hover and keyboard focus without any
 *   script. Here a click or tap pins it open (`aria-expanded`), one at a
 *   time; Esc, a click elsewhere or the drawer closing puts it away. Before a
 *   note shows, it is nudged sideways to stay inside the article and flipped
 *   above its word when there is no room below.
 *
 * Listeners are delegated on `document`, so they survive drawer swaps. Esc
 * is handled in the capture phase and marked handled, so the drawer (which
 * skips handled events) stays open.
 */
import { onDrawerClose, onDrawerRendered } from "@/scripts/canvas/api";

const BODY = "[data-post-body]";
const BAR = ".bi-bar";
const PAIR_BUTTON = ".bi-opt";
const OPTION_BUTTON = ".bi-toggle";
const PAIRS = ":is(.orig, .trans)";
const TERM = ".term";
const TERM_BUTTON = ".term-btn";
const TERM_NOTE = ".term-pop";
const ABOVE = "is-above";
/** Hides a note that hover or focus would show, after Esc or a closing click. */
const DISMISSED = "is-dismissed";
/** A blurred paired block the reader has opened. */
const REVEALED = "is-revealed";
/** Keep a note this far from the article's edges and the window's bottom. */
const EDGE_PX = 8;

/* ---------- reader settings ---------- */

type PairMode = "show" | "blur" | "hide";
type ReaderOption = "gloss";
interface Settings {
  gloss: boolean;
  pairs: PairMode;
}

const STORAGE_KEY = "journal:bilingual";
const PAIR_MODES: readonly PairMode[] = ["show", "blur", "hide"];
const DEFAULTS: Settings = { gloss: false, pairs: "show" };

/** Fallback when storage is blocked: settings last for this page view. */
let current: Settings = DEFAULTS;

const isPairMode = (value: unknown): value is PairMode =>
  PAIR_MODES.includes(value as PairMode);

const loadSettings = (): Settings => {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null"
    );
    if (saved && typeof saved === "object") {
      const { gloss, pairs } = saved as Partial<Settings>;
      current = {
        gloss: gloss === true,
        pairs: isPairMode(pairs) ? pairs : "show",
      };
    }
  } catch {
    // Private mode or blocked storage: keep the in-memory settings.
  }
  return current;
};

const saveSettings = (settings: Settings) => {
  current = settings;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Not stored; the settings still hold until the page reloads.
  }
};

/* ---------- applying settings ---------- */

const setFlag = (body: HTMLElement, name: string, on: boolean) => {
  if (on) {
    body.dataset[name] = "";
  } else {
    delete body.dataset[name];
  }
};

/** Blurred blocks take keyboard focus, which opens them (prose.css). */
const setPairFocus = (body: HTMLElement, blurred: boolean) => {
  for (const pair of body.querySelectorAll<HTMLElement>(PAIRS)) {
    pair.classList.remove(REVEALED);
    if (blurred) {
      pair.tabIndex = 0;
    } else {
      pair.removeAttribute("tabindex");
    }
  }
};

const applySettings = (body: HTMLElement, settings: Settings) => {
  const bar = body.querySelector<HTMLElement>(BAR);
  if (!bar) {
    return;
  }
  if (settings.pairs === "show") {
    delete body.dataset.pairs;
  } else {
    body.dataset.pairs = settings.pairs;
  }
  setPairFocus(body, settings.pairs === "blur");
  setFlag(body, "gloss", settings.gloss);
  for (const button of bar.querySelectorAll<HTMLElement>(PAIR_BUTTON)) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.pairs === settings.pairs)
    );
  }
  for (const button of bar.querySelectorAll<HTMLElement>(OPTION_BUTTON)) {
    const option = button.dataset.reader as ReaderOption | undefined;
    button.setAttribute("aria-pressed", String(option && settings[option]));
  }
};

/** Show the bar, without the options this note has nothing for. */
const showBar = (body: HTMLElement) => {
  const bar = body.querySelector<HTMLElement>(`${BAR}[hidden]`);
  if (!bar) {
    return;
  }
  const has = {
    gloss: body.querySelector(`${TERM_BUTTON}[data-gloss]`) !== null,
  };
  for (const button of bar.querySelectorAll<HTMLElement>(OPTION_BUTTON)) {
    const option = button.dataset.reader as ReaderOption | undefined;
    button.hidden = !(option && has[option]);
  }
  bar.hidden = false;
  applySettings(body, loadSettings());
};

const showBars = (root: Document | HTMLElement) => {
  const bodies =
    root instanceof HTMLElement && root.matches(BODY)
      ? [root]
      : root.querySelectorAll<HTMLElement>(BODY);
  for (const body of bodies) {
    showBar(body);
  }
};

/** A click in the bar: change one setting, everywhere it shows. */
const onBarClick = (target: Element) => {
  const pairs = target.closest<HTMLElement>(PAIR_BUTTON)?.dataset.pairs;
  const option = target.closest<HTMLElement>(OPTION_BUTTON)?.dataset.reader as
    | ReaderOption
    | undefined;
  if (!(isPairMode(pairs) || option)) {
    return false;
  }
  const next = { ...current };
  if (isPairMode(pairs)) {
    next.pairs = pairs;
  } else if (option) {
    next[option] = !next[option];
  }
  saveSettings(next);
  for (const body of document.querySelectorAll<HTMLElement>(BODY)) {
    applySettings(body, next);
  }
  return true;
};

/** A click on a blurred block opens or closes it; links wait until open. */
const onPairClick = (event: MouseEvent, target: Element) => {
  const pair = target.closest<HTMLElement>(
    `${BODY}[data-pairs="blur"] ${PAIRS}`
  );
  if (!pair) {
    return false;
  }
  if (target.closest("a") && !pair.classList.contains(REVEALED)) {
    event.preventDefault();
  } else if (target.closest("a")) {
    return true;
  }
  pair.classList.toggle(REVEALED);
  return true;
};

/* ---------- term notes ---------- */

/** Fit a term's note inside its article: shift sideways, flip if needed. */
const place = (term: HTMLElement) => {
  const note = term.querySelector<HTMLElement>(TERM_NOTE);
  const body = term.closest<HTMLElement>(BODY);
  if (!(note && body)) {
    return;
  }
  note.style.removeProperty("--term-shift");
  note.classList.remove(ABOVE);
  const room = body.getBoundingClientRect();
  const box = note.getBoundingClientRect();
  const tooFarRight = box.right - (room.right - EDGE_PX);
  const tooFarLeft = room.left + EDGE_PX - box.left;
  let shift = 0;
  if (tooFarRight > 0) {
    shift = -tooFarRight;
  } else if (tooFarLeft > 0) {
    shift = tooFarLeft;
  }
  if (shift !== 0) {
    note.style.setProperty("--term-shift", `${Math.round(shift)}px`);
  }
  const word = term.getBoundingClientRect();
  const noRoomBelow = box.bottom > window.innerHeight - EDGE_PX;
  const roomAbove = word.top - box.height > EDGE_PX;
  if (noRoomBelow && roomAbove) {
    note.classList.add(ABOVE);
  }
};

const openButtons = () =>
  document.querySelectorAll<HTMLButtonElement>(
    `${TERM_BUTTON}[aria-expanded="true"]`
  );

const closeTerms = (except?: HTMLButtonElement) => {
  for (const button of openButtons()) {
    if (button !== except) {
      button.setAttribute("aria-expanded", "false");
    }
  }
};

const toggleTerm = (button: HTMLButtonElement) => {
  const opening = button.getAttribute("aria-expanded") !== "true";
  closeTerms(button);
  button.setAttribute("aria-expanded", String(opening));
  const term = button.closest<HTMLElement>(TERM);
  if (!term) {
    return;
  }
  if (opening) {
    term.classList.remove(DISMISSED);
    place(term);
  } else {
    // Still hovered: keep the note away until the pointer leaves.
    term.classList.add(DISMISSED);
  }
};

/* ---------- listeners ---------- */

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (target && (onBarClick(target) || onPairClick(event, target))) {
    return;
  }
  const button = target?.closest<HTMLButtonElement>(TERM_BUTTON);
  if (button) {
    toggleTerm(button);
    return;
  }
  // A click inside an open note (to select its text) keeps it open.
  if (!target?.closest(TERM_NOTE)) {
    closeTerms();
  }
});

// Place a note before hover or focus shows it (CSS does the showing).
const placeFrom = (event: Event) => {
  const target = event.target instanceof Element ? event.target : null;
  const term = target?.closest<HTMLElement>(TERM);
  if (term) {
    place(term);
  }
};
document.addEventListener("pointerover", placeFrom);
document.addEventListener("focusin", placeFrom);

document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape") {
      return;
    }
    const [open] = openButtons();
    const focused =
      document.activeElement instanceof HTMLButtonElement &&
      document.activeElement.matches(TERM_BUTTON)
        ? document.activeElement
        : null;
    if (!(open || focused)) {
      return;
    }
    event.preventDefault();
    closeTerms();
    // A focused term shows its note through :focus-visible; Esc hides it
    // until the focus or the pointer moves away (prose.css: .is-dismissed).
    const term = (open ?? focused)?.closest<HTMLElement>(TERM);
    term?.classList.add(DISMISSED);
    open?.focus();
  },
  { capture: true }
);

document.addEventListener("focusout", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  target?.closest(TERM)?.classList.remove(DISMISSED);
});
document.addEventListener("pointerout", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const term = target?.closest(TERM);
  const into = event.relatedTarget instanceof Node ? event.relatedTarget : null;
  if (term && !(into && term.contains(into))) {
    term.classList.remove(DISMISSED);
  }
});

// Enter or Space on a focused blurred block keeps it open (as a click would).
document.addEventListener("keydown", (event) => {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (
    (event.key === "Enter" || event.key === " ") &&
    target?.matches(`${BODY}[data-pairs="blur"] ${PAIRS}`)
  ) {
    event.preventDefault();
    target.classList.toggle(REVEALED);
  }
});

onDrawerRendered(({ bodyEl }) => showBars(bodyEl));
onDrawerClose(() => closeTerms());
document.addEventListener("astro:page-load", () => showBars(document));
