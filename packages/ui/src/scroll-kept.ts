import { createContext, type RefObject, use, useLayoutEffect, useMemo } from "react";
import { useKeptOnScreen, whileKeptShown } from "./components/kept-pane/kept-pane.js";

export const KEPT_SCROLL = {
  COLLECTION: "collection-page",
  DETAIL_BODY: "detail-page-body",
  DETAIL_MAIN: "detail-page-main",
  DETAIL_SIDE: "detail-page-side",
  SETTINGS: "settings-page",
} as const;

const READER_MOVES = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

const LANDING_MS = 1000;

export class ScrollPlace {
  top = 0;
}

export interface ScrollPlaces {
  readonly here: (name: string, document: string | undefined, first: () => number) => ScrollPlace;
  readonly entry: () => string;
  readonly listen: (heard: () => void) => () => void;
}

interface Held {
  readonly name: string;
  readonly document: string | undefined;
}

interface Hold {
  readonly place: ScrollPlace;
  readonly fresh: boolean;
  readonly standing: boolean;
}

export const ScrollPlacesContext = createContext<ScrollPlaces | undefined>(undefined);

const lastHeld = new WeakMap<Element, Held>();

function holdOf(
  box: HTMLElement,
  places: ScrollPlaces,
  name: string,
  document: string | undefined,
): Hold {
  const last = lastHeld.get(box);
  const same = last?.name === name && last.document === document;
  lastHeld.set(box, { name, document });
  let fresh = false;

  const place = places.here(name, document, () => {
    fresh = true;

    return 0;
  });

  return { place, fresh, standing: fresh && same };
}

function holdPlace(box: HTMLElement, { place, fresh, standing }: Hold): () => void {
  let ours: number | undefined;
  let moved = false;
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

    if (fresh && (standing || moved)) {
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
    if (ours === undefined) {
      moved = true;

      return;
    }

    if (held && box.scrollTop === ours) return;
    letGo();
    place.top = box.scrollTop;
  };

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
        : (box: HTMLElement) => ({ place: place(box), fresh: false, standing: false }),
    [place],
  );

  useHold(scroller, hold, undefined);
}

export function usePlaceKept(
  scroller: RefObject<HTMLElement | null>,
  name: string,
  document?: string | undefined,
): void {
  const places = use(ScrollPlacesContext);

  const hold = useMemo(
    () =>
      places === undefined ? undefined : (box: HTMLElement) => holdOf(box, places, name, document),
    [places, name, document],
  );

  useHold(scroller, hold, places);
}
