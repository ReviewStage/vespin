import type { InboxFields } from "@repo/features/inbox-digest";
import { isUnread } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import { useLinkItems, useOpenInTab } from "../copy-link-item.js";
import type { MenuAction, MenuEntry } from "../desktop/action-menu.js";
import {
  SHORTCUT_SUBJECT,
  type ShortcutSubject,
  shortcutSubject,
  useShortcutTargetOn,
} from "../shortcut-target.js";
import { type InboxResolver, resolveAction } from "./inbox-close.js";
import { type RemindDoors, remindEntries } from "./inbox-remind.js";
import { markReadItem } from "./task-menu-items.js";

export const INBOX_ITEM_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.TOGGLE_READ,
  APP_COMMAND.REMIND_ME,
  APP_COMMAND.RESOLVE,
];

export function inboxItemSubject(itemId: string): ShortcutSubject {
  return shortcutSubject(SHORTCUT_SUBJECT.INBOX_ITEM, itemId);
}

interface InboxItemDoors<Item extends InboxFields> {
  readonly onMark: ((item: Item, unread: boolean) => void) | undefined;
  readonly onResolve: InboxResolver | undefined;
  readonly remind?: RemindDoors | undefined;
}

interface InboxItemActions {
  readonly groups: (
    lead?: readonly MenuAction[][],
    trail?: readonly MenuAction[][],
  ) => MenuEntry[][];
  readonly openInTab: (() => void) | undefined;
}

function inboxItemPlace(item: InboxFields): LinkDestination {
  return { kind: LINK_DESTINATION.INBOX_ITEM, itemId: item.id };
}

export function useInboxItemActions<Item extends InboxFields>(
  item: Item,
  doors: InboxItemDoors<Item>,
): InboxItemActions {
  const { onMark, onResolve, remind } = doors;
  const subject = inboxItemSubject(item.id);
  useShortcutTargetOn(subject);

  const read =
    onMark === undefined
      ? undefined
      : markReadItem({ unread: isUnread(item), onMark: (unread) => onMark(item, unread) }, subject);

  const links = useLinkItems()(inboxItemPlace(item));
  const openInTab = useOpenInTab()(inboxItemPlace(item));
  const resolve = resolveAction([item], onResolve, subject);

  const groups = (lead: readonly MenuAction[][] = [], trail: readonly MenuAction[][] = []) =>
    [
      ...lead,
      links,
      [
        ...(read === undefined ? [] : [read]),
        ...(remind === undefined ? [] : remindEntries(item, remind, subject)),
        ...(resolve === undefined ? [] : [resolve]),
      ],
      ...trail,
    ].filter((group) => group.length > 0);

  return { groups, openInTab };
}
