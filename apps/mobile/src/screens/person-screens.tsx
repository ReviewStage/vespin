import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { AUTOMATION_DELETE_WORDS, automationDeleteTitle } from "@repo/features/automation-words";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { holderTask, openItems, waitsOnReaderNow } from "@repo/features/inbox-list-model";
import { inboxWaitsOn } from "@repo/features/inbox-wire";
import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { machineName } from "@repo/features/machine-name";
import { MACHINE_STANDING_WORDS } from "@repo/features/machines-settings-words";
import {
  agentStarter,
  PERSON_TASKS_SHOWN,
  type PersonAgent,
  personAutomations,
  personPage,
  personPageEmpty,
  personRef,
} from "@repo/features/person-page-model";
import {
  PERSON_PAGE_WORDS,
  PERSON_SECTION_WORDS,
  personWords,
} from "@repo/features/person-page-words";
import { TASKS_READ } from "@repo/features/tasks-view";
import { loadingWords } from "@repo/features/words";
import { managesWorkspace, WORKSPACE_ROLE_WORDS } from "@repo/features/workspace-role";
import type {
  FormerMember,
  Workspace,
  WorkspaceMachine,
  WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { INBOX_FEED, selectAccount, selectInboxFeed } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BAR_TITLE,
  type BarMenu,
  BUZZ,
  buzz,
  ConfirmAsk,
  EmptyState,
  FailedReadRow,
  GLYPH,
  LIST_LOOK,
  ListSection,
  NoteRow,
  PersonHead,
  RowList,
  Screen,
  TRY_AGAIN_WORDS,
  useColors,
  useMinute,
  useSideRail,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { automationRoute } from "../automations/automation-routes.js";
import { useAutomationActs, useWorkspaceAutomations } from "../automations/use-automations.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow, useLiveFollowsOf } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { useInboxGroupsIn } from "../inbox/inbox-groups.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useLater } from "../later/use-later.js";
import { PLATFORM_SYMBOL } from "../machine-symbol.js";
import { useMemberPictures } from "../member-pictures.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentPullRequestsOf, useAgentWindow, useTaskWindow } from "../tasks/task-windows.js";
import {
  agentLine,
  type ReadListing,
  type TaskAgentLine,
  useListingAsks,
  useTasksListing,
} from "../tasks/use-tasks.js";
import { heldMembers } from "../workspace-people.js";
import { AutomationListRow } from "./automation-screens.js";
import { InboxItemRows } from "./inbox-screens.js";
import {
  MANAGER_ROW_AMONG,
  ManagerTaskRow,
  StatusQuestionAsk,
  TaskAgentRow,
  TaskRows,
  useAgentRowAsk,
  useTaskRowDoors,
} from "./task-screens.js";

function selectListStatus(state: AppStateSnapshot) {
  return state.tasks.listStatus;
}

const NOBODY_LEFT: readonly FormerMember[] = [];

const COPY_FAILED = "The copy did not go.";

function headLine(
  member: Pick<WorkspaceMember, "role" | "email"> | undefined,
  left: boolean,
): string {
  if (member !== undefined) {
    return [WORKSPACE_ROLE_WORDS[member.role], member.email]
      .filter((part) => part !== "")
      .join(" · ");
  }

  return left ? PERSON_PAGE_WORDS.FORMER : PERSON_PAGE_WORDS.OUTSIDE;
}

function copy(words: string): void {
  setStringAsync(words)
    .then(() => buzz(BUZZ.SUCCESS))
    .catch((cause: unknown) => {
      console.error(COPY_FAILED, cause);
      buzz(BUZZ.ERROR);
    });
}

function personMenu({
  link,
  email,
  manage,
}: {
  readonly link: string | undefined;
  readonly email: string | undefined;
  readonly manage: (() => void) | undefined;
}): BarMenu | undefined {
  const copies = [
    ...(link === undefined
      ? []
      : [
          {
            label: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
            symbol: GLYPH.LINK,
            onPress: () => copy(link),
          },
        ]),
    ...(email === undefined || email === ""
      ? []
      : [{ label: PERSON_PAGE_WORDS.COPY_EMAIL, symbol: GLYPH.EMAIL, onPress: () => copy(email) }]),
  ];

  const manages =
    manage === undefined
      ? []
      : [{ items: [{ label: PERSON_PAGE_WORDS.MANAGE, symbol: GLYPH.PEOPLE, onPress: manage }] }];

  if (copies.length === 0 && manages.length === 0) return undefined;

  return {
    label: PERSON_PAGE_WORDS.PERSON,
    symbol: GLYPH.MORE,
    choices: [],
    actions: copies,
    groups: manages,
  };
}

interface PersonMachinesKey {
  readonly workspaceId: string;
  readonly userId: string;
}

function samePersonMachines(one: PersonMachinesKey, other: PersonMachinesKey): boolean {
  return one.workspaceId === other.workspaceId && one.userId === other.userId;
}

function usePersonMachines(workspaceId: string, userId: string) {
  const acts = useHostActs();
  const keys = useMemo(() => [{ workspaceId, userId }], [workspaceId, userId]);

  useLiveFollowsOf(keys, samePersonMachines, (key) =>
    acts[ACT_KIND.WORKSPACE_PERSON_MACHINES_FOLLOW](key),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.PERSON_MACHINES][workspaceId]?.[userId],
      [workspaceId, userId],
    ),
  );

  const retry = () =>
    void acts[ACT_KIND.WORKSPACE_PERSON_MACHINES_RETRY]({ workspaceId, userId }).catch(
      (cause: unknown) => console.error("Reading their machines again did not go.", cause),
    );

  return {
    rows: heldValue(held),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry,
  };
}

function MachineRows({ machines }: { readonly machines: readonly WorkspaceMachine[] }) {
  const listed = machines.map((machine) => ({ deviceId: machine.id, name: machine.name }));

  return machines.map((machine) => (
    <NoteRow
      key={machine.id}
      symbol={PLATFORM_SYMBOL[machine.platform]}
      words={machineName({ deviceId: machine.id, name: machine.name }, listed, undefined)}
      detail={DEVICE_PLATFORM_NAME[machine.platform]}
      line={
        MACHINE_STANDING_WORDS[machine.online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE]
      }
    />
  ));
}

export function PersonScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const read = useTasksListing("");
  const { workspace } = read;

  if (workspace === undefined) {
    return (
      <Screen>
        <EmptyState title={loadingWords("the workspace")} symbol={GLYPH.PERSON} loading />
      </Screen>
    );
  }

  return (
    <FaceAsking>
      <PersonPage key={workspace.id} read={read} workspace={workspace} userId={id} />
    </FaceAsking>
  );
}

function PersonPage({
  read,
  workspace,
  userId,
}: {
  readonly read: ReadListing;
  readonly workspace: Workspace;
  readonly userId: string;
}) {
  const acts = useHostActs();
  const router = useRouter();
  const colors = useColors();
  const onOwnTab = useOnOwnTab();
  const now = useMinute();
  const workspaceId = workspace.id;
  const rail = useSideRail();
  useLiveFollow(workspaceId, (each) =>
    acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: each }),
  );

  const membersHeld = useHeld(useCallback(heldMembers(workspaceId), [workspaceId]));

  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const readerId = account === undefined ? undefined : signedInAccountId(account);
  const you = userId === readerId;
  const pictureOf = useMemberPictures();
  const rows = heldValue(membersHeld);
  const members = rows?.members;
  const former = rows === undefined ? undefined : (rows.former ?? NOBODY_LEFT);
  const member = members?.find((each) => each.userId === userId);
  const left = former?.find((each) => each.userId === userId);

  const theirTasks = useTaskWindow({ kind: TASK_WINDOW.PERSON, workspaceId, userId });

  const theirAgents = useAgentWindow({
    kind: AGENT_WINDOW.WORKING_FOR_MEMBER,
    workspaceId,
    userId,
  });

  const agentTaskIds = useMemo(
    () => [...new Set(theirAgents.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])))],
    [theirAgents],
  );

  const agentTasks = useTaskWindow(
    agentTaskIds.length === 0 ? undefined : { kind: TASK_WINDOW.IDS, ids: agentTaskIds },
  );

  const tasks = useMemo(() => {
    const ids = new Set(theirTasks.map(({ id }) => id));

    return [...theirTasks, ...agentTasks.filter(({ id }) => !ids.has(id))].filter(
      (task) => task.workspaceId === workspaceId,
    );
  }, [theirTasks, agentTasks, workspaceId]);

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => theirAgents.map(({ id }) => id), [theirAgents]),
  );

  const listedAgents = theirAgents;

  const managers = useWorkspaceManagers(workspaceId);

  const page = useMemo(
    () =>
      personPage(
        userId,
        tasks,
        listedAgents,
        workspaceId === undefined ? undefined : { id: workspaceId, managers },
      ),
    [userId, tasks, listedAgents, workspaceId, managers],
  );

  const name = (member ?? personRef(userId, tasks, listedAgents) ?? left)?.name;

  const inboxShown = useInboxShown();
  const groups = useInboxGroupsIn(workspaceId);

  const { data: feed = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

  const inboxRead = !inboxShown || feed !== INBOX_FEED.READING;

  const openThreads = useMemo(() => (inboxShown ? openItems(groups) : []), [inboxShown, groups]);

  const startersOf = useAgentWindow(
    useMemo(() => {
      const ids = [
        ...new Set(
          openThreads.flatMap(({ item }) =>
            inboxWaitsOn(item) === undefined ? [item.agentId] : [],
          ),
        ),
      ];

      return ids.length === 0 ? undefined : { kind: AGENT_WINDOW.IDS, ids };
    }, [openThreads]),
  );

  const waiting = useMemo(
    () =>
      openThreads.filter(
        ({ item }) =>
          (inboxWaitsOn(item)?.userId ?? agentStarter(startersOf, item.agentId)) === userId &&
          (!you || waitsOnReaderNow(item, readerId, now)),
      ),
    [openThreads, startersOf, userId, you, readerId, now],
  );

  const waitingByAgent = useMemo(() => {
    const counts = new Map<string, number>();

    for (const { item } of waiting) counts.set(item.agentId, (counts.get(item.agentId) ?? 0) + 1);

    return counts;
  }, [waiting]);

  const line = (each: PersonAgent): TaskAgentLine =>
    agentLine(each.agent, waitingByAgent, pullRequests);

  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(read, doors);
  const { data: listStatus } = useQuery({ ...appStateQuery, select: selectListStatus });
  const listRead = listStatus === TASKS_READ.READY;
  const { mark, resolve, refresh, refreshTasks } = useInboxActs();
  const later = useLater();
  const asking = useAgentRowAsk();
  const automationsRead = useWorkspaceAutomations(workspaceId);
  const automationActs = useAutomationActs();
  const [deleting, setDeleting] = useState<AutomationSummary | undefined>(undefined);
  const machinesRead = usePersonMachines(workspaceId, userId);

  const automations = useMemo(
    () => personAutomations(automationsRead.rows ?? [], userId),
    [automationsRead.rows, userId],
  );

  const machines = machinesRead.rows ?? [];

  const routes = useMemo(
    () =>
      new Map<string, string>([
        ...[...page.assigned, ...page.created].map(
          (task) =>
            [task.id, iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id })] as const,
        ),
        ...waiting.map(
          ({ holder, item }) =>
            [
              item.id,
              iosAppRouteOf({
                kind: LINK_DESTINATION.INBOX_ITEM,
                taskId: holderTask(holder)?.id,
                itemId: item.id,
              }),
            ] as const,
        ),
        ...[...page.working, ...page.agents].map(
          ({ agent }) => [agent.id, iosAgentRoute(agent.id)] as const,
        ),
        ...page.managers.map((agent) => [agent.id, iosAgentRoute(agent.id)] as const),
      ]),
    [page, waiting],
  );

  const open = (rowId: string) => {
    const route = routes.get(rowId);

    if (route !== undefined) router.push(onOwnTab(route));
  };

  const manages = member !== undefined && managesWorkspace(workspace);

  const menu = personMenu({
    link: linkOf({ kind: LINK_DESTINATION.PERSON, userId }, workspace.slug ?? workspace.id),
    email: member?.email,
    manage: manages
      ? () => router.push({ pathname: SETTINGS_ROUTE.MEMBER, params: { userId } })
      : undefined,
  });

  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const membersRead = members !== undefined && former !== undefined;
  const failed = membersHeld.standing === HELD_STANDING.NEVER_FAILED;

  const bar = (
    <>
      <Stack.Screen
        options={{
          title: name ?? "",
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      {menu === undefined || (name === undefined && membersRead) ? null : (
        <Stack.Toolbar placement="right">{stackBarMenu(menu, rail)}</Stack.Toolbar>
      )}
    </>
  );

  if (name === undefined) {
    return (
      <>
        {bar}
        <Screen>
          {membersRead ? (
            <EmptyState title={PERSON_PAGE_WORDS.OUTSIDE} symbol={GLYPH.NOT_FOUND} />
          ) : failed ? (
            <EmptyState
              title={personWords(PERSON_SECTION_WORDS.UNREAD, you)}
              symbol={GLYPH.FAILED}
              readFailed
              retry={() =>
                void acts[ACT_KIND.WORKSPACE_MEMBERS_RETRY]({ workspaceId }).catch(
                  (cause: unknown) => console.error("Reading the members again did not go.", cause),
                )
              }
            />
          ) : (
            <EmptyState title={loadingWords("their profile")} symbol={GLYPH.PERSON} loading />
          )}
        </Screen>
      </>
    );
  }

  const empty =
    personPageEmpty(page) &&
    waiting.length === 0 &&
    automations.length === 0 &&
    machines.length === 0;

  const answered =
    listRead && inboxRead && automationsRead.rows !== undefined && machinesRead.rows !== undefined;

  const asked =
    deleting !== undefined && automations.some((each) => each.id === deleting.id)
      ? deleting
      : undefined;

  const assigned = page.assigned.slice(0, PERSON_TASKS_SHOWN);
  const created = page.created.slice(0, PERSON_TASKS_SHOWN);

  const agentRows = (agents: readonly PersonAgent[]) =>
    agents.map((each) => (
      <TaskAgentRow
        key={each.agent.id}
        line={line(each)}
        task={each.agent.taskId === null ? undefined : tasksById.get(each.agent.taskId)}
        named
        asking={asking}
      />
    ));

  return (
    <>
      {bar}
      <Screen>
        <RowList
          look={LIST_LOOK.DETAIL}
          onSelect={open}
          onRefresh={async () => {
            await Promise.all([refresh(), refreshTasks()]);
          }}
        >
          <ListSection
            footer={empty && answered ? personWords(PERSON_SECTION_WORDS.NOTHING, you) : undefined}
          >
            <PersonHead
              id={userId}
              name={name}
              picture={pictureOf(userId)}
              line={headLine(member, left !== undefined)}
            />
          </ListSection>
          {page.managers.length === 0 ? null : (
            <ListSection title={PERSON_PAGE_WORDS.MANAGERS} count={page.managers.length}>
              {page.managers.map((agent) => (
                <ManagerTaskRow
                  key={agent.id}
                  agent={agent}
                  asking={asking}
                  among={MANAGER_ROW_AMONG.MANAGERS}
                />
              ))}
            </ListSection>
          )}
          {page.working.length === 0 ? null : (
            <ListSection title={PERSON_PAGE_WORDS.WORKING} count={page.working.length}>
              {agentRows(page.working)}
            </ListSection>
          )}
          {waiting.length === 0 ? null : (
            <ListSection
              title={personWords(PERSON_SECTION_WORDS.WAITING, you)}
              count={waiting.length}
            >
              <InboxItemRows
                listed={waiting}
                readerId={readerId}
                pictureOf={pictureOf}
                onMark={mark}
                laterMenu={later.threadMenu}
                onResolve={resolve}
              />
            </ListSection>
          )}
          {assigned.length === 0 ? null : (
            <ListSection
              title={personWords(PERSON_SECTION_WORDS.ASSIGNED, you)}
              count={page.assigned.length}
            >
              <TaskRows tasks={assigned} listing={listing} />
            </ListSection>
          )}
          {created.length === 0 ? null : (
            <ListSection
              title={personWords(PERSON_SECTION_WORDS.CREATED, you)}
              count={page.created.length}
            >
              <TaskRows tasks={created} listing={listing} />
            </ListSection>
          )}
          {page.agents.length === 0 ? null : (
            <ListSection title={PERSON_PAGE_WORDS.AGENTS} count={page.agents.length}>
              {agentRows(page.agents)}
            </ListSection>
          )}
          {automations.length === 0 ? null : (
            <ListSection title={PERSON_PAGE_WORDS.AUTOMATIONS} count={automations.length}>
              {automations.map((automation) => (
                <AutomationListRow
                  key={automation.id}
                  automation={automation}
                  workspace={workspace}
                  managers={managers}
                  acts={automationActs}
                  now={now}
                  onOpen={() => router.push(onOwnTab(automationRoute(automation.id)))}
                  onAskDelete={() => setDeleting(automation)}
                />
              ))}
            </ListSection>
          )}
          {automationsRead.failed ? (
            <ListSection title={PERSON_PAGE_WORDS.AUTOMATIONS}>
              <FailedReadRow
                label={personWords(PERSON_SECTION_WORDS.AUTOMATIONS_UNREAD, you)}
                act={TRY_AGAIN_WORDS}
                onPress={automationsRead.retry}
              />
            </ListSection>
          ) : null}
          {machines.length === 0 ? null : (
            <ListSection title={PERSON_PAGE_WORDS.MACHINES} count={machines.length}>
              <MachineRows machines={machines} />
            </ListSection>
          )}
          {machinesRead.failed ? (
            <ListSection title={PERSON_PAGE_WORDS.MACHINES}>
              <FailedReadRow
                label={personWords(PERSON_SECTION_WORDS.MACHINES_UNREAD, you)}
                act={TRY_AGAIN_WORDS}
                onPress={machinesRead.retry}
              />
            </ListSection>
          ) : null}
        </RowList>
      </Screen>
      <StatusQuestionAsk question={status} />
      <StatusQuestionAsk question={deletion} />
      {later.sheet}
      <ConfirmAsk
        title={automationDeleteTitle(asked?.name)}
        message={AUTOMATION_DELETE_WORDS.BODY}
        act={AUTOMATION_DELETE_WORDS.VERB}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setDeleting(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          setDeleting(undefined);
          automationActs.remove(asked);
        }}
      />
    </>
  );
}
