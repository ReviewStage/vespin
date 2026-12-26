import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { ASSIGNABLE_ROLE } from "../workspaces/workspaces-wire.js";

export const INVITATION_ROLE = ASSIGNABLE_ROLE;

export const INVITATION_BOUNDS = {
  MAX_EMAIL_CHARS: 254,
  MAX_BATCH_SIZE: 100,
} as const;

const INVITABLE_EMAIL_PATTERN =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+.-]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/u;

export const invitedEmailSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(INVITATION_BOUNDS.MAX_EMAIL_CHARS),
  EffectSchema.isPattern(INVITABLE_EMAIL_PATTERN),
);

const invitationRoleSchema = EffectSchema.Literals(Object.values(INVITATION_ROLE));

const invitationRoleReadSchema = literalsReadingUnknown(
  Object.values(INVITATION_ROLE),
  INVITATION_ROLE.MEMBER,
);

export const workspaceInvitationSchema = EffectSchema.Struct({
  id: EffectSchema.String.check(EffectSchema.isNonEmpty()),
  email: EffectSchema.String,
  role: invitationRoleReadSchema,
  expiresAt: EffectSchema.String,
  acceptUrl: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export type WorkspaceInvitation = typeof workspaceInvitationSchema.Type;

export const WORKSPACE_INVITE_REFUSAL = {
  ALREADY_INVITED: "already-invited",
  INVALID_EMAIL: "invalid-email",
  LIMIT_REACHED: "limit-reached",
  NOT_PERMITTED: "not-permitted",
} as const;

export type WorkspaceInviteRefusal =
  (typeof WORKSPACE_INVITE_REFUSAL)[keyof typeof WORKSPACE_INVITE_REFUSAL];

const workspaceInviteRefusalReadSchema = literalsReadingUnknown(
  Object.values(WORKSPACE_INVITE_REFUSAL),
  WORKSPACE_INVITE_REFUSAL.NOT_PERMITTED,
);

const batchEmailSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(INVITATION_BOUNDS.MAX_EMAIL_CHARS),
);

export const workspaceInviteRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  email: invitedEmailSchema,
  role: invitationRoleSchema,
});

export const workspaceInviteBatchRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  emails: EffectSchema.NonEmptyArray(batchEmailSchema).check(
    EffectSchema.isMaxLength(INVITATION_BOUNDS.MAX_BATCH_SIZE),
  ),
  role: invitationRoleSchema,
});

export const workspaceInvitationAnswerSchema = EffectSchema.Struct({
  invitation: workspaceInvitationSchema,
});

const workspaceInviteRefusedSchema = EffectSchema.Struct({
  email: EffectSchema.String,
  reason: workspaceInviteRefusalReadSchema,
});

export type WorkspaceInviteRefused = typeof workspaceInviteRefusedSchema.Type;

export const workspaceInviteBatchAnswerSchema = EffectSchema.Struct({
  invitations: EffectSchema.Array(workspaceInvitationSchema),
  refused: EffectSchema.Array(workspaceInviteRefusedSchema),
});

export type WorkspaceInviteBatchAnswer = typeof workspaceInviteBatchAnswerSchema.Type;

export const workspaceInvitationsAnswerSchema = EffectSchema.Struct({
  invitations: EffectSchema.Array(workspaceInvitationSchema),
});

export const WORKSPACE_INVITATIONS_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const INVITATION_OFFER_REFUSAL = {
  SPENT: "spent",
  NOT_RECIPIENT: "not-recipient",
  UNVERIFIED: "unverified",
} as const;

export const invitationOfferQuerySchema = EffectSchema.Struct({
  id: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export const invitationOfferAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    offer: EffectSchema.Struct({
      id: EffectSchema.String,
      workspaceName: EffectSchema.String,
      role: invitationRoleReadSchema,
      inviter: EffectSchema.optionalKey(
        EffectSchema.Struct({ name: EffectSchema.String, email: EffectSchema.String }),
      ),
      pictureUrl: EffectSchema.optionalKey(EffectSchema.String),
    }),
  }),
  EffectSchema.Struct({
    member: EffectSchema.Struct({
      workspaceName: EffectSchema.String,
      pictureUrl: EffectSchema.optionalKey(EffectSchema.String),
    }),
  }),
  EffectSchema.Struct({
    refused: literalsReadingUnknown(
      Object.values(INVITATION_OFFER_REFUSAL),
      INVITATION_OFFER_REFUSAL.SPENT,
    ),
  }),
]);

export type InvitationOfferAnswer = typeof invitationOfferAnswerSchema.Type;

export const workspaceInvitationCancelSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  invitationId: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});
