import { signedInAccountId } from "@repo/credentials/snapshot";
import type { LaterLiveRow } from "@repo/features/later-live";
import type { LaterChangeParams } from "@repo/features/later-view";
import { LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import { laterRowOn } from "@repo/features/later-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { LATER_MARK, type LaterMark, STATUS_TONE, useMinute } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ActResult } from "../act.js";
import { pressMutation } from "../act-mutations.js";
import { laterQuery } from "../live-reads.js";
import { showToast } from "../toast.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import type { MessageRemind } from "./inbox-remind.js";

const LATER_REFUSED = {
  PUT: "Couldn't save it for later. Try again.",
  CHANGE: "Couldn't change the reminder. Try again.",
  REMOVE: "Couldn't remove it from Later. Try again.",
} as const;

export interface MessageSave {
  readonly saved: boolean;
  readonly onToggle: () => void;
}

export interface MessageLater {
  readonly remind: MessageRemind;
  readonly save: MessageSave;
  readonly mark: LaterMark | undefined;
}

export type MessageLaters = (subject: LaterSubject) => MessageLater | undefined;

type LaterMessageOn = Extract<LaterLiveRow["subject"], { kind: typeof LATER_SUBJECT.MESSAGE }>;

export type LaterOwns = (on: LaterMessageOn) => boolean;

export type DueLaterClear = (owns: LaterOwns) => (() => void) | undefined;

interface LaterDoors {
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
  if (row.remindAt === null) return { standing: LATER_MARK.SAVED };

  if (row.remindAt > now) return { standing: LATER_MARK.UPCOMING, at: row.remindAt };

  return {
    standing: LATER_MARK.DUE,
    at: row.remindAt,
    onRemove: () => doors.change({ id: row.id, remindAt: null }),
  };
}

function reminded(row: LaterLiveRow, until: number | null): LaterChangeParams {
  return row.completedAt === null || until === null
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
  const at = open?.remindAt ?? undefined;

  return {
    remind: {
      holds: at !== undefined,
      at,
      onRemind: (until) => {
        if (row !== undefined) doors.change(reminded(row, until));
        else if (until !== null) doors.put(subject, until);
      },
    },
    save: {
      saved: open !== undefined,
      onToggle: () => (open === undefined ? doors.put(subject, null) : doors.remove(open.id)),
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

function useLaterChange() {
  return useMutation({
    ...pressMutation(ACT_KIND.LATER_CHANGE),
    onSuccess: refusedSaying(LATER_REFUSED.CHANGE),
  }).mutate;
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
  const change = useLaterChange();
  const now = useMinute();

  return useCallback(
    (owns) => {
      const due = (rows ?? []).filter((row) => dueOwned(row, owns, now));

      if (due.length === 0) return undefined;

      return () => {
        for (const row of due) change({ id: row.id, remindAt: null });
      };
    },
    [rows, change, now],
  );
}

export function useMessageLaters(): MessageLaters {
  const rows = useLaterRows();
  const now = useMinute();

  const { mutate: put } = useMutation({
    ...pressMutation(ACT_KIND.LATER_PUT),
    onSuccess: refusedSaying(LATER_REFUSED.PUT),
  });

  const change = useLaterChange();

  const { mutate: remove } = useMutation({
    ...pressMutation(ACT_KIND.LATER_REMOVE),
    onSuccess: refusedSaying(LATER_REFUSED.REMOVE),
  });

  return useCallback(
    (subject) =>
      rows === undefined
        ? undefined
        : messageLater(laterRowOn(rows, subject), subject, now, {
            put: (on, remindAt) => put({ subject: on, remindAt }),
            change,
            remove: (id) => remove({ id }),
          }),
    [rows, now, put, change, remove],
  );
}
