import type { InboxFields } from "@repo/features/inbox-digest";
import type { MessageReminder } from "@repo/features/inbox-feed-model";
import { hasReminder } from "@repo/features/inbox-list-model";
import {
  REMIND_TIMES,
  REMIND_WORDS,
  remindMoment,
  remindPickOpensAt,
  remindWords,
} from "@repo/features/inbox-remind-times";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { dropBelowStart, STATUS_TONE, useMenu } from "@repo/ui";
import { GLYPH, InboxIcon } from "@repo/ui/icons";
import { type RefObject, useCallback } from "react";
import type { Kept } from "../act.js";
import { useAppCommand } from "../app-commands.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "../desktop/action-menu.js";
import type { ShortcutSubject } from "../shortcut-target.js";
import { useToast } from "../toast.js";
import { inboxItemChip } from "../toast-chip.js";
import {
  DATE_PICKER_CLOSE,
  type DatePicked,
  type DatePickerMoment,
  useDatePicker,
} from "./date-picker.js";
import { useInboxPresses } from "./inbox-writes.js";

/**
 * inbox-remind.tsx -- setting a reminder on an Inbox item: the times its menus offer, the menu H opens on the chosen row, and the date picker for a time of the reader's own.
 *
 * A reminder takes an item out of the reader's Inbox until a time they pick:
 * in an hour, tomorrow at 9 AM, next Monday at 9 AM, or a day and time
 * picked in the date picker a date mention opens (`date-picker.tsx`), asked
 * there for one moment, opening on tomorrow at 9 AM, which only its Remind
 * me confirms. The item's row offers them in a
 * Remind me submenu, and H opens them on the chosen row; an item with a
 * reminder already offers Remove reminder at the submenu's foot, as Mail's
 * Remind Me does, the row saying when it comes due rather than the menu.
 * The times and their words are `@repo/features/inbox-remind-times`, which
 * the iOS app's Remind me sheet offers too. Several items chosen together
 * are offered the same times, set on every one, and Remove reminders where
 * any holds one, answered by one toast whose
 * Undo, as ⌘Z, puts each back as it stood. A message of a thread offers
 * its own (`messageRemindEntries`): Remind me about this sets the thread's
 * one reminder on it, and the message it stands on offers Change reminder
 * and Remove reminder. What a reminder does to the item, and
 * how it comes back, is `inbox-model.ts`'s `inboxAtNow`.
 */

/** What the act that sets a reminder is called, wherever it stands. */
export const REMIND_ME = REMIND_WORDS.REMIND_ME;

/** The picker asked for one moment: titled as the menu is, confirmed by Remind me. */
const REMIND_MOMENT: DatePickerMoment = {
  title: REMIND_WORDS.REMIND_ME,
  verb: REMIND_WORDS.REMIND_ME,
};

/** What a pick names: nothing, where the picker closed without its Remind me or holds no date; a time not ahead of now; or the instant to be reminded at. */
const PICKED = { NONE: "none", PAST: "past", AT: "at" } as const;

type Picked =
  | { readonly kind: typeof PICKED.NONE | typeof PICKED.PAST }
  | { readonly kind: typeof PICKED.AT; readonly at: number };

/** What a pick names at `now`. Note that a picker closed any way but its Remind me names nothing, since only the act confirms a time. */
function pickedInstant(picked: DatePicked, now: number): Picked {
  if (picked.how !== DATE_PICKER_CLOSE.CONFIRM || picked.date === undefined) {
    return { kind: PICKED.NONE };
  }

  const at = Date.parse(picked.date.start);

  if (Number.isNaN(at)) return { kind: PICKED.NONE };

  return at <= now ? { kind: PICKED.PAST } : { kind: PICKED.AT, at };
}

/** How a reminder set says so: by its own toast, or quietly where its caller answers several at once. */
export interface RemindSaying {
  readonly quiet: boolean;
}

/** A reminder set among several, which their caller answers with one toast. */
const QUIET: RemindSaying = { quiet: true };

/** How an item's reminder is set: for an instant, on one of its thread's messages or on the item as a whole, or cleared where it is null; answers whether the service took it. */
export type InboxReminder = (
  item: InboxFields,
  until: number | null,
  saying?: RemindSaying,
  /** The message of the item's thread it is set on; none to set it on the item as a whole. */
  messageId?: string,
) => Promise<Kept>;

/** What a Remind me menu acts through: the reminder, and the date picker for a time of the reader's own, where the menu's surface holds one. */
export interface RemindDoors {
  readonly onRemind: InboxReminder;
  readonly onPick?: ((item: InboxFields) => void) | undefined;
}

/** The times a menu offers, each saying when it comes due, set through `onAt` as it is chosen. */
function timeActions(onAt: (at: number) => void): MenuAction[] {
  const now = Date.now();

  return REMIND_TIMES.map((time) => ({
    label: time.label,
    detail: remindWords(time.at(now), now),
    onSelect: () => onAt(time.at(Date.now())),
  }));
}

/** Remove reminder, on an item with a reminder already; nothing on one without. */
function clearReminderActions(item: InboxFields, onRemind: InboxReminder): MenuAction[] {
  return hasReminder(item)
    ? [{ label: REMIND_WORDS.CLEAR, icon: <InboxIcon />, onSelect: () => onRemind(item, null) }]
    : [];
}

/**
 * An item's menu's reminder entry: Remind me, a submenu of the times and,
 * where the menu's surface holds a picker, a time of the reader's own,
 * printing H where H sets `subject`'s, on any item, open or settled, as H
 * sets a reminder on any; and at its foot Remove reminder, on an item with a
 * reminder already, whose time its row says (`InboxItemMarks`).
 */
export function remindEntries(
  item: InboxFields,
  doors: RemindDoors,
  subject: ShortcutSubject,
): MenuEntry[] {
  const { onPick, onRemind } = doors;

  const pick: MenuAction[] =
    onPick === undefined
      ? []
      : [{ label: REMIND_WORDS.PICK, icon: <GLYPH.TIME />, onSelect: () => onPick(item) }];

  const remind: MenuEntry = {
    label: REMIND_WORDS.REMIND_ME,
    icon: <GLYPH.TIME />,
    items: [
      ...timeActions((at) => onRemind(item, at)),
      ...pick,
      ...clearReminderActions(item, onRemind),
    ],
    command: APP_COMMAND.REMIND_ME,
    subject,
  };

  return [remind];
}

/** A message's own reminder offer: whether its thread's one reminder stands on it, and the act that sets it there for an instant, moving it from any other message, or removes it where `until` is null; and, where the card it stands in needs the reader for a reminder come due, the act that removes every such reminder of the card (`onRemoveDue`). */
export interface MessageRemind {
  readonly holds: boolean;
  readonly onRemind: (until: number | null) => void;
  /** Removes the reminders of the message's card that came due, wherever they stand; none where none came due. */
  readonly onRemoveDue?: (() => void) | undefined;
}

/** Remove reminder, removing the reminders of a card that came due (`onRemoveDue`); nothing where none came due. */
export function removeDueEntries(onRemoveDue: (() => void) | undefined): MenuAction[] {
  return onRemoveDue === undefined
    ? []
    : [{ label: REMIND_WORDS.REMOVE, icon: <InboxIcon />, onSelect: onRemoveDue }];
}

/** Remove reminder on a message the thread's reminder does not stand on, where its card's reminder came due, so a card whose whole reminder came due is cleared from any of its messages. */
function removeDueActions({ holds, onRemoveDue }: MessageRemind): MenuAction[] {
  return holds ? [] : removeDueEntries(onRemoveDue);
}

/**
 * A message's menu's reminder entries (`MessageRemind`): Remind me about
 * this, a submenu of the times, on a message the thread's reminder does not
 * stand on, which sets it there, and Remove reminder beside it where its
 * card's reminder came due; on the one it stands on, Change reminder, the
 * same times, and Remove reminder beside it, as a channel's message offers
 * its own reminder.
 */
export function messageRemindEntries(remind: MessageRemind): MenuEntry[] {
  const { holds, onRemind } = remind;

  const times: MenuEntry = {
    label: holds ? REMIND_WORDS.CHANGE : REMIND_WORDS.ABOUT_THIS,
    icon: <GLYPH.TIME />,
    items: timeActions((at) => onRemind(at)),
  };

  if (!holds) return [times, ...removeDueActions(remind)];

  return [
    times,
    { label: REMIND_WORDS.REMOVE, icon: <InboxIcon />, onSelect: () => onRemind(null) },
  ];
}

/**
 * The menu a message's bar's reminder press opens (`MessageRemind`): the
 * times, which set the thread's reminder on the message, and on the message
 * it stands on Remove reminder at their foot, as the right-click's Change
 * reminder offers them (`messageRemindEntries`), and on any other of a card
 * whose reminder came due too.
 */
export function messageRemindGroups(remind: MessageRemind): MenuEntry[][] {
  const { holds, onRemind } = remind;
  const times = timeActions((at) => onRemind(at));
  const removeDue = removeDueActions(remind);

  if (!holds) return removeDue.length === 0 ? [times] : [times, removeDue];

  return [
    times,
    [{ label: REMIND_WORDS.REMOVE, icon: <InboxIcon />, onSelect: () => onRemind(null) }],
  ];
}

/** A message's reminder offer (`MessageRemind`), none where it offers none, whether its thread's reminder came due on it, which marks it, and when that reminder was for, which the mark says where known. */
export interface MessageReminding {
  readonly remind: MessageRemind | undefined;
  readonly reminded: boolean;
  readonly remindedAt?: number | undefined;
  /** Removes the reminder that came due on it, which its mark's × presses; none where none came due there. */
  readonly onRemoveReminder?: (() => void) | undefined;
}

/** A message that offers no reminder of its own, such as one of a thread the reader's threads read does not carry. */
export const NOT_REMINDING: MessageReminding = { remind: undefined, reminded: false };

/** A message's reminder offer and mark, from where its thread's reminder stands (`standing`): Remind me about this, or Change and Remove on the message it stands on, sent through `onRemind`, and Remove reminder through `onRemoveDue` where its card's reminder came due; and whether it came due there. */
export function messageReminding(
  messageId: string,
  standing: MessageReminder | undefined,
  onRemind: (until: number | null, messageId: string) => void,
  onRemoveDue?: (() => void) | undefined,
): MessageReminding {
  const holds = standing?.messageId === messageId;
  const reminded = holds && standing?.due === true;

  return {
    remind: { holds, onRemind: (until) => onRemind(until, messageId), onRemoveDue },
    reminded,
    remindedAt: reminded ? standing?.at : undefined,
    onRemoveReminder: reminded ? () => onRemind(null, messageId) : undefined,
  };
}

/** Sets or clears the reminder of several items chosen together. */
export type InboxRemindMany = (items: readonly InboxFields[], until: number | null) => void;

/**
 * The Remind me menu of several items chosen together: the times, set on
 * every one; a time of the reader's own where the surface holds a picker;
 * and Remove reminders where any of them holds one.
 */
export function remindManyGroups(
  items: readonly InboxFields[],
  onRemindMany: InboxRemindMany,
  onPick: (() => void) | undefined,
): MenuAction[][] {
  return [
    timeActions((at) => onRemindMany(items, at)),
    onPick === undefined
      ? []
      : [{ label: REMIND_WORDS.PICK, icon: <GLYPH.TIME />, onSelect: onPick }],
    items.some(hasReminder)
      ? [
          {
            label: REMIND_WORDS.CLEAR_ALL,
            icon: <InboxIcon />,
            onSelect: () => onRemindMany(items, null),
          },
        ]
      : [],
  ].filter((group) => group.length > 0);
}

/**
 * Sets the reminder of several items at once, or clears it on those that
 * hold one, each quietly, and answers once the service did with one toast
 * whose Undo, as ⌘Z, puts back as it stood each item it took that still
 * holds what was set (`inbox-writes.ts`); a refusal is still each item's own
 * to say.
 */
export function useRemindMany(onRemind: InboxReminder | undefined): InboxRemindMany {
  const toast = useToast();
  const { remind } = useInboxPresses();

  return useCallback(
    (items, until) => {
      const touched = until === null ? items.filter(hasReminder) : items;

      if (onRemind === undefined || touched.length === 0) return;
      const pressed = remind(touched, until);

      const when = until === null ? undefined : remindWords(until, Date.now());
      const words = when === undefined ? REMIND_WORDS.CLEARED : `${REMIND_WORDS.SET} ${when}`;

      void Promise.all(touched.map((item) => onRemind(item, until, QUIET))).then((taken) => {
        const kept = new Set(
          touched.filter((_, at) => taken[at]?.kept === true).map(({ id }) => id),
        );

        if (kept.size === 0) return;
        const said = pressed.keep(words, (id) => kept.has(id));
        const chip = inboxItemChip(touched.filter(({ id }) => kept.has(id)));

        if (said === undefined) return;

        // Note that a reminder set on one item names it as a pill in the toast's sentence ("Reminder set for [item] tomorrow at 9:00 AM").
        toast(
          chip === undefined || when === undefined
            ? { ...said, glyph: GLYPH.TIME }
            : { ...said, glyph: GLYPH.TIME, words: REMIND_WORDS.SET, chip, afterChip: when },
        );
      });
    },
    [onRemind, remind, toast],
  );
}

type UseInboxRemindingResult = {
  readonly popover: React.ReactNode;
  readonly onPick: (item: InboxFields, onAt?: (at: number) => void) => void;
};

/**
 * Reminders from an Inbox's list: H opens the Remind me menu on the chosen
 * row while `active`, and Pick a date and time opens the date picker there,
 * drawn in `room`. `rowOf` finds the row an item is drawn in; an item whose
 * row is not drawn opens nothing. What it answers draws the menu and the
 * picker while either stands, and opens the picker for an item.
 */
export function useInboxReminding({
  room,
  rowOf,
  chosen,
  active,
  onRemind,
}: {
  room: RefObject<HTMLElement | null>;
  rowOf: (itemId: string) => HTMLElement | undefined;
  chosen: InboxFields | undefined;
  active: boolean;
  onRemind: InboxReminder | undefined;
}): UseInboxRemindingResult {
  const picker = useDatePicker(room);
  const toast = useToast();
  const menu = useMenu(active);
  const { open } = picker;

  // Note that the picker opens on the row of `item`, setting its reminder unless `onAt` takes the time picked, as several items chosen together do.
  const onPick = useCallback(
    (item: InboxFields, onAt?: (at: number) => void) => {
      // Note that a time for several items chosen hangs from the list's room where none of their rows is drawn.
      const row = rowOf(item.id) ?? (onAt === undefined ? undefined : (room.current ?? undefined));

      if (row === undefined || onRemind === undefined) return;
      open({
        at: row,
        date: { start: remindMoment(remindPickOpensAt(Date.now())) },
        moment: REMIND_MOMENT,
        onClose: (picked) => {
          const named = pickedInstant(picked, Date.now());

          if (named.kind === PICKED.AT) (onAt ?? ((at) => onRemind(item, at)))(named.at);

          if (named.kind === PICKED.PAST)
            toast({
              replayUnmasked: true,
              words: REMIND_WORDS.PAST,
              tone: STATUS_TONE.ATTENTION,
            });
        },
      });
    },
    [rowOf, onRemind, open, toast],
  );

  const { show } = menu;
  useAppCommand(
    APP_COMMAND.REMIND_ME,
    active && chosen !== undefined && onRemind !== undefined
      ? () => {
          const row = rowOf(chosen.id);

          if (row !== undefined) show(dropBelowStart(row), row);
        }
      : undefined,
  );

  const groups =
    chosen === undefined || onRemind === undefined
      ? []
      : [
          timeActions((at) => onRemind(chosen, at)),
          [{ label: REMIND_WORDS.PICK, icon: <GLYPH.TIME />, onSelect: () => onPick(chosen) }],
          clearReminderActions(chosen, onRemind),
        ].filter((group) => group.length > 0);

  const popover = (
    <>
      {menu.drawn === undefined || groups.length === 0 ? null : (
        <ActionMenu
          replayUnmasked
          label={REMIND_WORDS.REMIND_ME}
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
      {picker.popover}
    </>
  );

  return { popover, onPick };
}
