import { SHOW_LESS } from "../../action-words.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";

const SHOW_MORE = "Show more";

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
        {folded ? SHOW_MORE : SHOW_LESS}
      </TextButton>
    </span>
  );
}
