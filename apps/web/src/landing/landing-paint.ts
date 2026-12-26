import { motionHeld } from "@repo/ui";
import { Predicate } from "effect";

export function roleChannels(near: HTMLElement, role: string): readonly [number, number, number] {
  const probe = document.createElement("span");
  probe.style.color = `var(${role})`;
  near.parentElement?.appendChild(probe);
  const parts = getComputedStyle(probe).color.match(/[\d.]+/g) ?? [];
  probe.remove();

  return [Number(parts[0] ?? 0) / 255, Number(parts[1] ?? 0) / 255, Number(parts[2] ?? 0) / 255];
}

export function heldStill(): boolean {
  return !Predicate.isFunction(window.matchMedia) || motionHeld();
}

export function paintLoop(canvas: HTMLCanvasElement, draw: (seconds: number) => void): () => void {
  if (heldStill()) {
    draw(0);

    return () => undefined;
  }

  let shown = true;
  let frame = 0;

  const watch = new IntersectionObserver(([entry]) => {
    shown = entry?.isIntersecting ?? true;
  });

  watch.observe(canvas);

  const tick = (ms: number): void => {
    if (shown) draw(ms / 1000);
    frame = requestAnimationFrame(tick);
  };

  frame = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
  };
}
