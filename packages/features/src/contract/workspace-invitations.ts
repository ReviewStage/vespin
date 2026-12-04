import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { workspaceIdSchema } from "../task-wire.js";
import {
  invitationOfferAnswerSchema,
  invitationOfferQuerySchema,
  WORKSPACE_INVITATIONS_QUERY,
  workspaceInvitationAnswerSchema,
  workspaceInvitationCancelSchema,
  workspaceInvitationsAnswerSchema,
  workspaceInviteRequestSchema,
} from "../workspace-invitation-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

const invitationsQuerySchema = EffectSchema.Struct({
  [WORKSPACE_INVITATIONS_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

export const workspaceInvitationsContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS }))
    .input(invitationsQuerySchema)
    .output(EffectSchema.flip(workspaceInvitationsAnswerSchema)),
  invite: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.NOT_PERMITTED,
        HOSTED_API_ERROR.ALREADY_INVITED,
      ),
    )
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS,
        successStatus: 201,
      }),
    )
    .input(exactInput(workspaceInviteRequestSchema))
    .output(EffectSchema.flip(workspaceInvitationAnswerSchema)),
  cancel: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED))
    .meta(bodyCap(BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_CANCEL,
      }),
    )
    .input(exactInput(workspaceInvitationCancelSchema))
    .output(EffectSchema.flip(workspaceInvitationsAnswerSchema)),
  offer: declaredProcedure
    .meta(
      openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.WORKSPACES_INVITATION_OFFER }),
    )
    .input(invitationOfferQuerySchema)
    .output(EffectSchema.flip(invitationOfferAnswerSchema)),
};
