import { createContext, type RefObject, use, useLayoutEffect, useMemo } from "react";
import { useKeptOnScreen, whileKeptShown } from "./components/kept-pane/kept-pane.js";

export const KEPT_SCROLL = {
  AUTOMATION_RUNS: "automation-runs",
  BOARD_COLUMN: "board-column",
  COLLECTION: "collection-page",
  DESCRIPTION: "description",
  DETAIL_BODY: "detail-page-body",
  DETAIL_MAIN: "detail-page-main",
  DETAIL_SIDE: "detail-page-side",
  INBOX_FEED: "inbox-feed",
  OUTLINE: "description-outline",
  SETTINGS: "settings-page",
  VERSION_DOCUMENT: "version-document",
  VERSION_LOG: "version-log",
  VERSION_SECTIONS: "version-sections",
} as const;

export type KeptScrollName = (typeof KEPT_SCROLL)[keyof typeof KEPT_SCROLL];

const READER_MOVES = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

const LANDING_MS = 1000;

export class ScrollPlace {
  top = 0;
  settled = false;
}

export interface ScrollPlaces {
  readonly here: (
    name: KeptScrollName,
    document: string | undefined,
    part: string | undefined,
  ) => ScrollPlace;
  readonly entry: () => string;
  readonly listen: (heard: () => void) => () => void;
}

interface Held {
  readonly name: KeptScrollName;
  readonly document: string | undefined;
  readonly part: string | undefined;
}

interface Hold {
  readonly place: ScrollPlace;
  readonly another: boolean;
  readonly fresh: boolean;
}

export const ScrollPlacesContext = createContext<ScrollPlaces | undefined>(undefined);

const lastHeld = new WeakMap<Element, Held>();

function holdOf(
  box: HTMLElement,
  places: ScrollPlaces,
  name: KeptScrollName,
  document: string | undefined,
  part: string | undefined,
): Hold {
  const last = lastHeld.get(box);
  lastHeld.set(box, { name, document, part });
  const place = places.here(name, document, part);

  const another =
    last !== undefined &&
    (last.name !== name ||
      last.part !== part ||
      (last.document !== undefined && last.document !== document));

  return { place, another, fresh: last === undefined };
}

function holdPlace(box: HTMLElement, { place, another, fresh }: Hold): () => void {
  let made: number | undefined;
  let ours: number | undefined;
  let held = true;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const growth = new ResizeObserver(() => land());

  const letGo = () => {
    held = false;
    growth.disconnect();
    clearTimeout(deadline);
  };

  const land = () => {
    if (!held) return;

    if (!place.settled) {
      place.top = box.scrollTop;
      ours = place.top;
      letGo();

      return;
    }

    if (Math.abs(box.scrollTop - place.top) > 1) box.scrollTop = place.top;
    ours = box.scrollTop;

    if (ours >= place.top - 1) letGo();
  };

  const keep = () => {
    if (made !== undefined && box.scrollTop === made) {
      made = undefined;

      return;
    }

    made = undefined;

    if (held && place.settled && (ours === undefined || box.scrollTop === ours)) return;
    letGo();
    place.top = box.scrollTop;
    place.settled = true;
  };

  if (another && !place.settled && box.scrollTop !== 0) {
    box.scrollTop = 0;
    made = 0;
  } else if (fresh && place.settled && place.top > 0) {
    box.scrollTop = place.top;
    ours = box.scrollTop;
  }

  deadline = setTimeout(letGo, LANDING_MS);

  for (const watched of [box, ...box.children]) growth.observe(watched);
  box.addEventListener("scroll", keep, { passive: true });

  for (const kind of READER_MOVES) box.addEventListener(kind, letGo, { passive: true });

  return () => {
    letGo();
    box.removeEventListener("scroll", keep);

    for (const kind of READER_MOVES) box.removeEventListener(kind, letGo);
  };
}

function holdAcrossEntries(
  box: HTMLElement,
  hold: (box: HTMLElement) => Hold,
  places: ScrollPlaces | undefined,
): () => void {
  let at = places?.entry();
  let stop = holdPlace(box, hold(box));

  const unlisten = places?.listen(() => {
    const now = places.entry();

    if (now === at) return;
    at = now;
    stop();
    stop = holdPlace(box, hold(box));
  });

  return () => {
    unlisten?.();
    stop();
  };
}

function useHold(
  scroller: RefObject<HTMLElement | null>,
  hold: ((box: HTMLElement) => Hold) | undefined,
  places: ScrollPlaces | undefined,
): void {
  const onScreen = useKeptOnScreen();

  useLayoutEffect(() => {
    const box = scroller.current;

    if (box === null || hold === undefined) return undefined;

    return whileKeptShown(onScreen, () => holdAcrossEntries(box, hold, places));
  }, [scroller, hold, places, onScreen]);
}

export function useScrollKept(
  scroller: RefObject<HTMLElement | null>,
  place: ((box: HTMLElement) => ScrollPlace) | undefined,
): void {
  const hold = useMemo(
    () =>
      place === undefined
        ? undefined
        : (box: HTMLElement) => ({ place: place(box), another: false, fresh: false }),
    [place],
  );

  useHold(scroller, hold, undefined);
}

export function usePlaceKept(
  scroller: RefObject<HTMLElement | null>,
  name: KeptScrollName,
  document?: string | undefined,
  part?: string | undefined,
): void {
  const places = use(ScrollPlacesContext);

  const hold = useMemo(
    () =>
      places === undefined
        ? undefined
        : (box: HTMLElement) => holdOf(box, places, name, document, part),
    [places, name, document, part],
  );

  useHold(scroller, hold, places);
}
