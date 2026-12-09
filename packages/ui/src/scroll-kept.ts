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

export const ScrollPlacesContext = createContext<ScrollPlaces | undefined>(undefined);

const lastHeld = new WeakMap<Element, Held>();

function placeOf(
  box: HTMLElement,
  places: ScrollPlaces,
  name: string,
  document: string | undefined,
): ScrollPlace {
  const last = lastHeld.get(box);
  const same = last?.name === name && last.document === document;
  lastHeld.set(box, { name, document });

  return places.here(name, document, () => (same ? box.scrollTop : 0));
}

function holdPlace(box: HTMLElement, place: ScrollPlace): () => void {
  const asked = place.top;
  let ours = box.scrollTop;
  let held = Math.abs(ours - asked) > 1;
  const growth = new ResizeObserver(() => land());

  const letGo = () => {
    held = false;
    growth.disconnect();
  };

  const land = () => {
    if (!held) return;
    box.scrollTop = asked;
    ours = box.scrollTop;

    if (ours >= asked - 1) letGo();
  };

  const keep = () => {
    if (held && box.scrollTop === ours) return;
    letGo();
    place.top = box.scrollTop;
  };

  if (held) for (const child of box.children) growth.observe(child);
  box.addEventListener("scroll", keep, { passive: true });

  return () => {
    growth.disconnect();
    box.removeEventListener("scroll", keep);
  };
}

export function useScrollKept(
  scroller: RefObject<HTMLElement | null>,
  place: ((box: HTMLElement) => ScrollPlace) | undefined,
): void {
  const onScreen = useKeptOnScreen();

  useLayoutEffect(() => {
    const box = scroller.current;

    if (box === null || place === undefined) return undefined;

    return whileKeptShown(onScreen, () => holdPlace(box, place(box)));
  }, [scroller, place, onScreen]);
}

export function usePlaceKept(
  scroller: RefObject<HTMLElement | null>,
  name: string,
  document?: string | undefined,
): void {
  const places = use(ScrollPlacesContext);

  const place = useMemo(
    () =>
      places === undefined ? undefined : (box: HTMLElement) => placeOf(box, places, name, document),
    [places, name, document],
  );

  useScrollKept(scroller, place);
}
