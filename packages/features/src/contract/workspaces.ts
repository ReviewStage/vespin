import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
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
  workspacePersistentReasoningSetRequestSchema,
  workspacePhotoSetRequestSchema,
  workspacePullRequestFooterSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSlugSetRequestSchema,
  workspacesAnswerSchema,
  workspaceTransferSchema,
} from "../workspace-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

const PHOTO_BODY_BYTES = Math.ceil(WORKSPACE_PHOTO_BOUNDS.MAX_BYTES / 3) * 4 + BODY_BYTES;

const CREATED_STATUS = 201;

const workspaceMembersQuerySchema = EffectSchema.Struct({
  [WORKSPACE_MEMBERS_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const workspacesContract = {
  list: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACES }))
    .output(EffectSchema.flip(workspacesAnswerSchema)),
  create: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.WORKSPACES,
        successStatus: CREATED_STATUS,
      }),
    )
    .input(exactInput(workspaceCreateRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  rename: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_RENAME }))
    .input(exactInput(workspaceRenameRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  setSlug: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.WORKSPACE_SLUG_MALFORMED,
        HOSTED_API_ERROR.WORKSPACE_SLUG_RESERVED,
        HOSTED_API_ERROR.WORKSPACE_SLUG_TAKEN,
      ),
    )
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_SLUG_SET }))
    .input(exactInput(workspaceSlugSetRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  setPhoto: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(PHOTO_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_PHOTO_SET }))
    .input(exactInput(workspacePhotoSetRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  setExperiment: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_EXPERIMENT_SET }),
    )
    .input(exactInput(workspaceExperimentSetRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  setPullRequestFooter: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.WORKSPACES_PULL_REQUEST_FOOTER_SET,
      }),
    )
    .input(exactInput(workspacePullRequestFooterSetRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  setPersistentReasoning: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.WORKSPACES_PERSISTENT_REASONING_SET,
      }),
    )
    .input(exactInput(workspacePersistentReasoningSetRequestSchema))
    .output(EffectSchema.flip(workspaceAnswerSchema)),
  members: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS }))
    .input(workspaceMembersQuerySchema)
    .output(EffectSchema.flip(workspaceMembersAnswerSchema)),
  machines: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACES_MACHINES }))
    .input(workspaceMachinesRequestSchema)
    .output(EffectSchema.flip(workspaceMachinesAnswerSchema)),
  removeMember: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_REMOVE }),
    )
    .input(exactInput(workspaceMemberRemovalSchema))
    .output(EffectSchema.flip(workspaceMembersAnswerSchema)),
  changeRole: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_ROLE }))
    .input(exactInput(workspaceMemberRoleSchema))
    .output(EffectSchema.flip(workspaceMembersAnswerSchema)),
  transfer: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_TRANSFER }))
    .input(exactInput(workspaceTransferSchema))
    .output(EffectSchema.flip(workspaceMembersAnswerSchema)),
  leave: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_LEAVE }))
    .input(exactInput(workspaceLeaveRequestSchema))
    .output(EffectSchema.flip(workspaceLeaveAnswerSchema)),
  delete: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.WORKSPACES_DELETE }))
    .input(exactInput(workspaceDeleteRequestSchema))
    .output(EffectSchema.flip(workspaceDeleteAnswerSchema)),
};
