import { GLYPH } from "../../icons/glyph-registry.js";
import { isReported, type ReportedFailure, type Unreported } from "../../reported-failure.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { useFailureDetails } from "../failure-copy/failure-copy.js";
import { TEXT_BUTTON_LINES, TextButton } from "../text-button/text-button.js";

const SEPARATOR = "·";

export interface NotSentAct {
  readonly label: string;
  readonly onPress: () => void;
}

export function MessageNotSent({
  label,
  reason,
  acts,
  failure,
}: {
  label: string;
  reason: string;
  acts: readonly NotSentAct[];
  failure: ReportedFailure | Unreported | undefined;
}): React.JSX.Element {
  useFailureDetails(isReported(failure) ? failure : undefined);

  const said =
    reason === label ? null : (
      <>
        <span aria-hidden="true">{SEPARATOR}</span>
        <span className="ui-message-not-sent-reason min-w-0">
          <ReplayPrivate>{reason}</ReplayPrivate>
        </span>
      </>
    );

  return (
    <div className="ui-message-not-sent flex min-w-0 flex-wrap items-center gap-x-ui-6 text-caption text-muted-foreground">
      <span
        role="alert"
        className="ui-message-not-sent-label inline-flex min-w-0 items-center gap-ui-4 font-ui-semibold text-danger [&>svg]:size-icon-16 [&>svg]:flex-none"
      >
        <GLYPH.FAILED aria-hidden="true" />
        <span className="min-w-0">{label}</span>
      </span>
      {said}
      {acts.map((act) => (
        <span key={act.label} className="contents">
          <span aria-hidden="true">{SEPARATOR}</span>
          <TextButton lines={TEXT_BUTTON_LINES.WHOLE} onClick={act.onPress}>
            {act.label}
          </TextButton>
        </span>
      ))}
    </div>
  );
}
