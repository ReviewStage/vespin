import { Schema as EffectSchema } from "effect";
import { MAXIMUM_START_BODY_BYTES } from "../agents/agent-start.js";
import { STOP_REFUSALS } from "../agents/stop-refusals.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  descriptionEditAnswerSchema,
  descriptionEditRequestSchema,
} from "./description-edit-wire.js";
import { TASK_PATH, TASKS_PATH, WORKSPACES_PATH } from "./paths.js";
import { MAX_TASK_NUMBER } from "./task-number.js";
import {
  descriptionRevisionAnswerSchema,
  descriptionRevisionSeqSchema,
  descriptionRevisionsAnswerSchema,
  heldTaskListAnswerSchema,
  TASK_BOUNDS,
  TASK_LIST_QUERY,
  taskAnswerSchema,
  taskBlockRequestSchema,
  taskCreateRequestSchema,
  taskDeleteAnswerSchema,
  taskFoundAnswerSchema,
  taskNumberSchema,
  taskParentRequestSchema,
  taskRelationChangeRequestSchema,
  taskRestoreAnswerSchema,
  taskStartAnswerSchema,
  taskUpdateRequestSchema,
} from "./task-wire.js";

const NAME_BODY_BYTES = 8_192;

const BRIEF_BYTES = TASK_BOUNDS.MAX_BRIEF_CHARS * 6;

const START_BODY_BYTES = NAME_BODY_BYTES + BRIEF_BYTES + MAXIMUM_START_BODY_BYTES;

const EDIT_BODY_BYTES = TASK_BOUNDS.MAX_BODY_CHARS * 2 * 6 + 1_024;

const DESCRIPTION_PATH = `${TASK_PATH}/description` as const;
const REVISIONS_PATH = `${DESCRIPTION_PATH}/revisions` as const;
const REVISION_PATH = `${REVISIONS_PATH}/{seq}` as const;

const taskParams = { id: EffectSchema.String };

const taskParamsSchema = EffectSchema.Struct(taskParams);

const revisionSeqText = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(descriptionRevisionSeqSchema),
);

const taskNumberText = EffectSchema.NumberFromString.pipe(
  EffectSchema.decodeTo(taskNumberSchema.check(EffectSchema.isLessThanOrEqualTo(MAX_TASK_NUMBER))),
);

export const TASK_START_STATUS = {
  RETRIED: 200,
  CREATED: 201,
} as const;

const startedSchema = EffectSchema.Struct({
  status: EffectSchema.Literals(Object.values(TASK_START_STATUS)),
  body: taskStartAnswerSchema,
});

const SINCE = 36;

export const taskOperations = [
  query({
    name: "tasks.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TASKS_PATH,
    input: EffectSchema.Struct({
      [TASK_LIST_QUERY.ARCHIVED]: EffectSchema.optionalKey(EffectSchema.String),
    }),
    output: heldTaskListAnswerSchema,
  }),
  mutation({
    name: "tasks.create",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: TASKS_PATH,
    input: exactInput(taskCreateRequestSchema),
    output: startedSchema,
    successStatus: TASK_START_STATUS.CREATED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: START_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.ALREADY_WRITTEN,
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.TASK_PARENT_CYCLE,
      HOSTED_API_ERROR.TASK_PARENT_HELD,
      HOSTED_API_ERROR.TASK_BLOCK_CYCLE,
      HOSTED_API_ERROR.ID_TAKEN,
    ],
  }),
  query({
    name: "tasks.find",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${WORKSPACES_PATH}/{workspace}/tasks/{number}`,
    input: EffectSchema.Struct({ workspace: EffectSchema.String, number: taskNumberText }),
    output: taskFoundAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "tasks.open",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: TASK_PATH,
    input: taskParamsSchema,
    output: taskAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "tasks.update",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: TASK_PATH,
    input: exactBodyInput(taskParamsSchema, taskUpdateRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.ALREADY_WRITTEN,
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
      HOSTED_API_ERROR.GITHUB_UNANSWERED,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.AGENT_NOT_READY,
    ],
  }),
  mutation({
    name: "tasks.block",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/blocks`,
    input: exactBodyInput(taskParamsSchema, taskBlockRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.TASK_BLOCK_CYCLE],
  }),
  mutation({
    name: "tasks.parent",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/parent`,
    input: exactBodyInput(taskParamsSchema, taskParentRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.TASK_PARENT_CYCLE,
    ],
  }),
  mutation({
    name: "tasks.relation",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${TASK_PATH}/relation`,
    input: exactBodyInput(taskParamsSchema, taskRelationChangeRequestSchema),
    output: taskAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: NAME_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
      HOSTED_API_ERROR.TASK_PARENT_CYCLE,
      HOSTED_API_ERROR.TASK_BLOCK_CYCLE,
    ],
  }),
  mutation({
    name: "tasks.delete",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: TASK_PATH,
    input: taskParamsSchema,
    output: taskDeleteAnswerSchema,
    refuses: STOP_REFUSALS,
  }),
  mutation({
    name: "tasks.editDescription",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: DESCRIPTION_PATH,
    input: exactBodyInput(taskParamsSchema, descriptionEditRequestSchema),
    output: descriptionEditAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: EDIT_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "tasks.descriptionRevisions",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REVISIONS_PATH,
    input: EffectSchema.Struct({
      ...taskParams,
      before: EffectSchema.optionalKey(revisionSeqText),
    }),
    output: descriptionRevisionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "tasks.descriptionRevision",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REVISION_PATH,
    input: EffectSchema.Struct({ ...taskParams, seq: revisionSeqText }),
    output: descriptionRevisionAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "tasks.restoreDescription",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${REVISION_PATH}/restore`,
    input: EffectSchema.Struct({ ...taskParams, seq: revisionSeqText }),
    output: taskRestoreAnswerSchema,
    refuses: [HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
