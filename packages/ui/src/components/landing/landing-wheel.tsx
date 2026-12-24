import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { THEME } from "@repo/settings";
import { type RefObject, useEffect, useRef, useState } from "react";
import { HarnessMark } from "../../marks/harness-mark.js";
import { PROFILE, surfaceAttributes } from "../../tokens/surface.js";
import { heldStill } from "./landing-paint.js";

type WheelModel = { readonly name: string; readonly provider: ModelProvider };

type Spring = { readonly stiffness: number; readonly damping: number };

type Drag = { readonly y: number; readonly turn: number; readonly row: number; at: number };

const WHEEL_MODELS: readonly WheelModel[] = [
  { name: "Opus 5.6", provider: MODEL_PROVIDER.ANTHROPIC },
  { name: "GPT-6.2 Sol", provider: MODEL_PROVIDER.OPENAI },
  { name: "Gemini 4 Neon", provider: MODEL_PROVIDER.GOOGLE },
  { name: "Sonnet 5.6", provider: MODEL_PROVIDER.ANTHROPIC },
  { name: "Composer 2.5", provider: MODEL_PROVIDER.CURSOR },
  { name: "GPT-6.3 Astra", provider: MODEL_PROVIDER.OPENAI },
  { name: "Fable 5.2", provider: MODEL_PROVIDER.ANTHROPIC },
  { name: "Gemini 4 Carbon", provider: MODEL_PROVIDER.GOOGLE },
];

const HOLD_MS = 1500;

const LONGEST_FRAME_SECONDS = 0.032;

const TURN_SPRING: Spring = { stiffness: 70, damping: 11 };

const THROW_SPRING: Spring = { stiffness: 140, damping: 16 };

const THROW_SECONDS = 0.22;

const DETENT = 0.07;

const PILL_INSET_EM = 0.875;

function faceAt(turn: number): number {
  const count = WHEEL_MODELS.length;

  return ((Math.round(turn) % count) + count) % count;
}

function turnWheel(wheel: HTMLElement, show: (face: number) => void): () => void {
  const labels = wheel.querySelectorAll<HTMLElement>(".ui-landing-wheel-label");
  const listening = new AbortController();
  const { signal } = listening;
  const held = heldStill();
  let turn = 0;
  let speed = 0;
  let target = 0;
  let spring = TURN_SPRING;
  let frame = 0;
  let previous = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown = false;
  let hovered = false;
  let drag: Drag | null = null;

  const fitPill = (): void => {
    const label = labels[faceAt(turn)];

    if (label === undefined) return;
    wheel.style.setProperty(
      "--ui-landing-wheel-reach",
      `calc(${label.offsetWidth}px + ${2 * PILL_INSET_EM}em)`,
    );
  };

  const place = (next: number): void => {
    const crossed = faceAt(next) !== faceAt(turn);
    turn = next;
    wheel.style.setProperty("--ui-landing-wheel-turn", String(turn));

    if (!crossed) return;
    show(faceAt(turn));
    fitPill();
  };

  const rest = (): void => {
    clearTimeout(timer);

    if (held || !shown || hovered || drag !== null || frame !== 0) return;
    timer = setTimeout(() => swing(Math.round(turn) - 1, TURN_SPRING), HOLD_MS);
  };

  const tick = (now: number): void => {
    const seconds = Math.min(LONGEST_FRAME_SECONDS, (now - previous) / 1000);
    previous = now;
    speed += (spring.stiffness * (target - turn) - spring.damping * speed) * seconds;
    const next = turn + speed * seconds;

    if (Math.abs(target - next) < 0.0005 && Math.abs(speed) < 0.01) {
      speed = 0;
      frame = 0;
      place(faceAt(target));
      rest();

      return;
    }

    place(next);
    frame = requestAnimationFrame(tick);
  };

  const swing = (to: number, by: Spring): void => {
    target = to;
    spring = by;
    previous = performance.now();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  };

  const grab = (event: PointerEvent): void => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = 0;
    speed = 0;
    wheel.setPointerCapture(event.pointerId);
    wheel.setAttribute("data-dragging", "");
    drag = {
      y: event.clientY,
      turn,
      row: wheel.querySelector<HTMLElement>(".ui-landing-wheel-face")?.offsetHeight || 1,
      at: performance.now(),
    };
  };

  const pull = (event: PointerEvent): void => {
    if (drag === null) return;
    const now = performance.now();
    const raw = drag.turn + (drag.y - event.clientY) / drag.row;
    const next = raw - Math.sin(2 * Math.PI * raw) * DETENT;
    speed = speed * 0.6 + ((next - turn) / Math.max(0.008, (now - drag.at) / 1000)) * 0.4;
    drag.at = now;
    place(next);
  };

  const release = (): void => {
    if (drag === null) return;
    drag = null;
    wheel.removeAttribute("data-dragging");

    if (held) place(faceAt(turn));
    else swing(Math.round(turn + speed * THROW_SECONDS), THROW_SPRING);
  };

  const hover = (over: boolean) => (): void => {
    hovered = over;
    rest();
  };

  const watch = new IntersectionObserver(([entry]) => {
    shown = entry?.isIntersecting ?? false;
    rest();
  });

  const sized = new ResizeObserver(fitPill);

  watch.observe(wheel);
  labels.forEach((label) => {
    sized.observe(label);
  });
  wheel.addEventListener("pointerenter", hover(true), { signal });
  wheel.addEventListener("pointerleave", hover(false), { signal });
  wheel.addEventListener("pointerdown", grab, { signal });
  wheel.addEventListener("pointermove", pull, { signal });
  wheel.addEventListener("lostpointercapture", release, { signal });

  return () => {
    listening.abort();
    watch.disconnect();
    sized.disconnect();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
}

function useWheel(ref: RefObject<HTMLDivElement | null>): number {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (ref.current === null) return undefined;

    return turnWheel(ref.current, setActive);
  }, [ref]);

  return active;
}

export function WheelScene(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const active = useWheel(ref);

  return (
    <div
      ref={ref}
      className="ui-landing-scene ui-landing-wheel"
      role="img"
      aria-label={`A turning wheel of models: ${WHEEL_MODELS.map((model) => model.name).join(", ")}`}
      {...surfaceAttributes(PROFILE.DESKTOP, THEME.DARK)}
    >
      <div className="ui-landing-wheel-pill" inert />
      <div className="ui-landing-wheel-drum" inert>
        {WHEEL_MODELS.map(({ name, provider }, face) => (
          <div
            key={name}
            className="ui-landing-wheel-face"
            data-active={face === active || undefined}
          >
            <span className="ui-landing-wheel-label">
              <HarnessMark provider={provider} />
              {name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
