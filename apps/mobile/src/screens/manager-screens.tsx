import { holderTask, openItems, waitsOnReaderNow } from "@repo/features/inbox-list-model";
import {
  iosAgentRoute,
  iosAppRouteOf,
  iosRepositoryPullRequestRoute,
} from "@repo/features/ios-app-links";
import { LINK_DESTINATION, pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  MANAGER_OVERVIEW_ROWS,
  MANAGER_OVERVIEW_SECTION,
  MANAGER_OVERVIEW_STANDING,
  MANAGER_OVERVIEW_WORDS,
  type ManagerOverviewSection,
  type ManagerPullRequest,
  managerOverview,
  managerOverviewStanding,
} from "@repo/features/manager-overview-model";
import { agentName } from "@repo/features/model-label";
import type { PersonAgent } from "@repo/features/person-page-model";
import { pullRequestMarkLabel, pullRequestMarkState } from "@repo/features/pull-request-model";
import {
  loadingWords,
  readFailedWords,
  SHOW_LESS_WORDS,
  showMoreWords,
} from "@repo/features/words";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  BAR_TITLE,
  EmptyState,
  GLYPH,
  LIST_LOOK,
  LinkRow,
  ListSection,
  PULL_REQUEST_LOOK,
  RowList,
  Screen,
  StackSubtitle,
  useColors,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useMemo, useState } from "react";
import { type ManagerViews, managerViewsItem } from "../agents/manager-views.js";
import { useShownAgentRead } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsIn } from "../inbox/inbox-groups.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useLater } from "../later/use-later.js";
import { useMemberPictures } from "../member-pictures.js";
import { openInSafari } from "../open-link.js";
import { STAYS_PAGE } from "../split-route.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentPullRequestsOf, useAgentWindow, useTaskWindow } from "../tasks/task-windows.js";
import { agentLine, useListingAsks, useTasksListing, useWaiting } from "../tasks/use-tasks.js";
import { InboxItemRows, useAgentLabel } from "./inbox-screens.js";
import {
  StatusQuestionAsk,
  TaskAgentRow,
  TaskRows,
  useAgentRowAsk,
  useTaskRowDoors,
} from "./task-screens.js";

const OVERVIEW_WORDS = {
  TITLE: "Overview",
  NOTHING_YET: "Nothing started yet",
  NOTHING_YET_HINT: "The agents this Manager starts and the pull requests they open stand here.",
  READING: loadingWords("the Manager"),
  FAILED: readFailedWords("the Manager"),
} as const;

type Capped<Row> = {
  readonly shown: readonly Row[];
  readonly foot: ReactNode;
};

function useCapped<Row>(rows: readonly Row[], section: ManagerOverviewSection): Capped<Row> {
  const [lifted, setLifted] = useState(false);
  const cap = MANAGER_OVERVIEW_ROWS[section];
  const more = rows.length - cap;

  return {
    shown: lifted ? rows : rows.slice(0, cap),
    foot:
      more <= 0 ? null : (
        <LinkRow
          symbol={lifted ? GLYPH.UNFOLDED : GLYPH.FOLDED}
          label={lifted ? SHOW_LESS_WORDS : showMoreWords(more)}
          onPress={() => setLifted((was) => !was)}
        />
      ),
  };
}

function PullRequestRow({
  each,
  onOpen,
}: {
  readonly each: ManagerPullRequest;
  readonly onOpen: (each: ManagerPullRequest) => void;
}) {
  const { pullRequest } = each;
  const look = PULL_REQUEST_LOOK[pullRequestMarkState(pullRequest)];

  return (
    <LinkRow
      symbol={look.symbol}
      label={pullRequest.title}
      detail={`#${pullRequest.number} · ${pullRequestMarkLabel(pullRequest)}`}
      onPress={() => onOpen(each)}
    />
  );
}

function useManagerWaiting(managerId: string) {
  const reach = useMemo(
    (): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId: managerId }),
    [managerId],
  );

  const groups = useInboxGroupsIn(undefined, reach);
  const shown = useInboxShown();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const now = useMinute();

  const waiting = useMemo(
    () =>
      shown
        ? openItems(groups).filter(
            ({ item }) => item.agentId === managerId && waitsOnReaderNow(item, readerId, now),
          )
        : [],
    [shown, groups, managerId, readerId, now],
  );

  return { waiting, readerId };
}

function ManagerOverviewList({
  id,
  workspace,
}: {
  readonly id: string;
  readonly workspace: string | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const now = useMinute();
  const { agent: manager, failed, retry } = useShownAgentRead(id);
  const listedAgents = useAgentWindow({ kind: AGENT_WINDOW.STARTED_BY_AGENT, agentId: id });
  const workspaceId = manager?.workspaceId ?? workspace;

  const workedOn = useMemo(
    () => [...new Set(listedAgents.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])))],
    [listedAgents],
  );

  const onTasks = useTaskWindow(
    workedOn.length === 0 ? undefined : { kind: TASK_WINDOW.IDS, ids: workedOn },
  );

  const about = useTaskWindow({ kind: TASK_WINDOW.ABOUT_AGENT, workspaceId, agentId: id });

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => listedAgents.map((agent) => agent.id), [listedAgents]),
  );

  const waitingCounts = useWaiting(workspaceId);
  const { waiting, readerId } = useManagerWaiting(id);
  const { mark, resolve, refreshTasks } = useInboxActs();
  const later = useLater();
  const pictureOf = useMemberPictures();
  const asking = useAgentRowAsk();

  const tasks = useMemo(() => {
    const ids = new Set(about.map((task) => task.id));

    return [...about, ...onTasks.filter((task) => !ids.has(task.id))].filter(
      (task) => task.workspaceId === workspaceId,
    );
  }, [about, onTasks, workspaceId]);

  const overview = useMemo(
    () => managerOverview({ managerId: id, tasks, agents: listedAgents, pullRequests, now }),
    [id, tasks, listedAgents, pullRequests, now],
  );

  const shown = useMemo(() => [...overview.openTasks, ...overview.doneThisWeek], [overview]);
  const read = useTasksListing("", { drawsTree: false, shown });
  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(read, doors);

  const waitingRows = useCapped(waiting, MANAGER_OVERVIEW_SECTION.WAITING);
  const agentRows = useCapped(overview.agents, MANAGER_OVERVIEW_SECTION.AGENTS);
  const pullRequestRows = useCapped(overview.pullRequests, MANAGER_OVERVIEW_SECTION.PULL_REQUESTS);
  const openRows = useCapped(overview.openTasks, MANAGER_OVERVIEW_SECTION.OPEN_TASKS);
  const doneRows = useCapped(overview.doneThisWeek, MANAGER_OVERVIEW_SECTION.DONE);

  const routes = useMemo(
    () =>
      new Map<string, string>([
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
        ...overview.agents.map(({ agent }) => [agent.id, iosAgentRoute(agent.id)] as const),
        ...[...overview.openTasks, ...overview.doneThisWeek].map(
          (task) =>
            [task.id, iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id })] as const,
        ),
      ]),
    [waiting, overview],
  );

  const waitingIds = new Set(waiting.map(({ item }) => item.id));

  const open = (rowId: string) => {
    const route = routes.get(rowId);

    if (route === undefined) return;

    router.push(
      waitingIds.has(rowId)
        ? { pathname: onOwnTab(route), params: { [STAYS_PAGE.PARAM]: STAYS_PAGE.PAGE } }
        : onOwnTab(route),
    );
  };

  const openPullRequest = ({ pullRequest, agent }: ManagerPullRequest) => {
    const named = pullRequestAddressOf(pullRequest.url);

    if (named === undefined) {
      openInSafari(pullRequest.url);

      return;
    }

    router.push(
      onOwnTab(
        iosRepositoryPullRequestRoute({ workspaceId: agent.workspaceId, ...named }, agent.id),
      ),
    );
  };

  const agentRow = ({ agent, task }: PersonAgent) => (
    <TaskAgentRow
      key={agent.id}
      line={agentLine(agent, waitingCounts.byAgent, pullRequests)}
      task={task}
      named
      asking={asking}
    />
  );

  const standing = managerOverviewStanding({
    overview,
    named: manager !== undefined,
    failed,
  });

  const tryAgain = () => {
    retry();
    void refreshTasks();
  };

  const empty =
    standing === MANAGER_OVERVIEW_STANDING.READING ? (
      <EmptyState title={OVERVIEW_WORDS.READING} symbol={GLYPH.AGENT} loading />
    ) : standing === MANAGER_OVERVIEW_STANDING.FAILED ? (
      <EmptyState title={OVERVIEW_WORDS.FAILED} symbol={GLYPH.FAILED} readFailed retry={tryAgain} />
    ) : undefined;

  const nothingYet = standing === MANAGER_OVERVIEW_STANDING.NOTHING_YET && waiting.length === 0;

  return (
    <>
      <Screen>
        <RowList look={LIST_LOOK.DETAIL} onSelect={open} onRefresh={refreshTasks} empty={empty}>
          {nothingYet ? (
            <ListSection footer={OVERVIEW_WORDS.NOTHING_YET_HINT}>
              <EmptyState title={OVERVIEW_WORDS.NOTHING_YET} symbol={GLYPH.AGENT} />
            </ListSection>
          ) : null}
          {waiting.length === 0 ? null : (
            <ListSection
              title={MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.WAITING]}
              count={waiting.length}
            >
              <InboxItemRows
                listed={waitingRows.shown}
                readerId={readerId}
                pictureOf={pictureOf}
                onMark={mark}
                laterMenu={later.threadMenu}
                onResolve={resolve}
              />
              {waitingRows.foot}
            </ListSection>
          )}
          {overview.agents.length === 0 ? null : (
            <ListSection
              title={MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.AGENTS]}
              count={overview.agents.length}
            >
              {agentRows.shown.map(agentRow)}
              {agentRows.foot}
            </ListSection>
          )}
          {overview.pullRequests.length === 0 ? null : (
            <ListSection
              title={MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.PULL_REQUESTS]}
              count={overview.pullRequests.length}
            >
              {pullRequestRows.shown.map((each) => (
                <PullRequestRow key={each.pullRequest.url} each={each} onOpen={openPullRequest} />
              ))}
              {pullRequestRows.foot}
            </ListSection>
          )}
          {overview.openTasks.length === 0 ? null : (
            <ListSection
              title={MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS]}
              count={overview.openTasks.length}
            >
              <TaskRows tasks={openRows.shown} listing={listing} />
              {openRows.foot}
            </ListSection>
          )}
          {overview.doneThisWeek.length === 0 ? null : (
            <ListSection
              title={MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.DONE]}
              count={overview.doneThisWeek.length}
            >
              <TaskRows tasks={doneRows.shown} listing={listing} />
              {doneRows.foot}
            </ListSection>
          )}
        </RowList>
      </Screen>
      <StatusQuestionAsk question={status} />
      <StatusQuestionAsk question={deletion} />
      {later.sheet}
    </>
  );
}

export function ManagerOverviewScreen() {
  const { id = "", workspace } = useLocalSearchParams<{ id: string; workspace?: string }>();
  const colors = useColors();
  const { agent: manager } = useShownAgentRead(id);

  return (
    <>
      <Stack.Screen
        options={{
          title: OVERVIEW_WORDS.TITLE,
          ...(manager === undefined ? undefined : { headerBackTitle: agentName(manager) }),
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <ManagerOverviewList id={id} workspace={workspace} />
    </>
  );
}

export function ManagerOverviewPage({
  id,
  views,
}: {
  readonly id: string;
  readonly views: ManagerViews;
}) {
  const colors = useColors();
  const { name, face, harness } = useAgentLabel(id);

  return (
    <>
      <Stack.Screen
        options={{
          title: name,
          headerTitle: name,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
          unstable_headerRightItems: () => [managerViewsItem(views)],
        }}
      />
      <StackSubtitle
        words={OVERVIEW_WORDS.TITLE}
        leading
        face={{ title: name, face, harness, working: false }}
      />
      <ManagerOverviewList id={id} workspace={undefined} />
    </>
  );
}
