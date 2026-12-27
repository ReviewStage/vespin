import { VERSION_HISTORY_WORDS } from "@repo/features/description-history-words";
import { readFailed } from "@repo/features/read-failed";
import {
  type Description,
  type DescriptionRevisionLine,
  type DescriptionRevisionsAnswer,
  HISTORY_READ,
  taskRevisionKey,
} from "@repo/features/task-wire";
import type { TasksRevisionAnswer, TasksRevisionsAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { queryOptions, skipToken, type UseQueryResult, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { type ActedResult, askAct, askKept, type Kept } from "../act.js";
import { useRegained } from "../use-regained.js";
import { revisionOfSave } from "./description-history-model.js";

type HistoryList =
  | { readonly kind: typeof HISTORY_READ.READING }
  | { readonly kind: typeof HISTORY_READ.FAILED }
  | {
      readonly kind: typeof HISTORY_READ.READY;
      readonly revisions: readonly DescriptionRevisionLine[];
      readonly earlier: number | undefined;
      readonly pageable: boolean;
    };

type VersionRead =
  | { readonly kind: typeof HISTORY_READ.READING }
  | { readonly kind: typeof HISTORY_READ.FAILED }
  | {
      readonly kind: typeof HISTORY_READ.READY;
      readonly description: Description;
      readonly previous: Description | null;
    };

export interface ViewedVersion {
  readonly line: DescriptionRevisionLine;
  readonly current: boolean;
  readonly read: VersionRead;
}

export interface HeldHistory {
  readonly rows: DescriptionRevisionsAnswer | undefined;
  readonly failed: boolean;
  readonly pageable: boolean;
  readonly onRetry: () => void;
}

export interface DescriptionHistorySource {
  readPage: (taskId: string, before: number) => Promise<TasksRevisionsAnswer>;
  restore: (taskId: string, seq: number) => Promise<boolean>;
}

export interface OpenedSections {
  readonly seq: number;
  readonly heading: string | undefined;
}

export interface HistorySpot {
  readonly revision: number | undefined;
  readonly opened: OpenedSections | undefined;
  readonly listed?: boolean;
}

export interface DescriptionHistoryControl {
  list: HistoryList;
  selected: number | undefined;
  viewing: ViewedVersion | undefined;
  onSelect: (seq: number) => void;
  spot: HistorySpot | undefined;
  onOpenSections: (seq: number) => void;
  onChooseSection: (heading: string | undefined) => void;
  onCloseSections: () => void;
  listed: boolean;
  onList: () => void;
  onRetry: () => void;
  onRetryVersion: () => void;
  onLoadEarlier: () => Promise<boolean>;
  onRestore: (seq?: number) => Promise<ActedResult>;
}

const RESTORE_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: VERSION_HISTORY_WORDS.RESTORE_REFUSED,
};

function listOf(
  rows: DescriptionRevisionsAnswer | undefined,
  failed: boolean,
  pageable: boolean,
): HistoryList | undefined {
  if (rows !== undefined) {
    return { kind: HISTORY_READ.READY, revisions: rows.revisions, earlier: rows.earlier, pageable };
  }

  return failed ? { kind: HISTORY_READ.FAILED } : undefined;
}

function taskRevisionQueryOptions(
  taskId: string | undefined,
  seq: number | undefined,
  editedAt: number | undefined,
  name: string | undefined,
) {
  return queryOptions({
    queryKey: taskRevisionKey(taskId, seq, editedAt, name),
    queryFn:
      taskId === undefined || seq === undefined
        ? skipToken
        : () => askAct(ACT_KIND.TASKS_REVISION, { taskId, seq }),
    retry: false,
  });
}

function versionRead(version: UseQueryResult<TasksRevisionAnswer>): VersionRead {
  const failed = readFailed(version);

  if (version.isPending || (version.isFetching && failed)) return { kind: HISTORY_READ.READING };

  if (failed || version.data === undefined || !("revision" in version.data)) {
    return { kind: HISTORY_READ.FAILED };
  }

  return {
    kind: HISTORY_READ.READY,
    description: version.data.revision.description,
    previous: version.data.revision.previous,
  };
}

export function useDescriptionHistory(input: {
  source: DescriptionHistorySource;
  taskId: string | undefined;
  history: HeldHistory;
  editedAt: number | undefined;
  name: string | undefined;
  at: HistorySpot | undefined;
  seek: number | undefined;
  narrow: boolean;
  onMove: (spot: HistorySpot) => void;
  onSought: () => void;
  onRestored: (undo: (() => Promise<Kept>) | undefined) => void;
}): DescriptionHistoryControl {
  const { source, taskId, history, editedAt, name, at, seek, narrow, onRestored } = input;
  const latest = useRef({ source, onMove: input.onMove, onSought: input.onSought });
  latest.current = { source, onMove: input.onMove, onSought: input.onSought };
  const chosen = taskId === undefined ? undefined : at;
  const reading = chosen !== undefined;

  const heldRows = reading ? history.rows : undefined;
  const heldFailed = reading && history.failed;
  const heldPageable = history.pageable;

  const held = useMemo(
    () => listOf(heldRows, heldFailed, heldPageable),
    [heldRows, heldFailed, heldPageable],
  );

  const revisions = held?.kind === HISTORY_READ.READY ? held.revisions : [];
  const newest = revisions[0]?.seq;

  const current =
    held?.kind === HISTORY_READ.READY &&
    (editedAt === undefined || (revisions[0]?.lastEdit.at ?? -1) >= editedAt);

  const complete = current && held.earlier === undefined;
  const seeking = reading ? seek : undefined;

  const sought =
    seeking === undefined || !current ? undefined : revisionOfSave(revisions, seeking, complete);

  const returned = seeking === undefined ? chosen?.revision : undefined;

  const unread =
    returned !== undefined && current && !revisions.some((line) => line.seq === returned);

  const readBefore =
    (seeking !== undefined && sought === undefined) || unread
      ? current && held.pageable
        ? held.earlier
        : undefined
      : undefined;

  useEffect(() => {
    if (sought === undefined) return;
    latest.current.onMove({ revision: sought, opened: undefined, listed: false });
    latest.current.onSought();
  }, [sought]);
  const gaveWay = unread && complete;
  useEffect(() => {
    if (gaveWay) latest.current.onMove({ revision: undefined, opened: undefined, listed: true });
  }, [gaveWay]);

  const seq = !reading ? undefined : seeking === undefined ? (chosen.revision ?? newest) : sought;

  const versionQuery = useQuery({
    ...taskRevisionQueryOptions(taskId, seq, editedAt, name),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === taskId && previousQuery?.queryKey[2] === seq
        ? previous
        : undefined,
  });

  const read = versionRead(versionQuery);
  const readAgain = versionQuery.refetch;

  const onSelect = useCallback(
    (chosenSeq: number) => {
      if (chosen === undefined) return;
      const same = seeking === undefined && seq === chosenSeq;

      if (same && read.kind === HISTORY_READ.FAILED) void readAgain();

      if (same && chosen.listed !== true) return;
      latest.current.onMove({ revision: chosenSeq, opened: undefined, listed: false });
    },
    [chosen, seeking, seq, read.kind, readAgain],
  );

  const onRetry = history.onRetry;
  const onRetryVersion = useCallback(() => void readAgain(), [readAgain]);
  useRegained(() => {
    if (chosen === undefined) return;

    if (read.kind === HISTORY_READ.FAILED || read.kind === HISTORY_READ.READING) onRetryVersion();
  });

  const onOpenSections = (sectionsOf: number) =>
    latest.current.onMove({
      revision: sectionsOf,
      opened: { seq: sectionsOf, heading: undefined },
      listed: true,
    });

  const onChooseSection = (heading: string | undefined) => {
    if (chosen?.opened === undefined) return;
    latest.current.onMove({ ...chosen, opened: { ...chosen.opened, heading }, listed: false });
  };

  const onCloseSections = () => {
    if (chosen === undefined) return;
    latest.current.onMove({ revision: chosen.revision, opened: undefined, listed: narrow });
  };

  const onList = () => {
    if (chosen !== undefined) latest.current.onMove({ ...chosen, listed: true });
  };

  const onLoadEarlier = async (): Promise<boolean> => {
    if (
      taskId === undefined ||
      held?.kind !== HISTORY_READ.READY ||
      held.earlier === undefined ||
      !held.pageable
    ) {
      return false;
    }

    const answer = await source.readPage(taskId, held.earlier).catch(() => undefined);

    return answer !== undefined && !("failure" in answer);
  };

  const standingOn = useRef({ taskId, returned });
  standingOn.current = { taskId, returned };
  useEffect(() => {
    if (readBefore === undefined || taskId === undefined) return;
    onLoadEarlier().then((landed) => {
      const now = standingOn.current;

      if (landed || now.taskId !== taskId) return;

      if (seeking !== undefined) latest.current.onSought();
      else if (now.returned === returned) {
        latest.current.onMove({ revision: undefined, opened: undefined, listed: true });
      }
    });
  }, [readBefore]);

  const onRestore = async (at = seq): Promise<ActedResult> => {
    if (taskId === undefined || at === undefined) return RESTORE_REFUSED;
    const before = newest;
    const restored = await askKept(source.restore(taskId, at));

    if (!restored.kept) return { ...RESTORE_REFUSED, cause: restored.cause };
    onRestored(
      before === undefined || before === at
        ? undefined
        : () => askKept(latest.current.source.restore(taskId, before)),
    );

    return { status: ACTION_RESULT_STATUS.ACCEPTED };
  };

  const opened = chosen?.opened?.seq === seq ? chosen?.opened : undefined;
  const revision = chosen?.revision;
  const openedSeq = opened?.seq;
  const heading = opened?.heading;

  const spot = useMemo((): HistorySpot | undefined => {
    if (!reading) return undefined;

    return { revision, opened: openedSeq === undefined ? undefined : { seq: openedSeq, heading } };
  }, [reading, revision, openedSeq, heading]);

  const line = revisions.find((each) => each.seq === seq);

  return {
    list: held ?? { kind: HISTORY_READ.READING },
    selected: seq,
    viewing:
      chosen === undefined || line === undefined
        ? undefined
        : {
            line,
            current: newest === line.seq,
            read,
          },
    onSelect,
    spot,
    onOpenSections,
    onChooseSection,
    onCloseSections,
    listed: chosen?.listed ?? true,
    onList,
    onRetry,
    onRetryVersion,
    onLoadEarlier,
    onRestore,
  };
}
