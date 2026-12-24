import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { MOTION_TOKEN, tokenTiming } from "../../motion-timing.js";
import { OneLine } from "../one-line/one-line.js";
import { WorkingMark } from "../working-mark/working-mark.js";

export const WORKING_LABEL_STATE = {
  WORKING: "working",
  WAITING: "waiting",
  DONE: "done",
} as const;

export type WorkingLabelState = (typeof WORKING_LABEL_STATE)[keyof typeof WORKING_LABEL_STATE];

export const WORKING_LABEL_LOOK = {
  PLAIN: "plain",
  PILL: "pill",
} as const;

export type WorkingLabelLook = (typeof WORKING_LABEL_LOOK)[keyof typeof WORKING_LABEL_LOOK];

const SHED = "--ui-working-label-shed";

const SHADOW_ROOM = 4;

interface Shown {
  readonly words: string;
  readonly turn: number;
  readonly leaving: string | undefined;
}

interface Glide {
  readonly label: RefObject<HTMLSpanElement | null>;
  readonly room: RefObject<HTMLSpanElement | null>;
  readonly end: RefObject<HTMLSpanElement | null>;
}

function glidePill(
  pill: HTMLElement,
  grown: number,
  follow: Keyframe[],
  timing: KeyframeAnimationOptions,
): Animation[] {
  const shed = Math.max(0, -grown);
  const cap = pill.offsetHeight / 2 - 1;

  const cut = (short: number): Keyframe => ({
    clipPath: `inset(${-SHADOW_ROOM}px ${shed + cap + short}px ${-SHADOW_ROOM}px ${-SHADOW_ROOM}px)`,
  });

  pill.style.setProperty(SHED, `${shed}px`);

  const body = pill.animate([cut(grown), cut(0)], { ...timing, pseudoElement: "::before" });
  body.addEventListener("finish", () => pill.style.removeProperty(SHED));

  const end = pill.animate(
    follow.map((frame) => ({ ...frame, opacity: 1 })),
    { ...timing, pseudoElement: "::after" },
  );

  return [body, end];
}

function useGlide(turn: number): Glide {
  const label = useRef<HTMLSpanElement | null>(null);
  const room = useRef<HTMLSpanElement | null>(null);
  const end = useRef<HTMLSpanElement | null>(null);
  const width = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const before = width.current;
    const after = room.current?.offsetWidth ?? 0;
    width.current = after;

    const pill = label.current;

    if (turn === 0 || before === undefined || before === after || pill === null) {
      return undefined;
    }

    const timing = tokenTiming(pill, MOTION_TOKEN.DURATION_SPRING, MOTION_TOKEN.EASE_SETTLE);

    if (timing === undefined) return undefined;
    const grown = after - before;
    const follow = [{ transform: `translateX(${-grown}px)` }, { transform: "none" }];

    const glides =
      pill.dataset.look === WORKING_LABEL_LOOK.PILL ? glidePill(pill, grown, follow, timing) : [];

    if (room.current !== null) {
      const uncover = [{ clipPath: `inset(0 ${grown}px 0 0)` }, { clipPath: "inset(0)" }];
      glides.push(room.current.animate(uncover, timing));
    }

    if (end.current !== null) glides.push(end.current.animate(follow, timing));

    return () => {
      for (const glide of glides) glide.cancel();

      pill.style.removeProperty(SHED);
    };
  }, [turn]);

  return { label, room, end };
}

function Shine({ words }: { words: string }): React.JSX.Element {
  return (
    <span className="ui-working-label-shine" aria-hidden="true">
      <span className="ui-working-label-band">
        <span className="ui-working-label-lit" data-words={words} />
      </span>
    </span>
  );
}

export function WorkingLabel({
  state = WORKING_LABEL_STATE.WORKING,
  look = WORKING_LABEL_LOOK.PLAIN,
  marked = true,
  end,
  children,
}: {
  state?: WorkingLabelState;
  look?: WorkingLabelLook;
  marked?: boolean;
  end?: ReactNode;
  children: string;
}): React.JSX.Element {
  const [shown, setShown] = useState<Shown>({ words: children, turn: 0, leaving: undefined });

  if (children !== shown.words) {
    setShown({ words: children, turn: shown.turn + 1, leaving: shown.words });
  }

  const glide = useGlide(shown.turn);

  return (
    <span
      ref={glide.label}
      className="ui-working-label inline-flex max-w-full min-w-0 items-center align-top gap-icon-gap"
      data-look={look}
      data-state={state}
    >
      {marked && state !== WORKING_LABEL_STATE.WAITING ? (
        <WorkingMark done={state === WORKING_LABEL_STATE.DONE} />
      ) : null}
      <span className="inline-flex min-w-0">
        <span ref={glide.room} className="ui-working-label-room relative block min-w-0">
          {shown.leaving === undefined ? null : (
            <span
              key={shown.turn - 1}
              className="ui-working-label-leaving pointer-events-none absolute start-0 top-0 whitespace-nowrap before:content-[attr(data-words)]"
              data-words={shown.leaving}
              aria-hidden="true"
              onAnimationEnd={() => setShown((now) => ({ ...now, leaving: undefined }))}
            />
          )}
          <span
            key={shown.turn}
            className="ui-working-label-words relative block"
            data-rolled={shown.turn > 0 ? "" : undefined}
          >
            <OneLine words={shown.words}>
              {shown.words}
              {state === WORKING_LABEL_STATE.WORKING ? <Shine words={shown.words} /> : null}
            </OneLine>
          </span>
        </span>
        {end === undefined ? null : (
          <span ref={glide.end} className="flex-none whitespace-pre">
            {end}
          </span>
        )}
      </span>
    </span>
  );
}
