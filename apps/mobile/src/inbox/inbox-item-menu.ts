import { INBOX_READ_MARK } from "@repo/features/inbox-list-model";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import { type BarMenuAction, GLYPH } from "@repo/ui-native";

export function inboxItemMenu({
  unread,
  onCopyLink,
  onMark,
}: {
  readonly unread: boolean;
  readonly onCopyLink: () => void;
  readonly onMark: (unread: boolean) => void;
}) {
  return {
    copyLink: {
      label: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
      symbol: GLYPH.LINK,
      onPress: onCopyLink,
    },
    mark: {
      label: unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
      symbol: unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
      onPress: () => onMark(!unread),
    },
  } as const satisfies Record<string, BarMenuAction>;
}
