import { CardPress, motionHeld, tokenTiming } from "@repo/ui";
import { DAYBREAK_HOLD, daybreakPainter, type MarkTarget } from "@repo/ui/daybreak";
import { useLayoutEffect, useRef } from "react";
import type { IntroductionBridge } from "../../introduction";
import { sound } from "./sound";

const STILL_MS = 2000;

function play(
  layer: HTMLCanvasElement,
  target: MarkTarget,
  fade: IntroductionBridge["fade"],
  finish: () => void,
) {
  const paint = daybreakPainter(layer, target, fade);

  if (!paint) {
    queueMicrotask(finish);

    return;
  }

  const timing = tokenTiming(layer, "--ui-duration-showcase", "--ui-motion-pane");

  if (!timing || motionHeld(layer)) {
    paint(DAYBREAK_HOLD);
    const timer = window.setTimeout(finish, STILL_MS);

    return () => window.clearTimeout(timer);
  }

  let start: number | undefined;
  let stop: (() => void) | undefined;
  let ticket = 0;

  const frame = (now: number) => {
    if (start === undefined) {
      start = now;

      try {
        stop = sound();
      } catch {}
    }

    const t = (now - start) / Number(timing.duration);

    if (!paint(t)) {
      finish();

      return;
    }

    ticket = requestAnimationFrame(frame);
  };

  ticket = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(ticket);
    stop?.();
  };
}

export function Introduction({
  target,
  fade,
  finish,
}: {
  target: MarkTarget;
  fade: IntroductionBridge["fade"];
  finish: () => void;
}) {
  const skip = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    skip.current?.focus({ preventScroll: true });
    const layer = canvas.current;

    if (!layer) return;

    function skipOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") finish();
    }

    window.addEventListener("keydown", skipOnEscape);
    const stop = play(layer, target, fade, finish);

    return () => {
      window.removeEventListener("keydown", skipOnEscape);
      stop?.();
    };
  }, [target, fade, finish]);

  return (
    <CardPress ref={skip} label="Skip introduction" aria-keyshortcuts="Escape" onPress={finish}>
      <canvas ref={canvas} className="block h-dvh w-screen" />
    </CardPress>
  );
}
