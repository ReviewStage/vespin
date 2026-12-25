import { type RefObject, useEffect, useState } from "react";
import { heldStill } from "./landing-paint.js";

export const STORY_NOW = new Date(2026, 10, 2, 11, 52).getTime();

export const MINUTE = 60_000;

export function still(): void {}

export function useStory(
  ref: RefObject<HTMLDivElement | null>,
  count: number,
  beat: number,
): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const scene = ref.current;

    if (!scene) return undefined;

    if (heldStill()) {
      setStep(count - 1);

      return undefined;
    }

    let shown = false;
    let played = 0;
    let previous: number | undefined;
    let frame = 0;

    const watch = new IntersectionObserver(([entry]) => {
      shown = entry?.isIntersecting ?? false;
    });

    watch.observe(scene);

    const tick = (ms: number): void => {
      if (shown && previous !== undefined) played += ms - previous;
      previous = ms;
      setStep(Math.floor(played / beat) % count);
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  }, [ref, count, beat]);

  return step;
}

export function useTimeline(
  ref: RefObject<HTMLDivElement | null>,
  durations: readonly number[],
): number {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const scene = ref.current;

    if (!scene) return undefined;

    if (heldStill()) {
      setBeat(durations.length - 1);

      return undefined;
    }

    const total = durations.reduce((sum, duration) => sum + duration, 0);
    let shown = false;
    let played = 0;
    let previous: number | undefined;
    let frame = 0;

    const watch = new IntersectionObserver(([entry]) => {
      shown = entry?.isIntersecting ?? false;
    });

    watch.observe(scene);

    const tick = (ms: number): void => {
      if (shown && previous !== undefined) played += ms - previous;
      previous = ms;
      let left = played % total;
      let at = 0;

      while (at < durations.length - 1 && left >= (durations[at] ?? 0)) {
        left -= durations[at] ?? 0;
        at += 1;
      }

      setBeat(at);
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  }, [ref, durations]);

  return beat;
}

export function useTyping(words: string, typing: boolean, typed: boolean): string {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!typing) return undefined;
    setCount(0);
    let timer: ReturnType<typeof setTimeout> | undefined;

    const next = (at: number): void => {
      if (at > words.length) return;
      setCount(at);
      const key = words.charAt(at);
      const wait = (key === " " ? 70 : 24) + ((at * 37) % 30);
      timer = setTimeout(() => next(at + 1), wait);
    };

    next(0);

    return () => clearTimeout(timer);
  }, [words, typing]);

  if (typing) return words.slice(0, count);

  return typed ? words : "";
}
