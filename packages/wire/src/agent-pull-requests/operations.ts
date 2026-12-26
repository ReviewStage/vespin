import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  agentOverviewChecksAnswerSchema,
  agentOverviewConversationAnswerSchema,
  agentOverviewPullRequestAnswerSchema,
  agentPullRequestAnswerSchema,
} from "../pull-requests/pull-request-wire.js";
import {
  PULL_REQUEST_ACTION_BODY_BYTES,
  pullRequestActionRequestSchema,
  pullRequestViewedAnswerSchema,
  pullRequestWriteAnswerSchema,
} from "../pull-requests/pull-request-write-wire.js";

const numberQuery = EffectSchema.optionalKey(EffectSchema.String);

const readInput = EffectSchema.Struct({ id: EffectSchema.String, number: numberQuery });

const actionInput = exactInput(
  EffectSchema.Struct({
    params: EffectSchema.Struct({ id: EffectSchema.String }),
    query: EffectSchema.optionalKey(
      EffectSchema.StructWithRest(EffectSchema.Struct({ number: numberQuery }), [
        EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
      ]),
    ),
    headers: EffectSchema.optionalKey(EffectSchema.Unknown),
    body: pullRequestActionRequestSchema,
  }),
);

const SINCE = 36;

export const agentPullRequestOperations = [
  query({
    name: "agentPullRequests.pullRequest",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENTS_PATH}/{id}/pull-request`,
    input: readInput,
    output: agentPullRequestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  mutation({
    name: "agentPullRequests.action",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${AGENTS_PATH}/{id}/pull-request/action`,
    input: actionInput,
    output: pullRequestWriteAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: PULL_REQUEST_ACTION_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
    expose: {
      cli: {
        command: ["agent", "pr"],
        description:
          "Change an agent's pull request on GitHub as you: mark it ready, turn it back into a draft, merge it, or turn auto-merge on or off",
        flagByInput: {
          "params.id": CLI_INPUT.AGENT,
          "body.action": { name: "change", description: "The change to make" },
          "query.number": {
            name: "number",
            description: "Another pull request of the agent's repository, by its number",
          },
          "body.method": { name: "method", description: "How a merge or auto-merge merges" },
          "body.headSha": {
            name: "head",
            description: "The head commit a merge or auto-merge is made against",
          },
        },
      },
    },
  }),
  query({
    name: "agentPullRequests.viewed",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENTS_PATH}/{id}/pull-request/viewed`,
    input: readInput,
    output: pullRequestViewedAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "agentPullRequests.overviewPullRequest",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENTS_PATH}/{id}/overview/pull-request`,
    input: readInput,
    output: agentOverviewPullRequestAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "agentPullRequests.overviewChecks",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENTS_PATH}/{id}/overview/checks`,
    input: readInput,
    output: agentOverviewChecksAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
  query({
    name: "agentPullRequests.overviewConversation",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${AGENTS_PATH}/{id}/overview/conversation`,
    input: readInput,
    output: agentOverviewConversationAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
  }),
] as const;
