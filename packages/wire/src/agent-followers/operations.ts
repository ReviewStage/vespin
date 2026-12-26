import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  agentFollowerAddRequestSchema,
  agentFollowerMachinesRequestSchema,
  agentFollowersAnswerSchema,
} from "./agent-followers-wire.js";

const FOLLOWER_BODY_BYTES = 1_024;

const FOLLOWERS_PATH = `${AGENTS_PATH}/{id}/followers` as const;

const FOLLOWING_PATH = `${AGENTS_PATH}/{id}/following` as const;

const agentParams = EffectSchema.Struct({ id: EffectSchema.String });

const followerParams = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
});

const SINCE = 36;

export const agentFollowerOperations = [
  query({
    name: "agentFollowers.list",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: FOLLOWERS_PATH,
    input: agentParams,
    output: agentFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agentFollowers.follow",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: FOLLOWING_PATH,
    input: agentParams,
    output: agentFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agentFollowers.unfollow",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: FOLLOWING_PATH,
    input: agentParams,
    output: agentFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "agentFollowers.setMachines",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${FOLLOWING_PATH}/machines`,
    input: exactBodyInput(agentParams, agentFollowerMachinesRequestSchema),
    output: agentFollowersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: FOLLOWER_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "agentFollowers.add",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: FOLLOWERS_PATH,
    input: exactBodyInput(agentParams, agentFollowerAddRequestSchema),
    output: agentFollowersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: FOLLOWER_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "agentFollowers.remove",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${FOLLOWERS_PATH}/{userId}`,
    input: followerParams,
    output: agentFollowersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
