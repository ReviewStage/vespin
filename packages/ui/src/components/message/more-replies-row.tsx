import { LINE_BUTTON_LOOK, LineButton } from "../line-button/line-button.js";
import { BusyLabel } from "../spinner/spinner.js";

export function MoreRepliesRow({
  words,
  onOpen,
  busy = false,
  busyLabel,
}: {
  words: string;
  onOpen: () => void;
  busy?: boolean | undefined;
  busyLabel: string;
}): React.JSX.Element {
  return (
    <LineButton
      look={LINE_BUTTON_LOOK.REPLIES}
      aria-label={busy ? busyLabel : undefined}
      onClick={() => {
        if (!busy) onOpen();
      }}
    >
      <BusyLabel busy={busy} label={busyLabel}>
        {words}
      </BusyLabel>
    </LineButton>
  );
}
