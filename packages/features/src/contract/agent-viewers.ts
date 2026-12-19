import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { agentViewersAnswerSchema } from "../agent-viewers-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { declaredProcedure, refuses } from "./base.js";

export const agentViewersContract = {
  view: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.POST, path: `${HOSTED_SERVICE_PATH.AGENTS}/{id}/viewers` }))
    .input(EffectSchema.Struct({ id: EffectSchema.String }))
    .output(EffectSchema.flip(agentViewersAnswerSchema)),
};
