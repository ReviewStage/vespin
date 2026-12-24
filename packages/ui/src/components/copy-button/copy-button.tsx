import { Effect } from "effect";
import { useEffect, useRef, useState } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { CheckIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { useWait } from "../../wait.js";
import { ANNOUNCE, type Announce, announce, type Retire } from "../announcer/announcer.js";
import { IconButton, type IconButtonSize } from "../button/button.js";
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
} as const;

export type CopyLook = (typeof COPY_LOOK)[keyof typeof COPY_LOOK];

export const COPY_CHIP_LOOK = {
  PILL: "pill",
  TOOLBAR: "toolbar",
} as const;

export type CopyChipLook = (typeof COPY_CHIP_LOOK)[keyof typeof COPY_CHIP_LOOK];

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

type CopyAnswer = keyof typeof COPY_ANSWER;

interface CopyShown {
  readonly state: CopyState;
  readonly answered: CopyAnswer | undefined;
}

function CopyGlyph({ state, answered }: CopyShown): React.JSX.Element {
  const Idle = COPY_GLYPH[COPY_STATE.IDLE];
  const Answer = answered === undefined ? undefined : COPY_GLYPH[answered];

  return (
    <span
      className="ui-copy-glyph inline-grid flex-none place-items-center *:inline-grid *:[grid-area:1/1]"
      data-state={state}
      aria-hidden="true"
    >
      <span className="ui-copy-glyph-face" data-shown={state === COPY_STATE.IDLE}>
        <Idle />
      </span>
      {Answer === undefined ? null : (
        <span
          key={answered}
          className="ui-copy-glyph-face ui-copy-glyph-answer"
          data-shown={state === answered}
        >
          <Answer />
        </span>
      )}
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
        size?: IconButtonSize | undefined;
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
  answered,
}: CopyShown & {
  Lead: () => React.JSX.Element;
  size: string;
}): React.JSX.Element {
  return (
    <span
      className={`ui-copy-lead inline-grid flex-none text-muted-foreground *:[grid-area:1/1] *:place-self-center *:transition-opacity *:duration-(--ui-duration-quick) *:ease-motion-exit ${size}`}
      data-state={state}
    >
      <span className="ui-copy-lead-mark" aria-hidden="true">
        <Lead />
      </span>
      <CopyGlyph state={state} answered={answered} />
    </span>
  );
}

export function CopyButton(props: CopyButtonProps): React.JSX.Element {
  const { text, what, copy, disabled } = props;
  const label = copyLabel(what);
  const hold = useWait();

  const [shown, setShown] = useState<CopyShown>({
    state: COPY_STATE.IDLE,
    answered: undefined,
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

  const press = () => {
    latest.current += 1;
    const pressed = latest.current;

    const answer = (state: CopyAnswer) => {
      if (pressed !== latest.current) return;
      setShown({ state, answered: state });
      said.current();
      said.current = announce(COPY_SAID[state], COPY_ANSWER[state]);
      hold.start(
        Effect.andThen(
          Effect.sleep(TOAST_HOLD),
          Effect.sync(() => {
            setShown({ state: COPY_STATE.IDLE, answered: state });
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

  const { state, answered } = shown;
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
          <ChipLead Lead={props.lead} size={face.lead} state={state} answered={answered} />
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

  return (
    <Tooltip label={hint}>
      <IconButton
        icon={<CopyGlyph state={state} answered={answered} />}
        label={label}
        {...(props.size === undefined ? {} : { size: props.size })}
        disabled={disabled}
        onClick={press}
      />
    </Tooltip>
  );
}
