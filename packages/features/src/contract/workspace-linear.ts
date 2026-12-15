import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  WORKSPACE_LINEAR_QUERY,
  workspaceLinearAnswerSchema,
  workspaceLinearDisconnectRequestSchema,
  workspaceLinearInstallAnswerSchema,
  workspaceLinearRequestSchema,
} from "../linear-install-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 2_048;

const workspaceLinearQuerySchema = EffectSchema.Struct({
  [WORKSPACE_LINEAR_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const workspaceLinearContract = {
  install: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_LINEAR_INSTALL }))
    .input(exactInput(workspaceLinearRequestSchema))
    .output(EffectSchema.flip(workspaceLinearInstallAnswerSchema)),
  installations: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(
      openapi({
        method: HTTP_METHOD.GET,
        path: HOSTED_SERVICE_PATH.WORKSPACE_LINEAR_INSTALLATIONS,
      }),
    )
    .input(workspaceLinearQuerySchema)
    .output(EffectSchema.flip(workspaceLinearAnswerSchema)),
  disconnect: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACE_LINEAR_DISCONNECT }),
    )
    .input(exactInput(workspaceLinearDisconnectRequestSchema))
    .output(EffectSchema.flip(workspaceLinearAnswerSchema)),
};
