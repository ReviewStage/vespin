import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import {
  WORKSPACE_SANDBOX_SIZE_QUERY,
  workspaceSandboxSizeAnswerSchema,
  workspaceSandboxSizePutRequestSchema,
} from "../workspace-sandbox-size-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const PUT_BODY_BYTES = 2_048;

const workspaceSandboxSizeQuerySchema = EffectSchema.Struct({
  [WORKSPACE_SANDBOX_SIZE_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const workspaceSandboxSizeContract = {
  read: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACE_SANDBOX_SIZE }))
    .input(workspaceSandboxSizeQuerySchema)
    .output(EffectSchema.flip(workspaceSandboxSizeAnswerSchema)),
  put: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.SANDBOX_SIZE_FIXED,
      ),
    )
    .meta(bodyCap(PUT_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.PUT, path: HOSTED_SERVICE_PATH.WORKSPACE_SANDBOX_SIZE }))
    .input(exactInput(workspaceSandboxSizePutRequestSchema))
    .output(EffectSchema.flip(workspaceSandboxSizeAnswerSchema)),
};
