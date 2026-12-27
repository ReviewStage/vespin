import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { pageFrameAnswerSchema } from "../task-files/page-frame-answer.js";
import { taskPagesAnswerSchema, taskPageVersionAnswerSchema } from "../task-files/page-wire.js";

const PAGES_PATH = `${AGENTS_PATH}/{id}/pages` as const;

const agentParamsSchema = EffectSchema.Struct({ id: EffectSchema.String });

const agentPageVersionSchema = EffectSchema.Struct({
  ...agentParamsSchema.fields,
  page: EffectSchema.String,
  version: EffectSchema.String,
});

const SINCE = 36;

export const agentPageOperations = [
  query({
    name: "agentPages.list",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: PAGES_PATH,
    input: agentParamsSchema,
    output: taskPagesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "agentPages.version",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PAGES_PATH}/{page}/versions/{version}`,
    input: agentPageVersionSchema,
    output: taskPageVersionAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "agentPages.frame",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PAGES_PATH}/{page}/versions/{version}/frame`,
    input: agentPageVersionSchema,
    output: pageFrameAnswerSchema,
    outputStructure: OPERATION_STRUCTURE.DETAILED,
    navigable: true,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
