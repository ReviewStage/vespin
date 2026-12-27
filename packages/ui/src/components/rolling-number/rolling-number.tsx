import { useEffect, useMemo, useRef, useState } from "react";
import { FIND_SKIP_ATTRIBUTE } from "../../find-skip.js";
import { milliseconds } from "../../motion-timing.js";
import { REPLAY_LEFT_OUT } from "../../session-replay-marks.js";

const DURATION_TOKEN = "--ui-duration-roll";

const FACES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

type Part = { key: string; digit: number } | { key: string; char: string };

interface Roll {
  pos: number;
  from: number;
  to: number;
}

function split(text: string): Part[] {
  const parts: Part[] = [];
  let digits = 0;
  let statics = 0;

  for (const char of Array.from(text).reverse()) {
    if (char >= "0" && char <= "9") parts.unshift({ key: `d${digits++}`, digit: Number(char) });
    else parts.unshift({ key: `s${statics++}`, char });
  }

  return parts;
}

function standing(parts: readonly Part[]): Map<string, Roll> {
  return new Map(
    parts.flatMap((part) =>
      "digit" in part
        ? [[part.key, { pos: part.digit, from: part.digit, to: part.digit }] as const]
        : [],
    ),
  );
}

const mod10 = (n: number) => ((n % 10) + 10) % 10;

const ease = (t: number) => 1 - (1 - t) ** 4;

function place(stack: HTMLElement, pos: number): void {
  stack.style.transform = `translateY(${(-mod10(pos) / FACES.length) * 100}%)`;
}

export function RollingNumber({
  value,
  text = String(value),
  countsIn = true,
}: {
  value: number;
  text?: string | undefined;
  countsIn?: boolean | undefined;
}): React.JSX.Element {
  const parts = useMemo(() => split(text), [text]);

  const root = useRef<HTMLSpanElement>(null);
  const [rolls] = useState(() => (countsIn ? new Map<string, Roll>() : standing(parts)));
  const stacks = useRef(new Map<string, HTMLElement>());
  const prev = useRef(countsIn ? 0 : value);
  const up = useRef(true);
  const mounted = useRef(false);
  const entering = useRef(new Set<string>());
  const seen = useRef(new Set<string>());
  const [started, setStarted] = useState(false);

  const keysNow = new Set(parts.filter((part) => "digit" in part).map((part) => part.key));

  for (const key of keysNow) {
    if (mounted.current && !seen.current.has(key)) entering.current.add(key);
  }

  for (const key of entering.current) if (!keysNow.has(key)) entering.current.delete(key);

  seen.current = keysNow;

  useEffect(() => {
    mounted.current = true;
    const element = root.current;

    if (element === null || typeof IntersectionObserver === "undefined") {
      setStarted(true);

      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setStarted(true);
      },
      { threshold: 0.3 },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!started || root.current === null) return undefined;

    if (value !== prev.current) up.current = value > prev.current;
    prev.current = value;

    const duration = milliseconds(getComputedStyle(root.current).getPropertyValue(DURATION_TOKEN));
    const still = duration <= 1;
    const keys = new Set<string>();

    for (const part of parts) {
      if (!("digit" in part)) continue;

      keys.add(part.key);
      const roll = rolls.get(part.key) ?? { pos: 0, from: 0, to: 0 };
      const delta = up.current ? mod10(part.digit - roll.pos) : -mod10(roll.pos - part.digit);
      roll.from = roll.pos;
      roll.to = roll.pos + delta;

      if (still) roll.pos = roll.from = roll.to;
      rolls.set(part.key, roll);
    }

    for (const key of rolls.keys()) if (!keys.has(key)) rolls.delete(key);

    const apply = () => {
      for (const [key, roll] of rolls) {
        const stack = stacks.current.get(key);

        if (stack !== undefined) place(stack, roll.pos);
      }
    };

    if (still) {
      apply();

      return undefined;
    }

    let frame = 0;
    const began = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, now - began) / duration);
      const eased = ease(t);

      for (const roll of rolls.values()) {
        roll.pos = roll.from + (roll.to - roll.from) * eased;
      }

      apply();

      if (t < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [parts, rolls, started, value]);

  return (
    <span ref={root} className="ui-rolling-number" aria-live="polite">
      <span className="ui-rolling-number-said">{text}</span>
      <span
        className={`ui-rolling-number-track ${REPLAY_LEFT_OUT}`}
        aria-hidden="true"
        {...{ [FIND_SKIP_ATTRIBUTE]: "" }}
      >
        {parts.map((part) =>
          "digit" in part ? (
            <span
              key={part.key}
              className="ui-rolling-number-column"
              data-enter={entering.current.has(part.key) || undefined}
            >
              <span
                className="ui-rolling-number-stack"
                ref={(stack) => {
                  if (stack === null) return undefined;
                  stacks.current.set(part.key, stack);
                  place(stack, rolls.get(part.key)?.pos ?? 0);

                  return () => {
                    if (stacks.current.get(part.key) === stack) stacks.current.delete(part.key);
                  };
                }}
              >
                {FACES.map((face, index) => (
                  <span key={index} className="ui-rolling-number-cell">
                    {face}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            <span key={part.key} className="ui-rolling-number-static">
              {part.char}
            </span>
          ),
        )}
      </span>
    </span>
  );
}
