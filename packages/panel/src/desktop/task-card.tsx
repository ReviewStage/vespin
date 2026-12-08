import type { ListedAgent } from "@repo/features/agent-wire";
import { NEEDS_YOU } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { CatalogModel } from "@repo/features/models-wire";
import { subTaskCount, subTasksOf, TASK_ORDER, taskTime } from "@repo/features/task-list-model";
import {
  NO_ASSIGNEE_WORDS,
  TASK_PRIORITY_WORDS,
  TASK_RELATION_WORDS,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import {
  TASK_RELATION_KIND,
  type TaskPullRequestLine,
  type TaskRelationKind,
  type TaskSummary,
} from "@repo/features/task-wire";
import { renamedTasks, type TaskNames } from "@repo/features/tasks-model";
import { priorityOf, statusOf } from "@repo/features/tasks-page-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  AttentionMark,
  BLOCKED_WORDS,
  BlockedMark,
  CountParts,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardList,
  HoverCardRow,
  HoverCardRule,
  linesCount,
  ProgressCount,
  TASK_AGENTS_MARK_SIZE,
  TaskAgentsMark,
  type TaskAgentsMarkSize,
  TaskPriorityMark,
  TaskStatusMark,
  TIME_LOOK,
  Time,
  Tooltip,
} from "@repo/ui";
import { ACTOR_KIND, type Actor, actorName, SOMEONE_REASON } from "@repo/ui/actor-model";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { Fragment, useEffect } from "react";
import { tellAct } from "../act.js";
import { ACTOR_SIZE, ActorMark, ActorRef, actorCard, UnassignedMark } from "../actor-ref.js";
import { useCreator, useMemberDirectory, usePerson } from "../member-directory.js";
import { useActorDoor } from "../person-door.js";
import {
  type TaskListRows,
  useNamedTask,
  useTaskListCollections,
  useTaskListRows,
} from "../task-list-collections.js";
import { agentName, pullRequestNumberLabel } from "../tasks/agent-model.js";
import { SendingAgent } from "../tasks/agent-ref.js";
import { WorkspaceDirectory } from "../tasks/chip-cards.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import { useTaskAsk } from "../tasks/shown-ask.js";
import { AgentGlyph, agentEndMark } from "../tasks/tab-look.js";
import { TaskRelationIcon } from "../tasks/task-relation-menu.js";
import { TaskKey } from "../tasks/task-standing.js";
import { useOpenLink, useOpenPlace } from "../tasks/use-open-link.js";
import { type TaskMadeBy, useTaskMaker } from "../tasks/use-task-origin.js";
import { useTaskPullRequests, useTaskWork } from "../tasks/use-task-work.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { strandedHome } from "./move-task-dialog.js";
import { WorkspaceRef } from "./workspace-ref.js";

export const SIDEBAR_ROW_TIME =
  "sidebar-task-time flex flex-none items-center justify-end text-right text-caption-inline text-muted-foreground tabular-nums [&>.actor-mark]:mr-tight-gap [&_.task-agents-mark]:mr-tight-gap [&_.draft-mark]:mr-tight-gap [&_.draft-mark]:size-ui-12 [&_.blocked-mark]:mr-tight-gap [&_.blocked-mark]:size-ui-12 [&>.failed-mark]:mr-tight-gap [&>.failed-mark]:size-ui-12 [&_.ui-progress-count]:mr-icon-gap [&_.ui-row-count]:mr-tight-gap [&>.ui-time]:min-w-sidebar-row-age";

const TASK_MARK_GLYPH = "task-mark-glyph inline-block size-ui-12 flex-none text-muted-foreground";

export function TaskRowStatus({
  task,
  size = TASK_AGENTS_MARK_SIZE.SMALL,
}: {
  task: TaskSummary;
  size?: TaskAgentsMarkSize;
}): React.JSX.Element | null {
  const pullRequests = useTaskPullRequests(task.id);

  return <TaskAgentsMark agents={task.agents} pullRequests={pullRequests} size={size} />;
}

function CreatorDetail({
  task,
  readerId,
  now,
}: {
  task: TaskSummary;
  readerId: string | undefined;
  now: number | undefined;
}): React.JSX.Element {
  const creator = useCreator(task, readerId);
  const maker = useTaskMaker(task);
  const door = useActorDoor(creator);
  const left = creator.kind === ACTOR_KIND.SOMEONE && creator.reason === SOMEONE_REASON.FORMER;
  const by = `${actorName(creator, { sentence: true })}${left ? ", who left" : ""}`;

  if (maker !== undefined)
    return <MadeForDetail task={task} creator={creator} maker={maker} now={now} />;

  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      glyph={<ActorMark actor={creator} size={ACTOR_SIZE.MARK} />}
      label={
        <>
          {`Created by ${by} · `}
          <Time at={task.createdAt} now={now} hint={false} look={TIME_LOOK.PROVENANCE} />
        </>
      }
      onPress={door}
    />
  );
}

function MadeForDetail({
  task,
  creator,
  maker,
  now,
}: {
  task: TaskSummary;
  creator: Actor;
  maker: Pick<TaskMadeBy, "actor">;
  now: number | undefined;
}): React.JSX.Element {
  const { actor } = maker;

  const makerRef =
    actor.kind === ACTOR_KIND.AGENT && actor.agentId !== undefined ? (
      <SendingAgent actor={actor} agentId={actor.agentId} nameOnly />
    ) : (
      <ActorRef actor={actor} nameOnly />
    );

  return (
    <>
      <HoverCardRow
        data-task-card-for=""
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={<ActorMark actor={creator} size={ACTOR_SIZE.INLINE} />}
        label={
          <>
            {"Created for "}
            <ActorRef actor={creator} sentence nameOnly />
            {" · "}
            <Time at={task.createdAt} now={now} hint={false} look={TIME_LOOK.PROVENANCE} />
          </>
        }
      />
      <HoverCardRow
        data-task-card-maker=""
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={<ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />}
        label={
          <>
            {"by "}
            {makerRef}
          </>
        }
      />
    </>
  );
}

function TaskAskLine({ taskId }: { taskId: string }): React.JSX.Element | null {
  const ask = useTaskAsk(taskId);
  const openPlace = useOpenPlace();

  if (ask === undefined) return null;

  const answer =
    openPlace === undefined
      ? undefined
      : () => openPlace({ kind: LINK_DESTINATION.INBOX_ITEM, taskId, itemId: ask.itemId });

  return (
    <>
      <HoverCardRule />
      <div data-task-card-ask="">
        <HoverCardRow
          glyph={<AttentionMark />}
          label={
            <>
              <ReplayUnmask>{`${NEEDS_YOU.LABEL}: `}</ReplayUnmask>
              <ReplayMask>{`“${ask.words}”`}</ReplayMask>
            </>
          }
          onPress={answer}
        />
      </div>
    </>
  );
}

function AgentLine({
  agent,
  models,
  onShow,
}: {
  agent: ListedAgent;
  models: readonly CatalogModel[];
  onShow: () => void;
}): React.JSX.Element {
  return (
    <li data-task-card-agent="">
      <HoverCardRow
        glyph={<AgentGlyph agent={agent} />}
        label={agentName(agent, models)}
        end={agentEndMark(agent, false)}
        onPress={onShow}
      />
    </li>
  );
}

function PullRequestLine({ pullRequest }: { pullRequest: TaskPullRequestLine }): React.JSX.Element {
  const openLink = useOpenLink();
  const { url } = pullRequest;

  return (
    <li data-task-card-pull-request="">
      <HoverCardRow
        glyph={<PullRequestMark pullRequest={pullRequest} className={TASK_MARK_GLYPH} />}
        label={
          <>
            <span className="task-card-number text-muted-foreground tabular-nums">
              {pullRequestNumberLabel(pullRequest)}
            </span>{" "}
            {pullRequest.title}
          </>
        }
        end={<CountParts parts={linesCount(pullRequest.additions, pullRequest.deletions)} />}
        onPress={url === undefined ? undefined : () => openLink(url)}
        linkHref={url}
      />
    </li>
  );
}

const SUB_TASKS_KEY = "task-card-sub-tasks";

const NO_NAMES_TYPED: TaskNames = new Map();

function RelatedTaskLine({
  task,
  workspaceName,
  onOpen,
}: {
  task: TaskSummary;
  workspaceName: string | undefined;
  onOpen: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <HoverCardRow
      glyph={<TaskStatusMark status={statusOf(task)} />}
      label={task.name}
      end={<TaskKey workspaceName={workspaceName} number={task.number} />}
      onPress={onOpen}
    />
  );
}

function RelatedTaskGroup({
  kind,
  words,
  end,
  tasks,
  workspaceName,
  onOpenTask,
}: {
  kind: TaskRelationKind;
  words: string;
  end?: React.ReactNode;
  tasks: readonly TaskSummary[];
  workspaceName: string | undefined;
  onOpenTask: ((taskId: string) => void) | undefined;
}): React.JSX.Element | null {
  if (tasks.length === 0) return null;

  return (
    <>
      <HoverCardRow
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={<TaskRelationIcon kind={kind} />}
        label={words}
        end={end}
      />
      <HoverCardList label={words}>
        {tasks.map((each) => (
          <li key={each.id} data-task-card-related={kind}>
            <RelatedTaskLine
              task={each}
              workspaceName={workspaceName}
              onOpen={onOpenTask === undefined ? undefined : () => onOpenTask(each.id)}
            />
          </li>
        ))}
      </HoverCardList>
    </>
  );
}

function heldTasks(ids: readonly string[] | undefined, rows: TaskListRows): readonly TaskSummary[] {
  return (ids ?? []).flatMap((id) => rows.task(id) ?? []);
}

function TaskRelations({
  task,
  parent,
  subTasks,
  blockedBy,
  blocks,
  workspaceName,
  onOpenTask,
}: {
  task: TaskSummary;
  parent: TaskSummary | undefined;
  subTasks: readonly TaskSummary[];
  blockedBy: readonly TaskSummary[];
  blocks: readonly TaskSummary[];
  workspaceName: string | undefined;
  onOpenTask: ((taskId: string) => void) | undefined;
}): React.JSX.Element {
  const count = subTaskCount(task, subTasks);

  const groups = [
    {
      kind: TASK_RELATION_KIND.PARENT,
      words: TASK_RELATION_WORDS[TASK_RELATION_KIND.PARENT],
      tasks: parent === undefined ? [] : [parent],
    },
    {
      kind: TASK_RELATION_KIND.SUB_TASK,
      words: "Sub-tasks",
      end: (
        <ProgressCount
          done={count.finished}
          total={count.total}
          label={`${count.finished} of ${count.total} sub-tasks finished`}
        />
      ),
      tasks: subTasks,
    },
    {
      kind: TASK_RELATION_KIND.BLOCKED_BY,
      words: TASK_RELATION_WORDS[TASK_RELATION_KIND.BLOCKED_BY],
      tasks: blockedBy,
    },
    {
      kind: TASK_RELATION_KIND.BLOCKS,
      words: TASK_RELATION_WORDS[TASK_RELATION_KIND.BLOCKS],
      tasks: blocks,
    },
  ].filter((each) => each.tasks.length > 0);

  return (
    <>
      {groups.map((each, index) => (
        <Fragment key={each.kind}>
          {index === 0 ? null : <HoverCardRule />}
          <RelatedTaskGroup {...each} workspaceName={workspaceName} onOpenTask={onOpenTask} />
        </Fragment>
      ))}
      {task.blocked === true && blockedBy.length === 0 ? (
        <>
          {groups.length === 0 ? null : <HoverCardRule />}
          <div data-task-card-blocked="">
            <HoverCardRow
              look={HOVER_CARD_ROW_LOOK.DETAIL}
              glyph={<BlockedMark aria-hidden="true" />}
              label={BLOCKED_WORDS}
            />
          </div>
        </>
      ) : null}
    </>
  );
}

export function TaskCard({
  task,
  models,
  now,
  onShowAgent,
  stranded,
  shared,
  readerId,
  focus,
  workspaceName,
  typedNames = NO_NAMES_TYPED,
  onOpenTask,
}: {
  task: TaskSummary;
  workspaceName?: string | undefined;
  focus?: { readonly glyph: React.ReactNode; readonly words: React.ReactNode } | undefined;
  shared?: boolean | undefined;
  readerId?: string | undefined;
  models: readonly CatalogModel[];
  now: number | undefined;
  onShowAgent: (agentId: string) => void;
  typedNames?: TaskNames;
  onOpenTask?: ((taskId: string) => void) | undefined;
  stranded?: Workspace | undefined;
}): React.JSX.Element {
  const { members } = useMemberDirectory();
  const { agents: agentRows, pullRequests: pullRequestRows } = useTaskWork(task.id);

  useEffect(() => tellAct(ACT_KIND.TASKS_RELATIONS_READ, { taskId: task.id }), [task.id]);

  const parentId =
    task.parentTaskId === undefined || task.parentTaskId === task.id
      ? undefined
      : task.parentTaskId;

  const parent = useNamedTask(parentId, typedNames);
  const rows = useTaskListRows(typedNames);
  const { tasks: listed } = useTaskListCollections();

  const children = useLiveQuery({
    queryKey: [SUB_TASKS_KEY, task.id],
    query: (q) =>
      q.from({ subTask: listed }).where(({ subTask }) => eq(subTask.parentTaskId, task.id)),
  }).data;

  const subTasks = subTasksOf(renamedTasks(children, typedNames), task.id);
  const blockedBy = heldTasks(task.blockedBy, rows);
  const blocks = heldTasks(task.blocks, rows);

  const placed =
    parent !== undefined ||
    subTasks.length > 0 ||
    blockedBy.length > 0 ||
    blocks.length > 0 ||
    task.blocked === true;

  const creatorShown =
    (task.origin !== undefined || (shared ?? (members !== undefined && members.length > 1))) &&
    (task.createdBy !== undefined || task.ownerId !== undefined);

  return (
    <HoverCard data-task-card="">
      <HoverCardHead
        glyph={
          <StandingMark words={`Status: ${TASK_STATUS_WORDS[statusOf(task)]}`}>
            <TaskStatusMark status={statusOf(task)} />
          </StandingMark>
        }
        name={task.name}
        sub={<TaskSub task={task} workspaceName={workspaceName} now={now} />}
        corner={<TaskMarks task={task} />}
      />
      <TaskAskLine taskId={task.id} />
      {focus === undefined ? null : (
        <>
          <HoverCardRule />
          <div data-task-card-focus="">
            <HoverCardRow glyph={focus.glyph} label={focus.words} />
          </div>
        </>
      )}
      {focus !== undefined || !placed ? null : (
        <>
          <HoverCardRule />
          <TaskRelations
            task={task}
            parent={parent}
            subTasks={subTasks}
            blockedBy={blockedBy}
            blocks={blocks}
            workspaceName={workspaceName}
            onOpenTask={onOpenTask}
          />
        </>
      )}
      {focus !== undefined || agentRows.length === 0 ? null : (
        <>
          <HoverCardRule />
          <HoverCardList label="Agents">
            {agentRows.map((agent) => (
              <AgentLine
                key={agent.id}
                agent={agent}
                models={models}
                onShow={() => onShowAgent(agent.id)}
              />
            ))}
          </HoverCardList>
        </>
      )}
      {focus !== undefined || pullRequestRows.length === 0 ? null : (
        <>
          <HoverCardRule />
          <HoverCardList label="Pull requests">
            {pullRequestRows.map((pullRequest) => (
              <PullRequestLine
                key={pullRequest.url ?? pullRequest.number}
                pullRequest={pullRequest}
              />
            ))}
          </HoverCardList>
        </>
      )}
      {!creatorShown && stranded === undefined ? null : (
        <>
          {focus !== undefined || placed || agentRows.length > 0 || pullRequestRows.length > 0 ? (
            <HoverCardRule />
          ) : null}
          {creatorShown ? <CreatorDetail task={task} readerId={readerId} now={now} /> : null}
          {stranded === undefined ? null : (
            <HoverCardRow
              look={HOVER_CARD_ROW_LOOK.DETAIL}
              glyph={<AttentionMark />}
              label={
                <>
                  Repository belongs to <WorkspaceRef workspace={stranded} />
                </>
              }
            />
          )}
        </>
      )}
    </HoverCard>
  );
}

function StandingMark({
  words,
  card,
  children,
}: {
  words: string;
  card?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Tooltip label={words} card={card}>
      <span
        className="task-card-mark inline-flex flex-none items-center justify-center [&>svg]:size-hover-card-glyph"
        role="img"
        aria-label={words}
      >
        {children}
      </span>
    </Tooltip>
  );
}

function TaskSub({
  task,
  workspaceName,
  now,
}: {
  task: TaskSummary;
  workspaceName: string | undefined;
  now: number | undefined;
}): React.JSX.Element {
  const keyed = task.number !== undefined && workspaceName !== undefined;

  return (
    <span>
      {keyed ? (
        <>
          <TaskKey workspaceName={workspaceName} number={task.number} />
          {" · "}
        </>
      ) : null}
      {task.repository === null ? null : `${task.repository} · `}
      <Time at={taskTime(task, TASK_ORDER.UPDATED)} now={now} hint={false} />
    </span>
  );
}

function TaskMarks({ task }: { task: TaskSummary }): React.JSX.Element {
  const person = usePerson(task.assignee);
  const priority = priorityOf(task);

  return (
    <span className="task-card-marks inline-flex items-center gap-tight-gap">
      <StandingMark words={`Priority: ${TASK_PRIORITY_WORDS[priority]}`}>
        <TaskPriorityMark priority={priority} />
      </StandingMark>
      <StandingMark
        words={`Assignee: ${task.assignee?.name ?? NO_ASSIGNEE_WORDS}`}
        card={task.assignee === undefined ? undefined : actorCard(person)}
      >
        {task.assignee === undefined ? (
          <UnassignedMark size={ACTOR_SIZE.MARK} decorative />
        ) : (
          <ActorMark actor={person} size={ACTOR_SIZE.MARK} />
        )}
      </StandingMark>
    </span>
  );
}

function sharedWorkspace(
  tasks: Pick<TasksControl, "workspaces">,
  task: Pick<TaskSummary, "workspaceId">,
): boolean | undefined {
  const count = tasks.workspaces.find((each) => each.id === task.workspaceId)?.memberCount;

  return count === undefined ? undefined : count > 1;
}

export function taskCardOf(
  tasks: Pick<TasksControl, "onShowAgent" | "onSelect" | "me" | "workspaces" | "typedNames"> & {
    readonly agents: Pick<TasksControl["agents"], "models">;
  },
  task: TaskSummary,
  now: number | undefined,
  focus?: React.ComponentProps<typeof TaskCard>["focus"],
): React.JSX.Element {
  return (
    <TaskCard
      task={task}
      focus={focus}
      stranded={strandedHome(tasks, task)}
      shared={sharedWorkspace(tasks, task)}
      readerId={tasks.me}
      workspaceName={tasks.workspaces.find((each) => each.id === task.workspaceId)?.name}
      models={tasks.agents.models ?? []}
      now={now}
      onShowAgent={(agentId) => tasks.onShowAgent(task.id, agentId)}
      typedNames={tasks.typedNames}
      onOpenTask={tasks.onSelect}
    />
  );
}

export function homeTaskCardOf(
  tasks: Parameters<typeof taskCardOf>[0],
  task: TaskSummary,
  now: number,
  focus?: React.ComponentProps<typeof TaskCard>["focus"],
): React.JSX.Element {
  const home = tasks.workspaces.find((each) => each.id === task.workspaceId);
  const card = taskCardOf(tasks, task, now, focus);

  return home === undefined ? (
    card
  ) : (
    <WorkspaceDirectory workspace={home}>{card}</WorkspaceDirectory>
  );
}
