import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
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
    expose: {
      cli: {
        command: ["manager", "members"],
        description:
          "List who can open a Manager: everyone in the workspace, its owner, and the people added to it; and add or remove one",
        flagByInput: {
          id: CLI_INPUT.MANAGER,
        },
      },
      memberTool: {
        name: "list_manager_members",
        description:
          "List a Manager's owner and the people added to it by name, as its Settings show them: each by account id, and whether they own it. It runs on the owner's subscriptions and API keys. They alone can open a Manager with limited access; everyone in the workspace can open any other. list_workspace_members gives their names.",
      },
    },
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
    expose: {
      cli: {
        command: ["manager", "members", "add"],
        description:
          "Add a member of the workspace to a Manager, so they can open it whether or not everyone can",
        flagByInput: {
          "params.id": CLI_INPUT.MANAGER,
          "body.userId": {
            name: "member",
            description: "The member, by email, name, or account id",
          },
        },
      },
      memberTool: {
        name: "add_manager_member",
        description:
          "Add someone in the workspace to a Manager the member can open. They can then open the whole chat of one with limited access, its tasks, and their agents, what was said before they joined included, and keep access to one everyone can open if its access is limited later. Anyone who can open it may add another. Add someone only when the member asks for it.",
      },
    },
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
    expose: {
      cli: {
        command: ["manager", "members", "remove"],
        description:
          "Remove someone added to a Manager, or leave it yourself; an owner who leaves a private one hands it to its longest-standing member, and the last to leave archives it",
        flagByInput: {
          id: CLI_INPUT.MANAGER,
          userId: { name: "member", description: "The member, by email, name, or account id" },
        },
      },
      memberTool: {
        name: "remove_manager_member",
        description:
          "Remove someone added to a Manager the member can open, or leave it by naming the member's own account id. On one everyone can open, they no longer keep access if its access is limited later. On one with limited access, the turns of the agents they started under it stop, and they can open neither it nor its tasks. Only the owner of one with limited access removes the owner, by leaving: another member then owns it, and it runs on their subscriptions and API keys. Where none is left it is archived and nobody can open it again. Remove someone only when the member asks for it.",
      },
    },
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
    expose: {
      cli: {
        command: ["manager", "make-private"],
        description: "Make a Manager private to its owner, the people added to it, and you",
        flagByInput: {
          id: CLI_INPUT.MANAGER,
        },
      },
      memberTool: {
        name: "limit_manager_access",
        description:
          "Limit who can open a Manager that everyone in the workspace can open. Then only its owner, the people added to it by name, whom list_manager_members answers, and the member can open it and its tasks. One whose owner left the workspace is refused. Its Settings in the app open it to everyone again. Do it only when the member asks for it.",
      },
    },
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
    expose: {
      cli: {
        command: ["manager", "servers"],
        description: "List which of its owner's MCP servers a Manager may use, and set them",
        flagByInput: {
          id: CLI_INPUT.MANAGER,
        },
      },
      memberTool: {
        name: "list_manager_servers",
        description:
          "List which of its owner's connections a Manager the member can open may use, by connection name, as allowedServers. It and its agents are handed no other of them. A Manager may use every one, those connected later included, until its owner chooses.",
      },
    },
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
    expose: {
      cli: {
        command: ["manager", "servers", "set"],
        description: "Set which of your MCP servers a Manager may use (owner only)",
        flagByInput: {
          "params.id": CLI_INPUT.MANAGER,
          "body.allowedServers": {
            name: "servers",
            description:
              "An MCP server it may use, replacing the list: your connections as `vespin integrations list` prints them, or your custom servers' names; again for each",
          },
        },
      },
      memberTool: {
        name: "set_manager_servers",
        description:
          "Choose which of the member's own connections a Manager they own may use. Only its owner may. Everyone who can open the Manager can then have it act through them, so allow one only when the member asks for it. Read what stands first with list_manager_servers, since the list replaces it.",
      },
    },
  }),
] as const;
