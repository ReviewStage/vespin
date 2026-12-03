/**
 * retry-button.tsx -- the one way a failure offers itself again: a turning arrow and "Try again" on a quiet folding button.
 *
 * A failure's words read as a sentence of their own and the retry stands
 * beside or after them, never as a link inside the sentence, the way Cursor
 * and Codex draw a failed load. A row that is itself the button, "Show older
 * versions" turned failure, cannot hold a second one, so it draws
 * `RetryRowLabel` instead, and its own press is the retry. Its arrow is
 * `ErrorState`'s own (`RetryIcon`), turning once as it is pressed; its words
 * fold away where a bar short of room folds them (`FoldingButton`), leaving
 * the glyph, named still, whose hint then says the words.
 */

import { VERB } from "@repo/features/words";
import { RetryIcon } from "../../icons/lucide-glyphs.js";
import { FoldingButton } from "../folding-button/folding-button.js";

/** The retry beside a failure's words; `name` is its accessible name where several stand together, one to a file. */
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
