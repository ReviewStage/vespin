import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { WORKSPACE_INVITATION_PATH } from "./paths.js";
import {
  invitationOfferAnswerSchema,
  invitationOfferQuerySchema,
  WORKSPACE_INVITATIONS_QUERY,
  workspaceInvitationAnswerSchema,
  workspaceInvitationCancelSchema,
  workspaceInvitationsAnswerSchema,
  workspaceInviteBatchAnswerSchema,
  workspaceInviteBatchRequestSchema,
  workspaceInviteRequestSchema,
} from "./workspace-invitations-wire.js";

const CREATED_STATUS = 201;

const BODY_BYTES = 1_024;
const BATCH_BODY_BYTES = 32_768;

const invitationsQuerySchema = EffectSchema.Struct({
  [WORKSPACE_INVITATIONS_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceInvitationOperations = [
  query({
    name: "workspaceInvitations.list",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_INVITATION_PATH.ALL,
    input: invitationsQuerySchema,
    output: workspaceInvitationsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "invitations"],
        description: "List the workspace's pending invitations (owners and admins)",
        flagByInput: {},
      },
      memberTool: {
        name: "list_workspace_invitations",
        description:
          "List the pending invitations of a workspace the member you act for owns or is an admin of, as its Settings › Members page shows them, soonest to expire first: each with its id, the address it was sent to, the role it offers, when it expires, and its accept link, which only the invited address's account accepts.",
      },
    },
  }),
  mutation({
    name: "workspaceInvitations.invite",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_INVITATION_PATH.ALL,
    input: exactInput(workspaceInviteRequestSchema),
    output: workspaceInvitationAnswerSchema,
    successStatus: CREATED_STATUS,
    bodyCapBytes: BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.ALREADY_INVITED,
    ],
    expose: {
      cli: {
        command: ["workspace", "invite"],
        description: "Invite an address to the workspace, emailed where the service sends mail",
        flagByInput: {
          email: { name: "email", description: "The address to invite" },
          role: { name: "role", description: "member, or admin, which only the owner may offer" },
        },
      },
      memberTool: {
        name: "invite_to_workspace",
        description:
          "Invite an address to a workspace the member you act for owns or is an admin of, as its Settings › Members page would: the owner may invite an admin, and an owner or an admin a member. The invitation is emailed to the address where the deployment sends mail, and expires in 48 hours. Only the invited address's account accepts it.",
      },
    },
  }),
  mutation({
    name: "workspaceInvitations.inviteBatch",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_INVITATION_PATH.BATCH,
    input: exactInput(workspaceInviteBatchRequestSchema),
    output: workspaceInviteBatchAnswerSchema,
    successStatus: CREATED_STATUS,
    bodyCapBytes: BATCH_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceInvitations.cancel",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_INVITATION_PATH.CANCEL,
    input: exactInput(workspaceInvitationCancelSchema),
    output: workspaceInvitationsAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["workspace", "uninvite"],
        description: "Cancel a pending invitation, so its accept link stops working",
        flagByInput: {
          invitationId: {
            name: "invitation",
            description: "The invitation, by its id as invitations prints it",
          },
        },
      },
      memberTool: {
        name: "cancel_workspace_invitation",
        description:
          "Cancel a pending invitation to a workspace the member you act for owns or is an admin of, as its Settings › Members page would, so its accept link stops working.",
      },
    },
  }),
  query({
    name: "workspaceInvitations.offer",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_INVITATION_PATH.OFFER,
    input: invitationOfferQuerySchema,
    output: invitationOfferAnswerSchema,
  }),
] as const;
