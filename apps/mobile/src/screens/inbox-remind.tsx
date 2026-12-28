import {
  REMIND_TIMES,
  REMIND_WORDS,
  remindPickOpensAt,
  remindWords,
} from "@repo/features/inbox-remind-times";
import { LATER_WORDS } from "@repo/features/later-words";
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
import { type ReactNode, useCallback, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

const LATER_MENU_HEAD = { label: LATER_WORDS.LATER, symbol: GLYPH.TIME } as const;

const REMIND_REFUSED = "The reminder wasn't set.";

const REMIND_TIME_GLYPH: ReadonlyMap<string, Glyph> = new Map([
  [REMIND_WORDS.IN_AN_HOUR, GLYPH.WAIT],
  [REMIND_WORDS.TOMORROW, GLYPH.TOMORROW],
  [REMIND_WORDS.NEXT_WEEK, GLYPH.DATE],
]);

export type LaterMenu = RowSubmenu & BarMenu & { readonly actions: readonly RowAction[] };

type UseRemindResult = {
  readonly removeDue: (on: ReminderTarget) => RowAction;
};

type ReminderTarget = {
  readonly itemIds: readonly string[];
  readonly thread?: { readonly agentId: string; readonly rootId: string } | undefined;
};

type Held = {
  readonly send: (until: number) => void;
  readonly at: number;
  readonly opensAt?: number | undefined;
};

type LaterChoice = {
  readonly onLater: (until: number | null) => void;
  readonly onRemove: (() => void) | undefined;
  readonly standing?: number | undefined;
};

type LaterPick = {
  readonly menuOf: (choice: LaterChoice) => LaterMenu;
  readonly pickOf: (choice: Omit<LaterChoice, "onRemove">) => void;
  readonly sheet: ReactNode;
};

function heardLater(label: string): string {
  return `${LATER_WORDS.LATER} ${label.toLowerCase()}`;
}

function remindDetails(today: number): readonly (string | undefined)[] {
  return REMIND_TIMES.map((time) => (time.steady ? remindWords(time.at(today), today) : undefined));
}

let remindDay:
  | { readonly today: number; readonly details: ReturnType<typeof remindDetails> }
  | undefined;

function remindDetailsOf(today: number): ReturnType<typeof remindDetails> {
  const held = remindDay?.today === today ? remindDay : { today, details: remindDetails(today) };
  remindDay = held;

  return held.details;
}

export function useLaterPick(): LaterPick {
  const [held, setHeld] = useState<Held>();
  const [opened, setOpened] = useState(false);
  const today = useToday();

  if (held !== undefined && !opened) setOpened(true);

  const details = remindDetailsOf(today);

  const pickOf = useCallback(
    ({ onLater, standing }: Omit<LaterChoice, "onRemove">) =>
      setHeld({ send: onLater, at: Date.now(), opensAt: standing }),
    [],
  );

  const menuOf = useCallback(
    ({ onLater, onRemove, standing }: LaterChoice): LaterMenu => {
      const setAside: RowAction = {
        label: LATER_WORDS.SET_ASIDE,
        heard: LATER_WORDS.SET_ASIDE,
        symbol: GLYPH.LATER,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => onLater(null),
      };

      const times: RowAction[] = REMIND_TIMES.map((time, at) => ({
        label: time.label,
        heard: heardLater(time.label),
        symbol: REMIND_TIME_GLYPH.get(time.label),
        detail: details[at],
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => onLater(time.at(Date.now())),
      }));

      const pick: RowAction = {
        label: LATER_WORDS.PICK,
        heard: LATER_WORDS.PICK,
        symbol: GLYPH.TIME,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: () => pickOf({ onLater, standing }),
      };

      const remove: RowAction[] =
        onRemove === undefined
          ? []
          : [
              {
                label: LATER_WORDS.REMOVE,
                heard: LATER_WORDS.REMOVE,
                symbol: GLYPH.INBOX,
                tone: ROW_ACTION_TONE.NEUTRAL,
                onPress: onRemove,
              },
            ];

      return {
        ...LATER_MENU_HEAD,
        tone: ROW_ACTION_TONE.REMIND,
        choices: [],
        actions: [setAside, ...times, pick, ...remove],
      };
    },
    [details, pickOf],
  );

  const openedAt = held?.at ?? Date.now();
  const standingAt = held?.opensAt;

  const sheet = opened ? (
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
  ) : null;

  return { menuOf, pickOf, sheet };
}

export function useRemind(): UseRemindResult {
  const { remind, remindMany } = useInboxActs();
  const acts = useHostActs();
  const write = useWrite();

  const removeDue = useCallback(
    (on: ReminderTarget): RowAction => ({
      label: REMIND_WORDS.REMOVE,
      heard: REMIND_WORDS.REMOVE,
      symbol: GLYPH.INBOX,
      tone: ROW_ACTION_TONE.NEUTRAL,
      onPress: () => {
        const { thread } = on;

        if (thread !== undefined)
          void write(
            () =>
              acts[ACT_KIND.AGENTS_REMIND_THREAD]({
                agentId: thread.agentId,
                thread: thread.rootId,
                until: null,
              }),
            {
              refused: (answer) => ("failure" in answer ? REMIND_REFUSED : undefined),
              retry: true,
              subject: { kind: WRITE_SUBJECT.THREAD_REMINDER, id: thread.rootId },
            },
          );

        const [only] = on.itemIds;

        if (on.itemIds.length === 1 && only !== undefined) remind(only, null);
        else if (on.itemIds.length > 1) remindMany(on.itemIds, null);
      },
    }),
    [acts, write, remind, remindMany],
  );

  return { removeDue };
}
