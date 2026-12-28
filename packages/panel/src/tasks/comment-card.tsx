import { BUTTON_SIZE, CommentThread, IconButton, Tooltip } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ComponentProps } from "react";

const CARD_WORDS = { TITLE: "Comment", CLOSE: "Close" } as const;

export function CommentCard({
  actions,
  onClose,
  held = false,
  ...thread
}: Omit<ComponentProps<typeof CommentThread>, "title"> & {
  onClose?: (() => void) | undefined;
  held?: boolean | undefined;
}): React.JSX.Element {
  return (
    <CommentThread
      {...thread}
      title={CARD_WORDS.TITLE}
      actions={
        <>
          {actions}
          {onClose === undefined ? null : (
            <Tooltip label={CARD_WORDS.CLOSE} fixedCopy>
              <IconButton
                size={BUTTON_SIZE.COMPACT}
                icon={<GLYPH.CLOSE />}
                label={CARD_WORDS.CLOSE}
                disabled={held}
                onClick={onClose}
              />
            </Tooltip>
          )}
        </>
      }
    />
  );
}
