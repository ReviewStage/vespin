import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { OPERATION_SCOPE, query } from "@repo/wire/operation";
import { Schema as EffectSchema } from "effect";
import { MAXIMUM_START_BODY_BYTES } from "../agent-wire.js";
import { descriptionEditAnswerSchema, descriptionEditRequestSchema } from "../description-edit.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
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
} from "../task-wire.js";
import { MAX_TASK_NUMBER } from "../workspace-key.js";
import { STOP_REFUSALS } from "./agents.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";

const NAME_BODY_BYTES = 8_192;

const BRIEF_BYTES = TASK_BOUNDS.MAX_BRIEF_CHARS * 6;

const START_BODY_BYTES = NAME_BODY_BYTES + BRIEF_BYTES + MAXIMUM_START_BODY_BYTES;

const EDIT_BODY_BYTES = TASK_BOUNDS.MAX_BODY_CHARS * 2 * 6 + 1_024;

const PLAN = `${HOSTED_SERVICE_PATH.TASKS}/{id}` as const;
const DESCRIPTION = `${PLAN}/description` as const;
const REVISIONS = `${DESCRIPTION}/revisions` as const;
const REVISION = `${REVISIONS}/{seq}` as const;

const taskParams = { id: EffectSchema.String };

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
    path: HOSTED_SERVICE_PATH.TASKS,
    input: EffectSchema.Struct({
      [TASK_LIST_QUERY.ARCHIVED]: EffectSchema.optionalKey(EffectSchema.String),
    }),
    output: heldTaskListAnswerSchema,
  }),
  query({
    name: "tasks.descriptionRevisions",
    scope: OPERATION_SCOPE.TASK,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: REVISIONS,
    input: EffectSchema.Struct({
      ...taskParams,
      before: EffectSchema.optionalKey(revisionSeqText),
    }),
    output: descriptionRevisionsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;

export const tasksContract = {
  create: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.ALREADY_WRITTEN,
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
        HOSTED_API_ERROR.GITHUB_UNANSWERED,
        HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
        HOSTED_API_ERROR.TASK_PARENT_CYCLE,
        HOSTED_API_ERROR.TASK_PARENT_HELD,
        HOSTED_API_ERROR.TASK_BLOCK_CYCLE,
        HOSTED_API_ERROR.ID_TAKEN,
      ),
    )
    .meta(bodyCap(START_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.TASKS,
        successStatus: TASK_START_STATUS.CREATED,
        outputStructure: "detailed",
      }),
    )
    .input(exactInput(taskCreateRequestSchema))
    .output(EffectSchema.flip(startedSchema)),
  find: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: `${HOSTED_SERVICE_PATH.WORKSPACES}/{workspace}/tasks/{number}`,
      }),
    )
    .input(EffectSchema.Struct({ workspace: EffectSchema.String, number: taskNumberText }))
    .output(EffectSchema.flip(taskFoundAnswerSchema)),
  open: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: PLAN }))
    .input(EffectSchema.Struct(taskParams))
    .output(EffectSchema.flip(taskAnswerSchema)),
  update: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.ALREADY_WRITTEN,
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
        HOSTED_API_ERROR.GITHUB_UNANSWERED,
        HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
        HOSTED_API_ERROR.AGENT_NOT_READY,
      ),
    )
    .meta(bodyCap(NAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: PLAN, inputStructure: "detailed" }))
    .input(exactBodyInput(EffectSchema.Struct(taskParams), taskUpdateRequestSchema))
    .output(EffectSchema.flip(taskAnswerSchema)),
  block: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.TASK_BLOCK_CYCLE))
    .meta(bodyCap(NAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${PLAN}/blocks`, inputStructure: "detailed" }))
    .input(exactBodyInput(EffectSchema.Struct(taskParams), taskBlockRequestSchema))
    .output(EffectSchema.flip(taskAnswerSchema)),
  parent: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
        HOSTED_API_ERROR.TASK_PARENT_CYCLE,
      ),
    )
    .meta(bodyCap(NAME_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${PLAN}/parent`, inputStructure: "detailed" }))
    .input(exactBodyInput(EffectSchema.Struct(taskParams), taskParentRequestSchema))
    .output(EffectSchema.flip(taskAnswerSchema)),
  relation: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED,
        HOSTED_API_ERROR.TASK_PARENT_CYCLE,
        HOSTED_API_ERROR.TASK_BLOCK_CYCLE,
      ),
    )
    .meta(bodyCap(NAME_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: `${PLAN}/relation`, inputStructure: "detailed" }),
    )
    .input(exactBodyInput(EffectSchema.Struct(taskParams), taskRelationChangeRequestSchema))
    .output(EffectSchema.flip(taskAnswerSchema)),
  delete: declaredProcedure
    .errors(refuses(...STOP_REFUSALS))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: PLAN }))
    .input(EffectSchema.Struct(taskParams))
    .output(EffectSchema.flip(taskDeleteAnswerSchema)),
  editDescription: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(EDIT_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: DESCRIPTION, inputStructure: "detailed" }))
    .input(exactBodyInput(EffectSchema.Struct(taskParams), descriptionEditRequestSchema))
    .output(EffectSchema.flip(descriptionEditAnswerSchema)),
  descriptionRevision: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: REVISION }))
    .input(EffectSchema.Struct({ ...taskParams, seq: revisionSeqText }))
    .output(EffectSchema.flip(descriptionRevisionAnswerSchema)),
  restoreDescription: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.ALREADY_WRITTEN, HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${REVISION}/restore` }))
    .input(EffectSchema.Struct({ ...taskParams, seq: revisionSeqText }))
    .output(EffectSchema.flip(taskRestoreAnswerSchema)),
};
