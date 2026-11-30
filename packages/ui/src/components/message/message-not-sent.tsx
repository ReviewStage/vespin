/**
 * message-not-sent.tsx -- the line under a channel's message that did not go: a red alert and "Not sent", then the acts that mend it in words, Retry and Delete, as a team channel marks a message it could not send.
 *
 * A channel's message that did not go stays where it went, its words faded
 * (`ChannelMessage`'s `faded`), and this line stands under them in the
 * caption's type: the failure glyph and its words in the danger ink, then
 * each act as words among words (`TextButton`), a dot between, in the muted
 * ink, so the reader sees what happened and what to press without opening
 * anything. Why it did not go is told on the first act's hint, which a
 * reader hears as its description; a line with no act to offer, as one
 * refused for good, says why in words after its own. It says the failure
 * was shown as it is drawn and hidden as it goes (`useFailureDetails`), so
 * a failure drawn here is reported as one drawn in a note is.
 */

import { GLYPH } from "../../icons/glyph-registry.js";
import { isReported, type ReportedFailure, type Unreported } from "../../reported-failure.js";
import { useFailureDetails } from "../failure-copy/failure-copy.js";
import { TEXT_BUTTON_LINES, TextButton } from "../text-button/text-button.js";
import { Tooltip } from "../tooltip/hint.js";

/** What stands between the line's parts, as a channel's own inline acts are parted. */
const SEPARATOR = "·";

/** One act the line offers, in words. */
export interface NotSentAct {
  readonly label: string;
  readonly onPress: () => void;
}

/** The line under a message that did not go: `label` in the danger ink, then `acts`, the first hinting `reason`; `reason` in words where it offers none. */
export function MessageNotSent({
  label,
  reason,
  acts,
  failure,
}: {
  /** What the line says of the message: "Not sent". */
  label: string;
  /** Why it did not go: its first act's hint, or words of the line where it offers none. */
  reason: string;
  /** What mends it, Retry first; none where nothing does. */
  acts: readonly NotSentAct[];
  /** The failure beneath it, reported as the line first stands; words that are no failure of the app's report nothing. */
  failure: ReportedFailure | Unreported | undefined;
}): React.JSX.Element {
  useFailureDetails(isReported(failure) ? failure : undefined);
  const [first, ...rest] = acts;

  return (
    <div className="ui-message-not-sent flex min-w-0 flex-wrap items-center gap-x-ui-6 text-caption text-muted-foreground">
      {/* Note that the label shrinks and wraps, since a plan's limit says its whole reset time in it, which a narrow thread cannot fit on one line; its glyph keeps its size. */}
      <span className="ui-message-not-sent-label inline-flex min-w-0 items-center gap-ui-4 font-ui-semibold text-danger [&>svg]:size-icon-16 [&>svg]:flex-none">
        <GLYPH.FAILED aria-hidden="true" />
        <span className="min-w-0">{label}</span>
      </span>
      {first === undefined ? (
        reason === label ? null : (
          <>
            <span aria-hidden="true">{SEPARATOR}</span>
            <span className="ui-message-not-sent-reason min-w-0">{reason}</span>
          </>
        )
      ) : (
        <>
          <span aria-hidden="true">{SEPARATOR}</span>
          <Tooltip label={reason === label ? undefined : reason}>
            <TextButton lines={TEXT_BUTTON_LINES.WHOLE} onClick={first.onPress}>
              {first.label}
            </TextButton>
          </Tooltip>
          {rest.map((act) => (
            <span key={act.label} className="contents">
              <span aria-hidden="true">{SEPARATOR}</span>
              <TextButton lines={TEXT_BUTTON_LINES.WHOLE} onClick={act.onPress}>
                {act.label}
              </TextButton>
            </span>
          ))}
        </>
      )}
    </div>
  );
}
