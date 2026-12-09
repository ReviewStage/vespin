import { createContext, type RefObject, use, useLayoutEffect, useMemo } from "react";
import { useKeptOnScreen, whileKeptShown } from "./components/kept-pane/kept-pane.js";

export const KEPT_SCROLL = {
  COLLECTION: "collection-page",
  DETAIL_MAIN: "detail-page-main",
  DETAIL_SIDE: "detail-page-side",
  SETTINGS: "settings-page",
} as const;

export class ScrollPlace {
  top = 0;
}

export interface ScrollPlaces {
  readonly here: (name: string, document: string | undefined, first: () => number) => ScrollPlace;
}

interface Held {
  readonly name: string;
  readonly document: string | undefined;
}

interface Hold {
  readonly place: ScrollPlace;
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
  let made = false;

  const place = places.here(name, document, () => {
    made = true;

    return 0;
  });

  return { place, standing: made && same };
}

function holdPlace(box: HTMLElement, { place, standing }: Hold): () => void {
  let ours: number | undefined;
  let held = true;
  const growth = new ResizeObserver(() => land());

  const letGo = () => {
    held = false;
    growth.disconnect();
  };

  const land = () => {
    if (!held) return;

    if (standing) place.top = box.scrollTop;
    else if (Math.abs(box.scrollTop - place.top) > 1) box.scrollTop = place.top;

    ours = box.scrollTop;

    if (ours >= place.top - 1) letGo();
  };

  const keep = () => {
    if (ours === undefined || (held && box.scrollTop === ours)) return;
    letGo();
    place.top = box.scrollTop;
  };

  for (const watched of [box, ...box.children]) growth.observe(watched);
  box.addEventListener("scroll", keep, { passive: true });

  return () => {
    growth.disconnect();
    box.removeEventListener("scroll", keep);
  };
}

function useHold(
  scroller: RefObject<HTMLElement | null>,
  hold: ((box: HTMLElement) => Hold) | undefined,
): void {
  const onScreen = useKeptOnScreen();

  useLayoutEffect(() => {
    const box = scroller.current;

    if (box === null || hold === undefined) return undefined;

    return whileKeptShown(onScreen, () => holdPlace(box, hold(box)));
  }, [scroller, hold, onScreen]);
}

export function useScrollKept(
  scroller: RefObject<HTMLElement | null>,
  place: ((box: HTMLElement) => ScrollPlace) | undefined,
): void {
  const hold = useMemo(
    () =>
      place === undefined
        ? undefined
        : (box: HTMLElement) => ({ place: place(box), standing: false }),
    [place],
  );

  useHold(scroller, hold);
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

  useHold(scroller, hold);
}
