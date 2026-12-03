import { type Ref, useContext } from "react";
import { ReplayUnmask, ReplayWords } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { DialogReplayUnmasked } from "./dialog-foot.js";

export const DIALOG_TONE = {
  DANGER: "danger",
  PRIMARY: "primary",
} as const;

export type DialogTone = (typeof DIALOG_TONE)[keyof typeof DIALOG_TONE];

const ACT_VARIANT = {
  [DIALOG_TONE.DANGER]: BUTTON_VARIANT.DANGER,
  [DIALOG_TONE.PRIMARY]: BUTTON_VARIANT.PRIMARY,
} as const satisfies Record<DialogTone, string>;

const CANCEL = "Cancel";
const DONE = "Done";

export interface DialogAct {
  verb: string;
  tone: DialogTone;
  onPress: () => void;
  running: string;
  busy?: boolean | undefined;
  disabled?: boolean | undefined;
  focusableWhenDisabled?: boolean | undefined;
  landed?: boolean | undefined;
  onShown?: (() => void) | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
}

export type DialogOther = {
  verb: string;
  onPress: () => void;
} & (
  | { busy?: undefined; running?: undefined }
  | {
      /** Whether its own answer is under way, which stills the foot. */
      busy: boolean;
      /** What the button says while it is. */
      running: string;
    }
);

export type DialogActionsProps =
  | {
      onCancel: () => void;
      cancelRef?: Ref<HTMLButtonElement> | undefined;
      other?: DialogOther | undefined;
      act: DialogAct;
      onDone?: undefined;
    }
  | {
      onCancel: () => void;
      busy?: boolean | undefined;
      cancelRef?: undefined;
      other?: undefined;
      act?: undefined;
      onDone?: undefined;
    }
  | {
      onDone: () => void;
      doneRef?: Ref<HTMLButtonElement> | undefined;
      onCancel?: undefined;
      cancelRef?: undefined;
      other?: undefined;
      act?: undefined;
    };

export function DialogActions(props: DialogActionsProps): React.JSX.Element {
  const unmasked = useContext(DialogReplayUnmasked);

  if (props.onDone !== undefined) {
    return (
      <Button ref={props.doneRef} variant={BUTTON_VARIANT.PRIMARY} onClick={props.onDone}>
        <ReplayUnmask>{DONE}</ReplayUnmask>
      </Button>
    );
  }

  if (props.act === undefined) {
    return (
      <Button
        variant={BUTTON_VARIANT.QUIET}
        disabled={props.busy === true}
        onClick={props.onCancel}
      >
        <ReplayUnmask>{CANCEL}</ReplayUnmask>
      </Button>
    );
  }

  const { act, other } = props;
  const settling = act.busy === true || act.landed === true || other?.busy === true;

  return (
    <>
      <Button
        ref={props.cancelRef}
        variant={BUTTON_VARIANT.QUIET}
        disabled={settling}
        onClick={props.onCancel}
      >
        <ReplayUnmask>{CANCEL}</ReplayUnmask>
      </Button>
      {other === undefined ? null : (
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          disabled={settling}
          {...(other.busy === undefined ? {} : { busy: other.busy, busyLabel: other.running })}
          onClick={other.onPress}
        >
          <ReplayWords unmasked={unmasked}>{other.verb}</ReplayWords>
        </Button>
      )}
      <Button
        ref={act.ref}
        variant={ACT_VARIANT[act.tone]}
        disabled={act.busy === true || act.disabled === true}
        focusableWhenDisabled={act.focusableWhenDisabled}
        busy={act.busy === true}
        busyLabel={act.running}
        done={act.landed}
        onDone={act.onShown}
        onClick={act.onPress}
      >
        <ReplayWords unmasked={unmasked}>{act.verb}</ReplayWords>
      </Button>
    </>
  );
}
