import {
  BUTTON_CORNERS,
  BUTTON_VARIANT,
  type ButtonVariant,
  IconButton,
  MicrophoneIcon,
  SpinnerRing,
  StopIcon,
} from "@repo/ui";
import type { ComponentProps, ReactNode } from "react";

export const SPEECH_INPUT_STATE = {
  IDLE: "idle",
  OPENING: "opening",
  LISTENING: "listening",
  PROCESSING: "processing",
} as const;

export type SpeechInputState = (typeof SPEECH_INPUT_STATE)[keyof typeof SPEECH_INPUT_STATE];

interface SpeechInputLook {
  readonly variant: ButtonVariant;
  readonly glyph: ReactNode;
  readonly pressable: boolean;
}

const LOOK: Readonly<Record<SpeechInputState, SpeechInputLook>> = {
  [SPEECH_INPUT_STATE.IDLE]: {
    variant: BUTTON_VARIANT.QUIET,
    glyph: <MicrophoneIcon />,
    pressable: true,
  },
  [SPEECH_INPUT_STATE.OPENING]: {
    variant: BUTTON_VARIANT.DANGER,
    glyph: <StopIcon />,
    pressable: false,
  },
  [SPEECH_INPUT_STATE.LISTENING]: {
    variant: BUTTON_VARIANT.DANGER,
    glyph: <StopIcon />,
    pressable: true,
  },
  [SPEECH_INPUT_STATE.PROCESSING]: {
    variant: BUTTON_VARIANT.INK,
    glyph: (
      <span className="ui-button-ring block size-control-icon">
        <SpinnerRing />
      </span>
    ),
    pressable: false,
  },
};

const PULSE_RINGS = [0, 1, 2] as const;

export type SpeechInputProps = Omit<
  ComponentProps<typeof IconButton>,
  "icon" | "submit" | "size" | "variant" | "corners" | "keepFocus" | "busy" | "busyLabel"
> & {
  state: SpeechInputState;
};

export function SpeechInput({ state, disabled = false, ...props }: SpeechInputProps): ReactNode {
  const { variant, glyph, pressable } = LOOK[state];

  return (
    <span
      className="speech-input relative inline-flex flex-none items-center justify-center"
      data-state={state}
    >
      {state === SPEECH_INPUT_STATE.LISTENING
        ? PULSE_RINGS.map((ring) => (
            <span
              key={ring}
              className="speech-input-ring pointer-events-none absolute inset-0 rounded-ui-full"
              aria-hidden="true"
            />
          ))
        : null}
      <IconButton
        {...props}
        icon={glyph}
        variant={variant}
        corners={BUTTON_CORNERS.ROUND}
        disabled={disabled || !pressable}
        keepFocus
      />
    </span>
  );
}
