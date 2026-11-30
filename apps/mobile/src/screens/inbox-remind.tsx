// inbox-remind.tsx -- Remind me on an Inbox thread, on several chosen at once, on a Manager's chat thread, or on one message of either: the menu a row's swipe, its long press, the thread's ⋯ menu, a feed card's head, a feed message's long press, or the Inbox's Select mode opens, offering the panel's times, and the sheet its "Pick a date and time…" opens.

import type { InboxFields } from "@repo/features/inbox-digest";
import { hasReminder } from "@repo/features/inbox-list-model";
import {
  REMIND_TIMES,
  REMIND_WORDS,
  remindPickOpensAt,
  remindWords,
} from "@repo/features/inbox-remind-times";
import { ACT_KIND } from "@repo/host/acts";
import {
  type BarMenu,
  GLYPH,
  type Glyph,
  RemindPickSheet,
  ROW_ACTION_TONE,
  type RowAction,
  type RowSubmenu,
  useToday,
} from "@repo/ui-native";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

/** What Remind me is called and drawn with, wherever it stands: a row's swipe and long press, a thread's ⋯ menu, and Select mode's bar. */
export const REMIND_ME = { label: REMIND_WORDS.REMIND_ME, symbol: GLYPH.TIME } as const;

/** What a chat thread's reminder that did not go says, as the panel's feed says it. */
const REMIND_REFUSED = "The reminder wasn't set.";

/** Each offered time's glyph, so the times' words start where Pick a time's and Clear's do in the one menu, as Mail's Remind Me glyphs each of its times. */
const REMIND_TIME_GLYPH: ReadonlyMap<string, Glyph> = new Map([
  [REMIND_WORDS.IN_AN_HOUR, GLYPH.WAIT],
  [REMIND_WORDS.TOMORROW, GLYPH.TOMORROW],
  [REMIND_WORDS.NEXT_WEEK, GLYPH.DATE],
]);

/** Remind me as one menu every place draws: a row's swipe and long press take it as a submenu, a bar as its menu. */
export type RemindMenu = RowSubmenu & BarMenu & { readonly actions: readonly RowAction[] };

type UseRemindResult = {
  /** Remind me's menu on the threads given, calling `after` once a time is sent, such as Select mode letting go. */
  readonly menu: (items: readonly InboxFields[], after?: () => void) => RemindMenu;
  /** Remind me's menu on one thread, as a row offers it; the same function from draw to draw. */
  readonly itemMenu: (item: InboxFields) => RemindMenu;
  /** Remind me's menu on one of a Manager's chat threads, by its Manager and its root, with Clear where `remindAt` names a reminder ahead, as a feed card's head offers it. */
  readonly threadMenu: (thread: ChatThreadReminder) => RemindMenu;
  /** Remind me about this on one message of a thread, as a feed message's long press offers it: Change reminder, with Remove reminder, where the thread's reminder stands on that message. */
  readonly messageMenu: (message: MessageReminder) => RemindMenu;
  /** Remove reminder, as a due feed card's message's long press offers it beside Remind me about this and a reminder's mark's × presses it: the reminders of the Inbox items it names, and a Manager's chat thread's own, its asks' left as they stand. */
  readonly removeDue: (on: ReminderTarget) => RowAction;
  /** The picker sheet "Pick a date and time…" opens, which a screen draws beside its rows. */
  readonly sheet: ReactNode;
};

/** One of a Manager's chat threads as Remind me sets it: its Manager, its root, its reminder while it is ahead, and the Inbox items of its asks, whose reminders its card stands for too. */
export type ChatThreadReminder = {
  readonly agentId: string;
  readonly rootId: string;
  readonly remindAt: number | undefined;
  readonly asks: readonly InboxFields[];
};

/** The reminders Remove reminder removes: those of the Inbox items it names (`itemIds`), such as a card's that came due, and a Manager's chat thread's own (`thread`), where it names one. */
type ReminderTarget = {
  readonly itemIds: readonly string[];
  readonly thread?: ChatThreadReminder | undefined;
};

/** Where a message's menu stands: whether the thread's reminder stands on it now, and whether its menu offers Remove reminder elsewhere (`removedElsewhere`), as a due feed card's message offers it beside Change reminder, so the times leave theirs out. */
type MessageStanding = {
  readonly messageId: string;
  readonly holds: boolean;
  readonly removedElsewhere?: boolean | undefined;
};

/** One message of a thread as Remind me about this sets it: an Inbox item's, or one of a Manager's chat thread's. */
type MessageReminder =
  | (MessageStanding & { readonly item: InboxFields })
  | (MessageStanding & { readonly thread: ChatThreadReminder });

/** What the picker sends its time by once picked, and when it opened. */
type Held = {
  readonly send: (until: number) => void;
  readonly at: number;
};

/**
 * Remind me as Mail's Remind Me: a menu of the panel's times
 * (`@repo/features/inbox-remind-times`), each saying under its words when it
 * comes due and set from the moment it is pressed, then "Pick a date and
 * time…", which alone opens a sheet, the system's calendar and clock with
 * Cancel and Done, and at its foot Clear reminder where a thread holds one,
 * as the panel's Remind me submenu offers them. A time is set the moment its
 * menu item is pressed, with nothing drawn between the press and the act.
 * Each sends the panel's act on every thread the menu stands on.
 */
export function useRemind(): UseRemindResult {
  const { remind, remindMany } = useInboxActs();
  const acts = useHostActs();
  const write = useWrite();
  const [held, setHeld] = useState<Held>();

  const send = useCallback(
    (items: readonly InboxFields[], until: number | null, after?: () => void) => {
      const [only] = items;

      if (items.length === 1 && only !== undefined) remind(only.id, until);
      else
        remindMany(
          items.map((item) => item.id),
          until,
        );
      after?.();
    },
    [remind, remindMany],
  );

  // Note that the times' words are said once a day for every menu, rather than once a row, since a time that holds through the day says the same words from any moment of it, and saying a date took each Inbox row a few ms on Hermes; only such a time says when, as Mail's "In 1 hour" says no time.
  const today = useToday();

  const details = useMemo(
    () =>
      REMIND_TIMES.map((time) => (time.steady ? remindWords(time.at(today), today) : undefined)),
    [today],
  );

  // The menu of times over one way of sending them, with Clear where something it stands on holds a reminder, in the words given.
  const menuOf = useCallback(
    (sendAt: (until: number | null) => void, clearing: { has: boolean; words: string }) => {
      const times: RowAction[] = REMIND_TIMES.map((time, at) => ({
        label: time.label,
        // Note that VoiceOver's Actions hear a time with its verb, "Remind me tomorrow", as Mail's do, since they list it apart from its menu.
        heard: `${REMIND_WORDS.REMIND_ME} ${time.label.toLowerCase()}`,
        symbol: REMIND_TIME_GLYPH.get(time.label),
        detail: details[at],
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => sendAt(time.at(Date.now())),
      }));

      const pick: RowAction = {
        label: REMIND_WORDS.PICK,
        heard: REMIND_WORDS.PICK,
        symbol: GLYPH.TIME,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => setHeld({ send: sendAt, at: Date.now() }),
      };

      const clear: RowAction[] = clearing.has
        ? [
            {
              label: clearing.words,
              heard: clearing.words,
              symbol: GLYPH.INBOX,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => sendAt(null),
            },
          ]
        : [];

      return {
        ...REMIND_ME,
        tone: ROW_ACTION_TONE.REMIND,
        choices: [],
        actions: [...times, pick, ...clear],
      };
    },
    [details],
  );

  const menu = useCallback(
    (items: readonly InboxFields[], after?: () => void): RemindMenu =>
      menuOf((until) => send(items, until, after), {
        has: items.some(hasReminder),
        words: items.length === 1 ? REMIND_WORDS.CLEAR : REMIND_WORDS.CLEAR_ALL,
      }),
    [menuOf, send],
  );

  const itemMenu = useCallback((item: InboxFields) => menu([item]), [menu]);

  // Note that a chat thread's reminder goes as the panel's feed sets it (`AGENTS_REMIND_THREAD`), saying so where it did not go, as an item's does; and since its card stands for its asks too, whose reminders the feed weighs with the thread's, any reminder of theirs is cleared with it, so the time picked, or Clear, is the card's alone.
  const threadSender = useCallback(
    ({ agentId, rootId, asks }: ChatThreadReminder, messageId?: string) => {
      const reminded = asks.filter(hasReminder);
      const on = messageId === undefined ? undefined : { messageId };

      // Note that the asks' reminders are cleared as the time is picked, so the card says it in the press's own frame, and put back where the thread's did not go, so a pick that did not go never leaves the card with no reminder at all; a Try again that goes clears them again.
      return (until: number | null) => {
        const clear = () => {
          if (reminded.length > 0)
            remindMany(
              reminded.map((item) => item.id),
              null,
            );
        };

        let putBack = false;
        clear();

        void write(
          () =>
            acts[ACT_KIND.AGENTS_REMIND_THREAD]({
              agentId,
              thread: rootId,
              until,
              ...(until === null ? undefined : on),
            }),
          {
            refused: (answer) => ("failure" in answer ? REMIND_REFUSED : undefined),
            retry: true,
            subject: { kind: WRITE_SUBJECT.THREAD_REMINDER, id: rootId },
            done: () => {
              if (putBack) clear();
              putBack = false;
            },
          },
        ).then((went) => {
          if (went || reminded.length === 0) return;
          putBack = true;

          for (const item of reminded) remind(item.id, item.remindAt ?? null, item.remindMessageId);
        });
      };
    },
    [acts, write, remind, remindMany],
  );

  const threadMenu = useCallback(
    (thread: ChatThreadReminder): RemindMenu =>
      menuOf(threadSender(thread), {
        has: thread.remindAt !== undefined || thread.asks.some(hasReminder),
        words: REMIND_WORDS.CLEAR,
      }),
    [menuOf, threadSender],
  );

  // Note that a message's menu offers Remove reminder only on the message the reminder stands on, since the thread keeps one reminder and the others would move it there.
  const messageMenu = useCallback(
    (message: MessageReminder): RemindMenu => {
      // Note that a time moves the thread's asks' reminders with it, as the card's one reminder, while Remove reminder removes the thread's own alone, as its mark's × and the panel's do, so an ask's reminder still ahead stands.
      const sendAt =
        "item" in message
          ? (until: number | null) => remind(message.item.id, until, message.messageId)
          : (until: number | null) =>
              until === null
                ? threadSender({ ...message.thread, asks: [] }, message.messageId)(null)
                : threadSender(message.thread, message.messageId)(until);

      return {
        ...menuOf(sendAt, {
          has: message.holds && message.removedElsewhere !== true,
          words: REMIND_WORDS.REMOVE,
        }),
        label: message.holds ? REMIND_WORDS.CHANGE : REMIND_WORDS.ABOUT_THIS,
      };
    },
    [menuOf, remind, threadSender],
  );

  const removeDue = useCallback(
    (on: ReminderTarget): RowAction => ({
      label: REMIND_WORDS.REMOVE,
      heard: REMIND_WORDS.REMOVE,
      symbol: GLYPH.INBOX,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => {
        // Note that the thread's own reminder goes alone, its asks handed none, so an ask's reminder still ahead stands, as the panel's Remove reminder leaves it.
        if (on.thread !== undefined) threadSender({ ...on.thread, asks: [] })(null);

        const [only] = on.itemIds;

        if (on.itemIds.length === 1 && only !== undefined) remind(only, null);
        else if (on.itemIds.length > 1) remindMany(on.itemIds, null);
      },
    }),
    [remind, remindMany, threadSender],
  );

  const openedAt = held?.at ?? Date.now();

  const sheet = (
    <RemindPickSheet
      presented={held !== undefined}
      pick={{ opensAt: remindPickOpensAt(openedAt), earliest: openedAt }}
      onPick={(at) => {
        held?.send(at);
        setHeld(undefined);
      }}
      onDismiss={() => setHeld(undefined)}
    />
  );

  return { menu, itemMenu, threadMenu, messageMenu, removeDue, sheet };
}
