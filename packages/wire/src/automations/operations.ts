import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput, exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  AUTOMATION_BOUNDS,
  AUTOMATION_LIST_QUERY,
  AUTOMATION_WEBHOOK,
  automationAnswerSchema,
  automationChangeRequestSchema,
  automationCreateRequestSchema,
  automationDaySchema,
  automationDeletedAnswerSchema,
  automationListAnswerSchema,
  automationRunAnswerSchema,
  automationRunDailyAnswerSchema,
  automationRunRequestSchema,
  automationRunsAnswerSchema,
  automationWorkspaceRunsAnswerSchema,
} from "./automation-wire.js";

const BODY_BYTES = AUTOMATION_BOUNDS.MAX_PROMPT_CHARS * 6 + 16_384;

const RUN_BODY_BYTES =
  AUTOMATION_WEBHOOK.MAX_BODY_BYTES * 6 + AUTOMATION_BOUNDS.MAX_KEY_CHARS * 4 + 256;

export const AUTOMATIONS_PATH = "/api/automations";

export const AUTOMATION_WORKSPACE_RUNS_PATH = "/api/automation-workspace-runs";

const AUTOMATION_PATH = `${AUTOMATIONS_PATH}/{id}` as const;

const pathId = { id: EffectSchema.String };

const SINCE = 36;

const SUCCESS_STATUS = { OK: 200, CREATED: 201 } as const;

const REPOSITORY_REFUSALS = [
  HOSTED_API_ERROR.NO_REPOSITORY,
  HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE,
  HOSTED_API_ERROR.GITHUB_UNANSWERED,
] as const;

const TRIGGER_REFUSALS = [
  HOSTED_API_ERROR.TRIGGER_UNAVAILABLE,
  HOSTED_API_ERROR.TRIGGER_NOT_CONNECTED,
] as const;

const automationListQuerySchema = EffectSchema.Struct({
  [AUTOMATION_LIST_QUERY.TASK_ID]: EffectSchema.optionalKey(
    automationCreateRequestSchema.fields.taskId.schema,
  ),
  [AUTOMATION_LIST_QUERY.WORKSPACE_ID]: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export const automationOperations = [
  query({
    name: "automations.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AUTOMATIONS_PATH,
    input: automationListQuerySchema,
    output: automationListAnswerSchema,
  }),
  mutation({
    name: "automations.create",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: AUTOMATIONS_PATH,
    input: exactInput(automationCreateRequestSchema),
    output: automationAnswerSchema,
    successStatus: SUCCESS_STATUS.CREATED,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.ID_TAKEN,
      ...REPOSITORY_REFUSALS,
      ...TRIGGER_REFUSALS,
    ],
  }),
  query({
    name: "automations.read",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AUTOMATION_PATH,
    input: EffectSchema.Struct(pathId),
    output: automationAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "automations.change",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: AUTOMATION_PATH,
    input: exactBodyInput(EffectSchema.Struct(pathId), automationChangeRequestSchema),
    output: automationAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      ...REPOSITORY_REFUSALS,
      ...TRIGGER_REFUSALS,
    ],
  }),
  mutation({
    name: "automations.remove",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: AUTOMATION_PATH,
    input: EffectSchema.Struct(pathId),
    output: automationDeletedAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "automations.run",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AUTOMATION_PATH}/run`,
    input: exactBodyInput(EffectSchema.Struct(pathId), automationRunRequestSchema),
    output: EffectSchema.Struct({
      status: EffectSchema.Literals([SUCCESS_STATUS.OK, SUCCESS_STATUS.CREATED]),
      body: automationRunAnswerSchema,
    }),
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: RUN_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "automations.runs",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AUTOMATION_PATH}/runs`,
    input: EffectSchema.Struct({ ...pathId, before: EffectSchema.optionalKey(wireUuidSchema) }),
    output: automationRunsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "automations.runsDaily",
    scope: OPERATION_SCOPE.ITEM,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AUTOMATION_PATH}/runs/daily`,
    input: EffectSchema.Struct({
      ...pathId,
      from: EffectSchema.optionalKey(automationDaySchema),
      to: EffectSchema.optionalKey(automationDaySchema),
    }),
    output: automationRunDailyAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "automations.workspaceRuns",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: AUTOMATION_WORKSPACE_RUNS_PATH,
    input: EffectSchema.Struct({
      workspaceId: EffectSchema.NonEmptyString,
      before: wireUuidSchema,
    }),
    output: automationWorkspaceRunsAnswerSchema,
  }),
] as const;
