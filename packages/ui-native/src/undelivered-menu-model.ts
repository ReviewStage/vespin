import { UNDELIVERED_WORDS } from "@repo/features/inbox-undelivered";
import { VERB } from "@repo/features/words";
import { GLYPH } from "./glyph.js";
import type { HeldAct } from "./held-menu.js";

export type UndeliveredLine = {
  readonly why: string;
  readonly newThread: boolean;
  readonly onRetry?: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
};

export function undeliveredMenu(
  line: UndeliveredLine,
  messageActs: readonly HeldAct[],
): readonly (readonly HeldAct[])[] {
  const { onRetry, onEdit, onDelete } = line;

  const resend: readonly HeldAct[] = [
    ...(onRetry === undefined
      ? []
      : [{ label: VERB.TRY_AGAIN, symbol: GLYPH.RETRY, onPress: onRetry }]),
    ...(onEdit === undefined
      ? []
      : [{ label: UNDELIVERED_WORDS.EDIT, symbol: GLYPH.EDIT_MESSAGE, onPress: onEdit }]),
  ];

  const remove: readonly HeldAct[] =
    onDelete === undefined
      ? []
      : [
          {
            label: UNDELIVERED_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            destructive: true,
            onPress: onDelete,
          },
        ];

  return [resend, messageActs, remove].filter((group) => group.length > 0);
}
