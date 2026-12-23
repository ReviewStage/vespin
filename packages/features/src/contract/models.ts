import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { modelsAnswerSchema } from "../models-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { workspaceIdSchema } from "../task-wire.js";
import { declaredProcedure, exactInput } from "./base.js";

export const modelsRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(workspaceIdSchema),
});

export const modelsContract = {
  list: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.MODELS }))
    .input(exactInput(EffectSchema.UndefinedOr(modelsRequestSchema)))
    .output(EffectSchema.flip(modelsAnswerSchema)),
};
