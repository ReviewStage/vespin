import {
  REMIND_TIMES,
  remindMoment,
  remindPickOpensAt,
  remindWords,
} from "@repo/features/inbox-remind-times";
import { LATER_WORDS } from "@repo/features/later-words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { dropBelowStart, STATUS_TONE, useMenu } from "@repo/ui";
import { GLYPH, InboxIcon } from "@repo/ui/icons";
import { type RefObject, useCallback } from "react";
import { useAppCommand } from "../app-commands.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "../desktop/action-menu.js";
import type { ShortcutSubject } from "../shortcut-target.js";
import { useToast } from "../toast.js";
import {
  DATE_PICKER_CLOSE,
  type DatePicked,
  type DatePickerMoment,
  type DatePickerOpening,
  useDatePicker,
} from "./date-picker.js";
import type { ItemLaters, LaterThread, MessageLater } from "./message-later.js";

const LATER_MOMENT: DatePickerMoment = {
  title: LATER_WORDS.LATER,
  verb: LATER_WORDS.LATER,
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

function timeActions(onLater: (until: number | null) => void): MenuAction[] {
  const now = Date.now();

  return [
    { label: LATER_WORDS.SET_ASIDE, onSelect: () => onLater(null) },
    ...REMIND_TIMES.map((time) => ({
      label: time.label,
      detail: remindWords(time.at(now), now),
      onSelect: () => onLater(time.at(Date.now())),
    })),
  ];
}

function pickAction(onPick: (() => void) | undefined): MenuAction[] {
  return onPick === undefined
    ? []
    : [{ label: LATER_WORDS.PICK, icon: <GLYPH.TIME />, onSelect: onPick }];
}

function removeAction(held: boolean, onRemove: () => void): MenuAction[] {
  return held ? [{ label: LATER_WORDS.REMOVE, icon: <InboxIcon />, onSelect: onRemove }] : [];
}

export function removeDueEntries(onRemoveDue: (() => void) | undefined): MenuAction[] {
  return removeAction(onRemoveDue !== undefined, () => onRemoveDue?.());
}

export function laterEntry(
  later: MessageLater,
  onPick: (() => void) | undefined,
  subject?: ShortcutSubject,
): MenuEntry {
  const items = [
    ...timeActions(later.onLater),
    ...pickAction(onPick),
    ...removeAction(later.held, later.onRemove),
  ];

  return subject === undefined
    ? { label: LATER_WORDS.LATER, icon: <GLYPH.TIME />, items }
    : {
        label: LATER_WORDS.LATER,
        icon: <GLYPH.TIME />,
        items,
        command: APP_COMMAND.REMIND_ME,
        subject,
      };
}

export function laterGroups(later: MessageLater, onPick: (() => void) | undefined): MenuAction[][] {
  return [
    [...timeActions(later.onLater), ...pickAction(onPick)],
    removeAction(later.held, later.onRemove),
  ].filter((group) => group.length > 0);
}

export function laterManyGroups(
  items: readonly LaterThread[],
  laters: ItemLaters,
  onPick: (() => void) | undefined,
): MenuAction[][] {
  const each = items.flatMap((item) => {
    const later = laters(item);

    return later === undefined ? [] : [later];
  });

  const held = each.filter((later) => later.held);

  return [
    [
      ...timeActions((until) => {
        for (const later of each) later.onLater(until);
      }),
      ...pickAction(onPick),
    ],
    removeAction(held.length > 0, () => {
      for (const later of held) later.onRemove();
    }),
  ].filter((group) => group.length > 0);
}

interface LaterPicker {
  readonly popover: React.ReactNode;
  readonly pick: (
    at: DatePickerOpening["at"],
    onAt: (at: number) => void,
    standing?: number,
  ) => void;
}

export function useLaterPicker(room: RefObject<HTMLElement | null>): LaterPicker {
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
        moment: LATER_MOMENT,
        onClose: (picked) => {
          const named = pickedInstant(picked, Date.now());

          if (named.kind === PICKED.AT) onAt(named.at);

          if (named.kind === PICKED.PAST)
            toast({
              replayUnmasked: true,
              words: LATER_WORDS.PAST,
              tone: STATUS_TONE.ATTENTION,
            });
        },
      });
    },
    [open, toast],
  );

  return { popover: picker.popover, pick };
}

type UseInboxLateringResult = {
  readonly popover: React.ReactNode;
  readonly onPick: (item: LaterThread, onAt?: (at: number) => void) => void;
};

export function useInboxLatering({
  room,
  rowOf,
  chosen,
  active,
  laters,
}: {
  room: RefObject<HTMLElement | null>;
  rowOf: (itemId: string) => HTMLElement | undefined;
  chosen: LaterThread | undefined;
  active: boolean;
  laters: ItemLaters | undefined;
}): UseInboxLateringResult {
  const { popover: pickerPopover, pick } = useLaterPicker(room);
  const menu = useMenu(active);

  const onPick = useCallback(
    (item: LaterThread, onAt?: (at: number) => void) => {
      const row = rowOf(item.id) ?? (onAt === undefined ? undefined : (room.current ?? undefined));
      const later = laters?.(item);

      if (row === undefined || (onAt === undefined && later === undefined)) return;
      pick(row, onAt ?? ((at) => later?.onLater(at)), onAt === undefined ? later?.at : undefined);
    },
    [rowOf, room, laters, pick],
  );

  const chosenLater = chosen === undefined ? undefined : laters?.(chosen);
  const { show } = menu;
  useAppCommand(
    APP_COMMAND.REMIND_ME,
    active && chosen !== undefined && chosenLater !== undefined
      ? () => {
          const row = rowOf(chosen.id);

          if (row !== undefined) show(dropBelowStart(row), row);
        }
      : undefined,
  );

  const groups =
    chosen === undefined || chosenLater === undefined
      ? []
      : laterGroups(chosenLater, () => onPick(chosen));

  const popover = (
    <>
      {menu.drawn === undefined || groups.length === 0 ? null : (
        <ActionMenu
          replayUnmasked
          label={LATER_WORDS.LATER}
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
