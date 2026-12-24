import { Duration, Effect } from "effect";
import { useEffect, useRef, useState } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { CheckIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { useWait } from "../../wait.js";
import { ANNOUNCE, type Announce, announce, type Retire } from "../announcer/announcer.js";
import { type ButtonSize, IconButton } from "../button/button.js";
import {
  CHIP_CUT,
  CHIP_LOOK,
  CHIP_SIZE,
  Chip,
  type ChipLook,
  ChipName,
  type ChipSize,
} from "../chip/chip.js";
import { TOAST_HOLD } from "../toast/toast.js";
import { Tooltip } from "../tooltip/hint.js";

export const COPY_LOOK = {
  ICON: "icon",
  CHIP: "chip",
  CODE: "code",
} as const;

export type CopyLook = (typeof COPY_LOOK)[keyof typeof COPY_LOOK];

export const COPY_CHIP_LOOK = {
  PILL: "pill",
  TOOLBAR: "toolbar",
} as const;

export type CopyChipLook = (typeof COPY_CHIP_LOOK)[keyof typeof COPY_CHIP_LOOK];

const CODE_HOLD = Duration.millis(1400);

const CHIP_FACE = {
  [COPY_CHIP_LOOK.PILL]: {
    look: CHIP_LOOK.PILL,
    size: CHIP_SIZE.COMPACT,
    lead: "size-chip-chevron [&_svg]:size-chip-chevron",
  },
  [COPY_CHIP_LOOK.TOOLBAR]: {
    look: CHIP_LOOK.TOOLBAR,
    size: CHIP_SIZE.CONTROL,
    lead: "size-control-icon [&_svg]:size-control-icon",
  },
} as const satisfies Record<CopyChipLook, { look: ChipLook; size: ChipSize; lead: string }>;

const COPY_STATE = {
  IDLE: "idle",
  COPIED: "copied",
  FAILED: "failed",
} as const;

type CopyState = (typeof COPY_STATE)[keyof typeof COPY_STATE];

const COPY_ANSWER = {
  [COPY_STATE.COPIED]: "Copied",
  [COPY_STATE.FAILED]: "Could not copy",
} as const;

const COPY_SAID = {
  [COPY_STATE.COPIED]: ANNOUNCE.POLITE,
  [COPY_STATE.FAILED]: ANNOUNCE.ALERT,
} as const satisfies Record<keyof typeof COPY_ANSWER, Announce>;

const COPY_GLYPH = {
  [COPY_STATE.IDLE]: GLYPH.COPY,
  [COPY_STATE.COPIED]: CheckIcon,
  [COPY_STATE.FAILED]: GLYPH.FAILED,
} as const;

function copyLabel(what: string): string {
  return `Copy ${what}`;
}

const GLYPH_INK = {
  [COPY_STATE.IDLE]: "",
  [COPY_STATE.COPIED]: " text-complete",
  [COPY_STATE.FAILED]: " text-danger",
} as const satisfies Record<CopyState, string>;

function CopyGlyph({ state, turns }: { state: CopyState; turns: number }): React.JSX.Element {
  const Drawn = COPY_GLYPH[state];

  return (
    <span
      key={turns}
      className={`ui-copy-glyph inline-grid flex-none place-items-center${GLYPH_INK[state]}`}
      data-state={state}
      data-turned={turns > 0 || undefined}
      aria-hidden="true"
    >
      <Drawn />
    </span>
  );
}

interface CopyButtonBase {
  text: string;
  what: string;
  copy: (text: string) => Promise<void>;
  disabled?: boolean | undefined;
}

export type CopyButtonProps = CopyButtonBase &
  (
    | {
        look?: typeof COPY_LOOK.ICON | undefined;
        size?: ButtonSize | undefined;
      }
    | {
        look: typeof COPY_LOOK.CODE;
      }
    | {
        look: typeof COPY_LOOK.CHIP;
        lead: () => React.JSX.Element;
        face?: CopyChipLook | undefined;
        flush?: boolean | undefined;
      }
  );

function ChipLead({
  Lead,
  size,
  state,
  turns,
}: {
  Lead: () => React.JSX.Element;
  size: string;
  state: CopyState;
  turns: number;
}): React.JSX.Element {
  return (
    <span
      className={`ui-copy-lead inline-grid flex-none text-muted-foreground *:[grid-area:1/1] *:place-self-center *:transition-opacity *:duration-(--ui-duration-quick) *:ease-motion-exit ${size}`}
      data-state={state}
    >
      <span className="ui-copy-lead-mark" aria-hidden="true">
        <Lead />
      </span>
      <CopyGlyph state={state} turns={turns} />
    </span>
  );
}

export function CopyButton(props: CopyButtonProps): React.JSX.Element {
  const { text, what, copy, disabled } = props;
  const label = copyLabel(what);
  const hold = useWait();

  const [shown, setShown] = useState<{ readonly state: CopyState; readonly turns: number }>({
    state: COPY_STATE.IDLE,
    turns: 0,
  });

  const latest = useRef(0);
  const said = useRef<Retire>(() => undefined);
  useEffect(
    () => () => {
      latest.current += 1;
      hold.stop();
      said.current();
    },
    [hold],
  );
  const turn = (state: CopyState) => setShown((was) => ({ state, turns: was.turns + 1 }));

  const press = () => {
    latest.current += 1;
    const pressed = latest.current;

    const answer = (state: keyof typeof COPY_ANSWER) => {
      if (pressed !== latest.current) return;
      turn(state);
      said.current();
      said.current = announce(COPY_SAID[state], COPY_ANSWER[state]);
      hold.start(
        Effect.andThen(
          Effect.sleep(props.look === COPY_LOOK.CODE ? CODE_HOLD : TOAST_HOLD),
          Effect.sync(() => {
            turn(COPY_STATE.IDLE);
            said.current();
          }),
        ),
      );
    };

    let asked: Promise<void>;

    try {
      asked = copy(text);
    } catch (refusal) {
      asked = Promise.reject(refusal);
    }

    asked.then(
      () => answer(COPY_STATE.COPIED),
      () => answer(COPY_STATE.FAILED),
    );
  };

  const { state, turns } = shown;
  const hint = state === COPY_STATE.IDLE ? label : COPY_ANSWER[state];

  if (props.look === COPY_LOOK.CHIP) {
    const face = CHIP_FACE[props.face ?? COPY_CHIP_LOOK.PILL];

    const chip = (
      <Tooltip label={state === COPY_STATE.IDLE ? text : COPY_ANSWER[state]}>
        <Chip
          look={face.look}
          size={face.size}
          aria-label={label}
          disabled={disabled}
          onClick={press}
        >
          <ChipLead Lead={props.lead} size={face.lead} state={state} turns={turns} />
          <ReplayPrivate>
            <ChipName mono cut={CHIP_CUT.MIDDLE}>
              {text}
            </ChipName>
          </ReplayPrivate>
        </Chip>
      </Tooltip>
    );

    return props.flush === true ? (
      <span className="ui-copy-chip-flush inline-flex min-w-0 -ms-chip-inset">{chip}</span>
    ) : (
      chip
    );
  }

  if (props.look === COPY_LOOK.CODE) {
    return (
      <Tooltip label={hint}>
        <button
          type="button"
          className="ui-code__copy"
          data-copied={state === COPY_STATE.COPIED || undefined}
          data-failed={state === COPY_STATE.FAILED || undefined}
          aria-label={label}
          disabled={disabled}
          onClick={press}
        >
          <svg className="ui-code__copy-icon" viewBox="0 0 16 16" aria-hidden="true">
            <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="2" />
            <path d="M10.5 3.75v-.25A1.5 1.5 0 0 0 9 2H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h.25" />
          </svg>
          <svg className="ui-code__copy-done" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8.4 6.6 11.3 12.5 4.9" />
          </svg>
          {state === COPY_STATE.FAILED ? <GLYPH.FAILED /> : null}
        </button>
      </Tooltip>
    );
  }

  return (
    <Tooltip label={hint}>
      <IconButton
        icon={<CopyGlyph state={state} turns={turns} />}
        label={label}
        {...(props.size === undefined ? {} : { size: props.size })}
        disabled={disabled}
        onClick={press}
      />
    </Tooltip>
  );
}
