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
      memberTool: {
        name: "list_workspaces",
        description:
          "List the Vespin workspaces the member you act for belongs to: each with its id, which every task and agent of it names, its slug, the first step of its links, its name, keyPrefix, which every task key of it opens with (such as ACME in ACME-42), the member's role in it (owner, admin, or member), personal, true on the member's own personal workspace alone (absent on every other), and chiefOfStaffId, the agent id of the member's own Chief of Staff there, a Manager (absent where none stands yet); and beside them the member themself, by their user id, their name, their mention link (absent where they belong to no workspace), which a filter or field taking a member's mention link, such as assignee or startedBy, takes in any of their workspaces to mean them, and their timeZone, the IANA zone their device last reported, such as America/New_York (absent where none is kept), which a schedule, a reminder, or a time written to them reads in. Call it first to learn which workspace to work in, to find the member's Chief of Staff when they ask for theirs, and to name the member when they ask about their own tasks or agents.",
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
      memberTool: {
        name: "create_workspace",
        description:
          "Create a new workspace, with the member you act for as its owner, as Create workspace in the app makes one. Its slug, the first step of its links, is spelled from its name. Create one only when the member asks for a new workspace.",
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
      memberTool: {
        name: "rename_workspace",
        description:
          "Rename a workspace the member you act for owns or is an admin of, as its Settings › General page would. An account's first workspace is named for its owner and is never renamed. The slug stays as it stood, so every link still opens it.",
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
      memberTool: {
        name: "set_workspace_slug",
        description:
          "Change the slug of a workspace the member you act for owns, the first step of its links, as its Settings › General page would. Only the owner may. A link written under the old slug still opens it, since a slug the workspace stood under stays its own, and no other workspace may take a slug one holds or held.",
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
      memberTool: {
        name: "set_workspace_photo",
        description:
          "Set or remove the photo of a workspace the member you act for belongs to, the picture beside its name in the sidebar and the workspace switcher, as its Settings › General page would. Only its owner or an admin may.",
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
      memberTool: {
        name: "list_workspace_members",
        description:
          "List the members of a workspace the member you act for belongs to, as its Settings › Members page shows them, owners first, then admins, then members: each with their account id, name, email, and role (owner, admin, or member), and, as former, whoever the workspace's tasks and agents still name but left it, by account id and name.",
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
          "List the machines you may name: runsOn, each place start_agent may run an agent, the cloud, each Mac and host of the member who started you, and each teammate's Mac that runs agents, online and not paused, by id, name, and a teammate's by owner, with the runsOn value to pass as it stands and whether it is online; an agent started on a teammate's Mac is theirs; and macTools, each machine run_on_mac and computer may reach from this conversation (your task's assignee's, or your starter's where it has none, and those of followers of your task, or of you where you are a Manager, who let its agents use theirs), by id, name, and owner, with whether it is online, its command mode (never, ask, or always), and whether it lets agents use its apps (on, off, or decided-on-the-mac). A member can change these in Settings at any time, so list again right before you ask one to change them. Pass a machine's id or name as `machine` to those tools to run there, as their `machine` says. Where your task's assignee or starter has no Mac connected at all, connectMac names them and says what they need; carry on with what you can do without their Mac.",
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
      memberTool: {
        name: "remove_workspace_member",
        description:
          "Remove another member from a workspace, as its Settings › Members page would: the owner removes an admin or a member, and an admin a member alone. Nobody removes the owner, or themselves, whose way out is leaving in the app. The one removed loses the workspace at once, and stays named on the tasks they were on as a former member. Coming back takes a new invitation.",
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
      memberTool: {
        name: "change_workspace_member_role",
        description:
          "Make another member of a workspace the member you act for owns an admin, or an admin a member, as its Settings › Members page would. Only the owner may, and never of themselves.",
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
