import { VERB } from "@repo/features/words";
import { RetryIcon } from "../../icons/lucide-glyphs.js";
import { FoldingButton } from "../folding-button/folding-button.js";

export function RetryButton({
  onRetry,
  name,
  disabled,
}: {
  onRetry: () => void;
  name?: string | undefined;
  disabled?: boolean | undefined;
}): React.JSX.Element {
  return (
    <FoldingButton
      label={VERB.TRY_AGAIN}
      name={name}
      icon={<RetryIcon />}
      turns
      disabled={disabled}
      onClick={onRetry}
    />
  );
}
