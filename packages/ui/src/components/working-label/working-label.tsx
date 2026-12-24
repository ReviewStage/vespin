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

const LOOK_CLASS = {
  [WORKING_LABEL_LOOK.PLAIN]: "data-[state=done]:text-foreground",
  [WORKING_LABEL_LOOK.PILL]:
    "h-control ps-ui-8 pe-ui-12 text-caption font-caption text-muted-foreground data-[state=done]:text-foreground",
} as const satisfies Record<WorkingLabelLook, string>;

const SHED = "--ui-working-label-shed";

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

function useGlide(turn: number): Glide {
  const label = useRef<HTMLSpanElement | null>(null);
  const room = useRef<HTMLSpanElement | null>(null);
  const end = useRef<HTMLSpanElement | null>(null);
  const width = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const before = width.current;
    const after = room.current?.offsetWidth ?? 0;
    width.current = after;

    if (turn === 0 || before === undefined || before === after || label.current === null) {
      return undefined;
    }

    const timing = tokenTiming(label.current, MOTION_TOKEN.DURATION_SPRING, MOTION_TOKEN.SPRING);

    if (timing === undefined) return undefined;
    const grown = after - before;
    label.current.style.setProperty(SHED, `${Math.max(0, -grown)}px`);

    const glides = glidingBoxes(label.current, room.current).map((box) => {
      const round = getComputedStyle(box).borderRadius;

      return box.animate(
        [
          { clipPath: `inset(0 ${grown}px 0 0 round ${round})` },
          { clipPath: `inset(0 0 0 0 round ${round})` },
        ],
        timing,
      );
    });

    if (end.current !== null) {
      const follow = [{ transform: `translateX(${-grown}px)` }, { transform: "none" }];
      glides.push(end.current.animate(follow, timing));
    }

    return () => {
      for (const glide of glides) glide.cancel();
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

function glidingBoxes(label: HTMLElement, room: HTMLElement | null): readonly HTMLElement[] {
  const pill = label.dataset.look === WORKING_LABEL_LOOK.PILL;

  return [pill ? label : null, room].filter((box) => box !== null);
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
      className={`ui-working-label inline-flex max-w-full min-w-0 items-center align-top gap-icon-gap ${LOOK_CLASS[look]}`}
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
