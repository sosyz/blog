/*
 * Bilingual notes on the client (markup from src/lib/markdown/bilingual.ts):
 *
 * - 对照原文 / 对照译文: shows the toggle the build left `hidden` and switches
 *   the paired blocks (`blockquote.orig` / `.trans`) on and off for this
 *   page view. Nothing is stored.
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
const TOGGLE = ".bi-toggle";
const TERM = ".term";
const TERM_BUTTON = ".term-btn";
const TERM_NOTE = ".term-pop";
/** Set on the body while its originals are hidden; prose.css hides them. */
const ORIGINALS_OFF = "originalsOff";
const ABOVE = "is-above";
/** Hides a note that hover or focus would show, after Esc or a closing click. */
const DISMISSED = "is-dismissed";
/** Keep a note this far from the article's edges and the window's bottom. */
const EDGE_PX = 8;

/* ---------- 对照原文 ---------- */

const showToggles = (root: Document | HTMLElement) => {
  for (const bar of root.querySelectorAll<HTMLElement>(".bi-bar[hidden]")) {
    bar.hidden = false;
  }
};

const flipOriginals = (button: HTMLButtonElement) => {
  const body = button.closest<HTMLElement>(BODY);
  if (!body) {
    return;
  }
  const showing = button.getAttribute("aria-pressed") !== "true";
  button.setAttribute("aria-pressed", String(showing));
  if (showing) {
    delete body.dataset[ORIGINALS_OFF];
  } else {
    body.dataset[ORIGINALS_OFF] = "";
  }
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
  const toggle = target?.closest<HTMLButtonElement>(TOGGLE);
  if (toggle) {
    flipOriginals(toggle);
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

onDrawerRendered(({ bodyEl }) => showToggles(bodyEl));
onDrawerClose(() => closeTerms());
document.addEventListener("astro:page-load", () => showToggles(document));
