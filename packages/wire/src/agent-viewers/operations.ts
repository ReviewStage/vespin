import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { mutation, OPERATION_SCOPE } from "../operation/operation.js";
import { agentViewersAnswerSchema } from "./agent-viewers-wire.js";

const SINCE = 36;

export const agentViewerOperations = [
  mutation({
    name: "agentViewers.view",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENTS_PATH}/{id}/viewers`,
    input: EffectSchema.Struct({ id: EffectSchema.String }),
    output: agentViewersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
