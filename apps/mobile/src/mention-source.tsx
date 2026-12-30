import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { type InboxRow, inboxRowsOf } from "@repo/features/inbox-digest";
import { linkWorkspaceStep } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectInboxHoldings, selectWorkspaces } from "@repo/host/app-state-reads";
import { INBOX_WHOLE, inboxHoldingsOfRows } from "@repo/host/inbox-rows";
import { windowRows } from "@repo/host/read-window";
import {
  useToday,
  type WorkspaceMentionReads,
  type WorkspaceMentionsRead,
  workspaceMentionsBuilder,
} from "@repo/ui-native";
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
import { useFeatureFlag } from "./early-access.js";
import { useAppState } from "./host/use-app-state.js";
import { useInboxRows } from "./inbox/inbox-rows.js";
import { useMemberMachines } from "./member-machines.js";
import { useListedMembers } from "./member-pictures.js";
import { useManagersRead, useWorkspaceAgents, useWorkspaceTasks } from "./tasks/task-windows.js";
import { useModelCatalog } from "./tasks/use-start.js";

interface MentionSourceStore {
  readonly want: (box: symbol, workspaceId: string | undefined) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly read: () => WorkspaceMentionsRead | undefined;
}

const MentionSourceContext = createContext<MentionSourceStore | undefined>(undefined);

const selectNoThreads = (): undefined => undefined;

const selectThreads = (state: AppStateSnapshot) =>
  state[LIVE_READ.INBOX_ITEMS].rows?.[INBOX_SCOPE_KIND.TASK];

const NO_TASKS: WorkspaceMentionReads["tasks"] = [];

const NO_AUTOMATIONS: WorkspaceMentionReads["automations"] = [];

const NO_MACHINES: WorkspaceMentionReads["machines"] = [];

function useMentionWorkspace(workspaceId: string | undefined) {
  const workspaces = useAppState(selectWorkspaces);

  return {
    step: workspaces === undefined ? undefined : linkWorkspaceStep(workspaceId, workspaces),
    workspaceName: workspaces?.find(({ id }) => id === workspaceId)?.name,
  };
}

export function usePeopleAndManagerMentions(
  workspaceId: string | undefined,
): WorkspaceMentionsRead | undefined {
  const { step, workspaceName } = useMentionWorkspace(workspaceId);
  const members = useListedMembers(workspaceId);

  const managers = windowRows(useManagersRead(workspaceId));

  const models = useModelCatalog()?.models;
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME);

  return useMemo(
    () =>
      workspaceId === undefined || step === undefined
        ? undefined
        : workspaceMentionsBuilder()({
            workspaceId,
            step,
            workspaceName,
            members,
            agents: managers,
            tasks: NO_TASKS,
            threads: undefined,
            automations: NO_AUTOMATIONS,
            machines: NO_MACHINES,
            models,
            personalNames,
            now: 0,
          }),
    [workspaceId, step, workspaceName, members, managers, models, personalNames],
  );
}

function useWorkspaceMentionReads(
  workspaceId: string | undefined,
): WorkspaceMentionReads | undefined {
  const { step, workspaceName } = useMentionWorkspace(workspaceId);
  const members = useListedMembers(workspaceId);
  const automations = useWorkspaceAutomations(workspaceId).rows;
  const machines = useMemberMachines(workspaceId);

  const agents = useWorkspaceAgents(workspaceId);

  const tasks = useWorkspaceTasks(workspaceId);

  const held = useAppState(workspaceId === undefined ? selectNoThreads : selectThreads);

  const told = useAppState(selectInboxHoldings);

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
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME);
  const today = useToday();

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
            personalNames,
            now: today,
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
      personalNames,
      today,
    ],
  );
}

export function MentionSourceProvider({ children }: { readonly children: ReactNode }) {
  const wants = useRef(new Map<symbol, string>());
  const [wanted, setWanted] = useState<string | undefined>(undefined);
  const reads = useWorkspaceMentionReads(wanted);
  const listeners = useRef(new Set<() => void>());
  const held = useRef<WorkspaceMentionsRead | undefined>(undefined);
  const [build] = useState(workspaceMentionsBuilder);

  useEffect(() => {
    held.current = reads === undefined ? undefined : build(reads);

    for (const listener of listeners.current) listener();
  }, [reads, build]);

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
      read: () => held.current,
    }),
    [],
  );

  return <MentionSourceContext value={store}>{children}</MentionSourceContext>;
}

export function useMentionSource(
  workspaceId: string | undefined,
  asking: boolean,
): WorkspaceMentionsRead | undefined {
  const store = useContext(MentionSourceContext);

  if (store === undefined) throw new Error("A composer read mentions outside their source.");

  const [box] = useState(() => Symbol("mention-box"));
  const wanted = asking ? workspaceId : undefined;

  useEffect(() => store.want(box, wanted), [store, box, wanted]);
  useEffect(() => () => store.want(box, undefined), [store, box]);

  const read = useSyncExternalStore(store.subscribe, () => (asking ? store.read() : undefined));

  return read?.rows.workspaceId === workspaceId ? read : undefined;
}
