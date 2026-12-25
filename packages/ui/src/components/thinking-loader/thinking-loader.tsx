import { Predicate } from "effect";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";
import { OneLine } from "../one-line/one-line.js";

export type ThinkingLoaderProps = {
  phases?: readonly string[];
  interval?: number;
  phase?: number;
  loop?: boolean;
  done?: boolean;
  doneLabel?: string | ((seconds: number) => string);
  size?: "sm" | "md";
  variant?: "pill" | "plain";
  icon?: boolean;
  end?: ReactNode;
};

const DEFAULT_PHASES = ["Thinking", "Searching the web", "Reading sources", "Writing response"];

const RAYS = Array.from({ length: 8 }, (_, i) => i);

const took = (s: number) => {
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);

  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);

  return h < 24 ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
};

const SHED = "--ui-thinking-loader-shed";

const SHADOW_ROOM = 4;

function glidePill(
  pill: HTMLElement,
  grown: number,
  follow: Keyframe[],
  timing: KeyframeAnimationOptions,
): Animation[] {
  const shed = Math.max(0, -grown);
  const radius = Number.parseFloat(getComputedStyle(pill).borderTopRightRadius);

  const cap = Math.max(
    0,
    (Number.isFinite(radius) && radius > 0 ? radius : pill.offsetHeight / 2) - 1,
  );

  const cut = (short: number): Keyframe => ({
    clipPath: `inset(${-SHADOW_ROOM}px ${shed + cap + short}px ${-SHADOW_ROOM}px ${-SHADOW_ROOM}px)`,
  });

  pill.style.setProperty(SHED, `${shed}px`);

  const body = pill.animate([cut(grown), cut(0)], { ...timing, pseudoElement: "::before" });

  body.addEventListener("finish", () => pill.style.removeProperty(SHED));

  const cover = pill.animate(
    follow.map((frame) => ({ ...frame, opacity: 1 })),
    { ...timing, pseudoElement: "::after" },
  );

  return [body, cover];
}

interface Glide {
  readonly root: RefObject<HTMLSpanElement | null>;
  readonly box: RefObject<HTMLSpanElement | null>;
  readonly tail: RefObject<HTMLSpanElement | null>;
}

function useGlide(turn: number): Glide {
  const root = useRef<HTMLSpanElement | null>(null);
  const box = useRef<HTMLSpanElement | null>(null);
  const tail = useRef<HTMLSpanElement | null>(null);
  const width = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const before = width.current;
    const after = box.current?.offsetWidth ?? 0;
    width.current = after;

    const loader = root.current;

    if (turn === 0 || before === undefined || before === after || loader === null) {
      return undefined;
    }

    const timing = tokenTiming(loader, MOTION_TOKEN.DURATION_SPRING, MOTION_TOKEN.EASE_ROLL);

    if (timing === undefined) return undefined;
    const grown = after - before;
    const follow = [{ transform: `translateX(${-grown}px)` }, { transform: "none" }];

    const glides =
      loader.dataset.variant === "pill" ? glidePill(loader, grown, follow, timing) : [];

    if (box.current !== null) {
      const uncover = [{ clipPath: `inset(0 ${grown}px 0 0)` }, { clipPath: "inset(0)" }];
      glides.push(box.current.animate(uncover, timing));
    }

    if (tail.current !== null) glides.push(tail.current.animate(follow, timing));

    return () => {
      for (const glide of glides) glide.cancel();

      loader.style.removeProperty(SHED);
    };
  }, [turn]);

  return { root, box, tail };
}

function ThinkingLoaderIcon({ done = false }: { done?: boolean }): React.JSX.Element {
  return (
    <span className="ui-thinking-loader__icon" data-done={done || undefined} aria-hidden="true">
      <svg className="ui-thinking-loader__spinner" viewBox="0 0 16 16" aria-hidden="true">
        {RAYS.map((i) => (
          <line
            key={i}
            x1="8"
            y1="1.75"
            x2="8"
            y2="4.75"
            transform={`rotate(${i * 45} 8 8)`}
            style={{ animationDelay: `${(i - 8) * 100}ms` }}
          />
        ))}
      </svg>
      <svg className="ui-thinking-loader__check" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.5 8.4 6.6 11.3 12.5 4.9" pathLength={1} />
      </svg>
    </span>
  );
}

export function ThinkingLoader({
  phases: phasesProp = DEFAULT_PHASES,
  interval: intervalProp = 2200,
  phase,
  loop = false,
  done = false,
  doneLabel = (s) => `Thought for ${took(s)}`,
  size = "md",
  variant = "pill",
  icon = true,
  end,
}: ThinkingLoaderProps): React.JSX.Element {
  const phases = phasesProp.length > 0 ? phasesProp : DEFAULT_PHASES.slice(0, 1);

  const interval =
    Number.isFinite(intervalProp) && intervalProp > 0 ? Math.max(intervalProp, 200) : 2200;

  const [step, setStep] = useState(0);
  const [started, setStarted] = useState(() => Date.now());
  const [seconds, setSeconds] = useState<number | null>(null);

  const elapsed = seconds ?? Math.max(1, Math.round((Date.now() - started) / 1000));

  if (done && seconds === null) setSeconds(elapsed);

  if (!done && seconds !== null) {
    setSeconds(null);
    setStarted(Date.now());
    setStep(0);
  }

  useEffect(() => {
    if (done || (phase !== undefined && Number.isFinite(phase)) || phases.length < 2) {
      return undefined;
    }

    const id = window.setInterval(() => {
      setStep((s) => (s + 1 < phases.length ? s + 1 : loop ? 0 : s));
    }, interval);

    return () => window.clearInterval(id);
  }, [done, phase, phases.length, interval, loop]);

  const wanted = phase !== undefined && Number.isFinite(phase) ? Math.floor(phase) : step;
  const index = Math.min(Math.max(wanted, 0), phases.length - 1);

  const label = done
    ? Predicate.isString(doneLabel)
      ? doneLabel
      : doneLabel(elapsed)
    : (phases[index] ?? "");

  const [shown, setShown] = useState({ key: 0, text: label });
  const [leaving, setLeaving] = useState<{ key: number; text: string } | null>(null);

  if (label !== shown.text) {
    setLeaving(shown);
    setShown({ key: shown.key + 1, text: label });
  }

  const { root, box, tail } = useGlide(shown.key);

  return (
    <span
      ref={root}
      className="ui-thinking-loader"
      role="status"
      aria-live="polite"
      data-size={size}
      data-variant={variant}
      data-done={done || undefined}
    >
      {icon ? <ThinkingLoaderIcon done={done} /> : null}

      <span ref={box} className="ui-thinking-loader__text">
        {leaving && (
          <span
            key={leaving.key}
            className="ui-thinking-loader__label ui-thinking-loader__label--out"
            aria-hidden="true"
            dir="auto"
            onAnimationEnd={() => setLeaving(null)}
          >
            {leaving.text}
          </span>
        )}
        <span
          key={shown.key}
          className={
            shown.key > 0
              ? "ui-thinking-loader__label ui-thinking-loader__label--in"
              : "ui-thinking-loader__label"
          }
          dir="auto"
        >
          <OneLine words={shown.text}>
            <span className={done ? undefined : "ui-thinking-loader__shine"} data-text={shown.text}>
              {shown.text}
            </span>
          </OneLine>
        </span>
      </span>
      {end === undefined ? null : (
        <span ref={tail} className="ui-thinking-loader__end">
          {end}
        </span>
      )}
    </span>
  );
}
