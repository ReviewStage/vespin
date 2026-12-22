import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import {
  WORKSPACE_ENVIRONMENT_BOUNDS,
  WORKSPACE_ENVIRONMENT_QUERY,
  workspaceEnvironmentAnswerSchema,
  workspaceVariableDeleteRequestSchema,
  workspaceVariablePutRequestSchema,
  workspaceVariablesSaveRequestSchema,
} from "../workspace-environment-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const PUT_BODY_BYTES = WORKSPACE_ENVIRONMENT_BOUNDS.MAX_VALUE_CHARS * 6 + 4_096;

export const SAVE_BODY_BYTES = 4 * 1024 * 1024;

const DELETE_BODY_BYTES = 2_048;

const workspaceEnvironmentQuerySchema = EffectSchema.Struct({
  [WORKSPACE_ENVIRONMENT_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const workspaceEnvironmentContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACE_ENVIRONMENT }))
    .input(workspaceEnvironmentQuerySchema)
    .output(EffectSchema.flip(workspaceEnvironmentAnswerSchema)),
  put: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(PUT_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.WORKSPACE_ENVIRONMENT }))
    .input(exactInput(workspaceVariablePutRequestSchema))
    .output(EffectSchema.flip(workspaceEnvironmentAnswerSchema)),
  save: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(SAVE_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_ENVIRONMENT_SAVE }),
    )
    .input(exactInput(workspaceVariablesSaveRequestSchema))
    .output(EffectSchema.flip(workspaceEnvironmentAnswerSchema)),
  delete: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(DELETE_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_ENVIRONMENT_DELETE }),
    )
    .input(exactInput(workspaceVariableDeleteRequestSchema))
    .output(EffectSchema.flip(workspaceEnvironmentAnswerSchema)),
};
