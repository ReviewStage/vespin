import { taskFollowerSchema } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { browserTabsPlaceSchema } from "./agent-browser-tab-wire.js";
import { agentAtWork } from "./agent-status.js";
import { agentAgentAnswerSchema } from "./agent-view.js";
import { type ListedAgent, listedAgentSchema, localAgentRefusalSchema } from "./agent-wire.js";
import { agentBrowserTabsContract } from "./contract/agent-browser-tabs.js";
import { descriptionCommentsContract } from "./contract/description-comments.js";
import { githubContract } from "./contract/github.js";
import { repositoryPinsContract } from "./contract/repository-pins.js";
import { taskFilesContract } from "./contract/task-files.js";
import { taskFollowersContract } from "./contract/task-followers.js";
import { taskSectionsContract } from "./contract/task-sections.js";
import { tasksContract } from "./contract/tasks.js";
import {
  descriptionAttachmentTypeSchema,
  descriptionFileDataUrlSchema,
} from "./description-attachment-wire.js";
import {
  descriptionCommentActionRequestSchema,
  descriptionCommentStartRequestSchema,
} from "./description-comment-wire.js";
import {
  DESCRIPTION_EDIT_REFUSAL,
  descriptionEditConflictSchema,
  descriptionEditRequestSchema,
} from "./description-edit.js";
import { failureFactsSchema } from "./failure-facts.js";
import { githubConnectionSchema } from "./github-connection-view.js";
import {
  githubRepositoryFullNameSchema,
  workspaceTokenRepositoriesAnswerSchema,
} from "./github-repositories-wire.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import {
  pagePlaceSchema,
  pageVersionNumberSchema,
  taskPageVersionAnswerSchema,
} from "./page-wire.js";
import { pinPositionSchema } from "./pin-order.js";
import { readMarkSchema } from "./read-mark.js";
import {
  workspaceSentryAnswerSchema,
  workspaceSentryDisconnectRequestSchema,
} from "./sentry-install-wire.js";
import { countedNumber, HOSTED_API_ERROR, wireUuidSchema } from "./service-wire.js";
import {
  workspaceSlackBotAnswerSchema,
  workspaceSlackBotChannelRequestSchema,
  workspaceSlackBotNotificationsRequestSchema,
  workspaceSlackBotRepositoryRequestSchema,
} from "./slack-bot-wire.js";
import { taskSectionsAnswerSchema, taskSectionWriteSchema } from "./task-section-wire.js";
import {
  descriptionRevisionAnswerSchema,
  descriptionRevisionSeqSchema,
  descriptionRevisionsAnswerSchema,
  listedPullRequestSchema,
  repositoryPinRequestSchema,
  repositoryPinSchema,
  type Task,
  taskAgentPinSchema,
  taskAssigneeIdSchema,
  taskBlockRequestSchema,
  taskCreateRequestSchema,
  taskFileRefusalSchema,
  taskFileRequestSchema,
  type taskFileTextSchema,
  taskManagerRefSchema,
  taskNumberSchema,
  taskPrioritySchema,
  taskPullRequestsSchema,
  taskRelationChangeRequestSchema,
  taskRenameRequestSchema,
  taskSkillsSchema,
  taskStatusSchema,
  taskSummarySchema,
  taskTreeFolderSchema,
  taskTreeRequestSchema,
  workspaceIdSchema,
} from "./task-wire.js";
import { WORKSPACE_CALL_FAILURE } from "./workspace-call.js";
import {
  workspaceInvitationCancelSchema,
  workspaceInvitationSchema,
  workspaceInviteRequestSchema,
} from "./workspace-invitation-wire.js";
import {
  formerMemberSchema,
  workspaceAppRepositoryRequestSchema,
  workspaceCreateRequestSchema,
  workspaceDeleteRequestSchema,
  workspaceExperimentSetRequestSchema,
  workspaceGithubRequestSchema,
  workspaceLeaveRequestSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleSchema,
  workspaceMemberSchema,
  workspacePhotoSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSchema,
  workspaceSlugSetRequestSchema,
  workspaceTokenRepositoryRequestSchema,
  workspaceTransferSchema,
} from "./workspace-wire.js";

/**
 * tasks-view.ts -- the named tasks as one Mac holds them for its panel's Tasks tab: the list and the one active task.
 *
 * The host reads the service for these and tells the desktop the whole view
 * whenever it moves; the desktop writes it into the document the tasks
 * window draws from. Exactly one task is ever active, the one the window has
 * open. The view carries task names and documents from the service, and
 * nothing of this Mac's own: a task's repository is the
 * service's, named on the task itself. Beside the tasks it carries the
 * workspaces the account is a member of, and the shapes the window asks a
 * workspace made, a GitHub organization connected or disconnected, a
 * members read, a removal, and a leave in.
 */

/** Where one read of the service stands, as the window draws it. */
export const TASKS_READ = {
  /** Nothing has been asked yet. */
  IDLE: "idle",
  /** Asked, and not yet answered. */
  READING: "reading",
  /** The last read landed; what it read is drawn. */
  READY: "ready",
  /** The last read did not land; the window offers to try again. */
  FAILED: "failed",
} as const;

const tasksReadSchema = EffectSchema.Literals(Object.values(TASKS_READ));

/**
 * Whether what the host follows live is current, as the task list's follow
 * last found it: live while its rows arrive, catching up while a poll that
 * failed twice running is asked again or a follow that broke is started
 * again, and never while a read is only loading. Whether the service
 * answers at all is the network watch's to say (`network.reachable`),
 * since a read refused, as an expired sign-in's is, is not the service out
 * of reach.
 */
export const HOST_LIVE = {
  LIVE: "live",
  CATCHING_UP: "catching-up",
} as const;

/**
 * One task's description as the host holds it for the windows that opened it
 * (`LIVE_READ.HELD_TASK`): the task with its text as last read or
 * written, or that the account no longer reaches it.
 */
export type HeldTask = { readonly task: Task } | { readonly gone: true };

/** One run of a line in one color per appearance, as the host's highlighter split it. */
const codeTokenSchema = EffectSchema.Struct({
  text: EffectSchema.String,
  /** A `#rrggbb` color in the dark theme; absent for that theme's own foreground. */
  color: EffectSchema.optionalKey(EffectSchema.String),
  /** A `#rrggbb` color in the light theme; absent for that theme's own foreground. */
  lightColor: EffectSchema.optionalKey(EffectSchema.String),
});

export type CodeToken = typeof codeTokenSchema.Type;

/** Lines of code as the host colored them, each a line's runs in order. */
export const codeLinesSchema = EffectSchema.Array(EffectSchema.Array(codeTokenSchema));

export type CodeLines = typeof codeLinesSchema.Type;

export const tasksViewSchema = EffectSchema.Struct({
  /**
   * The reader's pins of agents on a plan, the archived ones left out: present
   * only while the list is followed live, when the sidebar's Pinned section
   * draws each beside the pinned tasks.
   */
  taskAgentPins: EffectSchema.optionalKey(EffectSchema.Array(taskAgentPinSchema)),
  /**
   * The tasks a rename, a pin, or where they stand, asked on this Mac and not
   * yet carried by the list, is drawn over, so a list that holds its rows
   * still while read moves those at once; absent where none stands.
   */
  pendingTasks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  listStatus: tasksReadSchema,
  /**
   * What failed beneath the list's read where it stands failed, as the
   * first read of a run of them that went unanswered said, so the window
   * that shows it reports a read that got no answer, as one a Mac waking
   * from sleep sends before its network is back, as the network's failure
   * rather than the app's (`shown-failure.ts`). Only beside `FAILED`.
   */
  listFailure: EffectSchema.optionalKey(failureFactsSchema),
  /**
   * Whether the task list's lists have been drawn, its agents among them,
   * from disk or followed live: what a reader waiting on the list's agents
   * or pull requests reads, since the lists themselves reach a window on
   * their own channel. Absent before the first drawing that holds every
   * agent, as while the tasks a launch kept are drawn and their agents
   * still fill in behind them.
   */
  listed: EffectSchema.optionalKey(EffectSchema.Boolean),
  /**
   * Whether the service answered the task list this session, so what it
   * lists, its agents and pull requests among them, is the service's word
   * rather than what the device kept from an earlier session: what a
   * surface reads before it says a thing the list does not name is gone
   * (`@repo/host/held-read`'s `taskListStanding`). Absent before the first
   * answer, as while the list stands drawn from disk, and once the session
   * ends.
   */
  listAnswered: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /**
   * Whether the device holds a kept list it is still drawing, its tasks and
   * agents together, so a surface draws neither a reading line nor a
   * skeleton for the moment it takes: the list stands at once with the rows
   * the device kept. Only while the list is not yet `READY`, and only where
   * Instant surfaces is on in one of the account's workspaces.
   */
  listKept: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /**
   * The workspaces in which the account reaches any task, as the list's
   * last answer said, whatever the list holds of them: whether it has ever
   * had a task there. Absent before an answer says, as one drawn from disk
   * or from a service before it was answered.
   */
  taskWorkspaces: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  /**
   * The tasks outside the list this run read one by one and drew, a task a
   * window opened or the Inbox named, and how long their drawing held the
   * thread in all, those the Inbox's read carried the rows of among them, in
   * milliseconds, as the iOS app's `launch:load` counts them; absent before
   * the first is drawn. Note that a carried task is drawn but never counted
   * as read, and that a drawing's time rides with the view's next telling,
   * so the last one's may not be told yet.
   */
  coldReads: EffectSchema.optionalKey(
    EffectSchema.Struct({ count: countedNumber, drawMs: countedNumber }),
  ),
  /** Whether what the host follows live is current (`HOST_LIVE`); absent before the list's follow first says, which reads as live. */
  live: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(HOST_LIVE))),
  /** The workspaces the account is a member of, its first one first, as the last list read answered; none before the first lands. */
  workspaces: EffectSchema.Array(workspaceSchema),
  /** Where the read of the workspaces stands, a failed one keeping those held; absent before the first is asked. */
  workspacesStatus: EffectSchema.optionalKey(tasksReadSchema),
  /** Whether the account has GitHub connected, and its login, as last read beside the workspaces; absent before the first read lands. */
  github: EffectSchema.optionalKey(githubConnectionSchema),
  /** The repositories the account pinned in the sidebar, newest pinned first, as last read or pinned; absent before the first read lands. */
  repositoryPins: EffectSchema.optionalKey(EffectSchema.Array(repositoryPinSchema)),
  /** The sections the account made in its sidebars and the tasks it keeps in them, as last read or written; absent before the first read lands. */
  taskSections: EffectSchema.optionalKey(taskSectionsAnswerSchema),
  /** The one active task, absent while the window has none open; its plan is held apart (`LIVE_READ.HELD_TASK`). */
  activeTaskId: EffectSchema.optionalKey(EffectSchema.String),
});

export type TasksView = typeof tasksViewSchema.Type;

/**
 * The task list's lists, each a live query of the list draws: held beside
 * the app-state document, never in it, and carried to a window beside it
 * (`@repo/host`'s `AppStateRead` and `TaskListDelivery`), where its task-list
 * collections hold them.
 */
export const taskListPartsSchema = EffectSchema.Struct({
  /** The account's tasks, newest started first, as the last list read answered. */
  tasks: EffectSchema.Array(taskSummarySchema),
  /**
   * Every agent on a plan, the archived ones among them, each as its plan's
   * own list names it, with the workspace and repository its own row names,
   * the first started first: present only while the list
   * is followed live over Neon Realtime, when it is what the open plan's
   * tabs draw, and an agent's page, and what the notices' ledger reads, the archived left out, in
   * place of listing each plan's agents again on a clock.
   */
  taskAgents: EffectSchema.optionalKey(EffectSchema.Array(listedAgentSchema)),
  /**
   * Every pull request of each plan that has one, those still open first:
   * present only while the list is followed live, when it is what every
   * reader of a task's pull requests reads, its row's mark and chips and its
   * card among them, the row itself only counting them.
   */
  taskPullRequests: EffectSchema.optionalKey(EffectSchema.Array(taskPullRequestsSchema)),
  /**
   * The pull request of every agent that opened one, on a plan or none, the
   * archived among them, as its row keeps it: present only while the list
   * is followed live, when it is what a plan's or an agent's tabs offer each
   * agent's Changes by, in place of reading each agent of it apart.
   */
  agentPullRequests: EffectSchema.optionalKey(EffectSchema.Array(listedPullRequestSchema)),
});

export type TaskListParts = typeof taskListPartsSchema.Type;

/** The tasks view as the host draws it: what the document carries, and the task list's lists beside it. */
export const listedTasksViewSchema = EffectSchema.Struct({
  ...tasksViewSchema.fields,
  ...taskListPartsSchema.fields,
});

export type ListedTasksView = typeof listedTasksViewSchema.Type;

/** The view before anything is asked: nothing read, none active. */
export const IDLE_TASKS_VIEW: TasksView = {
  listStatus: TASKS_READ.IDLE,
  workspaces: [],
};

/** No task list drawn yet: no tasks, and none of their agents or pull requests followed. */
export const NO_TASK_LIST: TaskListParts = { tasks: [] };

/** A tasks view held apart: the slice the document carries, and the task list's lists beside it. */
export interface ListedApart {
  readonly tasks: TasksView;
  readonly lists: TaskListParts;
}

/** `listed` held apart, as the host holds it: the tasks slice the document carries, and the task list's lists beside it, each the very list `listed` holds. */
export function listedApart(listed: ListedTasksView): ListedApart {
  const { tasks, taskAgents, taskPullRequests, agentPullRequests, ...standing } = listed;

  return {
    tasks: standing,
    lists: {
      tasks,
      ...(taskAgents === undefined ? undefined : { taskAgents }),
      ...(taskPullRequests === undefined ? undefined : { taskPullRequests }),
      ...(agentPullRequests === undefined ? undefined : { agentPullRequests }),
    },
  };
}

/**
 * How many of `agents` are working, starting or running a turn. Note that
 * the agents are listed only while the list is followed live, so before
 * then this counts none.
 */
export function workingAgentCount(agents: readonly ListedAgent[] | undefined): number {
  return (agents ?? []).filter((agent) => agentAtWork(agent.status)).length;
}

/**
 * Starting a task, as the window asks it: the service's own start, and
 * whether it opens the task. A quiet start, a Tasks page group's quick add,
 * opens nothing and answers once the task list carries the task, so it
 * lands in its group under the reader's eye. Note that the service's own
 * schema still reads the start the host hands on (`TaskClient.create`).
 */
export const tasksStartRequestSchema = EffectSchema.Struct({
  ...taskCreateRequestSchema.fields,
  quiet: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type TasksStartRequest = typeof tasksStartRequestSchema.Type;

/** The repository chip's read, as the window asks it: the workspace the listing is for, where one is chosen; every repository the account reaches otherwise. */
export const tasksRepositoriesParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(workspaceSchema.fields.id),
});

/** Renaming a task, as the window asks it: the task, and the name the service keeps. */
export const tasksRenameParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  ...taskRenameRequestSchema.fields,
});

export type TasksRenameParams = typeof tasksRenameParamsSchema.Type;

/** Pinning a task, or unpinning it, as the window asks it. */
export const tasksPinParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  pinned: EffectSchema.Boolean,
  /** Where the pin stands in the sidebar's Pinned section, given as it is dragged there; only with a pin. */
  position: EffectSchema.optionalKey(pinPositionSchema),
});

export type TasksPinParams = typeof tasksPinParamsSchema.Type;

/** Moving the reader's own read mark of a task (`read-mark.ts`), as the window asks it. */
export const tasksMarkReadParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  readMark: readMarkSchema,
});

export type TasksMarkReadParams = typeof tasksMarkReadParamsSchema.Type;

/** Pinning a repository in the sidebar, or unpinning it, as the window asks it; the service keeps it on the account. */
export const tasksPinRepositoryParamsSchema = repositoryPinRequestSchema;

export type TasksPinRepositoryParams = typeof tasksPinRepositoryParamsSchema.Type;

/**
 * The changes one drag or menu makes to the account's sidebar sections, as
 * the window asks them: drawn together and written to the service in the
 * order given, which keeps them on the account.
 */
export const tasksWriteSectionParamsSchema = EffectSchema.Struct({
  writes: EffectSchema.NonEmptyArray(taskSectionWriteSchema),
});

export type TasksWriteSectionParams = typeof tasksWriteSectionParamsSchema.Type;

/** Giving a task its repository, or taking it away: the task, and the repository's full name or null for none. */
export const tasksSetRepositoryParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  repository: EffectSchema.NullOr(githubRepositoryFullNameSchema),
});

export type TasksSetRepositoryParams = typeof tasksSetRepositoryParamsSchema.Type;

/** Whether a change of where a task stands names its status, its priority, its assignee, its Manager, or any of them. */
function namesAStanding(params: {
  status?: unknown;
  priority?: unknown;
  assigneeId?: unknown;
  managerAgentId?: unknown;
}): boolean {
  return (
    params.status !== undefined ||
    params.priority !== undefined ||
    params.assigneeId !== undefined ||
    params.managerAgentId !== undefined
  );
}

/** Setting where a task stands, how much it matters, who it is assigned to (null for no one), the Manager it is under (null for none), or any of them, as the window asks it. */
export const tasksSetStandingParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  status: EffectSchema.optionalKey(taskStatusSchema),
  priority: EffectSchema.optionalKey(taskPrioritySchema),
  assigneeId: EffectSchema.optionalKey(EffectSchema.NullOr(taskAssigneeIdSchema)),
  /** The name the window knows the member assigned by, which the host draws them by until the list carries them; never sent to the service. */
  assigneeName: EffectSchema.optionalKey(EffectSchema.String),
  managerAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(wireUuidSchema)),
  /** The Manager as the window knows it, its name and face, which the host draws it by until the list carries it; never sent to the service. */
  manager: EffectSchema.optionalKey(taskManagerRefSchema),
  /** With a move to Done or Canceled the member confirmed, whether the task's running agents are stopped and archived with it. */
  stopAgents: EffectSchema.optionalKey(EffectSchema.Boolean),
}).check(EffectSchema.makeFilter(namesAStanding));

export type TasksSetStandingParams = typeof tasksSetStandingParamsSchema.Type;

/** Moving a task to another of the account's workspaces: the task, and the workspace it moves to. */
export const tasksMoveParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  workspaceId: workspaceIdSchema,
});

export type TasksMoveParams = typeof tasksMoveParamsSchema.Type;

/** One block of a task added or taken away, as the window asks it: the task, and the change the service takes. */
export const tasksBlockParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  block: taskBlockRequestSchema,
});

export type TasksBlockParams = typeof tasksBlockParamsSchema.Type;

/** A follow or an unfollow of a task by the account, as the window asks it: the task. */
export const tasksFollowParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
});

export type TasksFollowParams = typeof tasksFollowParamsSchema.Type;

/** The account's own switch on a task it follows, as the window asks it: the task, and whether its agents may use the account's machines. */
export const tasksSetFollowerMachinesParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  machines: EffectSchema.Boolean,
});

export type TasksSetFollowerMachinesParams = typeof tasksSetFollowerMachinesParamsSchema.Type;

/** Another member added as a follower of a task, as the window asks it: the task, and the member by their account's id. */
export const tasksAddFollowerParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export type TasksAddFollowerParams = typeof tasksAddFollowerParamsSchema.Type;

/** A follower taken away from a task, as the window asks it: the task, and the follower by their account's id. */
export const tasksRemoveFollowerParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export type TasksRemoveFollowerParams = typeof tasksRemoveFollowerParamsSchema.Type;

/** A task's parent set or cleared, as the window asks it: the task, and the parent the service takes, null for none. */
export const tasksSetParentParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  parentTaskId: EffectSchema.NullOr(wireUuidSchema),
});

export type TasksSetParentParams = typeof tasksSetParentParamsSchema.Type;

/** One relation of a task moved to another kind, as the window asks it: the task, and the change the service takes. */
export const tasksChangeRelationParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  relation: taskRelationChangeRequestSchema,
});

export type TasksChangeRelationParams = typeof tasksChangeRelationParamsSchema.Type;

/**
 * The task domain's failures that shipped spelled otherwise than their
 * refusal's slug: the tree's own rules, each named for the relation it
 * guards, and a child held to its parent's repository as the parent's.
 */
export const TASK_RENAMES = {
  [HOSTED_API_ERROR.TASK_PARENT_CYCLE]: "parent-cycle",
  [HOSTED_API_ERROR.TASK_PARENT_HELD]: "parent-held",
  [HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED]: "parent-repository-differs",
  [HOSTED_API_ERROR.TASK_BLOCK_CYCLE]: "block-cycle",
} as const;

/**
 * The task domain's renames as a block's change and a relation's move read
 * them: a block of a task on itself or across workspaces is refused as an
 * invalid request, which the window has always drawn as the other task out
 * of reach.
 */
export const TASK_BLOCK_RENAMES = {
  ...TASK_RENAMES,
  [HOSTED_API_ERROR.INVALID_REQUEST]: HOSTED_API_ERROR.NOT_FOUND,
} as const;

/** The task procedures, read through `hostedCall`. */
const declaredTaskCalls = {
  tasks: tasksContract,
  files: taskFilesContract,
  sections: taskSectionsContract,
  pins: repositoryPinsContract,
  repositories: githubContract.repositories,
  repositoryFile: githubContract.repositoryFile,
  repositoryTree: githubContract.repositoryTree,
  repositorySkills: githubContract.repositorySkills,
  repositoryPullRequest: githubContract.repositoryPullRequest,
  repositoryIssue: githubContract.repositoryIssue,
};

/** Every failure those procedures may end with, as the domain spells it. */
const TASK_FAILURE = failureSetOf(declaredTaskCalls, { as: TASK_RENAMES });

/** Why a task call answered nothing a window can draw. */
export const TASK_CALL_FAILURE = {
  /** The call never reached an answer: no credential, the network, a refusal, a shape not read. */
  UNANSWERED: TASK_FAILURE.UNANSWERED,
  /** The task is not one the account holds: deleted, or never the caller's. */
  NOT_FOUND: TASK_FAILURE.NOT_FOUND,
  /** The repository named is not one our GitHub App reaches for the account. */
  REPOSITORY_NOT_REACHABLE: TASK_FAILURE.REPOSITORY_NOT_REACHABLE,
  /** The device a start named for the task's agents would not take them, for the reason that travels beside it where the service said (`LOCAL_AGENT_REFUSAL`). Nothing was written. A start no longer answers it, since it answers its agent's refusal beside the task it made, but the window still reads it; a delete's Stop of an agent on a device away is the task procedure that declares it now. */
  LOCAL_AGENT_REFUSED: TASK_FAILURE.LOCAL_AGENT_REFUSED,
} as const;

export type TaskCallFailure = (typeof TASK_CALL_FAILURE)[keyof typeof TASK_CALL_FAILURE];

/** Why a call that names a repository answered nothing: the service did not answer, or GitHub's reach refused it. */
const REPOSITORY_CALL_FAILURES = [
  TASK_CALL_FAILURE.UNANSWERED,
  TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
] as const;

export type RepositoryCallFailure = (typeof REPOSITORY_CALL_FAILURES)[number];

const repositoryCallFailureSchema = EffectSchema.Literals(REPOSITORY_CALL_FAILURES);

/** Why a parent write wrote nothing a call's other reasons do not say: the task would descend from itself, the parent works in another repository, or, for a start as a task's parent, that task has a parent already. */
export const TASK_PARENT_FAILURE = {
  CYCLE: TASK_RENAMES[HOSTED_API_ERROR.TASK_PARENT_CYCLE],
  REPOSITORY_DIFFERS: TASK_RENAMES[HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED],
  HELD: TASK_RENAMES[HOSTED_API_ERROR.TASK_PARENT_HELD],
} as const;

/** Why a start answered no plan: a repository call's reasons, the workspace it was to start in or the task it was to relate to is none of the account's, the device it named would not take its agents, or the relation it named was refused by the tree's rules (`TASK_PARENT_FAILURE`). */
const START_CALL_FAILURES = [
  ...REPOSITORY_CALL_FAILURES,
  TASK_CALL_FAILURE.NOT_FOUND,
  TASK_CALL_FAILURE.LOCAL_AGENT_REFUSED,
  TASK_PARENT_FAILURE.REPOSITORY_DIFFERS,
  TASK_PARENT_FAILURE.HELD,
] as const;

export type StartCallFailure = (typeof START_CALL_FAILURES)[number];

/**
 * Starting a task, as the window hears it: the task now active, with the
 * agent started on it, or why it was not, where the start named one, as an
 * agent's Start answers; or why no task started, with the facts of what
 * failed beneath it where the host caught it (`failure-facts.ts`), which the
 * window reports and never draws.
 */
export const tasksStartAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    taskId: EffectSchema.String,
    agentStart: EffectSchema.optionalKey(agentAgentAnswerSchema),
  }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals(START_CALL_FAILURES),
    localAgentRefusal: EffectSchema.optionalKey(localAgentRefusalSchema),
    cause: EffectSchema.optionalKey(failureFactsSchema),
  }),
]);

export type TasksStartAnswer = typeof tasksStartAnswerSchema.Type;

/** Why the repository list answered nothing: the service did not answer. */
const REPOSITORY_LIST_FAILURES = [TASK_CALL_FAILURE.UNANSWERED] as const;

export type RepositoryListFailure = (typeof REPOSITORY_LIST_FAILURES)[number];

/** A task's repository changed, as the window hears it: the repository the task now names, or why it is unchanged. */
export const tasksSetRepositoryAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ repository: EffectSchema.NullOr(EffectSchema.String) }),
  EffectSchema.Struct({ failure: repositoryCallFailureSchema }),
]);

export type TasksSetRepositoryAnswer = typeof tasksSetRepositoryAnswerSchema.Type;

/** A task moved, as the window hears it: the workspace it now belongs to, or why it stands where it was. */
export const tasksMoveAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ workspaceId: EffectSchema.String }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(Object.values(TASK_CALL_FAILURE)) }),
]);

export type TasksMoveAnswer = typeof tasksMoveAnswerSchema.Type;

/** Why a block change wrote nothing a call's other reasons do not say: it would close a cycle. */
export const TASK_BLOCK_FAILURE = {
  CYCLE: TASK_RENAMES[HOSTED_API_ERROR.TASK_BLOCK_CYCLE],
} as const;

/** Why a block change wrote nothing: the service did not answer, a task is not the account's or not of the workspace, or it would close a cycle. */
const BLOCK_CALL_FAILURES = Object.values(
  failureSetOf(tasksContract.block, { as: TASK_BLOCK_RENAMES }),
);

export type BlockCallFailure = (typeof BLOCK_CALL_FAILURES)[number];

/** A task's block changed, as the window hears it: the task's blocks as they then stand, or why it is unchanged. */
export const tasksBlockAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    blockedBy: EffectSchema.Array(EffectSchema.String),
    blocks: EffectSchema.Array(EffectSchema.String),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(BLOCK_CALL_FAILURES) }),
]);

export type TasksBlockAnswer = typeof tasksBlockAnswerSchema.Type;

/** Why a parent write wrote nothing: the service did not answer, a task is not the account's or not of the workspace, or the parent's own reasons. */
const PARENT_CALL_FAILURES = Object.values(
  failureSetOf(tasksContract.parent, { as: TASK_RENAMES }),
);

export type ParentCallFailure = (typeof PARENT_CALL_FAILURES)[number];

/** A task's parent set or cleared, as the window hears it: the parent as it then stands, null for none, or why it is unchanged. */
export const tasksSetParentAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ parentTaskId: EffectSchema.NullOr(EffectSchema.String) }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(PARENT_CALL_FAILURES) }),
]);

export type TasksSetParentAnswer = typeof tasksSetParentAnswerSchema.Type;

/** Why a follower write wrote nothing: the service did not answer, the task is out of reach, or, for an unfollow, the account is its assignee. */
export const FOLLOWER_CALL_FAILURE = failureSetOf(taskFollowersContract);

const FOLLOWER_CALL_FAILURES = Object.values(FOLLOWER_CALL_FAILURE);

export type FollowerCallFailure = (typeof FOLLOWER_CALL_FAILURES)[number];

/** A follow, an unfollow, a switch, an add, or a removal, as the window hears it: the task's followers as they then stand, the earliest to follow first, or why they are unchanged. */
export const tasksFollowersAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ followers: EffectSchema.Array(taskFollowerSchema) }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(FOLLOWER_CALL_FAILURES) }),
]);

export type TasksFollowersAnswer = typeof tasksFollowersAnswerSchema.Type;

/** A task's followers' machines, as the window hears them: each with whose it is, whether its owner lets the task's agents use it, and whether it listened lately, or why there is no answer. */
export const tasksMachinesAnswerSchema = answerView(taskFollowersContract.machines);

export type TasksMachinesAnswer = typeof tasksMachinesAnswerSchema.Type;

/** Why a relation's move wrote nothing: a block's reasons, or a parent's. */
const RELATION_CALL_FAILURES = Object.values(
  failureSetOf(tasksContract.relation, { as: TASK_BLOCK_RENAMES }),
);

export type RelationCallFailure = (typeof RELATION_CALL_FAILURES)[number];

/** One relation of a task moved, as the window hears it: the task's relations as they then stand, or why they are unchanged. */
export const tasksChangeRelationAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    blockedBy: EffectSchema.Array(EffectSchema.String),
    blocks: EffectSchema.Array(EffectSchema.String),
    parentTaskId: EffectSchema.NullOr(EffectSchema.String),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(RELATION_CALL_FAILURES) }),
]);

export type TasksChangeRelationAnswer = typeof tasksChangeRelationAnswerSchema.Type;

/** The developer's edit of a task's document, as the window asks it saved: the task, and the edit as the service takes it. */
export const tasksEditParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  edit: descriptionEditRequestSchema,
});

/** Why an edit saved nothing: the service did not answer, the task is gone, or the description would be longer than a description may be. */
const EDIT_FAILURES = [
  TASK_CALL_FAILURE.UNANSWERED,
  TASK_CALL_FAILURE.NOT_FOUND,
  DESCRIPTION_EDIT_REFUSAL.TOO_LONG,
] as const;

export type TasksEditFailure = (typeof EDIT_FAILURES)[number];

/**
 * An edit as the window hears it: saved, the task arriving on the document
 * as the service answered it; a conflict, with what the field holds now and
 * who wrote it; or why nothing was saved.
 */
export const tasksEditAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ saved: EffectSchema.Literal(true) }),
  EffectSchema.Struct({ conflict: descriptionEditConflictSchema }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(EDIT_FAILURES) }),
]);

export type TasksEditAnswer = typeof tasksEditAnswerSchema.Type;

/**
 * A repository as a read with no plan names it, as an agent an automation
 * started names its own: the workspace whose installation reaches it, and
 * the repository.
 */
const repositoryPlaceFields = {
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
};

/** The task whose repository's files a window holds, and the repository it names now, none where it names none, which keeps a read of one repository apart from the next the task names. */
const taskReadPlaceFields = {
  taskId: EffectSchema.NonEmptyString,
  repository: EffectSchema.optionalKey(repositoryPlaceFields.repository),
};

/** Every path of a repository, held by a window while it lists them (`LIVE_READ.REPOSITORY_PATHS`), and read again at once on its Try again: the task whose repository it is, or the workspace and the repository where no task names it. */
export const repositoryPathsFollowSchema = EffectSchema.Union([
  EffectSchema.Struct(taskReadPlaceFields),
  EffectSchema.Struct(repositoryPlaceFields),
]);

export type RepositoryPathsFollow = typeof repositoryPathsFollowSchema.Type;

/** A folder's path from the root, the root's empty. */
const folderPathFields = { path: taskTreeRequestSchema.fields.path };

/** One folder of a repository, held by a window while its tree lists it (`LIVE_READ.REPOSITORY_FOLDER`), and read again at once on its Try again. */
export const repositoryFolderFollowSchema = EffectSchema.Union([
  EffectSchema.Struct({ ...taskReadPlaceFields, ...folderPathFields }),
  EffectSchema.Struct({ ...repositoryPlaceFields, ...folderPathFields }),
]);

export type RepositoryFolderFollow = typeof repositoryFolderFollowSchema.Type;

/** A file's path, and the commit it is read at, or none for the head of the default branch. */
const filePathFields = {
  path: taskFileRequestSchema.fields.path,
  ref: taskFileRequestSchema.fields.ref,
};

/** One file of a repository whole, held by a window while it draws it (`LIVE_READ.REPOSITORY_FILE`), and read again at once on its Try again. */
export const repositoryFileFollowSchema = EffectSchema.Union([
  EffectSchema.Struct({ ...taskReadPlaceFields, ...filePathFields }),
  EffectSchema.Struct({ ...repositoryPlaceFields, ...filePathFields }),
]);

export type RepositoryFileFollow = typeof repositoryFileFollowSchema.Type;

/**
 * One file of a repository as a window holds it whole: its text, and the
 * commit it was read at where GitHub named one, so lines picked from it are
 * pinned to the text drawn; or why it is not shown.
 */
export type RepositoryFileAnswer =
  | { readonly text: typeof taskFileTextSchema.Type; readonly commit?: string }
  | typeof taskFileRefusalSchema.Type;

/**
 * One folder of a repository, as the File tab's tree or an `@` list asks
 * the host for it: the plan whose repository it is, or the workspace and
 * the repository where no plan names it, and the folder's path from the root.
 */
export const tasksTreeParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString, ...taskTreeRequestSchema.fields }),
  EffectSchema.Struct({ ...repositoryPlaceFields, ...taskTreeRequestSchema.fields }),
]);

/** The tree's read of a folder, as the window hears it: the folder listed, why it is not, or that the service did not answer. */
export const tasksTreeAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ folder: taskTreeFolderSchema }),
  taskFileRefusalSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksTreeAnswer = typeof tasksTreeAnswerSchema.Type;

/** The skills a developer may choose, as the window asks the host for them: the plan they are chosen on, or the workspace and the repository where no plan names it, or the workspace alone for an agent with no repository, which is offered its installed skills alone. */
export const tasksSkillsParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({
    workspaceId: repositoryPlaceFields.workspaceId,
    repository: EffectSchema.optionalKey(repositoryPlaceFields.repository),
  }),
]);

export type TasksSkillsParams = typeof tasksSkillsParamsSchema.Type;

/** The read of a repository's skills, as the window hears it: the skills, why they are not read, or that the service did not answer. */
export const tasksSkillsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ skills: taskSkillsSchema }),
  taskFileRefusalSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksSkillsAnswer = typeof tasksSkillsAnswerSchema.Type;

/** The most characters a link's address may carry where a chip holds its standing. */
const LINK_ADDRESS_MAX_CHARS = 2_048;

/** A link's standing as a chip holds it: the workspace whose installation reaches the page, and the link's own address, which names the pull request or issue. */
export const tasksLinkStandingParamsSchema = EffectSchema.Struct({
  workspaceId: workspaceSchema.fields.id,
  address: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(LINK_ADDRESS_MAX_CHARS),
  ),
});

export type TasksLinkStandingParams = typeof tasksLinkStandingParamsSchema.Type;

/** A Browser tab's open's failures that shipped spelled otherwise than their refusal's slug, each as the side panel says it. */
export const BROWSER_TAB_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "invalid-address",
  [HOSTED_API_ERROR.AGENT_NOT_READY]: "not-ready",
  [HOSTED_API_ERROR.AGENT_RETIRED]: "retired",
  [HOSTED_API_ERROR.UPSTREAM_ERROR]: "unreachable",
} as const;

/**
 * Why a Browser tab a member asked for did not open in a coding agent's
 * browser, as the side panel says it: the service did not answer, the task
 * or the agent is none the member reaches, the agent is not theirs to
 * drive, the address is not one a Browser tab opens, the agent has run no
 * sandbox yet, it is archived, or its browser could not be reached.
 */
export const BROWSER_TAB_OPEN_FAILURE = failureSetOf(agentBrowserTabsContract.agentOpen, {
  as: BROWSER_TAB_RENAMES,
});

export type BrowserTabOpenFailure =
  (typeof BROWSER_TAB_OPEN_FAILURE)[keyof typeof BROWSER_TAB_OPEN_FAILURE];

/** A Browser tab a member opens from the side panel: the coding agent whose browser it opens in, and the address. */
export const tasksBrowserTabOpenParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  address: EffectSchema.NonEmptyString,
});

export type TasksBrowserTabOpenParams = typeof tasksBrowserTabOpenParamsSchema.Type;

/** The tab opened, already taken over by the member, or why none opened. */
export const tasksBrowserTabOpenAnswerSchema = answerView(agentBrowserTabsContract.agentOpen, {
  as: BROWSER_TAB_RENAMES,
});

export type TasksBrowserTabOpenAnswer = typeof tasksBrowserTabOpenAnswerSchema.Type;

/** An agent's or a task's Browser tabs, held by a window while its side panel lists them. */
export const taskBrowserTabsFollowSchema = browserTabsPlaceSchema;

/** A task a link names by its number, as the window asks the host to find it: the link's workspace, by the slug or the id it spells, and the number. */
export const tasksFindParamsSchema = EffectSchema.Struct({
  workspace: EffectSchema.NonEmptyString,
  number: taskNumberSchema,
});

/** The task a link names by its number, as the window hears it: its id, that none the account reaches was found, or that the service did not answer. */
export const tasksFindAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals([TASK_CALL_FAILURE.NOT_FOUND, TASK_CALL_FAILURE.UNANSWERED]),
  }),
]);

/** The most characters a task search sends the service. */
const TASK_SEARCH_QUERY_MAX_CHARS = 200;

/** How long typing pauses before a task search's words are asked of the host, so a word typed out reads once rather than once a letter. */
export const TASK_SEARCH_PAUSE_MILLIS = 250;

/** The words a task search typed as `typed` asks of the service (`TASKS_SEARCH`): trimmed and cut to what it sends, or none where nothing is typed. */
export function serviceTaskSearchQuery(typed: string): string | undefined {
  const words = typed.trim().slice(0, TASK_SEARCH_QUERY_MAX_CHARS);

  return words.length === 0 ? undefined : words;
}

/** A search of the account's tasks the window asks the host to read past the list it holds: the words typed. */
export const tasksSearchParamsSchema = EffectSchema.Struct({
  query: EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(TASK_SEARCH_QUERY_MAX_CHARS)),
});

/** Where a page of a workspace's settled tasks ends, which the next page reads past (`SettledPageCursor`). */
const settledPageCursorSchema = EffectSchema.Struct({
  finishedAt: EffectSchema.Finite,
  taskId: EffectSchema.NonEmptyString,
});

/** A page of a workspace's settled tasks, as a list that shows finished work asks the host for it: the workspace, and the cursor the page reads past where it is not the first. */
export const tasksSettledPageParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  before: EffectSchema.optionalKey(settledPageCursorSchema),
});

/** A page of settled tasks read into the task list, as the window hears it: the cursor the next page reads past, none after the last, or that the service did not answer. */
export const tasksSettledPageAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ next: EffectSchema.optionalKey(settledPageCursorSchema) }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

/** A person's tasks and agents in a workspace, as their page asks the host for them. */
export const tasksPersonPageParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  personId: EffectSchema.NonEmptyString,
});

/** How many of a person's tasks and agents the service counts (`PersonCounts`), as their page hears it once their newest are read into the task list, or that the service did not answer. */
export const tasksPersonPageAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    counts: EffectSchema.Struct({
      assigned: EffectSchema.Finite,
      created: EffectSchema.Finite,
      agents: EffectSchema.Finite,
    }),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

/** A page of a description's history, as the version history asks the host for it: the task, and the revision the page is read before where it is an older page. */
export const tasksRevisionsParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  before: EffectSchema.optionalKey(descriptionRevisionSeqSchema),
});

/** The version history's read of a page, as the window hears it: the page as the service answered it, or that it did not answer. */
export const tasksRevisionsAnswerSchema = EffectSchema.Union([
  descriptionRevisionsAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksRevisionsAnswer = typeof tasksRevisionsAnswerSchema.Type;

/** One task's description, held by a window while it has the task open (`LIVE_READ.HELD_TASK`), and read again at once on its Try again. */
export const heldTaskFollowSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
});

/** One task's description history, held by a window while its version history stands (`LIVE_READ.HISTORY`), and read again at once on its Try again. */
export const taskHistoryFollowSchema = EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString });

/** One revision of a description, as the version history names it to read it or to restore it: the task and the revision's number. */
export const tasksRevisionParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  seq: descriptionRevisionSeqSchema,
});

/**
 * A restore of one revision, as the window hears it: whether it went, and
 * the revision it took the place of where it wrote one and the history held
 * names it, which an Undo puts back; none where it changed nothing, as a
 * restore of the text already standing does, or the history held does not
 * reach it.
 */
export const tasksRestoreAnswerSchema = EffectSchema.Struct({
  restored: EffectSchema.Boolean,
  replaced: EffectSchema.optionalKey(descriptionRevisionSeqSchema),
});

/** The version history's read of one revision, as the window hears it: the revision beside the one before it, or that the service did not answer. */
export const tasksRevisionAnswerSchema = EffectSchema.Union([
  descriptionRevisionAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksRevisionAnswer = typeof tasksRevisionAnswerSchema.Type;

/** One attachment of a description, as the window drawing it names it: the plan, and the id its text or a comment's file names. */
export const tasksPictureParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  attachmentId: EffectSchema.NonEmptyString,
});

/**
 * One attachment of a description, as the window hears it: its bytes in base64
 * under its media type, which the window draws or offers from a `data:` URL
 * of its own making, or why there is none: not the account's to read, or no
 * answer. A picture the description's text names is an image or a video; a file a
 * comment carries is any type a coding agent's file may be. The host fetched it
 * under the account, so the window holds no bearer and no address.
 */
export const tasksPictureAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    contentType: descriptionAttachmentTypeSchema,
    base64: EffectSchema.String,
  }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals([TASK_CALL_FAILURE.NOT_FOUND, TASK_CALL_FAILURE.UNANSWERED]),
  }),
]);

export type TasksPictureAnswer = typeof tasksPictureAnswerSchema.Type;

/** A picture kept on a description, as the editor that took it asks: the plan, and the picture, video, or PDF as a `data:` URL. */
export const tasksPictureKeepParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  picture: descriptionFileDataUrlSchema,
});

/** Why a picture was not kept: the description holds its bound of pictures, as the service answers in band, or how its procedure failed: the plan is not the account's to write, or no answer. */
export const PICTURE_KEEP_FAILURE = {
  TOO_MANY: "too-many",
  ...failureSetOf(taskFilesContract.keepPicture),
} as const;

/** A picture kept, as the editor hears it: the id its text names it by, or why it was not kept. */
export const tasksPictureKeepAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ id: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(Object.values(PICTURE_KEEP_FAILURE)) }),
]);

export type TasksPictureKeepAnswer = typeof tasksPictureKeepAnswerSchema.Type;

/** One version of one page of a task, as the frame drawing it names it. */
export const tasksPageParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({
    taskId: EffectSchema.NonEmptyString,
    pageId: EffectSchema.NonEmptyString,
    version: pageVersionNumberSchema,
  }),
  EffectSchema.Struct({
    managerId: EffectSchema.NonEmptyString,
    pageId: EffectSchema.NonEmptyString,
    version: pageVersionNumberSchema,
  }),
]);

export type TasksPageParams = typeof tasksPageParamsSchema.Type;

/**
 * One page of a task as a client drawing it whole asks for it: at the
 * version it names, or at the newest where it names none, as a link opens a
 * page. `kept` asks for the version the host keeps of it alone, never the
 * service, so a page draws at once from the disk while its newest is read.
 */
export const tasksPageHtmlParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  pageId: EffectSchema.NonEmptyString,
  version: EffectSchema.optionalKey(pageVersionNumberSchema),
  kept: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

/** A page frame's read of one version, as the window's process hears it: the version with its HTML, or that the service did not answer. */
export const tasksPageAnswerSchema = EffectSchema.Union([
  taskPageVersionAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksPageAnswer = typeof tasksPageAnswerSchema.Type;

/** One task's pages, held by a window while a surface of it draws them. */
export const taskPagesFollowSchema = pagePlaceSchema;

/** A page tab's read of one version's source, as the window hears it: its HTML line by line, colored as HTML, or that the service did not answer. */
export const tasksPageSourceAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ lines: codeLinesSchema }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksPageSourceAnswer = typeof tasksPageSourceAnswerSchema.Type;

const workspaceCallFailureSchema = EffectSchema.Struct({
  failure: EffectSchema.Literals(Object.values(WORKSPACE_CALL_FAILURE)),
});

/** Making a workspace, as the window asks it: its name, as the service takes it; the account that asks owns it. */
export const tasksWorkspaceCreateParamsSchema = workspaceCreateRequestSchema;

/** Renaming a workspace, as the window asks it: the workspace and its new name, as the service takes them. */
export const tasksWorkspaceRenameParamsSchema = workspaceRenameRequestSchema;

export type TasksWorkspaceRenameParams = typeof tasksWorkspaceRenameParamsSchema.Type;

/** Turning one experiment on or off for everyone in a workspace, as the window asks it: the workspace, the experiment's key, and whether it is on, as the service takes them. */
export const tasksWorkspaceExperimentSetParamsSchema = workspaceExperimentSetRequestSchema;

export type TasksWorkspaceExperimentSetParams = typeof tasksWorkspaceExperimentSetParamsSchema.Type;

/** Changing a workspace's slug, as the window asks it: the workspace and the slug as typed, as the service takes them. */
export const tasksWorkspaceSlugSetParamsSchema = workspaceSlugSetRequestSchema;

export type TasksWorkspaceSlugSetParams = typeof tasksWorkspaceSlugSetParamsSchema.Type;

/** Setting or removing a workspace's photo, as the window asks it: the workspace and the photo as a `data:` URL, or null, as the service takes them. */
export const tasksWorkspacePhotoSetParamsSchema = workspacePhotoSetRequestSchema;

/** One workspace, as the window names it to read its invitations, to connect or disconnect its GitHub organization, or to hold its own integrations or its Slack channels. */
export const tasksWorkspaceParamsSchema = workspaceGithubRequestSchema;

export type TasksWorkspaceParams = typeof tasksWorkspaceParamsSchema.Type;

/** A workspace made, renamed, or given a photo, or its GitHub organization disconnected, as the window hears it: the workspace as it then stands, or why it does not. */
const tasksWorkspaceAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ workspace: workspaceSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceAnswer = typeof tasksWorkspaceAnswerSchema.Type;

/** One of a workspace's Sentry installations disconnected, as the window asks it: the workspace and Sentry's id for the installation. */
export const tasksWorkspaceSentryDisconnectParamsSchema = workspaceSentryDisconnectRequestSchema;

export type TasksWorkspaceSentryDisconnectParams =
  typeof tasksWorkspaceSentryDisconnectParamsSchema.Type;

/** A workspace's Sentry as the window hears it after a read or a disconnect: whether the deployment holds the integration and the workspace's installations, or why there is no answer. */
const tasksWorkspaceSentryAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ sentry: workspaceSentryAnswerSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceSentryAnswer = typeof tasksWorkspaceSentryAnswerSchema.Type;

/** A workspace's Slack bot as the window hears it after a read, a connect, or a disconnect: whether the deployment holds the bot and the team it is connected to, or why there is no answer. */
const tasksWorkspaceSlackBotAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ slackBot: workspaceSlackBotAnswerSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceSlackBotAnswer = typeof tasksWorkspaceSlackBotAnswerSchema.Type;

/** The reader's own Slack notifications turned on or off, as the window asks for it: the workspace it asks from, and the switch. */
export const tasksWorkspaceSlackBotNotificationsParamsSchema =
  workspaceSlackBotNotificationsRequestSchema;

export type TasksWorkspaceSlackBotNotificationsParams =
  typeof tasksWorkspaceSlackBotNotificationsParamsSchema.Type;

/** The workspace's default repository for Slack starts named or cleared, as the window asks for it. */
export const tasksWorkspaceSlackBotRepositoryParamsSchema =
  workspaceSlackBotRepositoryRequestSchema;

export type TasksWorkspaceSlackBotRepositoryParams =
  typeof tasksWorkspaceSlackBotRepositoryParamsSchema.Type;

/** One channel's bot membership or default repository changed, as the window asks for it. */
export const tasksWorkspaceSlackBotChannelParamsSchema = workspaceSlackBotChannelRequestSchema;

export type TasksWorkspaceSlackBotChannelParams =
  typeof tasksWorkspaceSlackBotChannelParamsSchema.Type;

/** Removing one member of a workspace, as the window asks it: the workspace and the member's account. */
export const tasksWorkspaceMemberRemoveParamsSchema = workspaceMemberRemovalSchema;

export type TasksWorkspaceMemberRemoveParams = typeof tasksWorkspaceMemberRemoveParamsSchema.Type;

/** Giving another member of a workspace a role, as the window asks it: the workspace, the member's account, and admin or member. */
export const tasksWorkspaceMemberRoleParamsSchema = workspaceMemberRoleSchema;

export type TasksWorkspaceMemberRoleParams = typeof tasksWorkspaceMemberRoleParamsSchema.Type;

/** Handing a workspace to one of its admins, as the window asks it: the workspace and the admin's account. */
export const tasksWorkspaceTransferParamsSchema = workspaceTransferSchema;

/** A workspace's members, as the window hears them after a read, a removal, a role changed, or a handover: the members as they then stand, or why there are none. */
const tasksWorkspaceMembersAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    members: EffectSchema.Array(workspaceMemberSchema),
    /** Who the workspace's work names but left, on a read; absent after a change, and from a service before it. */
    former: EffectSchema.optionalKey(EffectSchema.Array(formerMemberSchema)),
  }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceMembersAnswer = typeof tasksWorkspaceMembersAnswerSchema.Type;

/** A workspace's people, followed by a window while it draws them. */
export const workspacePeopleFollowSchema = EffectSchema.Struct({ workspaceId: workspaceIdSchema });

/** A workspace's token repositories, as Settings › Workspace asks for them: the workspace. */
export const tasksWorkspaceTokenRepositoriesParamsSchema = workspaceLeaveRequestSchema;

/** A repository added to a workspace on the account's own token, or removed from it, as Settings › Workspace asks it. */
export const tasksWorkspaceTokenRepositorySetParamsSchema = workspaceTokenRepositoryRequestSchema;

export type TasksWorkspaceTokenRepositorySetParams =
  typeof tasksWorkspaceTokenRepositorySetParamsSchema.Type;

/** A repository the workspace's GitHub App installation reaches, checked or unchecked for the workspace, as setup's Connect GitHub asks it. */
export const tasksWorkspaceAppRepositorySetParamsSchema = workspaceAppRepositoryRequestSchema;

export type TasksWorkspaceAppRepositorySetParams =
  typeof tasksWorkspaceAppRepositorySetParamsSchema.Type;

/** A workspace's token repositories, as the window hears them after a read, an add, or a removal: as they then stand, or why there are none. */
const tasksWorkspaceTokenRepositoriesAnswerSchema = EffectSchema.Union([
  workspaceTokenRepositoriesAnswerSchema,
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceTokenRepositoriesAnswer =
  typeof tasksWorkspaceTokenRepositoriesAnswerSchema.Type;

/** Leaving a workspace, as the window asks it: the workspace. */
export const tasksWorkspaceLeaveParamsSchema = workspaceLeaveRequestSchema;

/** Its owner deleting a workspace, as the window asks it: the workspace. */
export const tasksWorkspaceDeleteParamsSchema = workspaceDeleteRequestSchema;

/** An invitation, as the window asks for it: the workspace, the address, and the role. */
export const tasksWorkspaceInviteParamsSchema = workspaceInviteRequestSchema;

export type TasksWorkspaceInviteParams = typeof tasksWorkspaceInviteParamsSchema.Type;

/** A pending invitation canceled, as the window asks it: the workspace and the invitation. */
export const tasksWorkspaceInvitationCancelParamsSchema = workspaceInvitationCancelSchema;

export type TasksWorkspaceInvitationCancelParams =
  typeof tasksWorkspaceInvitationCancelParamsSchema.Type;

/** A workspace's pending invitations, as the window hears them after a read or a cancel, or why there are none. */
const tasksWorkspaceInvitationsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ invitations: EffectSchema.Array(workspaceInvitationSchema) }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceInvitationsAnswer = typeof tasksWorkspaceInvitationsAnswerSchema.Type;

/** A page about the account's GitHub connection, as the window hears it: the address to open in the browser, or that the service did not answer. */
export const tasksGitHubPageAnswerSchema = answerView(githubContract.connect);

export type TasksGitHubPageAnswer = typeof tasksGitHubPageAnswerSchema.Type;

/** Why the account's GitHub was not disconnected: no answer, or GitHub is its only way to sign in. */
export const GITHUB_DISCONNECT_FAILURE = failureSetOf(githubContract.disconnect);

/** Why a call about a description's comments answered nothing to draw: no answer, or the plan is not the account's to read or write. */
export const DESCRIPTION_COMMENT_CALL_FAILURE = failureSetOf(descriptionCommentsContract);

/** What a task's comment threads stand on: its description, or one of its pages. */
export const COMMENT_SUBJECT = {
  DESCRIPTION: "description",
  PAGE: "page",
} as const;

/** One task's comments held by a window while a surface of it draws them: its description's own threads, or one of its pages' where it names one. */
export const tasksCommentsFollowSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  pageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type TasksCommentsFollow = typeof tasksCommentsFollowSchema.Type;

/** A thread started on a description, as the window asks it. */
export const tasksCommentStartParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  start: descriptionCommentStartRequestSchema,
});

export type TasksCommentStartParams = typeof tasksCommentStartParamsSchema.Type;

/** One thing done to one thread of a description, as the window asks it. */
export const tasksCommentActParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  threadId: EffectSchema.NonEmptyString,
  action: descriptionCommentActionRequestSchema,
});

export type TasksCommentActParams = typeof tasksCommentActParamsSchema.Type;

/** A write to a description's comments as the window hears it: the thread as it stands, its deletion, a refusal, or why there is no answer. */
export const tasksCommentAnswerSchema = answerView(descriptionCommentsContract.act);

export type TasksCommentAnswer = typeof tasksCommentAnswerSchema.Type;
