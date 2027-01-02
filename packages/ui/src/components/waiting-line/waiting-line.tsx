import { SPINNER_MEANS, SPINNER_SIZE, Spinner } from "../spinner/spinner.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

const LEAD_ROW = "flex items-start gap-ui-12";

const QUIET_ROW = "-ms-settings-row-waiting-outdent flex items-center gap-ui-12";

const SLOT = "flex h-lh flex-none items-center justify-center text-label";

const LEAD_SLOT = `${SLOT} w-ui-16`;

const QUIET_SLOT = `${SLOT} w-settings-row-mark`;

const LEAD_WORDS = "flex min-w-0 flex-1 flex-col gap-control-gap";

export function WaitingLine({
  quiet = false,
  children,
}: {
  quiet?: boolean | undefined;
  children: string;
}): React.JSX.Element {
  return (
    <div className={`ui-waiting-line ${quiet ? QUIET_ROW : LEAD_ROW}`}>
      <span className={quiet ? QUIET_SLOT : LEAD_SLOT}>
        <Spinner
          label={children}
          size={SPINNER_SIZE.INLINE}
          delay={false}
          means={SPINNER_MEANS.PROGRESS}
        />
      </span>
      <div className={LEAD_WORDS}>
        <Text
          as={TEXT_ELEMENT.DIV}
          variant={quiet ? TEXT_VARIANT.CAPTION : TEXT_VARIANT.LABEL}
          tone={quiet ? TEXT_TONE.MUTED : TEXT_TONE.DEFAULT}
          aria-hidden="true"
        >
          {children}
        </Text>
      </div>
    </div>
  );
}
