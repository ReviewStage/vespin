import { Schema as EffectSchema } from "effect";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { call, OPERATION_SCOPE } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { modelsAnswerSchema } from "./models-wire.js";
import { MODELS_PATH } from "./paths.js";

const modelsRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.optionalKey(workspaceIdSchema),
});

const SINCE = 36;

export const modelOperations = [
  call({
    name: "models.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MODELS_PATH,
    input: exactInput(EffectSchema.UndefinedOr(modelsRequestSchema)),
    output: modelsAnswerSchema,
  }),
] as const;
