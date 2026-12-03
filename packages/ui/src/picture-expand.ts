import { useLayoutEffect, useRef, useState } from "react";
import { MOTION_TOKEN, tokenTiming } from "./motion-timing.js";

const FLIGHT_DURATION = MOTION_TOKEN.DURATION_FAST;
const FLIGHT_EASING = MOTION_TOKEN.SPRING_FAST;

const PICTURE_SELECTOR = ".ui-zoom-image";

const EXPANDING_ATTRIBUTE = "data-expanding";

let pressed: HTMLElement | undefined;

interface Box {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

function pixels(value: string): number {
  const length = Number.parseFloat(value);

  return Number.isFinite(length) ? length : 0;
}

function overlaps(box: Box, room: Pick<Box, "top" | "right" | "bottom" | "left">): boolean {
  return (
    box.bottom > room.top && box.top < room.bottom && box.right > room.left && box.left < room.right
  );
}

function inSight(face: HTMLElement): boolean {
  const box = face.getBoundingClientRect();

  if (box.width <= 0 || box.height <= 0) return false;
  const view = { top: 0, left: 0, right: innerWidth, bottom: innerHeight };

  if (!overlaps(box, view)) return false;

  for (let around = face.parentElement; around !== null; around = around.parentElement) {
    if (getComputedStyle(around).overflow === "visible") continue;

    if (!overlaps(box, around.getBoundingClientRect())) return false;
  }

  return true;
}

interface Flight {
  readonly shown: Box;
  readonly tile: Keyframe;
  readonly landed: Keyframe;
}

function flightOf(face: HTMLElement, picture: HTMLElement): Flight | undefined {
  const tile = face.getBoundingClientRect();
  const shown = picture.getBoundingClientRect();

  if (tile.width <= 0 || tile.height <= 0 || shown.width <= 0 || shown.height <= 0) {
    return undefined;
  }

  const frame = (picture.parentElement ?? picture).getBoundingClientRect();
  const scaleX = tile.width / shown.width;
  const scaleY = tile.height / shown.height;
  const x = tile.left - shown.left;
  const y = tile.top - shown.top;
  const top = Math.max(frame.top - shown.top, 0);
  const right = Math.max(shown.right - frame.right, 0);
  const bottom = Math.max(shown.bottom - frame.bottom, 0);
  const left = Math.max(frame.left - shown.left, 0);
  const corner = pixels(getComputedStyle(face).borderTopLeftRadius);

  return {
    shown,
    tile: {
      transform: `translate(${String(x)}px, ${String(y)}px) scale(${String(scaleX)}, ${String(scaleY)})`,
      clipPath: `inset(0px round ${String(corner / scaleX)}px / ${String(corner / scaleY)}px)`,
    },
    landed: {
      transform: "none",
      clipPath: `inset(${String(top)}px ${String(right)}px ${String(bottom)}px ${String(left)}px round 0px)`,
    },
  };
}

function copyOf(picture: HTMLImageElement, room: HTMLElement, shown: Box): HTMLImageElement {
  const copy = document.createElement("img");
  copy.src = picture.currentSrc === "" ? picture.src : picture.currentSrc;
  copy.alt = "";
  copy.draggable = false;
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, {
    position: "fixed",
    top: `${String(shown.top)}px`,
    left: `${String(shown.left)}px`,
    width: `${String(shown.width)}px`,
    height: `${String(shown.height)}px`,
    margin: "0",
    maxWidth: "none",
    maxHeight: "none",
    objectFit: "fill",
    pointerEvents: "none",
    transformOrigin: "0 0",
    zIndex: getComputedStyle(room).zIndex,
  });
  document.body.append(copy);

  return copy;
}

export function notePictureOrigin(face: HTMLElement): void {
  pressed = face;
  requestAnimationFrame(() => {
    if (pressed === face) pressed = undefined;
  });
}

export interface PictureExpand {
  readonly grow: (card: HTMLElement) => void;
  readonly close: (done: () => void) => void;
}

export function usePictureExpand(onOpened: boolean): PictureExpand {
  const [face] = useState(() => pressed);
  const card = useRef<HTMLElement | null>(null);
  const grown = useRef(false);
  const closing = useRef(false);
  const stopWaiting = useRef<(() => void) | undefined>(undefined);
  const land = useRef<(() => void) | undefined>(undefined);
  const flying = useRef<HTMLImageElement | undefined>(undefined);

  useLayoutEffect(() => {
    if (!onOpened) {
      stopWaiting.current?.();
      land.current?.();
    }

    if (face !== undefined && grown.current) face.style.visibility = onOpened ? "hidden" : "";
  }, [face, onOpened]);
  useLayoutEffect(
    () => () => {
      flying.current?.remove();

      if (face !== undefined && grown.current) face.style.visibility = "";
    },
    [face],
  );

  const fly = (
    standing: HTMLElement,
    picture: HTMLImageElement,
    tile: HTMLElement,
    timing: KeyframeAnimationOptions,
  ) => {
    const flight = tile.isConnected ? flightOf(tile, picture) : undefined;

    if (flight === undefined) {
      standing.removeAttribute(EXPANDING_ATTRIBUTE);

      return;
    }

    grown.current = true;

    if (onOpened) tile.style.visibility = "hidden";
    const copy = copyOf(picture, standing.parentElement ?? standing, flight.shown);
    flying.current = copy;
    picture.style.visibility = "hidden";
    standing.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    const growing = copy.animate([flight.tile, flight.landed], timing);

    land.current = () => {
      land.current = undefined;
      flying.current = undefined;
      growing.cancel();
      copy.remove();
      picture.style.visibility = "";
    };

    growing.onfinish = () => land.current?.();
  };

  const grow = (standing: HTMLElement) => {
    if (card.current !== null || face === undefined || !face.isConnected) return;
    card.current = standing;
    const timing = tokenTiming(standing, FLIGHT_DURATION, FLIGHT_EASING);

    if (timing === undefined) return;
    standing.setAttribute(EXPANDING_ATTRIBUTE, "true");
    const picture = standing.querySelector(PICTURE_SELECTOR);

    if (!(picture instanceof HTMLImageElement)) {
      standing.removeAttribute(EXPANDING_ATTRIBUTE);

      return;
    }

    if (picture.complete) {
      fly(standing, picture, face, timing);

      return;
    }

    const waiting = standing.animate([{ opacity: 0 }, { opacity: 0 }], { fill: "forwards" });

    const stop = () => {
      stopWaiting.current = undefined;
      picture.removeEventListener("load", settle);
      picture.removeEventListener("error", settle);
      waiting.cancel();
    };

    const settle = (event: Event) => {
      stop();

      if (event.type === "load" && !closing.current) fly(standing, picture, face, timing);
      else standing.removeAttribute(EXPANDING_ATTRIBUTE);
    };

    stopWaiting.current = () => {
      stop();
      standing.removeAttribute(EXPANDING_ATTRIBUTE);
    };

    picture.addEventListener("load", settle);
    picture.addEventListener("error", settle);
  };

  const close = (done: () => void) => {
    if (closing.current) return;
    land.current?.();
    const standing = card.current;
    const picture = standing?.querySelector(PICTURE_SELECTOR);
    const tile = grown.current && onOpened && face?.isConnected && inSight(face) ? face : undefined;

    const timing =
      standing === null ? undefined : tokenTiming(standing, FLIGHT_DURATION, FLIGHT_EASING);

    const flight =
      tile !== undefined && picture instanceof HTMLImageElement
        ? flightOf(tile, picture)
        : undefined;

    if (
      standing === null ||
      !(picture instanceof HTMLImageElement) ||
      tile === undefined ||
      timing === undefined ||
      flight === undefined
    ) {
      done();

      return;
    }

    closing.current = true;
    const room = standing.parentElement ?? standing;
    const copy = copyOf(picture, room, flight.shown);
    flying.current = copy;
    picture.style.visibility = "hidden";
    const back = { ...timing, fill: "forwards" } as const;
    room.animate([{ opacity: 1 }, { opacity: 0 }], back);
    const shrinking = copy.animate([flight.landed, flight.tile], back);
    shrinking.onfinish = () => {
      tile.style.visibility = "";
      done();
      copy.remove();
    };
  };

  return { grow, close };
}
