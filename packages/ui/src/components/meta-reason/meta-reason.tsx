/**
 * meta-reason.tsx -- why something stands where it does, said after the meta words it follows: a muted separator, then the reason, in the attention ink where it needs the reader and the muted ink otherwise.
 *
 * An Inbox card's head says why it needs the reader after its place's name
 * ("Teammate invitations · Asked you"), and a Manager thread's summary says
 * where its ask stands after its count ("2 replies · Asked you", "1 reply ·
 * Answered"). Both say it here, in words alone: no pill and no dot, the
 * attention ink and the emphasis weight telling a reason that needs the
 * reader from one that does not.
 *
 * It is drawn in the Tailwind theme's utilities.
 */

import { STATUS_TONE } from "../../status-tone.js";

/** The inks a reason may stand in: the attention ink where it needs the reader, the muted ink otherwise. */
export type MetaReasonTone = typeof STATUS_TONE.ATTENTION | typeof STATUS_TONE.NEUTRAL;

/** Where something stands, as its meta line says it after its own words: the reason, and whether it needs the reader. */
export interface MetaReasonValue {
  readonly words: string;
  readonly tone: MetaReasonTone;
}

/** A reason's words in their tone's ink, the attention one in the emphasis weight. */
const REASON_INK = {
  [STATUS_TONE.ATTENTION]: "font-ui-semibold text-attention",
  [STATUS_TONE.NEUTRAL]: "text-muted-foreground",
} as const satisfies Record<MetaReasonTone, string>;

/** `reason`'s words after a muted separator, in its tone's ink, at the caption's size. */
export function MetaReason({ reason }: { reason: MetaReasonValue }): React.JSX.Element {
  return (
    <span className="ui-meta-reason inline-flex min-w-0 flex-none items-center gap-icon-gap-compact text-caption">
      <span className="text-muted-foreground" aria-hidden="true">
        ·
      </span>
      <span className={REASON_INK[reason.tone]}>{reason.words}</span>
    </span>
  );
}
