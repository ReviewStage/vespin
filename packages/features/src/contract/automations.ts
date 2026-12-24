import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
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
} from "../automation-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR, wireUuidSchema } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, exactInput, refuses } from "./base.js";

const BODY_BYTES = AUTOMATION_BOUNDS.MAX_PROMPT_CHARS * 6 + 16_384;

const RUN_BODY_BYTES =
  AUTOMATION_WEBHOOK.MAX_BODY_BYTES * 6 + AUTOMATION_BOUNDS.MAX_KEY_CHARS * 4 + 256;

const AUTOMATION_PATH = `${HOSTED_SERVICE_PATH.AUTOMATIONS}/{id}` as const;

const pathId = { id: EffectSchema.String };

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

export const automationsContract = {
  list: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.AUTOMATIONS }))
    .input(automationListQuerySchema)
    .output(EffectSchema.flip(automationListAnswerSchema)),
  create: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.ID_TAKEN,
        ...REPOSITORY_REFUSALS,
        ...TRIGGER_REFUSALS,
      ),
    )
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.AUTOMATIONS,
        successStatus: SUCCESS_STATUS.CREATED,
      }),
    )
    .input(exactInput(automationCreateRequestSchema))
    .output(EffectSchema.flip(automationAnswerSchema)),
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: AUTOMATION_PATH }))
    .input(EffectSchema.Struct(pathId))
    .output(EffectSchema.flip(automationAnswerSchema)),
  change: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        ...REPOSITORY_REFUSALS,
        ...TRIGGER_REFUSALS,
      ),
    )
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PATCH, path: AUTOMATION_PATH, inputStructure: "detailed" }))
    .input(exactBodyInput(EffectSchema.Struct(pathId), automationChangeRequestSchema))
    .output(EffectSchema.flip(automationAnswerSchema)),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: AUTOMATION_PATH }))
    .input(EffectSchema.Struct(pathId))
    .output(EffectSchema.flip(automationDeletedAnswerSchema)),
  run: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(RUN_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: `${AUTOMATION_PATH}/run` as const,
        inputStructure: "detailed",
        outputStructure: "detailed",
      }),
    )
    .input(exactBodyInput(EffectSchema.Struct(pathId), automationRunRequestSchema))
    .output(
      EffectSchema.flip(
        EffectSchema.Struct({
          status: EffectSchema.Literals([SUCCESS_STATUS.OK, SUCCESS_STATUS.CREATED]),
          body: automationRunAnswerSchema,
        }),
      ),
    ),
  runs: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AUTOMATION_PATH}/runs` as const }))
    .input(EffectSchema.Struct({ ...pathId, before: EffectSchema.optionalKey(wireUuidSchema) }))
    .output(EffectSchema.flip(automationRunsAnswerSchema)),
  runsDaily: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: `${AUTOMATION_PATH}/runs/daily` as const }))
    .input(
      EffectSchema.Struct({
        ...pathId,
        from: EffectSchema.optionalKey(automationDaySchema),
        to: EffectSchema.optionalKey(automationDaySchema),
      }),
    )
    .output(EffectSchema.flip(automationRunDailyAnswerSchema)),
  workspaceRuns: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.AUTOMATION_WORKSPACE_RUNS }))
    .input(
      EffectSchema.Struct({
        workspaceId: EffectSchema.NonEmptyString,
        before: wireUuidSchema,
      }),
    )
    .output(EffectSchema.flip(automationWorkspaceRunsAnswerSchema)),
};
