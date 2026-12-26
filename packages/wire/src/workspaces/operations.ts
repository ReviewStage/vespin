import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { WORKSPACES_PATH } from "../tasks/paths.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { WORKSPACE_PATH } from "./paths.js";
import {
  WORKSPACE_MEMBERS_QUERY,
  WORKSPACE_PHOTO_BOUNDS,
  workspaceAnswerSchema,
  workspaceCreateRequestSchema,
  workspaceDeleteAnswerSchema,
  workspaceDeleteRequestSchema,
  workspaceExperimentSetRequestSchema,
  workspaceLeaveAnswerSchema,
  workspaceLeaveRequestSchema,
  workspaceMachinesAnswerSchema,
  workspaceMachinesRequestSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleSchema,
  workspaceMembersAnswerSchema,
  workspacePhotoSetRequestSchema,
  workspacePullRequestFooterSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSlugSetRequestSchema,
  workspacesAnswerSchema,
  workspaceTransferSchema,
} from "./workspaces-wire.js";

const BODY_BYTES = 1_024;

const PHOTO_BODY_BYTES = Math.ceil(WORKSPACE_PHOTO_BOUNDS.MAX_BYTES / 3) * 4 + BODY_BYTES;

const CREATED_STATUS = 201;

const workspaceMembersQuerySchema = EffectSchema.Struct({
  [WORKSPACE_MEMBERS_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceOperations = [
  query({
    name: "workspaces.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACES_PATH,
    output: workspacesAnswerSchema,
    expose: {
      cli: {
        command: ["workspace", "list"],
        description: "List your workspaces, the default marked *",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "workspaces.create",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACES_PATH,
    input: exactInput(workspaceCreateRequestSchema),
    output: workspaceAnswerSchema,
    successStatus: CREATED_STATUS,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["workspace", "create"],
        description: "Create a workspace, with you as its owner",
        flagByInput: {
          name: { name: "name", description: "The new workspace's name" },
        },
      },
    },
  }),
  mutation({
    name: "workspaces.rename",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.RENAME,
    input: exactInput(workspaceRenameRequestSchema),
    output: workspaceAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "rename"],
        description: "Rename the workspace (owners and admins; never your first workspace)",
        flagByInput: {
          name: { name: "name", description: "The workspace's new name" },
        },
      },
    },
  }),
  mutation({
    name: "workspaces.setSlug",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.SLUG_SET,
    input: exactInput(workspaceSlugSetRequestSchema),
    output: workspaceAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.WORKSPACE_SLUG_MALFORMED,
      HOSTED_API_ERROR.WORKSPACE_SLUG_RESERVED,
      HOSTED_API_ERROR.WORKSPACE_SLUG_TAKEN,
    ],
    expose: {
      cli: {
        command: ["workspace", "slug"],
        description: "Change the workspace's slug, the first step of its links (owner only)",
        flagByInput: {
          slug: {
            name: "slug",
            description: "The new slug: lowercase letters and digits, hyphens between",
          },
        },
      },
    },
  }),
  mutation({
    name: "workspaces.setPhoto",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.PHOTO_SET,
    input: exactInput(workspacePhotoSetRequestSchema),
    output: workspaceAnswerSchema,
    bodyCapBytes: PHOTO_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "photo"],
        description: "Set or remove the workspace's photo (owner or admin)",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "workspaces.setExperiment",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.EXPERIMENT_SET,
    input: exactInput(workspaceExperimentSetRequestSchema),
    output: workspaceAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaces.setPullRequestFooter",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.PULL_REQUEST_FOOTER_SET,
    input: exactInput(workspacePullRequestFooterSetRequestSchema),
    output: workspaceAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "workspaces.members",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_PATH.MEMBERS,
    input: workspaceMembersQuerySchema,
    output: workspaceMembersAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "list_workspace_members",
        description:
          "List the members of your workspace, owners first, then admins, then members: each with their account id (`userId`), name, role (owner, admin, or member), and `mention`, their mention link, which inbox_post's `to` and a task's `assignee` take as it is written. Answers `accepted` with them, or `rejected` and why.",
      },
      cli: {
        command: ["workspace", "members"],
        description: "List the workspace's members, and who left it",
        flagByInput: {},
      },
    },
  }),
  query({
    name: "workspaces.machines",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_PATH.MACHINES,
    input: workspaceMachinesRequestSchema,
    output: workspaceMachinesAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      agentTool: {
        name: "list_machines",
        description:
          "List the machines you may name: runsOn, each place start_agent may run an agent, the cloud, each Mac and host of the member who started you, and each teammate's Mac that runs agents, online and not paused, by id, name, and a teammate's by owner, with the runsOn value to pass as it stands and whether it is online; an agent started on a teammate's Mac is theirs; and macTools, each machine run_on_mac and computer may reach from this conversation (your task's assignee's, or your starter's where it has none, and those of followers of your task, or of you where you are a Manager, who let its agents use theirs), by id, name, and owner, with whether it is online, its command mode (never, ask, or always), and whether it lets agents use its apps (on, off, or decided-on-the-mac). Pass a machine's id or name as `machine` to those tools to run there, as their `machine` says. Where your task's assignee or starter has no Mac connected at all, connectMac names them and says what they need; carry on with what you can do without their Mac.",
      },
    },
  }),
  mutation({
    name: "workspaces.removeMember",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.MEMBERS_REMOVE,
    input: exactInput(workspaceMemberRemovalSchema),
    output: workspaceMembersAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "remove"],
        description: "Remove a member from the workspace (owner, or an admin for a member)",
        flagByInput: {
          userId: {
            name: "member",
            description: "The member, by account id or email, as members prints them",
          },
        },
      },
    },
  }),
  mutation({
    name: "workspaces.changeRole",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.MEMBERS_ROLE,
    input: exactInput(workspaceMemberRoleSchema),
    output: workspaceMembersAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "role"],
        description: "Make a member an admin, or an admin a member (owner only)",
        flagByInput: {
          userId: {
            name: "member",
            description: "The member, by account id or email, as members prints them",
          },
          role: { name: "role", description: "admin or member" },
        },
      },
    },
  }),
  mutation({
    name: "workspaces.transfer",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.TRANSFER,
    input: exactInput(workspaceTransferSchema),
    output: workspaceMembersAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "transfer"],
        description: "Hand the workspace to one of its admins, becoming an admin (owner only)",
        flagByInput: {
          userId: {
            name: "member",
            description: "The admin to hand it to, by account id or email",
          },
        },
      },
    },
  }),
  mutation({
    name: "workspaces.leave",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.LEAVE,
    input: exactInput(workspaceLeaveRequestSchema),
    output: workspaceLeaveAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "leave"],
        description: "Leave the workspace (anyone but its owner)",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "workspaces.delete",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_PATH.DELETE,
    input: exactInput(workspaceDeleteRequestSchema),
    output: workspaceDeleteAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "delete"],
        description: "Delete the workspace and everything in it (owner only)",
        flagByInput: {},
      },
    },
  }),
] as const;
