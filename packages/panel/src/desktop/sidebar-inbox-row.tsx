import { ENTITY_KIND } from "@repo/features/entity-kind";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import { commandKeyshortcuts, NAV_CURRENT, type NavCount, NavItem, Shortcut } from "@repo/ui";
import { EntityGlyph } from "../entities/entity-glyph.js";

export function SidebarInboxRow({
  count,
  unread,
  current,
  disabled,
  onOpen,
  onOpenInTab,
}: {
  count: NavCount;
  unread: boolean;
  current: boolean;
  disabled: boolean;
  onOpen: () => void;
  onOpenInTab: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <NavItem
      icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />}
      current={current ? NAV_CURRENT.PAGE : undefined}
      count={count}
      unread={unread}
      aria-label={unread ? "Inbox, unread" : undefined}
      aria-keyshortcuts={commandKeyshortcuts(APP_COMMAND.INBOX)}
      shortcut={<Shortcut chord={APP_SHORTCUTS[APP_COMMAND.INBOX].chord} />}
      disabled={disabled}
      onClick={onOpen}
      onOpenInTab={onOpenInTab}
    >
      Inbox
    </NavItem>
  );
}
