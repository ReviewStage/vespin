import { signedInAccountId } from "@repo/credentials/snapshot";
import type { InboxDigest } from "@repo/features/inbox-digest";
import { INBOX_ASK_STATUS, type InboxMessage } from "@repo/features/inbox-wire";
import type { LaterLiveRow } from "@repo/features/later-live";
import type { LaterChangeParams } from "@repo/features/later-view";
import { LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import { laterRowOn } from "@repo/features/later-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { HeldRead } from "@repo/host/held-read";
import { LATER_MARK, type LaterMark, STATUS_TONE, useMinute } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { ActResult } from "../act.js";
import { pressMutation } from "../act-mutations.js";
import { laterQuery, useHeld } from "../live-reads.js";
import { showToast } from "../toast.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";

const LATER_REFUSED = {
  PUT: "Couldn't put it in Later. Try again.",
  CHANGE: "Couldn't change its Later time. Try again.",
  REMOVE: "Couldn't remove it from Later. Try again.",
} as const;

export interface MessageLater {
  readonly held: boolean;
  readonly at: number | undefined;
  readonly onLater: (until: number | null) => void;
  readonly onRemove: () => void;
  readonly mark: LaterMark | undefined;
}

export type MessageLaters = (subject: LaterSubject) => MessageLater | undefined;

export interface LaterThread {
  readonly id: string;
  readonly thread?: readonly InboxMessage[] | undefined;
  readonly digest?: Pick<InboxDigest, "openAsks" | "tail"> | undefined;
}

export type ItemLaters = (item: LaterThread) => MessageLater | undefined;

type LaterMessageOn = Extract<LaterLiveRow["subject"], { kind: typeof LATER_SUBJECT.MESSAGE }>;

export type LaterOwns = (on: LaterMessageOn) => boolean;

export type DueLaterClear = (owns: LaterOwns) => (() => void) | undefined;

export interface LaterDoors {
  readonly put: (subject: LaterSubject, remindAt: number | null) => void;
  readonly change: (change: LaterChangeParams) => void;
  readonly remove: (id: string) => void;
}

type LaterAnswer =
  | ActResult<typeof ACT_KIND.LATER_PUT>
  | ActResult<typeof ACT_KIND.LATER_CHANGE>
  | ActResult<typeof ACT_KIND.LATER_REMOVE>;

function refusedSaying(words: string) {
  return (answer: LaterAnswer) => {
    if (!("failure" in answer)) return;

    showToast({
      replayUnmasked: true,
      words,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.ACT, cause: answer },
    });
  };
}

function laterMarkOf(row: LaterLiveRow, now: number, doors: LaterDoors): LaterMark {
  if (row.remindAt === null) return { standing: LATER_MARK.SET_ASIDE };

  if (row.remindAt > now) return { standing: LATER_MARK.UPCOMING, at: row.remindAt };

  return { standing: LATER_MARK.DUE, at: row.remindAt, onRemove: () => doors.remove(row.id) };
}

export function laterTimed(row: LaterLiveRow, until: number | null): LaterChangeParams {
  return row.completedAt === null
    ? { id: row.id, remindAt: until }
    : { id: row.id, remindAt: until, completed: false };
}

function messageLater(
  row: LaterLiveRow | undefined,
  subject: LaterSubject,
  now: number,
  doors: LaterDoors,
): MessageLater {
  const open = row?.completedAt === null ? row : undefined;

  return {
    held: open !== undefined,
    at: open?.remindAt ?? undefined,
    onLater: (until) =>
      row === undefined ? doors.put(subject, until) : doors.change(laterTimed(row, until)),
    onRemove: () => {
      if (open !== undefined) doors.remove(open.id);
    },
    mark: open === undefined ? undefined : laterMarkOf(open, now, doors),
  };
}

export function chatLaterSubject(agentId: string, chatId: string): LaterSubject {
  return { kind: LATER_SUBJECT.MESSAGE, agentId, chatId };
}

export function itemLaterSubject(itemId: string, messageId: string): LaterSubject {
  return { kind: LATER_SUBJECT.MESSAGE, itemId, messageId };
}

function useLaterRows(): readonly LaterLiveRow[] | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  return useQuery(laterQuery(accountId)).data;
}

function useLaterRemove() {
  return useMutation({
    ...pressMutation(ACT_KIND.LATER_REMOVE),
    onSuccess: refusedSaying(LATER_REFUSED.REMOVE),
  }).mutate;
}

function heldOnItem(rows: readonly LaterLiveRow[], itemId: string): string | undefined {
  const held = rows.find(
    (row) =>
      row.completedAt === null &&
      row.subject.kind === LATER_SUBJECT.MESSAGE &&
      row.subject.itemId === itemId,
  );

  return held?.subject.kind === LATER_SUBJECT.MESSAGE ? held.subject.messageId : undefined;
}

function laterMessageOf(rows: readonly LaterLiveRow[], item: LaterThread): string | undefined {
  const asks =
    item.thread?.filter((each) => each.ask?.status === INBOX_ASK_STATUS.OPEN) ??
    item.digest?.openAsks ??
    [];

  const messages = item.thread ?? item.digest?.tail ?? [];

  return asks.at(-1)?.id ?? heldOnItem(rows, item.id) ?? messages.at(-1)?.id;
}

function dueOwned(row: LaterLiveRow, owns: LaterOwns, now: number): boolean {
  return (
    row.completedAt === null &&
    row.remindAt !== null &&
    row.remindAt <= now &&
    row.subject.kind === LATER_SUBJECT.MESSAGE &&
    owns(row.subject)
  );
}

export function useDueLaterClear(): DueLaterClear {
  const rows = useLaterRows();
  const remove = useLaterRemove();
  const now = useMinute();

  return useCallback(
    (owns) => {
      const due = (rows ?? []).filter((row) => dueOwned(row, owns, now));

      if (due.length === 0) return undefined;

      return () => {
        for (const row of due) remove({ id: row.id });
      };
    },
    [rows, remove, now],
  );
}

export function useLaterHeld(): HeldRead<readonly LaterLiveRow[]> {
  return useHeld(laterQuery(signedInAccountId(useAppStateSlice(selectAccount))));
}

export function useLaterWrites(): LaterDoors {
  const { mutate: put } = useMutation({
    ...pressMutation(ACT_KIND.LATER_PUT),
    onSuccess: refusedSaying(LATER_REFUSED.PUT),
  });

  const { mutate: change } = useMutation({
    ...pressMutation(ACT_KIND.LATER_CHANGE),
    onSuccess: refusedSaying(LATER_REFUSED.CHANGE),
  });

  const remove = useLaterRemove();

  return useMemo(
    () => ({
      put: (subject, remindAt) => put({ subject, remindAt }),
      change,
      remove: (id) => remove({ id }),
    }),
    [put, change, remove],
  );
}

function useLaterOn(): ((subject: LaterSubject) => MessageLater) | undefined {
  const rows = useLaterRows();
  const now = useMinute();
  const doors = useLaterWrites();

  return useMemo(
    () =>
      rows === undefined
        ? undefined
        : (subject: LaterSubject) => messageLater(laterRowOn(rows, subject), subject, now, doors),
    [rows, now, doors],
  );
}

export function useMessageLaters(): MessageLaters {
  const on = useLaterOn();

  return useCallback((subject) => on?.(subject), [on]);
}

export function useItemLaters(): ItemLaters {
  const rows = useLaterRows();
  const on = useLaterOn();

  return useCallback(
    (item) => {
      if (rows === undefined || on === undefined) return undefined;
      const messageId = laterMessageOf(rows, item);

      return messageId === undefined ? undefined : on(itemLaterSubject(item.id, messageId));
    },
    [rows, on],
  );
}
