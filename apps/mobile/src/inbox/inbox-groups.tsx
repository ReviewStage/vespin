import { inboxRowOf } from "@repo/features/inbox-digest";
import {
  holderWorkspaceId,
  type InboxAnyHolder,
  type InboxGroup,
  type InboxWaiting,
  inboxRowGroups,
  inboxWaitingAt,
  inboxWaitingKept,
  NO_INBOX_WAITING,
} from "@repo/features/inbox-list-model";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppInboxItems, AppStateSnapshot } from "@repo/host/app-state";
import {
  answerKeeper,
  inboxGroupsIn,
  selectInboxBeyondFeed,
  selectInboxHeldBeyondFeed,
  selectInboxHoldings,
  selectInboxOlder,
  selectInboxReader,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import {
  INBOX_ATTENTION,
  INBOX_REACH,
  INBOX_WHOLE,
  type InboxReach,
  inboxHoldingsAt,
  inboxHoldingsOfRows,
  openedBy,
  type PlacedInboxRow,
} from "@repo/host/inbox-rows";
import { type HeldValue, heldValue, useHeldValue } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useState,
} from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { LAUNCH_PHASE, noteLaunchPhase } from "../launch-phases.js";
import { useAgentRowsOf, useTaskRowsOf } from "../tasks/task-windows.js";
import { useInboxRow, useInboxRows, useInboxRowsPlace } from "./inbox-rows.js";
import { useSendsDrawn, useSendsDrawnOnRows } from "./use-thread-answer.js";

const NO_GROUPS: readonly InboxGroup<InboxAnyHolder>[] = [];

const NO_WHOLE_GROUPS: readonly InboxGroup<InboxAnyHolder, InboxItem>[] = [];

const NO_HOLDERS: readonly string[] = [];

const NO_WORKSPACES: readonly Workspace[] = [];

interface InboxGroupsRead {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly listed: readonly InboxGroup<InboxAnyHolder>[];
  readonly read: boolean;
}

const NOT_READ: InboxGroupsRead = { groups: NO_GROUPS, listed: NO_GROUPS, read: false };

const asWhole = (item: InboxItem): InboxItem => item;

function useHoldersListed(
  holdings:
    | { readonly tasks: readonly { readonly taskId: string }[]; readonly agents: object }
    | undefined,
) {
  const holders = useMemo(
    () => holdings?.tasks.map(({ taskId }) => taskId) ?? NO_HOLDERS,
    [holdings],
  );

  const agentHolders = useMemo(
    () => (holdings === undefined ? NO_HOLDERS : Object.keys(holdings.agents)),
    [holdings],
  );

  return {
    listed: useTaskRowsOf(holders),
    listedAgents: useAgentRowsOf(agentHolders),
  };
}

function beyondFeedAt(
  state: AppStateSnapshot,
  reach: InboxReach | undefined,
  place: InboxSearchPlace | undefined,
): AppInboxItems {
  const older = selectInboxOlder(state);

  if (reach?.kind === INBOX_REACH.WHOLE && place !== undefined)
    return selectInboxBeyondFeed(state, { older: true, place }) ?? older;

  if (reach !== undefined && openedBy(reach) !== undefined)
    return selectInboxHeldBeyondFeed(state) ?? older;

  return older;
}

function useGroupsOf(
  workspaceId: string | undefined,
  reach: InboxReach | undefined,
  place?: InboxSearchPlace | undefined,
): InboxGroupsRead {
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const rows = useInboxRows(told?.stored === true ? reach : undefined);

  return useGroupsOfRows(workspaceId, reach, rows, place);
}

function useGroupsOfRows(
  workspaceId: string | undefined,
  reach: InboxReach | undefined,
  rows: readonly PlacedInboxRow[] | undefined,
  place?: InboxSearchPlace | undefined,
): InboxGroupsRead {
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const stored = told?.stored === true;

  const beyond = useCallback(
    (state: AppStateSnapshot) => beyondFeedAt(state, reach, place),
    [reach, place],
  );

  const { data: older } = useQuery({ ...appStateQuery, select: beyond });

  const kept = useMemo(
    () =>
      reach === undefined || told?.stored !== true || rows === undefined || older === undefined
        ? undefined
        : inboxHoldingsAt(inboxHoldingsOfRows(rows, told), reach, older, inboxRowOf),
    [reach, told, rows, older],
  );

  const whole = useMemo(
    () =>
      reach === undefined || told === undefined || stored || older === undefined
        ? undefined
        : inboxHoldingsAt(told, reach, older, asWhole),
    [reach, told, stored, older],
  );

  const { listed, listedAgents } = useHoldersListed(kept?.listed ?? whole?.listed);
  const read = kept !== undefined || whole !== undefined;

  useEffect(() => {
    if (read) noteLaunchPhase(LAUNCH_PHASE.INBOX);
  }, [read]);

  useEffect(() => {
    if (stored) noteLaunchPhase(LAUNCH_PHASE.KEPT_TOLD);
  }, [stored]);

  return useMemo(() => {
    if (kept !== undefined) {
      const groups = inboxGroupsIn(kept.counted, listed, workspaceId, listedAgents);

      return {
        groups,
        listed:
          kept.listed === kept.counted
            ? groups
            : inboxGroupsIn(kept.listed, listed, workspaceId, listedAgents),
        read: true,
      };
    }

    if (whole === undefined) return NOT_READ;
    const groups = inboxRowGroups(inboxGroupsIn(whole.counted, listed, workspaceId, listedAgents));

    return {
      groups,
      listed:
        whole.listed === whole.counted
          ? groups
          : inboxRowGroups(inboxGroupsIn(whole.listed, listed, workspaceId, listedAgents)),
      read: true,
    };
  }, [kept, whole, listed, workspaceId, listedAgents]);
}

interface AttentionHeld {
  readonly all: InboxGroupsRead;
  readonly waiting: ReadonlyMap<string | undefined, InboxWaiting>;
  readonly inWorkspace: Map<string, InboxGroupsRead>;
}

const ATTENTION_UNREAD: AttentionHeld = {
  all: NOT_READ,
  waiting: new Map(),
  inWorkspace: new Map(),
};

interface ChosenInbox {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly listed: readonly InboxGroup<InboxAnyHolder>[];
  readonly whole: readonly InboxGroup<InboxAnyHolder, InboxItem>[];
  readonly read: boolean;
  readonly chosen: Workspace | undefined;
  readonly workspaces: number;
}

const CHOSEN_UNREAD: ChosenInbox = {
  groups: NO_GROUPS,
  listed: NO_GROUPS,
  whole: NO_WHOLE_GROUPS,
  read: false,
  chosen: undefined,
  workspaces: 0,
};

interface InboxShared {
  readonly attention: HeldValue<AttentionHeld>;
  readonly chosen: HeldValue<ChosenInbox>;
}

function inboxShared(): InboxShared {
  return { attention: heldValue(ATTENTION_UNREAD), chosen: heldValue(CHOSEN_UNREAD) };
}

const UNSHARED = inboxShared();

const InboxGroupsShared = createContext(UNSHARED);

function inWorkspaceOf(held: AttentionHeld, workspaceId: string | undefined): InboxGroupsRead {
  if (workspaceId === undefined) return held.all;
  const kept = held.inWorkspace.get(workspaceId);

  if (kept !== undefined) return kept;

  const groups = held.all.groups.filter((group) => holderWorkspaceId(group.holder) === workspaceId);

  const read = { groups, listed: groups, read: held.all.read };
  held.inWorkspace.set(workspaceId, read);

  return read;
}

export function InboxGroupsProvider({ children }: { readonly children: ReactNode }) {
  const [shared] = useState(inboxShared);
  const place = useInboxRowsPlace();

  return (
    <InboxGroupsShared.Provider value={shared}>
      <InboxSharedReads key={place} shared={shared} />
      {children}
    </InboxGroupsShared.Provider>
  );
}

function InboxSharedReads({ shared }: { readonly shared: InboxShared }) {
  return (
    <>
      <InboxAttentionRead store={shared.attention} />
      <ChosenInboxRead store={shared.chosen} />
    </>
  );
}

function InboxAttentionRead({ store }: { readonly store: HeldValue<AttentionHeld> }) {
  const all = useGroupsOf(undefined, INBOX_ATTENTION);
  const drawn = useSendsDrawnOnRows(all.groups);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const [dueTurns, dueCame] = useReducer((turns: number) => turns + 1, 0);

  useLayoutEffect(() => {
    const { waiting, nextReminderDue } = inboxWaitingAt(drawn, readerId, Date.now());

    store.set({
      all,
      waiting: inboxWaitingKept(store.read().waiting, waiting),
      inWorkspace: new Map(),
    });

    if (nextReminderDue === undefined) return;
    const timer = setTimeout(dueCame, Math.max(0, nextReminderDue - Date.now()));

    return () => clearTimeout(timer);
  }, [store, all, drawn, readerId, dueTurns]);

  return null;
}

function ChosenInboxRead({ store }: { readonly store: HeldValue<ChosenInbox> }) {
  const inbox = useChosenInboxOf(INBOX_WHOLE, undefined);

  useLayoutEffect(() => store.set(inbox), [store, inbox]);

  return null;
}

export function useInboxGroupsIn(
  workspaceId: string | undefined,
  reach: InboxReach = INBOX_ATTENTION,
): readonly InboxGroup<InboxAnyHolder>[] {
  return useInboxGroupsRead(workspaceId, reach).groups;
}

export function useInboxGroupsRead(
  workspaceId: string | undefined,
  reach: InboxReach = INBOX_ATTENTION,
  place?: InboxSearchPlace | undefined,
): InboxGroupsRead {
  return useGroupsRead(workspaceId, reach, place);
}

function useGroupsRead(
  workspaceId: string | undefined,
  reach: InboxReach | undefined,
  place: InboxSearchPlace | undefined,
): InboxGroupsRead {
  const store = useContext(InboxGroupsShared).attention;
  const sharing = store !== UNSHARED.attention;
  const shared = reach === INBOX_ATTENTION && sharing;
  const covered = shared || (reach?.kind === INBOX_REACH.ATTENTION && sharing);
  const own = useGroupsOf(workspaceId, shared ? undefined : reach, place);

  const held = useHeldValue(store, (attention) =>
    covered ? inWorkspaceOf(attention, workspaceId) : undefined,
  );

  if (shared || !own.read) return held ?? own;

  return own;
}

function holdsRow(holder: InboxAnyHolder, row: PlacedInboxRow): boolean {
  return "task" in holder
    ? holder.task.id === row.taskId
    : row.taskId === null && holder.agent.id === row.agentId;
}

export function useInboxThreadRowRead(id: string | undefined, reach: InboxReach): InboxGroupsRead {
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const row = useInboxRow(told?.stored === true ? id : undefined);
  const rows = useMemo(() => (row === undefined ? undefined : [row]), [row]);
  const own = useGroupsOfRows(undefined, rows === undefined ? undefined : reach, rows);

  const drawn = useHeldValue(useContext(InboxGroupsShared).attention, (attention) =>
    row === undefined
      ? undefined
      : attention.all.groups.find((group) => holdsRow(group.holder, row))?.holder,
  );

  return useMemo(() => {
    if (row === undefined || drawn === undefined || own.listed.length > 0) return own;
    const groups: readonly InboxGroup<InboxAnyHolder>[] = [{ holder: drawn, items: [row] }];

    return { groups, listed: groups, read: true };
  }, [own, row, drawn]);
}

export function useInboxWaitingIn(ids: readonly string[]): readonly number[] {
  const waiting = useHeldValue(
    useContext(InboxGroupsShared).attention,
    (attention) => attention.waiting,
  );

  const [keep] = useState(answerKeeper<readonly number[]>);

  return useMemo(() => keep(ids.map((id) => waiting.get(id)?.total ?? 0)), [keep, ids, waiting]);
}

export function useInboxWaiting(workspaceId: string | undefined): InboxWaiting {
  return useHeldValue(
    useContext(InboxGroupsShared).attention,
    (attention) => attention.waiting.get(workspaceId) ?? NO_INBOX_WAITING,
  );
}

export function useInboxWholeGroupsIn(
  workspaceId: string | undefined,
  reach: InboxReach = INBOX_ATTENTION,
): readonly InboxGroup<InboxAnyHolder, InboxItem>[] {
  return useWholeGroupsOf(workspaceId, reach);
}

function useWholeGroupsOf(
  workspaceId: string | undefined,
  reach: InboxReach | undefined,
): readonly InboxGroup<InboxAnyHolder, InboxItem>[] {
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });

  const beyond = useCallback(
    (state: AppStateSnapshot) => beyondFeedAt(state, reach, undefined),
    [reach],
  );

  const { data: older } = useQuery({ ...appStateQuery, select: beyond });

  const holdings = useMemo(
    () =>
      reach === undefined || told === undefined || told.stored === true || older === undefined
        ? undefined
        : inboxHoldingsAt(told, reach, older, asWhole).listed,
    [told, reach, older],
  );

  const { listed, listedAgents } = useHoldersListed(holdings);

  return useMemo(
    () =>
      holdings === undefined
        ? NO_WHOLE_GROUPS
        : inboxGroupsIn(holdings, listed, workspaceId, listedAgents),
    [holdings, listed, workspaceId, listedAgents],
  );
}

function countedOf(
  counted: readonly InboxGroup<InboxAnyHolder>[],
  listed: readonly InboxGroup<InboxAnyHolder>[],
  drawn: readonly InboxGroup<InboxAnyHolder>[],
): readonly InboxGroup<InboxAnyHolder>[] {
  if (counted === listed) return drawn;
  const ids = new Set(counted.flatMap(({ items }) => items.map(({ id }) => id)));

  return drawn.flatMap((group) => {
    const items = group.items.filter(({ id }) => ids.has(id));

    if (items.length === 0) return [];

    return items.length === group.items.length ? [group] : [{ ...group, items }];
  });
}

function useChosenInboxOf(
  reach: InboxReach | undefined,
  place: InboxSearchPlace | undefined,
): ChosenInbox {
  const { data: workspaces = NO_WORKSPACES } = useQuery({
    ...appStateQuery,
    select: selectWorkspaces,
  });

  const { chosen } = useChosenWorkspace(workspaces);

  const {
    groups: read,
    listed: readListed,
    read: answered,
  } = useGroupsRead(chosen?.id, reach, place);

  const listed = useSendsDrawnOnRows(readListed);
  const groups = useMemo(() => countedOf(read, readListed, listed), [read, readListed, listed]);
  const whole = useSendsDrawn(useWholeGroupsOf(chosen?.id, reach));
  const count = workspaces.length;

  return useMemo(
    () => ({ groups, listed, whole, read: answered, chosen, workspaces: count }),
    [groups, listed, whole, answered, chosen, count],
  );
}

export function useChosenInbox(
  reach: InboxReach = INBOX_ATTENTION,
  place?: InboxSearchPlace | undefined,
): ChosenInbox {
  const store = useContext(InboxGroupsShared).chosen;
  const shared = reach === INBOX_WHOLE && place === undefined && store !== UNSHARED.chosen;
  const own = useChosenInboxOf(shared ? undefined : reach, place);
  const held = useHeldValue(store, (inbox) => (shared ? inbox : undefined));

  return held ?? own;
}

function itemThreadIn(
  whole: readonly InboxGroup<InboxAnyHolder, InboxItem>[],
  itemId: string,
): readonly InboxMessage[] | undefined {
  for (const group of whole) {
    const found = group.items.find((each) => each.id === itemId);

    if (found !== undefined) return found.thread;
  }

  return undefined;
}

export function useChosenInboxItemThread(
  itemId: string | undefined,
): readonly InboxMessage[] | undefined {
  const store = useContext(InboxGroupsShared).chosen;
  const shared = itemId !== undefined && store !== UNSHARED.chosen;
  const own = useChosenInboxOf(itemId === undefined || shared ? undefined : INBOX_WHOLE, undefined);

  const held = useHeldValue(store, (inbox) =>
    shared ? itemThreadIn(inbox.whole, itemId) : undefined,
  );

  if (itemId === undefined) return undefined;

  return shared ? held : itemThreadIn(own.whole, itemId);
}
