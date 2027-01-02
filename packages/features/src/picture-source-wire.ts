import { Schema as EffectSchema } from "effect";
import {
  agentBackgroundPath,
  agentPicturePath,
  descriptionAttachmentPath,
  inboxAttachmentPath,
} from "./service-paths.js";

export const PICTURE_OWNER = {
  AGENT: "agent",
  AGENT_BACKGROUND: "agent-background",
  INBOX: "inbox",
  TASK: "task",
} as const;

export type PictureOwner = (typeof PICTURE_OWNER)[keyof typeof PICTURE_OWNER];

export const PICTURE_SOURCE_FAILURE = {
  UNOFFERED: "unoffered",
  SIGNED_OUT: "signed-out",
  UNRENEWED: "unrenewed",
} as const;

export const pictureSourceParamsSchema = EffectSchema.Union([
  EffectSchema.Struct({
    owner: EffectSchema.Literal(PICTURE_OWNER.AGENT),
    agentId: EffectSchema.NonEmptyString,
    pictureId: EffectSchema.NonEmptyString,
    renew: EffectSchema.optionalKey(EffectSchema.Boolean),
  }),
  EffectSchema.Struct({
    owner: EffectSchema.Literal(PICTURE_OWNER.AGENT_BACKGROUND),
    agentId: EffectSchema.NonEmptyString,
    pictureId: EffectSchema.NonEmptyString,
    renew: EffectSchema.optionalKey(EffectSchema.Boolean),
  }),
  EffectSchema.Struct({
    owner: EffectSchema.Literal(PICTURE_OWNER.INBOX),
    itemId: EffectSchema.NonEmptyString,
    attachmentId: EffectSchema.NonEmptyString,
    renew: EffectSchema.optionalKey(EffectSchema.Boolean),
  }),
  EffectSchema.Struct({
    owner: EffectSchema.Literal(PICTURE_OWNER.TASK),
    taskId: EffectSchema.NonEmptyString,
    attachmentId: EffectSchema.NonEmptyString,
    renew: EffectSchema.optionalKey(EffectSchema.Boolean),
  }),
]);

export type PictureSourceParams = typeof pictureSourceParamsSchema.Type;

export const pictureSourceViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    uri: EffectSchema.String,
    headers: EffectSchema.optionalKey(
      EffectSchema.Record(EffectSchema.String, EffectSchema.String),
    ),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(Object.values(PICTURE_SOURCE_FAILURE)) }),
]);

export type PictureSourceView = typeof pictureSourceViewSchema.Type;

export const pictureHeaderViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    headers: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
    expiresAt: EffectSchema.UndefinedOr(EffectSchema.Number),
  }),
  EffectSchema.Struct({ failure: EffectSchema.Literals(Object.values(PICTURE_SOURCE_FAILURE)) }),
]);

export type PictureHeaderView = typeof pictureHeaderViewSchema.Type;

export function picturePathOf(picture: PictureSourceParams): string {
  switch (picture.owner) {
    case PICTURE_OWNER.AGENT:
      return agentPicturePath(picture.agentId, picture.pictureId);
    case PICTURE_OWNER.AGENT_BACKGROUND:
      return agentBackgroundPath(picture.agentId, picture.pictureId);
    case PICTURE_OWNER.INBOX:
      return inboxAttachmentPath(picture.itemId, picture.attachmentId);
    case PICTURE_OWNER.TASK:
      return descriptionAttachmentPath(picture.taskId, picture.attachmentId);
  }
}
