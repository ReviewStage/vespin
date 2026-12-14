import { signedInAccountId } from "@repo/credentials/snapshot";
import type { InboxItem } from "@repo/features/inbox-wire";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import type { LaterLiveRow } from "@repo/features/later-live";
import { isDue, type LaterThread, laterItemMessage } from "@repo/features/later-model";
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
import { type LaterMenu, useLaterPick } from "../screens/inbox-remind.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

const LATER_REFUSED = {
  PUT: "It wasn't put in Later.",
  CHANGE: "Later wasn't changed.",
  REMOVE: "It wasn't removed from Later.",
} as const;

const KNOWN_KINDS: ReadonlySet<string> = new Set(Object.values(LATER_SUBJECT));

const NO_ROWS: readonly LaterShownRow[] = [];

export type LaterShownRow = LaterLiveRow & { readonly subject: LaterKnownSubject };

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
  return KNOWN_KINDS.has(row.subject.kind) && row.completedAt === null;
}

function accountLater(accountId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.LATER][accountId];
}

function laterWriteOn(subject: LaterSubject | LaterKnownSubject) {
  const message = "messageId" in subject ? subject.messageId : subject.chatId;
  const chatId = "chatId" in subject ? subject.chatId : null;

  return { kind: WRITE_SUBJECT.LATER, id: chatId ?? message };
}

export function laterThreadSubject(
  item: LaterThread,
  rows: readonly LaterShownRow[],
): LaterSubject | undefined {
  const message = laterItemMessage(rows, item);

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
  readonly later: (subject: LaterSubject, until: number | null) => void;
  readonly remove: (subject: LaterSubject) => void;
  readonly holds: (subject: LaterSubject) => boolean;
  readonly messageGroup: (
    subject: LaterSubject,
    onLater?: (subject: LaterSubject) => void,
  ) => LongPressGroup;
  readonly threadMenu: (
    item: LaterThread | InboxItem,
    onLater?: (subject: LaterSubject) => void,
  ) => LaterMenu;
  readonly subjectMenu: (subject: LaterSubject) => LaterMenu;
  readonly clearDue: (on: (subject: LaterKnownSubject) => boolean) => boolean;
  readonly marked: (subject: LaterSubject) => MessageReminded | undefined;
  readonly rowMenu: (
    row: LaterShownRow,
    onOpen: (row: LaterShownRow) => void,
  ) => readonly LongPressGroup[];
  readonly rowSwipes: (row: LaterShownRow) => {
    readonly leading: readonly LaterMenu[];
    readonly trailing: readonly RowAction[];
  };
  readonly sheet: ReactNode;
}

function useAccountLater() {
  const acts = useHostActs();
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;
  const accountId = account === undefined ? undefined : signedInAccountId(account);

  useLiveFollow(accountId, () => acts[ACT_KIND.LATER_FOLLOW]());

  return useHeld(useCallback(accountLater(accountId ?? ""), [accountId]));
}

export function useLaterRows(): readonly LaterShownRow[] | undefined {
  const all = heldValue(useAccountLater());

  return useMemo(() => all?.filter(knownRow), [all]);
}

export function useLater(): Later {
  const acts = useHostActs();
  const write = useWrite();
  const now = useMinute();
  const { menuOf, sheet } = useLaterPick();
  const held = useAccountLater();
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

  const retime = useCallback(
    (row: LaterLiveRow, subject: LaterSubject | LaterKnownSubject, until: number | null) =>
      void write(
        () =>
          acts[ACT_KIND.LATER_CHANGE](
            row.completedAt === null
              ? { id: row.id, remindAt: until }
              : { id: row.id, remindAt: until, completed: false },
          ),
        {
          refused: (answer) => ("failure" in answer ? LATER_REFUSED.CHANGE : undefined),
          retry: true,
          subject: laterWriteOn(subject),
        },
      ),
    [acts, write],
  );

  const removeRow = useCallback(
    (row: LaterShownRow) =>
      void write(() => acts[ACT_KIND.LATER_REMOVE]({ id: row.id }), {
        refused: (answer) => ("failure" in answer ? LATER_REFUSED.REMOVE : undefined),
        retry: true,
        subject: laterWriteOn(row.subject),
      }),
    [acts, write],
  );

  const laterOn = useCallback(
    (subject: LaterSubject, until: number | null) => {
      const row = laterRowOn(all ?? NO_ROWS, subject);

      if (row === undefined) put(subject, until);
      else retime(row, subject, until);
    },
    [all, put, retime],
  );

  const laterMenu = useCallback(
    (
      subject: LaterSubject | undefined,
      row: LaterShownRow | undefined,
      onSet?: (subject: LaterSubject) => void,
    ): LaterMenu =>
      menuOf({
        onLater: (until) => {
          if (row !== undefined) retime(row, row.subject, until);
          else if (subject !== undefined) laterOn(subject, until);

          if (subject !== undefined) onSet?.(subject);
        },
        onRemove: row === undefined ? undefined : () => removeRow(row),
        standing: row?.remindAt ?? undefined,
      }),
    [menuOf, retime, laterOn, removeRow],
  );

  const rowTimes = useCallback(
    (row: LaterShownRow): LaterMenu =>
      menuOf({
        onLater: (until) => retime(row, row.subject, until),
        onRemove: undefined,
        standing: row.remindAt ?? undefined,
      }),
    [menuOf, retime],
  );

  const removeAct = useCallback(
    (row: LaterShownRow, tone: RowAction["tone"]): RowAction => ({
      label: LATER_WORDS.REMOVE,
      heard: LATER_WORDS.REMOVE,
      symbol: GLYPH.INBOX,
      tone,
      onPress: () => removeRow(row),
    }),
    [removeRow],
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
      later: laterOn,
      remove: (subject) => {
        const row = on(subject);

        if (row !== undefined) removeRow(row);
      },
      holds: (subject) => on(subject) !== undefined,
      messageGroup: (subject, onSet) =>
        standingHolds(held.standing) ? [laterMenu(subject, on(subject), onSet)] : [],
      threadMenu: (item, onSet) => {
        if (!standingHolds(held.standing))
          return { ...laterMenu(undefined, undefined), disabled: true };
        const subject = laterThreadSubject(item, rows);

        if (subject === undefined) return { ...laterMenu(undefined, undefined), disabled: true };

        return laterMenu(subject, on(subject), onSet);
      },
      subjectMenu: (subject) =>
        standingHolds(held.standing)
          ? laterMenu(subject, on(subject))
          : { ...laterMenu(undefined, undefined), disabled: true },
      clearDue: (matches) => {
        const due = rows.filter(
          (row) => row.remindAt !== null && isDue(row, now) && matches(row.subject),
        );

        for (const row of due) removeRow(row);

        return due.length > 0;
      },
      marked: (subject) => {
        const row = on(subject);

        if (row === undefined) return undefined;

        if (row.remindAt === null) return { look: MESSAGE_MARK_LOOK.SET_ASIDE };

        return isDue(row, now)
          ? {
              look: MESSAGE_MARK_LOOK.DUE,
              at: row.remindAt,
              onRemove: () => removeRow(row),
            }
          : { look: MESSAGE_MARK_LOOK.UPCOMING, at: row.remindAt };
      },
      rowMenu: (row, onOpen) => [
        [rowTimes(row)],
        [
          {
            label: VERB.OPEN,
            heard: VERB.OPEN,
            symbol: GLYPH.OPEN,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => onOpen(row),
          },
          removeAct(row, ROW_ACTION_TONE.NEUTRAL),
        ],
      ],
      rowSwipes: (row) => ({
        leading: [rowTimes(row)],
        trailing: [removeAct(row, ROW_ACTION_TONE.DESTRUCTIVE)],
      }),
      sheet,
    };
  }, [rows, held.standing, acts, laterOn, laterMenu, rowTimes, removeRow, removeAct, now, sheet]);
}
