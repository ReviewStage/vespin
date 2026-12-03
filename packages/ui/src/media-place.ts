import { useRef, useState } from "react";
import { setSpeed } from "./components/media-controls/media-controls.js";

const PLACES_KEPT = 16;

interface Place {
  readonly at: number;
  readonly by: symbol;
  readonly speed: number;
}

const places = new Map<string, Place>();

function keepPlace(dataUrl: string, place: Place): void {
  places.delete(dataUrl);
  places.set(dataUrl, place);
  const oldest = places.keys().next().value;

  if (places.size > PLACES_KEPT && oldest !== undefined) places.delete(oldest);
}

function speedTo(shown: HTMLMediaElement, place: Place): void {
  if (shown.playbackRate !== place.speed) setSpeed(shown, place.speed);
}

function seekTo(shown: HTMLMediaElement, place: Place): void {
  shown.currentTime = place.at < shown.duration ? place.at : 0;
}

export interface MediaPlace {
  readonly keep: (shown: HTMLMediaElement) => void;
  readonly keepSpeed: (shown: HTMLMediaElement) => void;
  readonly resume: (shown: HTMLMediaElement) => void;
  readonly rejoin: (shown: HTMLMediaElement) => void;
  readonly forget: () => void;
}

export function useMediaPlace(dataUrl: string): MediaPlace {
  const [self] = useState(() => Symbol("media player"));
  const keeps = useRef<string>(undefined);

  return {
    keep: (shown) => {
      if (keeps.current === undefined) return;
      keepPlace(keeps.current, {
        at: Math.min(shown.currentTime, shown.duration),
        by: self,
        speed: shown.playbackRate,
      });
    },
    keepSpeed: (shown) => {
      if (keeps.current === undefined) return;
      const left = places.get(keeps.current);
      keepPlace(keeps.current, {
        at: left?.at ?? Math.min(shown.currentTime, shown.duration),
        by: left?.by ?? self,
        speed: shown.playbackRate,
      });
    },
    resume: (shown) => {
      if (keeps.current !== undefined || !Number.isFinite(shown.duration)) return;
      keeps.current = dataUrl;
      const left = places.get(dataUrl);

      if (left === undefined) {
        shown.currentTime = 0;
      } else {
        speedTo(shown, left);
        seekTo(shown, left);
      }
    },
    rejoin: (shown) => {
      const left = keeps.current === undefined ? undefined : places.get(keeps.current);

      if (left === undefined) return;
      speedTo(shown, left);

      if (left.by !== self) seekTo(shown, left);
    },
    forget: () => {
      keeps.current = undefined;
    },
  };
}
