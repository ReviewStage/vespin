import { SPINNER_MEANS, SPINNER_SIZE, Spinner } from "../spinner/spinner.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

const LEAD_ROW = "flex items-start gap-ui-12";

const QUIET_ROW = "flex items-center gap-icon-gap text-muted-foreground";

const LEAD_SLOT = "flex h-lh w-ui-16 flex-none items-center justify-center text-label";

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
      <span className={LEAD_SLOT}>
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
