import { SHOW_LESS_WORDS, SHOW_MORE_WORDS } from "@repo/features/words";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";

export function WordsFold({
  folded,
  controls,
  onToggle,
}: {
  folded: boolean;
  controls: string;
  onToggle: () => void;
}): React.JSX.Element {
  return (
    <span className="ui-words-fold text-caption">
      <TextButton
        tone={TEXT_BUTTON_TONE.ACCENT}
        aria-expanded={!folded}
        aria-controls={controls}
        onClick={onToggle}
      >
        <ReplayUnmask>{folded ? SHOW_MORE_WORDS : SHOW_LESS_WORDS}</ReplayUnmask>
      </TextButton>
    </span>
  );
}
