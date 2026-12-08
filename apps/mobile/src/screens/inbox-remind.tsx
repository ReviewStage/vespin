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

export const REMIND_ME = { label: REMIND_WORDS.REMIND_ME, symbol: GLYPH.TIME } as const;

const REMIND_REFUSED = "The reminder wasn't set.";

const REMIND_TIME_GLYPH: ReadonlyMap<string, Glyph> = new Map([
  [REMIND_WORDS.IN_AN_HOUR, GLYPH.WAIT],
  [REMIND_WORDS.TOMORROW, GLYPH.TOMORROW],
  [REMIND_WORDS.NEXT_WEEK, GLYPH.DATE],
]);

export type RemindMenu = RowSubmenu & BarMenu & { readonly actions: readonly RowAction[] };

type UseRemindResult = {
  readonly menu: (items: readonly InboxFields[], after?: () => void) => RemindMenu;
  readonly itemMenu: (item: InboxFields) => RemindMenu;
  readonly removeDue: (on: ReminderTarget) => RowAction;
  readonly sheet: ReactNode;
};

type ChatThreadReminder = {
  readonly agentId: string;
  readonly rootId: string;
  readonly remindAt: number | undefined;
  readonly asks: readonly InboxFields[];
};

type ReminderTarget = {
  readonly itemIds: readonly string[];
  readonly thread?: ChatThreadReminder | undefined;
};

type Held = {
  readonly send: (until: number) => void;
  readonly at: number;
  readonly opensAt?: number | undefined;
};

type Clearing = { readonly has: boolean; readonly words: string };

export type RemindPick = {
  readonly menuOf: (
    sendAt: (until: number | null) => void,
    clearing: Clearing,
    standing?: number | undefined,
  ) => RemindMenu;
  readonly sheet: ReactNode;
};

export function useRemindPick(): RemindPick {
  const [held, setHeld] = useState<Held>();
  const today = useToday();

  const details = useMemo(
    () =>
      REMIND_TIMES.map((time) => (time.steady ? remindWords(time.at(today), today) : undefined)),
    [today],
  );

  const menuOf = useCallback(
    (sendAt: (until: number | null) => void, clearing: Clearing, standing?: number) => {
      const times: RowAction[] = REMIND_TIMES.map((time, at) => ({
        label: time.label,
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
        onPress: () => setHeld({ send: sendAt, at: Date.now(), opensAt: standing }),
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

  const openedAt = held?.at ?? Date.now();
  const standingAt = held?.opensAt;

  const sheet = (
    <RemindPickSheet
      presented={held !== undefined}
      pick={{
        opensAt:
          standingAt !== undefined && standingAt > openedAt
            ? standingAt
            : remindPickOpensAt(openedAt),
        earliest: openedAt,
      }}
      onPick={(at) => {
        held?.send(at);
        setHeld(undefined);
      }}
      onDismiss={() => setHeld(undefined)}
    />
  );

  return { menuOf, sheet };
}

export function useRemind(): UseRemindResult {
  const { remind, remindMany } = useInboxActs();
  const acts = useHostActs();
  const write = useWrite();
  const { menuOf, sheet } = useRemindPick();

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

  const menu = useCallback(
    (items: readonly InboxFields[], after?: () => void): RemindMenu =>
      menuOf((until) => send(items, until, after), {
        has: items.some(hasReminder),
        words: items.length === 1 ? REMIND_WORDS.REMOVE : REMIND_WORDS.CLEAR_ALL,
      }),
    [menuOf, send],
  );

  const itemMenu = useCallback((item: InboxFields) => menu([item]), [menu]);

  const threadSender = useCallback(
    ({ agentId, rootId, asks }: ChatThreadReminder, messageId?: string) => {
      const reminded = asks.filter(hasReminder);
      const on = messageId === undefined ? undefined : { messageId };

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

  const removeDue = useCallback(
    (on: ReminderTarget): RowAction => ({
      label: REMIND_WORDS.REMOVE,
      heard: REMIND_WORDS.REMOVE,
      symbol: GLYPH.INBOX,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => {
        if (on.thread !== undefined) threadSender({ ...on.thread, asks: [] })(null);

        const [only] = on.itemIds;

        if (on.itemIds.length === 1 && only !== undefined) remind(only, null);
        else if (on.itemIds.length > 1) remindMany(on.itemIds, null);
      },
    }),
    [remind, remindMany, threadSender],
  );

  return { menu, itemMenu, removeDue, sheet };
}
