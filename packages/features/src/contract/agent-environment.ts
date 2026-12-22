import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { agentVariablesSaveRequestSchema } from "../agent-environment-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import {
  workspaceEnvironmentAnswerSchema,
  workspaceVariableNameSchema,
} from "../workspace-environment-wire.js";
import { bodyCap, declaredProcedure, exactBodyInput, refuses } from "./base.js";
import { SAVE_BODY_BYTES } from "./workspace-environment.js";

const ENVIRONMENT = `${HOSTED_SERVICE_PATH.AGENTS}/{id}/environment` as const;

const managerParams = EffectSchema.Struct({ id: EffectSchema.String });

const answer = EffectSchema.flip(workspaceEnvironmentAnswerSchema);

export const agentEnvironmentContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: ENVIRONMENT }))
    .input(managerParams)
    .output(answer),
  save: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.SECRET_NOT_REDACTABLE))
    .meta(bodyCap(SAVE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: ENVIRONMENT, inputStructure: "detailed" }))
    .input(exactBodyInput(managerParams, agentVariablesSaveRequestSchema))
    .output(answer),
  delete: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.DELETE, path: `${ENVIRONMENT}/{name}` }))
    .input(EffectSchema.Struct({ id: EffectSchema.String, name: workspaceVariableNameSchema }))
    .output(answer),
};
