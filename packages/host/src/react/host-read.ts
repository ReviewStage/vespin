import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import type { HeldRead } from "../held-read.js";
import type {
  HostReadTransport,
  LiveReadName,
  LiveReadSource,
  RetriedFollow,
  ShellState,
  TaskListPart,
  TaskListRows,
} from "../read-transport.js";
import type { ReadWindow } from "../read-window.js";
import type { RowGroupOf } from "../task-list-row-readers.js";
import { type LiveReadQuery, liveReadNameOf } from "./live-read-query.js";
import { type LiveReadHeld, useHeldOver, useSameQuery } from "./live-reads.js";
import { useTaskListGroupsRead, useTaskListRow, useTaskListRowsOf } from "./task-list.js";

const HostReadContext = createContext<HostReadTransport | undefined>(undefined);

export function HostReadProvider({
  transport,
  children,
}: {
  readonly transport: HostReadTransport;
  readonly children?: ReactNode;
}) {
  return createElement(HostReadContext, { value: transport }, children);
}

function useHostRead(): HostReadTransport {
  const transport = useContext(HostReadContext);

  if (transport === undefined) throw new Error("A host read is made outside `HostReadProvider`.");

  return transport;
}

export function useShellState<Slice>(select: (shell: ShellState) => Slice): Slice {
  const { shell } = useHostRead();

  const read = useMemo(() => {
    let held: { readonly shell: ShellState; readonly slice: Slice } | undefined;

    return () => {
      const now = shell.snapshot();

      if (held?.shell !== now) held = { shell: now, slice: select(now) };

      return held.slice;
    };
  }, [shell, select]);

  return useSyncExternalStore(shell.subscribe, read, read);
}

const NOTHING_ASKED: LiveReadSource<never> = {
  snapshot: () => undefined,
  subscribe: () => () => undefined,
  retry: () => Promise.resolve(),
};

function useSource<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
): LiveReadSource<AppHostReads[Read]> {
  const transport = useHostRead();

  return useMemo(
    () =>
      query.asked === undefined
        ? NOTHING_ASKED
        : transport.liveRead(liveReadNameOf(query), query.asked),
    [transport, query],
  );
}

function useSourceRead<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
  source: LiveReadSource<AppHostReads[Read]>,
): HeldRead<AppHostReads[Read]> {
  const live: AppHostRead<AppHostReads[Read]> | undefined = useSyncExternalStore(
    source.subscribe,
    source.snapshot,
    source.snapshot,
  );

  return useHeldOver(query, live);
}

export function useRead<Read extends LiveReadName>(
  asked: LiveReadQuery<Read>,
): HeldRead<AppHostReads[Read]> {
  const query = useSameQuery(asked);

  return useSourceRead(query, useSource(query));
}

export function useTransportLiveRead<Read extends LiveReadName>(
  asked: LiveReadQuery<Read, RetriedFollow<Read>>,
): LiveReadHeld<AppHostReads[Read]> {
  const query = useSameQuery(asked);
  const source = useSource<Read>(query);
  const held = useSourceRead<Read>(query, source);
  const [latest, setLatest] = useState<{ readonly source: typeof source }>();

  const retry = useCallback(async () => {
    const attempt = { source };
    setLatest(attempt);
    await source.retry().catch(() => undefined);
    setLatest((last) => (last === attempt ? undefined : last));
  }, [source]);

  return { held, retry, retrying: latest?.source === source };
}

export function useRow<Part extends TaskListPart>(
  part: Part,
  key: string | undefined,
): TaskListRows[Part] | undefined {
  return useTaskListRow<TaskListRows[Part]>(useHostRead().taskList[part], key);
}

export function useRowsOf<Part extends TaskListPart>(
  part: Part,
  keys: readonly string[],
): readonly TaskListRows[Part][] {
  return useTaskListRowsOf<TaskListRows[Part]>(useHostRead().taskList[part], keys);
}

export function useGroupRows<Part extends TaskListPart>(
  part: Part,
  groupOf: RowGroupOf<TaskListRows[Part]>,
  groups: readonly string[],
  order: (one: TaskListRows[Part], other: TaskListRows[Part]) => number,
): ReadWindow<TaskListRows[Part]> {
  return useTaskListGroupsRead<TaskListRows[Part]>(
    useHostRead().taskList[part],
    groupOf,
    groups,
    order,
  );
}
