import {
  CODE_PATH_MAX_CHARS,
  codeLineSchema,
  TASK_FILE_BOUNDS,
  TASK_SKILL_SOURCE,
  type TaskSkillSource,
} from "@repo/wire/task-files";
import {
  TASK_PRIORITY,
  TASK_SETTLED,
  TASK_STATUS,
  type TaskPriority,
  type TaskSettledStatus,
  type TaskStatus,
  UNTITLED_TASK_NAME,
} from "@repo/wire/tasks";
import { Schema as EffectSchema } from "effect";
import { agentPullRequestSchema } from "./agent-wire.js";
import { INSTALLED_SKILL_SCOPE, type InstalledSkillScope } from "./installed-skill-wire.js";
import { commitShaSchema } from "./link-grammar.js";

export {
  REPOSITORY_PIN_BOUNDS,
  type RepositoryPin,
  type RepositoryPinsWritten,
  repositoryPinRequestSchema,
  repositoryPinSchema,
  repositoryPinsAnswerSchema,
  repositoryPinsWrittenSchema,
} from "@repo/wire/repository-pins";

export {
  CODE_PATH_MAX_CHARS,
  codeLineSchema,
  TASK_FILE_BOUNDS,
  TASK_FILE_REFUSAL,
  TASK_SKILL_BOUNDS,
  TASK_SKILL_SOURCE,
  TASK_SKILLS_INSTALLED,
  TASK_TREE_BOUNDS,
  TASK_TREE_ENTRY,
  type TaskFileAnswer,
  type TaskFileRefusal,
  type TaskSkill,
  type TaskSkillSource,
  type TaskSkillsAnswer,
  type TaskTreeAnswer,
  type TaskTreeEntry,
  type TaskTreeRequest,
  taskFileAnswerSchema,
  taskFileRefusalSchema,
  taskFileTextSchema,
  taskFileWindowSchema,
  taskSkillsAnswerSchema,
  taskSkillsQueryFields,
  taskSkillsSchema,
  taskTreeAnswerSchema,
  taskTreeFolderSchema,
  taskTreeRequestSchema,
} from "@repo/wire/task-files";

export {
  type TaskFollowersAnswer,
  taskFollowerAddRequestSchema,
  taskFollowerMachinesRequestSchema,
  taskFollowersAnswerSchema,
} from "@repo/wire/task-followers";

export {
  DESCRIPTION_ACTOR,
  DESCRIPTION_HISTORY_BOUNDS,
  DESCRIPTION_SECTION_BOUNDS,
  type Description,
  type DescriptionActor,
  type DescriptionEditor,
  type DescriptionEdits,
  type DescriptionLastEdit,
  type DescriptionRevisionAnswer,
  type DescriptionRevisionLine,
  type DescriptionRevisionsAnswer,
  type DescriptionSectionEdit,
  descriptionEditsSchema,
  descriptionLastEditSchema,
  descriptionRevisionAnswerSchema,
  descriptionRevisionLineSchema,
  descriptionRevisionSeqSchema,
  descriptionRevisionsAnswerSchema,
  type HeldTaskListAnswer,
  type HeldTaskSummary,
  heldTaskListAnswerSchema,
  RELEASED_CLIENT_TASK_LINES,
  startRelationsOf,
  TASK_BLOCK_CHANGE,
  TASK_BLOCK_RELATION,
  TASK_BOUNDS,
  TASK_CREATE_RELATION_KIND,
  TASK_LIST_ARCHIVED,
  TASK_LIST_QUERY,
  TASK_MODE,
  TASK_PRIORITY,
  TASK_PRIORITY_ORDER,
  TASK_RELATION_KIND,
  TASK_SETTLED,
  TASK_STATUS,
  TASK_STATUS_ORDER,
  type Task,
  type TaskAgentLine,
  type TaskAgentPin,
  type TaskAgentRefusal,
  type TaskAgentStart,
  type TaskAgentsSummary,
  type TaskBlockRelation,
  type TaskBlockRequest,
  type TaskCreateRelation,
  type TaskCreateRelationKind,
  type TaskCreateRequest,
  type TaskCreatorActor,
  type TaskListAnswer,
  type TaskManagerRef,
  type TaskMode,
  type TaskOrigin,
  type TaskParentRequest,
  type TaskPriority,
  type TaskPullRequestLine,
  type TaskPullRequests,
  type TaskRelationChangeRequest,
  type TaskRelationKind,
  type TaskRenameRequest,
  type TaskRunsOn,
  type TaskRunsOnRequest,
  type TaskSettledStatus,
  type TaskStanding,
  type TaskStartAnswer,
  type TaskStatus,
  type TaskSummary,
  type TaskUpdateRequest,
  taskAgentPinSchema,
  taskAnswerSchema,
  taskAssigneeIdSchema,
  taskBlockRequestSchema,
  taskCreateRequestSchema,
  taskDeleteAnswerSchema,
  taskFoundAnswerSchema,
  taskManagerRefSchema,
  taskModeSchema,
  taskNumberSchema,
  taskParentRequestSchema,
  taskPriorityReadSchema,
  taskPrioritySchema,
  taskPullRequestsSchema,
  taskRelationChangeRequestSchema,
  taskRenameRequestSchema,
  taskRestoreAnswerSchema,
  taskSchema,
  taskStartAnswerSchema,
  taskStatusReadSchema,
  taskStatusSchema,
  taskSummarySchema,
  taskTxidSchema,
  taskUpdateRequestSchema,
  UNTITLED_TASK_NAME,
  workspaceIdSchema,
} from "@repo/wire/tasks";

const PLACEHOLDER_BRACKETS = /^<(.*)>$/u;

export function titlesNothing(title: string): boolean {
  const bare = title.trim().replace(PLACEHOLDER_BRACKETS, "$1").trim();

  return bare.toLowerCase() === UNTITLED_TASK_NAME.toLowerCase();
}

export function isTaskSettled(status: TaskStatus | undefined): status is TaskSettledStatus {
  return TASK_SETTLED.some((settled) => settled === status);
}

export function taskFinishedAt(task: {
  readonly completedAt?: number | null | undefined;
  readonly updatedAt: number;
}): number {
  return task.completedAt ?? task.updatedAt;
}

export interface TaskStartAsked {
  readonly name?: string | undefined;
  readonly status?: TaskStatus | undefined;
  readonly priority?: TaskPriority | undefined;
  readonly repository?: string | null | undefined;
  readonly assigneeId?: string | null | undefined;
  readonly managerAgentId?: string | null | undefined;
}

export interface TaskStartTree {
  readonly parent?:
    | {
        readonly repository: string | null;
        readonly assigneeId: string | null;
        readonly managerAgentId: string | null;
      }
    | undefined;
  readonly child?: { readonly repository: string | null } | undefined;
}

export interface TaskStartDefaults {
  readonly name: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly repository: string | null;
  readonly assigneeId: string | null;
  readonly managerAgentId: string | null;
  readonly inheritedManagerAgentId: string | null;
}

export function taskStartDefaults(
  asked: TaskStartAsked,
  tree: TaskStartTree = {},
): TaskStartDefaults {
  const { parent } = tree;
  const joined = parent ?? tree.child;
  const named = asked.name?.trim() ?? "";
  const inherited = asked.managerAgentId === undefined ? parent?.managerAgentId : undefined;

  return {
    name: named.length > 0 ? named : UNTITLED_TASK_NAME,
    status: asked.status ?? TASK_STATUS.TODO,
    priority: asked.priority ?? TASK_PRIORITY.NONE,
    repository: joined === undefined ? (asked.repository ?? null) : joined.repository,
    assigneeId: (asked.assigneeId === undefined ? parent?.assigneeId : asked.assigneeId) ?? null,
    managerAgentId: asked.managerAgentId ?? null,
    inheritedManagerAgentId: inherited ?? null,
  };
}

export function taskStatusColumns<Time>(status: TaskStatus, now: Time) {
  return { status, completedAt: isTaskSettled(status) ? now : null };
}

export interface AssigneeChange {
  readonly assigneeId?: string | null | undefined;
  readonly status?: TaskStatus | undefined;
  readonly assignsMover?: boolean | undefined;
}

export interface AssigneeStanding {
  readonly status: TaskStatus;
  readonly assigneeId: string | null;
}

export interface AssigneeMover {
  readonly moverId: string;
  readonly moved?: { readonly moverMember: boolean; readonly assigneeMember: boolean } | undefined;
}

export function assigneeAfterChange(
  change: AssigneeChange,
  standing: AssigneeStanding,
  { moverId, moved }: AssigneeMover,
): string | null | undefined {
  if (change.assigneeId !== undefined) return change.assigneeId;

  if (moved !== undefined && standing.assigneeId !== null && !moved.assigneeMember) return null;

  const started =
    change.assignsMover !== false &&
    change.status === TASK_STATUS.IN_PROGRESS &&
    standing.status !== TASK_STATUS.IN_PROGRESS &&
    standing.assigneeId === null &&
    (moved === undefined || moved.moverMember);

  return started ? moverId : undefined;
}

export function blocksWork(
  blocker: { readonly status?: TaskStatus | undefined } | undefined,
): boolean {
  return blocker !== undefined && !isTaskSettled(blocker.status);
}

export const listedPullRequestSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  taskId: EffectSchema.String,
  pullRequest: agentPullRequestSchema,
  pullRequests: EffectSchema.Array(agentPullRequestSchema),
});

export type ListedPullRequest = typeof listedPullRequestSchema.Type;

export const UNKNOWN_AGENT_LABEL = "an agent";

const CODE_REF_MAX_LINES = 200;

function codeRangeIsReadable(ref: { startLine?: number; endLine?: number }): boolean {
  if (ref.startLine === undefined || ref.endLine === undefined) {
    return ref.startLine === ref.endLine;
  }

  return ref.endLine >= ref.startLine && ref.endLine - ref.startLine < CODE_REF_MAX_LINES;
}

const codeRefSchema = EffectSchema.Struct({
  path: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
  ),
  startLine: EffectSchema.optionalKey(codeLineSchema),
  endLine: EffectSchema.optionalKey(codeLineSchema),
}).check(EffectSchema.makeFilter(codeRangeIsReadable));

export type CodeRef = typeof codeRefSchema.Type;

const SECRET_FILE = /(^|\/)\.env[^/]*$/u;

export function isSecretFile(path: string): boolean {
  return SECRET_FILE.test(path);
}

function fileWindowIsReadable(window: { firstLine: number; lastLine: number }): boolean {
  return (
    window.lastLine >= window.firstLine &&
    window.lastLine - window.firstLine < TASK_FILE_BOUNDS.WINDOW_LINES
  );
}

export const taskFileRequestSchema = EffectSchema.Struct({
  path: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
  ),
  firstLine: codeLineSchema,
  lastLine: codeLineSchema,
  raw: EffectSchema.optionalKey(EffectSchema.Boolean),
  ref: EffectSchema.optionalKey(commitShaSchema),
}).check(EffectSchema.makeFilter(fileWindowIsReadable));

export type TaskFileRequest = typeof taskFileRequestSchema.Type;

export const TASK_SKILL_SOURCE_OF_SCOPE = {
  [INSTALLED_SKILL_SCOPE.PERSONAL]: TASK_SKILL_SOURCE.PERSONAL,
  [INSTALLED_SKILL_SCOPE.WORKSPACE]: TASK_SKILL_SOURCE.WORKSPACE,
} as const satisfies Record<InstalledSkillScope, TaskSkillSource>;

export const HISTORY_READ = {
  READING: "reading",
  READY: "ready",
  FAILED: "failed",
} as const;

export const TASK_REVISION_KEY_ROOT = "task-revision";

export function taskRevisionKey(
  taskId: string | undefined,
  seq: number | undefined,
  editedAt: number | undefined,
  name: string | undefined,
) {
  return [TASK_REVISION_KEY_ROOT, taskId, seq, editedAt ?? null, name ?? null] as const;
}
