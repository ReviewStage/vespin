import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import {
  WORKING_LABEL_LOOK,
  WORKING_LABEL_STATE,
  WorkingLabel,
} from "../working-label/working-label.js";
import { WorkingMark } from "../working-mark/working-mark.js";

const LEAD_ROW = "flex items-start gap-ui-12";

const QUIET_ROW = "flex min-w-0 items-center";

const LEAD_SLOT =
  "flex h-lh w-ui-16 flex-none items-center justify-center text-label text-muted-foreground";

export function WaitingLine({
  quiet = false,
  done = false,
  children,
}: {
  quiet?: boolean | undefined;
  done?: boolean | undefined;
  children: string;
}): React.JSX.Element {
  const state = done ? WORKING_LABEL_STATE.DONE : WORKING_LABEL_STATE.WORKING;

  return quiet ? (
    <div className={`ui-waiting-line ${QUIET_ROW}`} role="status">
      <WorkingLabel look={WORKING_LABEL_LOOK.PILL} state={state}>
        {children}
      </WorkingLabel>
    </div>
  ) : (
    <div className={`ui-waiting-line ${LEAD_ROW}`} role="status">
      <span className={LEAD_SLOT}>
        <WorkingMark done={done} />
      </span>
      <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.LABEL} tone={TEXT_TONE.MUTED}>
        <WorkingLabel marked={false} state={state}>
          {children}
        </WorkingLabel>
      </Text>
    </div>
  );
}
