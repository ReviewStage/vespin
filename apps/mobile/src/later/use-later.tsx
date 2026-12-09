import { signedInAccountId } from "@repo/credentials/snapshot";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { INBOX_ASK_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import type { LaterLiveRow } from "@repo/features/later-live";
import { isDue } from "@repo/features/later-model";
import type { LaterChangeParams } from "@repo/features/later-view";
import { LATER_SUBJECT, type LaterSubject, type LaterSubjectKind } from "@repo/features/later-wire";
import { LATER_WORDS, laterRowOn } from "@repo/features/later-words";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue, standingHolds } from "@repo/host/held-read";
import {
  GLYPH,
  type LaterKnownSubject,
  type LongPressGroup,
  MESSAGE_MARK_LOOK,
  type MessageReminded,
  ROW_ACTION_TONE,
  type RowAction,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { type RemindMenu, useRemindPick } from "../screens/inbox-remind.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

const LATER_REFUSED = {
  PUT: "It wasn't saved for later.",
  CHANGE: "Later wasn't changed.",
  REMOVE: "It wasn't removed from Later.",
} as const;

const KNOWN_KINDS: ReadonlySet<string> = new Set(Object.values(LATER_SUBJECT));

const NO_ROWS: readonly LaterShownRow[] = [];

export type LaterShownRow = LaterLiveRow & { readonly subject: LaterKnownSubject };

type LaterTimedChange = Omit<LaterChangeParams, "id" | "remindAt"> & {
  readonly remindAt?: number;
};

type SubjectOf<Kind extends LaterSubjectKind> = Extract<LaterKnownSubject, { kind: Kind }>;

const LATER_OPENS = {
  [LATER_SUBJECT.MESSAGE]: (subject) => {
    if (subject.agentId !== null && subject.chatId !== null)
      return iosAppRouteOf({
        kind: LINK_DESTINATION.MESSAGE,
        agentId: subject.agentId,
        messageId: subject.chatId,
      });

    if (subject.itemId === null) return undefined;

    return iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: subject.itemId });
  },
} as const satisfies {
  readonly [Kind in LaterSubjectKind]: (subject: SubjectOf<Kind>) => string | undefined;
};

function knownRow(row: LaterLiveRow): row is LaterShownRow {
  return KNOWN_KINDS.has(row.subject.kind);
}

function accountLater(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.LATER][accountId];
}

function laterWriteOn(subject: LaterSubject | LaterKnownSubject) {
  const message = "messageId" in subject ? subject.messageId : subject.chatId;
  const chatId = "chatId" in subject ? subject.chatId : null;

  return { kind: WRITE_SUBJECT.LATER, id: chatId ?? message };
}

function reminding(row: LaterShownRow | undefined): row is LaterShownRow & { remindAt: number } {
  return row !== undefined && row.remindAt !== null && row.completedAt === null;
}

export function laterThreadSubject(
  item: InboxItem,
  rows: readonly LaterShownRow[],
): LaterSubject | undefined {
  const held = rows.find(
    (row) =>
      row.subject.kind === LATER_SUBJECT.MESSAGE &&
      row.subject.itemId === item.id &&
      reminding(row),
  );

  const thread = item.thread ?? [];

  const message =
    held?.subject.messageId ??
    thread.find((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN)?.id ??
    thread[0]?.id;

  return message === undefined
    ? undefined
    : { kind: LATER_SUBJECT.MESSAGE, itemId: item.id, messageId: message };
}

export function laterOpens(subject: LaterKnownSubject): string | undefined {
  return LATER_OPENS[subject.kind](subject);
}

export interface Later {
  readonly rows: readonly LaterShownRow[];
  readonly standing: HeldStanding;
  readonly retry: () => Promise<void>;
  readonly remind: (subject: LaterSubject, until: number | null) => void;
  readonly reminds: (subject: LaterSubject) => boolean;
  readonly messageGroup: (subject: LaterSubject) => LongPressGroup;
  readonly threadMenu: (item: InboxItem) => RemindMenu;
  readonly clearDue: (on: (subject: LaterKnownSubject) => boolean) => boolean;
  readonly marked: (subject: LaterSubject) => MessageReminded | undefined;
  readonly rowMenu: (row: LaterShownRow) => readonly LongPressGroup[];
  readonly rowSwipes: (row: LaterShownRow) => {
    readonly leading: readonly RemindMenu[];
    readonly trailing: readonly RowAction[];
  };
  readonly sheet: ReactNode;
}

export function useLater(onOpen?: (row: LaterShownRow) => void): Later {
  const acts = useHostActs();
  const write = useWrite();
  const now = useMinute();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);
  const { menuOf, sheet } = useRemindPick();

  useLiveFollow(accountId, () => acts[ACT_KIND.LATER_FOLLOW]());

  const held = useHeld(useCallback(accountLater(accountId ?? ""), [accountId]));
  const all = heldValue(held);
  const rows = useMemo(() => all?.filter(knownRow) ?? NO_ROWS, [all]);

  const put = useCallback(
    (subject: LaterSubject, remindAt: number | null) =>
      void write(() => acts[ACT_KIND.LATER_PUT]({ subject, remindAt }), {
        refused: (answer) => ("failure" in answer ? LATER_REFUSED.PUT : undefined),
        retry: true,
        subject: laterWriteOn(subject),
      }),
    [acts, write],
  );

  const change = useCallback(
    (row: LaterShownRow, params: LaterTimedChange) =>
      void write(() => acts[ACT_KIND.LATER_CHANGE]({ ...params, id: row.id }), {
        refused: (answer) => ("failure" in answer ? LATER_REFUSED.CHANGE : undefined),
        retry: true,
        subject: laterWriteOn(row.subject),
      }),
    [acts, write],
  );

  const remove = useCallback(
    (row: LaterShownRow) =>
      void write(() => acts[ACT_KIND.LATER_REMOVE]({ id: row.id }), {
        refused: (answer) => ("failure" in answer ? LATER_REFUSED.REMOVE : undefined),
        retry: true,
        subject: laterWriteOn(row.subject),
      }),
    [acts, write],
  );

  const remindOn = useCallback(
    (subject: LaterSubject | undefined, row: LaterShownRow | undefined, until: number | null) => {
      if (row !== undefined) {
        if (until === null) remove(row);
        else change(row, { remindAt: until, completed: false });
      } else if (subject !== undefined && until !== null) put(subject, until);
    },
    [change, put, remove],
  );

  const remindMenu = useCallback(
    (subject: LaterSubject | undefined, row: LaterShownRow | undefined): RemindMenu => {
      const sendAt = (until: number | null) => remindOn(subject, row, until);

      const standing = reminding(row) ? row.remindAt : undefined;

      return {
        ...menuOf(sendAt, { has: standing !== undefined, words: REMIND_WORDS.REMOVE }, standing),
        label: standing === undefined ? REMIND_WORDS.ABOUT_THIS : REMIND_WORDS.CHANGE,
      };
    },
    [menuOf, remindOn],
  );

  const removeAct = useCallback(
    (row: LaterShownRow, tone: RowAction["tone"]): RowAction => ({
      label: LATER_WORDS.UNSAVE,
      heard: LATER_WORDS.UNSAVE,
      symbol: GLYPH.UNSAVE,
      tone,
      onPress: () => remove(row),
    }),
    [remove],
  );

  const savedAct = useCallback(
    (subject: LaterSubject, row: LaterShownRow | undefined): RowAction =>
      row === undefined
        ? {
            label: LATER_WORDS.SAVE,
            heard: LATER_WORDS.SAVE,
            symbol: GLYPH.SAVED,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => put(subject, null),
          }
        : removeAct(row, ROW_ACTION_TONE.NEUTRAL),
    [put, removeAct],
  );

  const completeAct = useCallback(
    (row: LaterShownRow): RowAction =>
      row.completedAt === null
        ? {
            label: LATER_LIST_WORDS.COMPLETE,
            heard: LATER_LIST_WORDS.COMPLETE,
            symbol: GLYPH.COMPLETE,
            tone: ROW_ACTION_TONE.DONE,
            onPress: () => change(row, { completed: true }),
          }
        : {
            label: LATER_LIST_WORDS.UNCOMPLETE,
            heard: LATER_LIST_WORDS.UNCOMPLETE,
            symbol: GLYPH.UNCOMPLETE,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => change(row, { completed: false }),
          },
    [change],
  );

  return useMemo((): Later => {
    const on = (subject: LaterSubject) => laterRowOn(rows, subject);

    return {
      rows,
      standing: held.standing,
      retry: () =>
        acts[ACT_KIND.LATER_RETRY]().then(
          () => undefined,
          () => undefined,
        ),
      remind: (subject, until) => remindOn(subject, on(subject), until),
      reminds: (subject) => reminding(on(subject)),
      messageGroup: (subject) => {
        if (!standingHolds(held.standing)) return [];
        const row = on(subject);

        return [remindMenu(subject, row), savedAct(subject, row)];
      },
      threadMenu: (item) => {
        if (!standingHolds(held.standing))
          return { ...remindMenu(undefined, undefined), disabled: true };
        const subject = laterThreadSubject(item, rows);

        return remindMenu(subject, subject === undefined ? undefined : on(subject));
      },
      clearDue: (matches) => {
        const due = rows.filter((row) => reminding(row) && isDue(row, now) && matches(row.subject));

        for (const row of due) remove(row);

        return due.length > 0;
      },
      marked: (subject) => {
        const row = on(subject);

        if (row === undefined || row.completedAt !== null) return undefined;

        if (row.remindAt === null) return { look: MESSAGE_MARK_LOOK.SAVED };

        return isDue(row, now)
          ? {
              look: MESSAGE_MARK_LOOK.DUE,
              at: row.remindAt,
              onRemove: () => remove(row),
            }
          : { look: MESSAGE_MARK_LOOK.UPCOMING, at: row.remindAt };
      },
      rowMenu: (row) => [
        onOpen === undefined
          ? []
          : [
              {
                label: VERB.OPEN,
                heard: VERB.OPEN,
                symbol: GLYPH.OPEN,
                tone: ROW_ACTION_TONE.NEUTRAL,
                onPress: () => onOpen(row),
              },
            ],
        [remindMenu(undefined, row), completeAct(row)],
        [removeAct(row, ROW_ACTION_TONE.DESTRUCTIVE)],
      ],
      rowSwipes: (row) => ({
        leading: [remindMenu(undefined, row)],
        trailing: [completeAct(row)],
      }),
      sheet,
    };
  }, [
    rows,
    held.standing,
    acts,
    remindOn,
    remindMenu,
    savedAct,
    removeAct,
    completeAct,
    remove,
    now,
    onOpen,
    sheet,
  ]);
}
