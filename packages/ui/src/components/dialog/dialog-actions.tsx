import { type Ref, useContext } from "react";
import { ReplayUnmask, ReplayWords } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { DialogReplayUnmasked } from "./dialog-foot.js";

/**
 * dialog-actions.tsx -- a dialog's foot, the one way its answers are drawn:
 * Cancel and then the act, an other way on between them where the question
 * offers one, a single Done where the dialog only shows, or Cancel alone
 * where the dialog acts from its own body and its one way out keeps nothing.
 *
 * It is what `Dialog`'s `actions` slot holds, so the foot lays them out at
 * its end at a common width. Cancel is quiet and comes first; the act comes
 * last, red for an act that destroys and in the accent otherwise, which its
 * owner says by its tone. While the act runs Cancel is stilled with it, and
 * the act names what it is doing; once it lands its check stands in the
 * act's words until it has been seen. An other way on (`other`), one that
 * goes on without the act as Cancel does not, stands quiet in an outline
 * between them, and is stilled with Cancel. A dialog that asks nothing, one that
 * shows a secret or a result, closes from its one Done in the accent. A
 * dialog that saves from its own body as it goes, a paste kept as it lands,
 * and closes itself once that is kept, closes otherwise from Cancel alone,
 * since its way out keeps nothing and Done would read as if it had.
 * Cancel and Done are the foot's own words, so a screen recording shows
 * them as they read (`ReplayUnmask`); the act's word is its owner's, shown
 * where its card unmasks its own words (`Dialog`'s `replayUnmasked`).
 */

/** How the act is drawn: red for an act that destroys, the accent for one that does not. */
export const DIALOG_TONE = {
  DANGER: "danger",
  PRIMARY: "primary",
} as const;

export type DialogTone = (typeof DIALOG_TONE)[keyof typeof DIALOG_TONE];

/** The act's button's look, by its tone. */
const ACT_VARIANT = {
  [DIALOG_TONE.DANGER]: BUTTON_VARIANT.DANGER,
  [DIALOG_TONE.PRIMARY]: BUTTON_VARIANT.PRIMARY,
} as const satisfies Record<DialogTone, string>;

const CANCEL = "Cancel";
const DONE = "Done";

/** The act at the foot's end: its word, its tone, and where its answer stands. */
export interface DialogAct {
  verb: string;
  tone: DialogTone;
  onPress: () => void;
  /** What a reader is told while it runs ("Deleting"). */
  running: string;
  /** Whether its answer is under way, which stills Cancel too. */
  busy?: boolean | undefined;
  /** Whether it is unavailable, as one waiting on a field is. */
  disabled?: boolean | undefined;
  /** Whether it stays in the tab order while unavailable, so a press can be refused with its shake. */
  focusableWhenDisabled?: boolean | undefined;
  /** Whether it landed: its check stands in its words until it has been seen. */
  landed?: boolean | undefined;
  /** Heard once the check has been seen, as a dialog waits on it to close. */
  onShown?: (() => void) | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
}

/** An answer between Cancel and the act that goes on without the act ("Keep it and finish"). */
export interface DialogOther {
  verb: string;
  onPress: () => void;
}

/** What the foot is told: Cancel, an other way on where there is one, and the act; Cancel alone; or the one Done. */
export type DialogActionsProps =
  | {
      onCancel: () => void;
      /** Cancel's button, where it takes focus as the card opens. */
      cancelRef?: Ref<HTMLButtonElement> | undefined;
      other?: DialogOther | undefined;
      act: DialogAct;
      onDone?: undefined;
    }
  | {
      onCancel: () => void;
      /** Whether the dialog's own work is under way, which stills Cancel until it answers. */
      busy?: boolean | undefined;
      cancelRef?: undefined;
      other?: undefined;
      act?: undefined;
      onDone?: undefined;
    }
  | {
      onDone: () => void;
      onCancel?: undefined;
      cancelRef?: undefined;
      other?: undefined;
      act?: undefined;
    };

/** A dialog's answers at its foot: Cancel, an other way on, then the act; Cancel alone; or Done alone. */
export function DialogActions(props: DialogActionsProps): React.JSX.Element {
  const unmasked = useContext(DialogReplayUnmasked);

  if (props.onDone !== undefined) {
    return (
      <Button variant={BUTTON_VARIANT.PRIMARY} onClick={props.onDone}>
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
  const settling = act.busy === true || act.landed === true;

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
        <Button variant={BUTTON_VARIANT.OUTLINE} disabled={settling} onClick={other.onPress}>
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
