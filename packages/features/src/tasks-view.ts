import { optionalReadingUnknown, taskFollowerSchema } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { browserTabsPlaceSchema } from "./agent-browser-tab-wire.js";
import { agentAtWork } from "./agent-status.js";
import { agentAgentAnswerSchema } from "./agent-view.js";
import { type ListedAgent, listedAgentSchema, localAgentRefusalSchema } from "./agent-wire.js";
import { agentBrowserTabsContract } from "./contract/agent-browser-tabs.js";
import { descriptionCommentsContract } from "./contract/description-comments.js";
import { githubContract } from "./contract/github.js";
import { mediaCommentsContract } from "./contract/media-comments.js";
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
  commentVersionsAnswerSchema,
  descriptionCommentActionRequestSchema,
  descriptionCommentMediaCountsAnswerSchema,
  descriptionCommentStartRequestSchema,
  mediaCommentCountsRequestSchema,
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
  workspaceLinearAnswerSchema,
  workspaceLinearDisconnectRequestSchema,
} from "./linear-install-wire.js";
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
import { workspaceSlackBotAnswerSchema } from "./slack-bot-wire.js";
import { TASK_SEARCH_QUERY_MAX_CHARS } from "./task-list-live.js";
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
  workspaceInviteBatchRequestSchema,
  workspaceInviteRequestSchema,
} from "./workspace-invitation-wire.js";
import {
  formerMemberSchema,
  workspaceAppRepositoriesRequestSchema,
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
  workspacePullRequestFooterSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSchema,
  workspaceSlugSetRequestSchema,
  workspaceTokenRepositoriesRequestSchema,
  workspaceTokenRepositoryRequestSchema,
  workspaceTransferSchema,
} from "./workspace-wire.js";

export const TASKS_READ = {
  IDLE: "idle",
  READING: "reading",
  READY: "ready",
  FAILED: "failed",
} as const;

export type TasksRead = (typeof TASKS_READ)[keyof typeof TASKS_READ];

const tasksReadSchema = EffectSchema.Literals(Object.values(TASKS_READ));

export const HOST_LIVE = {
  LIVE: "live",
  CATCHING_UP: "catching-up",
} as const;

export type HeldTask = { readonly task: Task } | { readonly gone: true };

const codeTokenSchema = EffectSchema.Struct({
  text: EffectSchema.String,
  color: EffectSchema.optionalKey(EffectSchema.String),
  lightColor: EffectSchema.optionalKey(EffectSchema.String),
});

export type CodeToken = typeof codeTokenSchema.Type;

export const codeLinesSchema = EffectSchema.Array(EffectSchema.Array(codeTokenSchema));

export type CodeLines = typeof codeLinesSchema.Type;

const tasksViewSchema = EffectSchema.Struct({
  taskAgentPins: EffectSchema.optionalKey(EffectSchema.Array(taskAgentPinSchema)),
  pendingTasks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  listStatus: tasksReadSchema,
  listFailure: EffectSchema.optionalKey(failureFactsSchema),
  listed: EffectSchema.optionalKey(EffectSchema.Boolean),
  listAnswered: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  listKept: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  taskWorkspaces: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  coldReads: EffectSchema.optionalKey(
    EffectSchema.Struct({ count: countedNumber, drawMs: countedNumber }),
  ),
  live: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(HOST_LIVE))),
  workspaces: EffectSchema.Array(workspaceSchema),
  workspacesStatus: EffectSchema.optionalKey(tasksReadSchema),
  github: EffectSchema.optionalKey(githubConnectionSchema),
  repositoryPins: EffectSchema.optionalKey(EffectSchema.Array(repositoryPinSchema)),
  taskSections: EffectSchema.optionalKey(taskSectionsAnswerSchema),
  activeTaskId: EffectSchema.optionalKey(EffectSchema.String),
});

export type TasksView = typeof tasksViewSchema.Type;

const taskListPartsSchema = EffectSchema.Struct({
  tasks: EffectSchema.Array(taskSummarySchema),
  taskAgents: EffectSchema.optionalKey(EffectSchema.Array(listedAgentSchema)),
  taskPullRequests: EffectSchema.optionalKey(EffectSchema.Array(taskPullRequestsSchema)),
  agentPullRequests: EffectSchema.optionalKey(EffectSchema.Array(listedPullRequestSchema)),
});

export type TaskListParts = typeof taskListPartsSchema.Type;

export const listedTasksViewSchema = EffectSchema.Struct({
  ...tasksViewSchema.fields,
  ...taskListPartsSchema.fields,
});

export type ListedTasksView = typeof listedTasksViewSchema.Type;

export const IDLE_TASKS_VIEW: TasksView = {
  listStatus: TASKS_READ.IDLE,
  workspaces: [],
};

export const NO_TASK_LIST: TaskListParts = { tasks: [] };

export interface ListedApart {
  readonly tasks: TasksView;
  readonly lists: TaskListParts;
}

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

export function workingAgentCount(agents: readonly ListedAgent[] | undefined): number {
  return (agents ?? []).filter((agent) => agentAtWork(agent.status)).length;
}

export const tasksStartRequestSchema = EffectSchema.Struct({
  ...taskCreateRequestSchema.fields,
  quiet: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type TasksStartRequest = typeof tasksStartRequestSchema.Type;

export const tasksRepositoriesParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(workspaceSchema.fields.id),
});

export const tasksRenameParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  ...taskRenameRequestSchema.fields,
});

export type TasksRenameParams = typeof tasksRenameParamsSchema.Type;

export const tasksPinParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  pinned: EffectSchema.Boolean,
  position: EffectSchema.optionalKey(pinPositionSchema),
});

export type TasksPinParams = typeof tasksPinParamsSchema.Type;

export const tasksMarkReadParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  readMark: readMarkSchema,
});

export type TasksMarkReadParams = typeof tasksMarkReadParamsSchema.Type;

export const tasksPinRepositoryParamsSchema = repositoryPinRequestSchema;

export type TasksPinRepositoryParams = typeof tasksPinRepositoryParamsSchema.Type;

export const tasksWriteSectionParamsSchema = EffectSchema.Struct({
  writes: EffectSchema.NonEmptyArray(taskSectionWriteSchema),
});

export type TasksWriteSectionParams = typeof tasksWriteSectionParamsSchema.Type;

export const tasksSetRepositoryParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  repository: EffectSchema.NullOr(githubRepositoryFullNameSchema),
});

export type TasksSetRepositoryParams = typeof tasksSetRepositoryParamsSchema.Type;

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

export const tasksSetStandingParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  status: EffectSchema.optionalKey(taskStatusSchema),
  priority: EffectSchema.optionalKey(taskPrioritySchema),
  assigneeId: EffectSchema.optionalKey(EffectSchema.NullOr(taskAssigneeIdSchema)),
  assigneeName: EffectSchema.optionalKey(EffectSchema.String),
  managerAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(wireUuidSchema)),
  manager: EffectSchema.optionalKey(taskManagerRefSchema),
  stopAgents: EffectSchema.optionalKey(EffectSchema.Boolean),
}).check(EffectSchema.makeFilter(namesAStanding));

export type TasksSetStandingParams = typeof tasksSetStandingParamsSchema.Type;

export const tasksMoveParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  workspaceId: workspaceIdSchema,
});

export type TasksMoveParams = typeof tasksMoveParamsSchema.Type;

export const tasksBlockParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  block: taskBlockRequestSchema,
});

export type TasksBlockParams = typeof tasksBlockParamsSchema.Type;

export const tasksFollowParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
});

export type TasksFollowParams = typeof tasksFollowParamsSchema.Type;

export const tasksSetFollowerMachinesParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  machines: EffectSchema.Boolean,
});

export type TasksSetFollowerMachinesParams = typeof tasksSetFollowerMachinesParamsSchema.Type;

export const tasksAddFollowerParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export type TasksAddFollowerParams = typeof tasksAddFollowerParamsSchema.Type;

export const tasksRemoveFollowerParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  userId: taskAssigneeIdSchema,
});

export type TasksRemoveFollowerParams = typeof tasksRemoveFollowerParamsSchema.Type;

export const tasksSetParentParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  parentTaskId: EffectSchema.NullOr(wireUuidSchema),
});

export type TasksSetParentParams = typeof tasksSetParentParamsSchema.Type;

export const tasksChangeRelationParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  relation: taskRelationChangeRequestSchema,
});

export type TasksChangeRelationParams = typeof tasksChangeRelationParamsSchema.Type;

export const TASK_RENAMES = {
  [HOSTED_API_ERROR.TASK_PARENT_CYCLE]: "parent-cycle",
  [HOSTED_API_ERROR.TASK_PARENT_HELD]: "parent-held",
  [HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED]: "parent-repository-differs",
  [HOSTED_API_ERROR.TASK_BLOCK_CYCLE]: "block-cycle",
} as const;

export const TASK_BLOCK_RENAMES = {
  ...TASK_RENAMES,
  [HOSTED_API_ERROR.INVALID_REQUEST]: HOSTED_API_ERROR.NOT_FOUND,
} as const;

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

const TASK_FAILURE = failureSetOf(declaredTaskCalls, { as: TASK_RENAMES });

export const TASK_CALL_FAILURE = {
  UNANSWERED: TASK_FAILURE.UNANSWERED,
  NOT_FOUND: TASK_FAILURE.NOT_FOUND,
  REPOSITORY_NOT_REACHABLE: TASK_FAILURE.REPOSITORY_NOT_REACHABLE,
  LOCAL_AGENT_REFUSED: TASK_FAILURE.LOCAL_AGENT_REFUSED,
} as const;

export type TaskCallFailure = (typeof TASK_CALL_FAILURE)[keyof typeof TASK_CALL_FAILURE];

const REPOSITORY_CALL_FAILURES = [
  TASK_CALL_FAILURE.UNANSWERED,
  TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
] as const;

export type RepositoryCallFailure = (typeof REPOSITORY_CALL_FAILURES)[number];

const repositoryCallFailureSchema = EffectSchema.Literals(REPOSITORY_CALL_FAILURES);

export const TASK_PARENT_FAILURE = {
  CYCLE: TASK_RENAMES[HOSTED_API_ERROR.TASK_PARENT_CYCLE],
  REPOSITORY_DIFFERS: TASK_RENAMES[HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED],
  HELD: TASK_RENAMES[HOSTED_API_ERROR.TASK_PARENT_HELD],
} as const;

const START_CALL_FAILURES = [
  ...REPOSITORY_CALL_FAILURES,
  TASK_CALL_FAILURE.NOT_FOUND,
  TASK_CALL_FAILURE.LOCAL_AGENT_REFUSED,
  TASK_PARENT_FAILURE.REPOSITORY_DIFFERS,
  TASK_PARENT_FAILURE.HELD,
] as const;

export type StartCallFailure = (typeof START_CALL_FAILURES)[number];

export const tasksStartAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    taskId: EffectSchema.String,
    agentStart: EffectSchema.optionalKey(agentAgentAnswerSchema),
  }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals(START_CALL_FAILURES),
    localAgentRefusal: optionalReadingUnknown(localAgentRefusalSchema),
    cause: EffectSchema.optionalKey(failureFactsSchema),
  }),
]);

export type TasksStartAnswer = typeof tasksStartAnswerSchema.Type;

const REPOSITORY_LIST_FAILURES = [TASK_CALL_FAILURE.UNANSWERED] as const;

export type RepositoryListFailure = (typeof REPOSITORY_LIST_FAILURES)[number];

export const tasksSetRepositoryAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ repository: EffectSchema.NullOr(EffectSchema.String) }),
  EffectSchema.Struct({ failure: repositoryCallFailureSchema }),
]);

export type TasksSetRepositoryAnswer = typeof tasksSetRepositoryAnswerSchema.Type;

export const tasksMoveAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ workspaceId: EffectSchema.String }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(Object.values(TASK_CALL_FAILURE)) }),
]);

export type TasksMoveAnswer = typeof tasksMoveAnswerSchema.Type;

export const TASK_BLOCK_FAILURE = {
  CYCLE: TASK_RENAMES[HOSTED_API_ERROR.TASK_BLOCK_CYCLE],
} as const;

const BLOCK_CALL_FAILURES = Object.values(
  failureSetOf(tasksContract.block, { as: TASK_BLOCK_RENAMES }),
);

export type BlockCallFailure = (typeof BLOCK_CALL_FAILURES)[number];

export const tasksBlockAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    blockedBy: EffectSchema.Array(EffectSchema.String),
    blocks: EffectSchema.Array(EffectSchema.String),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(BLOCK_CALL_FAILURES) }),
]);

export type TasksBlockAnswer = typeof tasksBlockAnswerSchema.Type;

const PARENT_CALL_FAILURES = Object.values(
  failureSetOf(tasksContract.parent, { as: TASK_RENAMES }),
);

export type ParentCallFailure = (typeof PARENT_CALL_FAILURES)[number];

export const tasksSetParentAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ parentTaskId: EffectSchema.NullOr(EffectSchema.String) }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(PARENT_CALL_FAILURES) }),
]);

export type TasksSetParentAnswer = typeof tasksSetParentAnswerSchema.Type;

export const FOLLOWER_CALL_FAILURE = failureSetOf(taskFollowersContract);

const FOLLOWER_CALL_FAILURES = Object.values(FOLLOWER_CALL_FAILURE);

export type FollowerCallFailure = (typeof FOLLOWER_CALL_FAILURES)[number];

export const tasksFollowersAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ followers: EffectSchema.Array(taskFollowerSchema) }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals(FOLLOWER_CALL_FAILURES),
    cause: EffectSchema.optionalKey(failureFactsSchema),
  }),
]);

export type TasksFollowersAnswer = typeof tasksFollowersAnswerSchema.Type;

export const tasksMachinesAnswerSchema = answerView(taskFollowersContract.machines);

export type TasksMachinesAnswer = typeof tasksMachinesAnswerSchema.Type;

const RELATION_CALL_FAILURES = Object.values(
  failureSetOf(tasksContract.relation, { as: TASK_BLOCK_RENAMES }),
);

export type RelationCallFailure = (typeof RELATION_CALL_FAILURES)[number];

export const tasksChangeRelationAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    blockedBy: EffectSchema.Array(EffectSchema.String),
    blocks: EffectSchema.Array(EffectSchema.String),
    parentTaskId: EffectSchema.NullOr(EffectSchema.String),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(RELATION_CALL_FAILURES) }),
]);

export type TasksChangeRelationAnswer = typeof tasksChangeRelationAnswerSchema.Type;

export const tasksEditParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  edit: descriptionEditRequestSchema,
});

const EDIT_FAILURES = [
  TASK_CALL_FAILURE.UNANSWERED,
  TASK_CALL_FAILURE.NOT_FOUND,
  DESCRIPTION_EDIT_REFUSAL.TOO_LONG,
] as const;

export type TasksEditFailure = (typeof EDIT_FAILURES)[number];

export const tasksEditAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ saved: EffectSchema.Literal(true) }),
  EffectSchema.Struct({ conflict: descriptionEditConflictSchema }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(EDIT_FAILURES) }),
]);

export type TasksEditAnswer = typeof tasksEditAnswerSchema.Type;

const repositoryPlaceFields = {
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
};

const taskReadPlaceFields = {
  taskId: EffectSchema.NonEmptyString,
  repository: EffectSchema.optionalKey(repositoryPlaceFields.repository),
};

export const repositoryPathsFollowSchema = EffectSchema.Union([
  EffectSchema.Struct(taskReadPlaceFields),
  EffectSchema.Struct(repositoryPlaceFields),
]);

export type RepositoryPathsFollow = typeof repositoryPathsFollowSchema.Type;

const folderPathFields = { path: taskTreeRequestSchema.fields.path };

export const repositoryFolderFollowSchema = EffectSchema.Union([
  EffectSchema.Struct({ ...taskReadPlaceFields, ...folderPathFields }),
  EffectSchema.Struct({ ...repositoryPlaceFields, ...folderPathFields }),
]);

export type RepositoryFolderFollow = typeof repositoryFolderFollowSchema.Type;

const filePathFields = {
  path: taskFileRequestSchema.fields.path,
  ref: taskFileRequestSchema.fields.ref,
};

export const repositoryFileFollowSchema = EffectSchema.Union([
  EffectSchema.Struct({ ...taskReadPlaceFields, ...filePathFields }),
  EffectSchema.Struct({ ...repositoryPlaceFields, ...filePathFields }),
]);

export type RepositoryFileFollow = typeof repositoryFileFollowSchema.Type;

export type RepositoryFileAnswer =
  | { readonly text: typeof taskFileTextSchema.Type; readonly commit?: string }
  | typeof taskFileRefusalSchema.Type;

export const tasksTreeParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString, ...taskTreeRequestSchema.fields }),
  EffectSchema.Struct({ ...repositoryPlaceFields, ...taskTreeRequestSchema.fields }),
]);

export const tasksTreeAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ folder: taskTreeFolderSchema }),
  taskFileRefusalSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksTreeAnswer = typeof tasksTreeAnswerSchema.Type;

export const tasksSkillsParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({
    workspaceId: repositoryPlaceFields.workspaceId,
    repository: EffectSchema.optionalKey(repositoryPlaceFields.repository),
  }),
]);

export type TasksSkillsParams = typeof tasksSkillsParamsSchema.Type;

export const tasksSkillsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ skills: taskSkillsSchema }),
  taskFileRefusalSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksSkillsAnswer = typeof tasksSkillsAnswerSchema.Type;

const LINK_ADDRESS_MAX_CHARS = 2_048;

export const tasksLinkStandingParamsSchema = EffectSchema.Struct({
  workspaceId: workspaceSchema.fields.id,
  address: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(LINK_ADDRESS_MAX_CHARS),
  ),
});

export type TasksLinkStandingParams = typeof tasksLinkStandingParamsSchema.Type;

export const BROWSER_TAB_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "invalid-address",
  [HOSTED_API_ERROR.AGENT_NOT_READY]: "not-ready",
  [HOSTED_API_ERROR.AGENT_RETIRED]: "retired",
  [HOSTED_API_ERROR.UPSTREAM_ERROR]: "unreachable",
} as const;

export const BROWSER_TAB_OPEN_FAILURE = failureSetOf(agentBrowserTabsContract.agentOpen, {
  as: BROWSER_TAB_RENAMES,
});

export type BrowserTabOpenFailure =
  (typeof BROWSER_TAB_OPEN_FAILURE)[keyof typeof BROWSER_TAB_OPEN_FAILURE];

export const tasksBrowserTabOpenParamsSchema = EffectSchema.Struct({
  agentId: EffectSchema.NonEmptyString,
  address: EffectSchema.NonEmptyString,
});

export type TasksBrowserTabOpenParams = typeof tasksBrowserTabOpenParamsSchema.Type;

export const tasksBrowserTabOpenAnswerSchema = answerView(agentBrowserTabsContract.agentOpen, {
  as: BROWSER_TAB_RENAMES,
});

export type TasksBrowserTabOpenAnswer = typeof tasksBrowserTabOpenAnswerSchema.Type;

export const taskBrowserTabsFollowSchema = browserTabsPlaceSchema;

export const tasksFindParamsSchema = EffectSchema.Struct({
  workspace: EffectSchema.NonEmptyString,
  number: taskNumberSchema,
});

export const tasksFindAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals([TASK_CALL_FAILURE.NOT_FOUND, TASK_CALL_FAILURE.UNANSWERED]),
  }),
]);

export const TASK_SEARCH_PAUSE_MILLIS = 250;

export function serviceTaskSearchQuery(typed: string): string | undefined {
  const words = typed.trim().slice(0, TASK_SEARCH_QUERY_MAX_CHARS);

  return words.length === 0 ? undefined : words;
}

export const tasksSearchParamsSchema = EffectSchema.Struct({
  query: EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(TASK_SEARCH_QUERY_MAX_CHARS)),
});

const settledPageCursorSchema = EffectSchema.Struct({
  finishedAt: EffectSchema.Finite,
  taskId: EffectSchema.NonEmptyString,
});

export const tasksSettledPageParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  before: EffectSchema.optionalKey(settledPageCursorSchema),
});

export const tasksSettledFollowParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
});

export const tasksSettledPageAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ next: EffectSchema.optionalKey(settledPageCursorSchema) }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export const tasksPersonPageParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  personId: EffectSchema.NonEmptyString,
});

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

export const tasksRevisionsParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  before: EffectSchema.optionalKey(descriptionRevisionSeqSchema),
});

export const tasksRevisionsAnswerSchema = EffectSchema.Union([
  descriptionRevisionsAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksRevisionsAnswer = typeof tasksRevisionsAnswerSchema.Type;

export const heldTaskFollowSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
});

export const taskHistoryFollowSchema = EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString });

export const tasksRevisionParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  seq: descriptionRevisionSeqSchema,
});

export const tasksRestoreAnswerSchema = EffectSchema.Struct({
  restored: EffectSchema.Boolean,
  replaced: EffectSchema.optionalKey(descriptionRevisionSeqSchema),
});

export type TasksRestoreAnswer = typeof tasksRestoreAnswerSchema.Type;

export const tasksRevisionAnswerSchema = EffectSchema.Union([
  descriptionRevisionAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksRevisionAnswer = typeof tasksRevisionAnswerSchema.Type;

export const tasksPictureParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  attachmentId: EffectSchema.NonEmptyString,
});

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

export const tasksPictureKeepParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.NonEmptyString,
  picture: descriptionFileDataUrlSchema,
});

export const PICTURE_KEEP_FAILURE = {
  TOO_MANY: "too-many",
  ...failureSetOf(taskFilesContract.keepPicture),
} as const;

export const tasksPictureKeepAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ id: EffectSchema.NonEmptyString }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(Object.values(PICTURE_KEEP_FAILURE)) }),
]);

export type TasksPictureKeepAnswer = typeof tasksPictureKeepAnswerSchema.Type;

export const tasksPageParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({
    taskId: EffectSchema.NonEmptyString,
    pageId: EffectSchema.NonEmptyString,
    version: pageVersionNumberSchema,
  }),
  EffectSchema.Struct({
    agentId: EffectSchema.NonEmptyString,
    pageId: EffectSchema.NonEmptyString,
    version: pageVersionNumberSchema,
  }),
]);

export type TasksPageParams = typeof tasksPageParamsSchema.Type;

export const tasksPageHtmlParamsSchema = EffectSchema.Struct({
  place: pagePlaceSchema,
  pageId: EffectSchema.NonEmptyString,
  version: EffectSchema.optionalKey(pageVersionNumberSchema),
  kept: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export const tasksPageAnswerSchema = EffectSchema.Union([
  taskPageVersionAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksPageAnswer = typeof tasksPageAnswerSchema.Type;

export const taskPagesFollowSchema = pagePlaceSchema;

export const tasksPageSourceAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ lines: codeLinesSchema }),
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksPageSourceAnswer = typeof tasksPageSourceAnswerSchema.Type;

const workspaceCallFailureSchema = EffectSchema.Struct({
  failure: EffectSchema.Literals(Object.values(WORKSPACE_CALL_FAILURE)),
  cause: EffectSchema.optionalKey(failureFactsSchema),
});

export const tasksWorkspaceCreateParamsSchema = workspaceCreateRequestSchema;

export const tasksWorkspaceRenameParamsSchema = workspaceRenameRequestSchema;

export type TasksWorkspaceRenameParams = typeof tasksWorkspaceRenameParamsSchema.Type;

export const tasksWorkspaceExperimentSetParamsSchema = workspaceExperimentSetRequestSchema;

export type TasksWorkspaceExperimentSetParams = typeof tasksWorkspaceExperimentSetParamsSchema.Type;

export const tasksWorkspacePullRequestFooterSetParamsSchema =
  workspacePullRequestFooterSetRequestSchema;

export type TasksWorkspacePullRequestFooterSetParams =
  typeof tasksWorkspacePullRequestFooterSetParamsSchema.Type;

export const tasksWorkspaceSlugSetParamsSchema = workspaceSlugSetRequestSchema;

export type TasksWorkspaceSlugSetParams = typeof tasksWorkspaceSlugSetParamsSchema.Type;

export const tasksWorkspacePhotoSetParamsSchema = workspacePhotoSetRequestSchema;

export const tasksWorkspaceParamsSchema = workspaceGithubRequestSchema;

export type TasksWorkspaceParams = typeof tasksWorkspaceParamsSchema.Type;

const tasksWorkspaceAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ workspace: workspaceSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceAnswer = typeof tasksWorkspaceAnswerSchema.Type;

export const tasksWorkspaceLinearDisconnectParamsSchema = workspaceLinearDisconnectRequestSchema;

export type TasksWorkspaceLinearDisconnectParams =
  typeof tasksWorkspaceLinearDisconnectParamsSchema.Type;

const tasksWorkspaceLinearAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ linear: workspaceLinearAnswerSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceLinearAnswer = typeof tasksWorkspaceLinearAnswerSchema.Type;

export const tasksWorkspaceSentryDisconnectParamsSchema = workspaceSentryDisconnectRequestSchema;

export type TasksWorkspaceSentryDisconnectParams =
  typeof tasksWorkspaceSentryDisconnectParamsSchema.Type;

const tasksWorkspaceSentryAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ sentry: workspaceSentryAnswerSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceSentryAnswer = typeof tasksWorkspaceSentryAnswerSchema.Type;

const tasksWorkspaceSlackBotAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ slackBot: workspaceSlackBotAnswerSchema }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceSlackBotAnswer = typeof tasksWorkspaceSlackBotAnswerSchema.Type;

export const tasksWorkspaceMemberRemoveParamsSchema = workspaceMemberRemovalSchema;

export type TasksWorkspaceMemberRemoveParams = typeof tasksWorkspaceMemberRemoveParamsSchema.Type;

export const tasksWorkspaceMemberRoleParamsSchema = workspaceMemberRoleSchema;

export type TasksWorkspaceMemberRoleParams = typeof tasksWorkspaceMemberRoleParamsSchema.Type;

export const tasksWorkspaceTransferParamsSchema = workspaceTransferSchema;

const tasksWorkspaceMembersAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    members: EffectSchema.Array(workspaceMemberSchema),
    former: EffectSchema.optionalKey(EffectSchema.Array(formerMemberSchema)),
  }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceMembersAnswer = typeof tasksWorkspaceMembersAnswerSchema.Type;

export const workspacePeopleFollowSchema = EffectSchema.Struct({ workspaceId: workspaceIdSchema });

export const tasksWorkspaceTokenRepositoriesParamsSchema = workspaceLeaveRequestSchema;

export const tasksWorkspaceTokenRepositorySetParamsSchema = workspaceTokenRepositoryRequestSchema;

export type TasksWorkspaceTokenRepositorySetParams =
  typeof tasksWorkspaceTokenRepositorySetParamsSchema.Type;

export const tasksWorkspaceTokenRepositoriesSetParamsSchema =
  workspaceTokenRepositoriesRequestSchema;

export type TasksWorkspaceTokenRepositoriesSetParams =
  typeof tasksWorkspaceTokenRepositoriesSetParamsSchema.Type;

export const tasksWorkspaceAppRepositorySetParamsSchema = workspaceAppRepositoryRequestSchema;

export type TasksWorkspaceAppRepositorySetParams =
  typeof tasksWorkspaceAppRepositorySetParamsSchema.Type;

export const tasksWorkspaceAppRepositoriesSetParamsSchema = workspaceAppRepositoriesRequestSchema;

export type TasksWorkspaceAppRepositoriesSetParams =
  typeof tasksWorkspaceAppRepositoriesSetParamsSchema.Type;

const tasksWorkspaceTokenRepositoriesAnswerSchema = EffectSchema.Union([
  workspaceTokenRepositoriesAnswerSchema,
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceTokenRepositoriesAnswer =
  typeof tasksWorkspaceTokenRepositoriesAnswerSchema.Type;

export const tasksWorkspaceLeaveParamsSchema = workspaceLeaveRequestSchema;

export const tasksWorkspaceDeleteParamsSchema = workspaceDeleteRequestSchema;

export const tasksWorkspaceInviteParamsSchema = workspaceInviteRequestSchema;

export type TasksWorkspaceInviteParams = typeof tasksWorkspaceInviteParamsSchema.Type;

export const tasksWorkspaceInviteBatchParamsSchema = workspaceInviteBatchRequestSchema;

export type TasksWorkspaceInviteBatchParams = typeof tasksWorkspaceInviteBatchParamsSchema.Type;

export const tasksWorkspaceInvitationCancelParamsSchema = workspaceInvitationCancelSchema;

export type TasksWorkspaceInvitationCancelParams =
  typeof tasksWorkspaceInvitationCancelParamsSchema.Type;

const tasksWorkspaceInvitationsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ invitations: EffectSchema.Array(workspaceInvitationSchema) }),
  workspaceCallFailureSchema,
]);

export type TasksWorkspaceInvitationsAnswer = typeof tasksWorkspaceInvitationsAnswerSchema.Type;

export const tasksGitHubPageAnswerSchema = answerView(githubContract.connect);

export type TasksGitHubPageAnswer = typeof tasksGitHubPageAnswerSchema.Type;

export const GITHUB_DISCONNECT_FAILURE = failureSetOf(githubContract.disconnect);

export const DESCRIPTION_COMMENT_CALL_FAILURE = failureSetOf(descriptionCommentsContract);

export const COMMENT_SUBJECT = {
  DESCRIPTION: "description",
  PAGE: "page",
  MEDIA: "media",
} as const;

export const tasksCommentsFollowSchema = EffectSchema.Struct({
  taskId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  pageId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  mediaId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type TasksCommentsFollow = typeof tasksCommentsFollowSchema.Type;

export const tasksCommentStartParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  start: descriptionCommentStartRequestSchema,
});

export type TasksCommentStartParams = typeof tasksCommentStartParamsSchema.Type;

export const tasksCommentActParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  threadId: EffectSchema.NonEmptyString,
  action: descriptionCommentActionRequestSchema,
});

export type TasksCommentActParams = typeof tasksCommentActParamsSchema.Type;

export const tasksCommentMarkReadParamsSchema = EffectSchema.Struct({
  threadId: EffectSchema.NonEmptyString,
  readMark: readMarkSchema,
});

export type TasksCommentMarkReadParams = typeof tasksCommentMarkReadParamsSchema.Type;

const tasksCommentMarkAnswerSchema = answerView(mediaCommentsContract.markRead);

export type TasksCommentMarkAnswer = typeof tasksCommentMarkAnswerSchema.Type;

export const tasksCommentAnswerSchema = EffectSchema.Union([
  answerView(descriptionCommentsContract.act),
  answerView(descriptionCommentsContract.start),
]);

export type TasksCommentAnswer = typeof tasksCommentAnswerSchema.Type;

export const tasksMediaCommentCountsParamsSchema = mediaCommentCountsRequestSchema;

export const tasksMediaCommentCountsAnswerSchema = EffectSchema.Union([
  descriptionCommentMediaCountsAnswerSchema,
  EffectSchema.Struct({
    failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED),
    cause: EffectSchema.optionalKey(failureFactsSchema),
  }),
]);

export type TasksMediaCommentCountsAnswer = typeof tasksMediaCommentCountsAnswerSchema.Type;

export const tasksCommentVersionsParamsSchema = EffectSchema.Struct({
  threadId: EffectSchema.NonEmptyString,
  entryId: EffectSchema.NonEmptyString,
});

export const tasksCommentVersionsAnswerSchema = EffectSchema.Union([
  commentVersionsAnswerSchema,
  EffectSchema.Struct({ failure: EffectSchema.Literal(TASK_CALL_FAILURE.UNANSWERED) }),
]);

export type TasksCommentVersionsAnswer = typeof tasksCommentVersionsAnswerSchema.Type;

export const tasksCommentFileParamsSchema = EffectSchema.Struct({
  fileId: EffectSchema.NonEmptyString,
});
