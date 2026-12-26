import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import {
  managerMemberAddRequestSchema,
  managerMembersAnswerSchema,
  managerServersSchema,
} from "./manager-members-wire.js";

const MEMBER_BODY_BYTES = 1_024;

const SERVERS_BODY_BYTES = 64 * 1_024;

const MANAGER = `${AGENTS_PATH}/{id}` as const;
const MEMBERS = `${MANAGER}/members` as const;

const ALLOWED_SERVERS = `${MANAGER}/allowed-servers` as const;

const managerParams = EffectSchema.Struct({ id: EffectSchema.String });

const memberParams = EffectSchema.Struct({
  id: EffectSchema.String,
  userId: EffectSchema.String,
});

const SINCE = 36;

export const managerMemberOperations = [
  query({
    name: "managerMembers.list",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MEMBERS,
    input: managerParams,
    output: managerMembersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "managerMembers.add",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MEMBERS,
    input: exactBodyInput(managerParams, managerMemberAddRequestSchema),
    output: managerMembersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MEMBER_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "managerMembers.remove",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${MEMBERS}/{userId}`,
    input: memberParams,
    output: managerMembersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "managerMembers.makePrivate",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${MANAGER}/private`,
    input: managerParams,
    output: managerMembersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "managerMembers.makePublic",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${MANAGER}/public`,
    input: managerParams,
    output: managerMembersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "managerMembers.handOver",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${MANAGER}/owner`,
    input: exactBodyInput(managerParams, managerMemberAddRequestSchema),
    output: managerMembersAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: MEMBER_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "managerMembers.servers",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: ALLOWED_SERVERS,
    input: managerParams,
    output: managerServersSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "managerMembers.allowServers",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: ALLOWED_SERVERS,
    input: exactBodyInput(managerParams, managerServersSchema),
    output: managerServersSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: SERVERS_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
