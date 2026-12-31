import { hashKey } from "@tanstack/react-query";
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { AppHostRead, AppHostReads } from "../app-state.js";
import { type HeldRead, heldRead } from "../held-read.js";
import type {
  HostReadTransport,
  LiveReadName,
  LiveReadSource,
  ReadSource,
  RetriedFollow,
  ShellState,
  TaskListPart,
  TaskListRows,
} from "../read-transport.js";
import type { ReadWindow } from "../read-window.js";
import type { RowGroupOf } from "../task-list-row-readers.js";
import { type LiveReadQuery, liveReadNameOf } from "./live-read-query.js";
import {
  type LiveReadHeld,
  useHeldBeforeReleased,
  useHeldOver,
  useSameQuery,
} from "./live-reads.js";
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

function sourceOf<Read extends LiveReadName>(
  transport: HostReadTransport,
  query: LiveReadQuery<Read>,
): LiveReadSource<AppHostReads[Read]> {
  return query.asked === undefined
    ? NOTHING_ASKED
    : transport.liveRead(liveReadNameOf(query), query.asked);
}

export function useLiveReadSource(): <Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
) => LiveReadSource<AppHostReads[Read]> {
  const transport = useHostRead();

  return useCallback((query) => sourceOf(transport, query), [transport]);
}

function useSource<Read extends LiveReadName>(
  query: LiveReadQuery<Read>,
): LiveReadSource<AppHostReads[Read]> {
  const transport = useHostRead();

  return useMemo(() => sourceOf(transport, query), [transport, query]);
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

export function useReadHold<Read extends LiveReadName>(asked: LiveReadQuery<Read>): void {
  const source = useSource(useSameQuery(asked));

  useEffect(() => source.subscribe(() => undefined), [source]);
}

function sourcesTogether<Rows>(
  sources: readonly LiveReadSource<Rows>[],
): ReadSource<readonly (AppHostRead<Rows> | undefined)[]> {
  let held: readonly (AppHostRead<Rows> | undefined)[] = [];

  return {
    snapshot: () => {
      const now = sources.map((source) => source.snapshot());

      if (now.length !== held.length || now.some((read, at) => read !== held[at])) held = now;

      return held;
    },
    subscribe: (listener) => {
      const releases = sources.map((source) => source.subscribe(listener));

      return () => {
        for (const release of releases) release();
      };
    },
  };
}

export function useReads<Read extends LiveReadName>(
  asked: readonly LiveReadQuery<Read>[],
): readonly HeldRead<AppHostReads[Read]>[] {
  const transport = useHostRead();
  const { queries } = useSameQuery({ key: hashKey(asked.map(({ key }) => key)), queries: asked });

  const sources = useMemo(
    () => queries.map((query) => sourceOf(transport, query)),
    [transport, queries],
  );

  useHeldBeforeReleased(
    useCallback(() => sources.map((source) => source.subscribe(() => undefined)), [sources]),
  );

  const together = useMemo(() => sourcesTogether(sources), [sources]);

  const reads = useSyncExternalStore(together.subscribe, together.snapshot, together.snapshot);

  return useMemo(() => reads.map((read) => heldRead(read)), [reads]);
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
