import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { SENT_QUERY, sentListedSchema } from "./sent-wire.js";

const SINCE = 36;

export const sentOperations = [
  query({
    name: "sent.list",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: "/api/sent",
    input: EffectSchema.Struct({ [SENT_QUERY.WORKSPACE_ID]: workspaceIdSchema }),
    output: sentListedSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
