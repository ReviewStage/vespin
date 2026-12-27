import { ENTITY_KIND } from "@repo/features/entity-kind";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { NAV_CURRENT, type NavCount, NavItem, Shortcut } from "@repo/ui";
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
      aria-keyshortcuts={commandKeys(APP_COMMAND.INBOX).aria}
      shortcut={<Shortcut keys={commandKeys(APP_COMMAND.INBOX)} />}
      disabled={disabled}
      onClick={onOpen}
      onOpenInTab={onOpenInTab}
    >
      Inbox
    </NavItem>
  );
}
