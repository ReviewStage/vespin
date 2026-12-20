import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { type InboxRow, inboxRowsOf } from "@repo/features/inbox-digest";
import { linkWorkspaceStep } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectInboxHoldings, selectWorkspaces } from "@repo/host/app-state-reads";
import { INBOX_WHOLE, inboxHoldingsOfRows } from "@repo/host/inbox-rows";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  type WorkspaceMentionReads,
  type WorkspaceMentionsRead,
  workspaceMentionsBuilder,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useWorkspaceAutomations } from "./automations/use-automations.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useInboxRows } from "./inbox/inbox-rows.js";
import { useMemberMachines } from "./member-machines.js";
import { useListedMembers } from "./member-pictures.js";
import { useAgentWindow, useTaskWindow } from "./tasks/task-windows.js";
import { useModelCatalog } from "./tasks/use-start.js";

interface HeldReads {
  readonly reads: WorkspaceMentionReads | undefined;
  readonly built: WorkspaceMentionsRead | undefined;
}

interface MentionSourceStore {
  readonly want: (box: symbol, workspaceId: string | undefined) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly read: () => WorkspaceMentionsRead | undefined;
}

const MentionSourceContext = createContext<MentionSourceStore | undefined>(undefined);

const selectNoThreads = (): undefined => undefined;

const selectThreads = (state: AppStateSnapshot) =>
  state[LIVE_READ.INBOX_ITEMS].rows?.[INBOX_SCOPE_KIND.TASK];

function useWorkspaceMentionReads(
  workspaceId: string | undefined,
): WorkspaceMentionReads | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;
  const step = workspaces === undefined ? undefined : linkWorkspaceStep(workspaceId, workspaces);
  const workspaceName = workspaces?.find(({ id }) => id === workspaceId)?.name;
  const members = useListedMembers(workspaceId);
  const automations = useWorkspaceAutomations(workspaceId).rows;
  const machines = useMemberMachines(workspaceId);

  const agents = useAgentWindow(
    workspaceId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.WORKSPACE, workspaceId, archived: false },
  );

  const tasks = useTaskWindow(
    workspaceId === undefined ? undefined : { kind: TASK_WINDOW.WORKSPACE, workspaceId },
  );

  const held = useQuery({
    ...appStateQuery,
    select: workspaceId === undefined ? selectNoThreads : selectThreads,
  }).data;

  const told = useQuery({ ...appStateQuery, select: selectInboxHoldings }).data;

  const keptRows = useInboxRows(
    workspaceId !== undefined && told?.stored === true ? INBOX_WHOLE : undefined,
  );

  const threads = useMemo(
    (): Readonly<Record<string, readonly InboxRow[]>> | undefined =>
      told?.stored === true
        ? Object.fromEntries(inboxHoldingsOfRows(keptRows ?? [], told).read)
        : held === undefined
          ? undefined
          : Object.fromEntries(
              Object.entries(held).map(([holder, items]) => [holder, inboxRowsOf(items)]),
            ),
    [told, keptRows, held],
  );

  const models = useModelCatalog()?.models;

  return useMemo(
    () =>
      workspaceId === undefined || step === undefined
        ? undefined
        : {
            workspaceId,
            step,
            workspaceName,
            members,
            agents,
            tasks,
            threads,
            automations,
            machines,
            models,
          },
    [
      workspaceId,
      step,
      workspaceName,
      members,
      agents,
      tasks,
      threads,
      automations,
      machines,
      models,
    ],
  );
}

export function MentionSourceProvider({ children }: { readonly children: ReactNode }) {
  const wants = useRef(new Map<symbol, string>());
  const [wanted, setWanted] = useState<string | undefined>(undefined);
  const reads = useWorkspaceMentionReads(wanted);
  const listeners = useRef(new Set<() => void>());
  const held = useRef<HeldReads>({ reads: undefined, built: undefined });
  const [build] = useState(workspaceMentionsBuilder);

  useEffect(() => {
    held.current = { reads, built: undefined };

    for (const listener of listeners.current) listener();
  }, [reads]);

  const store = useMemo(
    (): MentionSourceStore => ({
      want: (box, workspaceId) => {
        wants.current.delete(box);

        if (workspaceId !== undefined) wants.current.set(box, workspaceId);

        setWanted([...wants.current.values()].at(-1));
      },
      subscribe: (listener) => {
        listeners.current.add(listener);

        return () => listeners.current.delete(listener);
      },
      read: () => {
        const now = held.current;

        if (now.built === undefined && now.reads !== undefined) {
          held.current = { reads: now.reads, built: build(now.reads) };
        }

        return held.current.built;
      },
    }),
    [build],
  );

  return <MentionSourceContext value={store}>{children}</MentionSourceContext>;
}

export function useMentionSource(
  workspaceId: string | undefined,
  reading: boolean,
  asking: boolean,
): WorkspaceMentionsRead | undefined {
  const store = useContext(MentionSourceContext);

  if (store === undefined) throw new Error("A composer read mentions outside their source.");

  const [box] = useState(() => Symbol("mention-box"));
  const wanted = reading ? workspaceId : undefined;

  useEffect(() => store.want(box, wanted), [store, box, wanted]);
  useEffect(() => () => store.want(box, undefined), [store, box]);

  const read = useSyncExternalStore(store.subscribe, () => (asking ? store.read() : undefined));

  return read?.rows.workspaceId === workspaceId ? read : undefined;
}
