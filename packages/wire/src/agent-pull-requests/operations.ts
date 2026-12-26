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
      memberTool: {
        name: "agent_pull_request_action",
        description:
          "Make one change to a pull request of the repository of a coding agent the member can see, by the agent's id and the pull request's number, in whichever of the member's workspaces it stands, as the agent's Pull request tab makes it: on GitHub as the member, on their own GitHub sign-in, so GitHub allows what their own account may and nothing more. Name the change by its action (ready-for-review, convert-to-draft, merge, enable-auto-merge, disable-auto-merge, dequeue, close, reopen, edit-title, edit-description, submit-review, request-review, remove-review-request, add-label, remove-label, reply-to-thread, resolve-thread, unresolve-thread, comment, add-reaction, remove-reaction, add-review-comment, discard-review, edit-review-comment, delete-review-comment, mark-file-viewed, unmark-file-viewed, tick-task) with the fields that action takes. A merge and turning auto-merge on name the head commit you saw, as headSha, which read_agent_changes answers, so GitHub refuses one against a head pushed since; an edit of the description names the words it began from, as expectedBody, and writes nothing where GitHub's changed since; a review thread, a comment, and what a reaction is on are named by GitHub's own node ids.",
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
