import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { SENT_QUERY, sentListedSchema } from "../sent-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import { declaredProcedure, refuses } from "./base.js";

export const sentContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.SENT }))
    .input(EffectSchema.Struct({ [SENT_QUERY.WORKSPACE_ID]: workspaceIdSchema }))
    .output(EffectSchema.flip(sentListedSchema)),
};
