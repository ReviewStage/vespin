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
  type DatePickerOpening,
  useDatePicker,
} from "./date-picker.js";
import { useInboxPresses } from "./inbox-writes.js";

export const REMIND_ME = REMIND_WORDS.REMIND_ME;

const REMIND_MOMENT: DatePickerMoment = {
  title: REMIND_WORDS.REMIND_ME,
  verb: REMIND_WORDS.REMIND_ME,
};

const PICKED = { NONE: "none", PAST: "past", AT: "at" } as const;

type Picked =
  | { readonly kind: typeof PICKED.NONE | typeof PICKED.PAST }
  | { readonly kind: typeof PICKED.AT; readonly at: number };

function pickedInstant(picked: DatePicked, now: number): Picked {
  if (picked.how !== DATE_PICKER_CLOSE.CONFIRM || picked.date === undefined) {
    return { kind: PICKED.NONE };
  }

  const at = Date.parse(picked.date.start);

  if (Number.isNaN(at)) return { kind: PICKED.NONE };

  return at <= now ? { kind: PICKED.PAST } : { kind: PICKED.AT, at };
}

export interface RemindSaying {
  readonly quiet: boolean;
}

const QUIET: RemindSaying = { quiet: true };

export type InboxReminder = (
  item: InboxFields,
  until: number | null,
  saying?: RemindSaying,
  messageId?: string,
) => Promise<Kept>;

export interface RemindDoors {
  readonly onRemind: InboxReminder;
  readonly onPick?: ((item: InboxFields) => void) | undefined;
}

function timeActions(onAt: (at: number) => void): MenuAction[] {
  const now = Date.now();

  return REMIND_TIMES.map((time) => ({
    label: time.label,
    detail: remindWords(time.at(now), now),
    onSelect: () => onAt(time.at(Date.now())),
  }));
}

function clearReminderActions(item: InboxFields, onRemind: InboxReminder): MenuAction[] {
  return hasReminder(item)
    ? [{ label: REMIND_WORDS.CLEAR, icon: <InboxIcon />, onSelect: () => onRemind(item, null) }]
    : [];
}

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

export interface MessageRemind {
  readonly holds: boolean;
  readonly at?: number | undefined;
  readonly onRemind: (until: number | null) => void;
  readonly onRemoveDue?: (() => void) | undefined;
}

export function removeDueEntries(onRemoveDue: (() => void) | undefined): MenuAction[] {
  return onRemoveDue === undefined
    ? []
    : [{ label: REMIND_WORDS.REMOVE, icon: <InboxIcon />, onSelect: onRemoveDue }];
}

function removeDueActions({ holds, onRemoveDue }: MessageRemind): MenuAction[] {
  return holds ? [] : removeDueEntries(onRemoveDue);
}

function pickAction(onPick: (() => void) | undefined): MenuAction[] {
  return onPick === undefined
    ? []
    : [{ label: REMIND_WORDS.PICK, icon: <GLYPH.TIME />, onSelect: onPick }];
}

export function messageRemindEntries(remind: MessageRemind, onPick?: () => void): MenuEntry[] {
  const { holds, onRemind } = remind;

  const times: MenuEntry = {
    label: holds ? REMIND_WORDS.CHANGE : REMIND_WORDS.ABOUT_THIS,
    icon: <GLYPH.TIME />,
    items: [...timeActions((at) => onRemind(at)), ...pickAction(onPick)],
  };

  if (!holds) return [times, ...removeDueActions(remind)];

  return [
    times,
    { label: REMIND_WORDS.REMOVE, icon: <InboxIcon />, onSelect: () => onRemind(null) },
  ];
}

export function messageRemindGroups(remind: MessageRemind, onPick?: () => void): MenuEntry[][] {
  const { holds, onRemind } = remind;
  const times = [...timeActions((at) => onRemind(at)), ...pickAction(onPick)];
  const removeDue = removeDueActions(remind);

  if (!holds) return removeDue.length === 0 ? [times] : [times, removeDue];

  return [
    times,
    [{ label: REMIND_WORDS.REMOVE, icon: <InboxIcon />, onSelect: () => onRemind(null) }],
  ];
}

export interface MessageReminding {
  readonly remind: MessageRemind | undefined;
  readonly reminded: boolean;
  readonly remindedAt?: number | undefined;
  readonly onRemoveReminder?: (() => void) | undefined;
}

export const NOT_REMINDING: MessageReminding = { remind: undefined, reminded: false };

export function messageReminding(
  messageId: string,
  standing: MessageReminder | undefined,
  onRemind: (until: number | null, messageId: string) => void,
  onRemoveDue?: (() => void) | undefined,
): MessageReminding {
  const holds = standing?.messageId === messageId;
  const reminded = holds && standing?.due === true;

  return {
    remind: {
      holds,
      at: holds ? standing?.at : undefined,
      onRemind: (until) => onRemind(until, messageId),
      onRemoveDue,
    },
    reminded,
    remindedAt: reminded ? standing?.at : undefined,
    onRemoveReminder: reminded ? () => onRemind(null, messageId) : undefined,
  };
}

export type InboxRemindMany = (items: readonly InboxFields[], until: number | null) => void;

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

interface RemindPicker {
  readonly popover: React.ReactNode;
  readonly pick: (
    at: DatePickerOpening["at"],
    onAt: (at: number) => void,
    standing?: number,
  ) => void;
}

export function useRemindPicker(room: RefObject<HTMLElement | null>): RemindPicker {
  const picker = useDatePicker(room);
  const toast = useToast();
  const { open } = picker;

  const pick = useCallback(
    (anchor: DatePickerOpening["at"], onAt: (at: number) => void, standing?: number) => {
      const now = Date.now();

      open({
        at: anchor,
        date: {
          start: remindMoment(
            standing !== undefined && standing > now ? standing : remindPickOpensAt(now),
          ),
        },
        moment: REMIND_MOMENT,
        onClose: (picked) => {
          const named = pickedInstant(picked, Date.now());

          if (named.kind === PICKED.AT) onAt(named.at);

          if (named.kind === PICKED.PAST)
            toast({
              replayUnmasked: true,
              words: REMIND_WORDS.PAST,
              tone: STATUS_TONE.ATTENTION,
            });
        },
      });
    },
    [open, toast],
  );

  return { popover: picker.popover, pick };
}

type UseInboxRemindingResult = {
  readonly popover: React.ReactNode;
  readonly onPick: (item: InboxFields, onAt?: (at: number) => void) => void;
};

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
  const { popover: pickerPopover, pick } = useRemindPicker(room);
  const menu = useMenu(active);

  const onPick = useCallback(
    (item: InboxFields, onAt?: (at: number) => void) => {
      const row = rowOf(item.id) ?? (onAt === undefined ? undefined : (room.current ?? undefined));

      if (row === undefined || onRemind === undefined) return;
      pick(
        row,
        onAt ?? ((at) => onRemind(item, at)),
        onAt === undefined ? item.remindAt : undefined,
      );
    },
    [rowOf, room, onRemind, pick],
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
      {pickerPopover}
    </>
  );

  return { popover, onPick };
}
