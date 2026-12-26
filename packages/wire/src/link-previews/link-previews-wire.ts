import { Schema as EffectSchema } from "effect";
import { itemKind, literalsReadingUnknown, optionalReadingUnknown } from "../lenient-read.js";

export const LINK_PREVIEW_BOUNDS = {
  MAX_URL_CHARS: 2_048,
  MAX_TITLE_CHARS: 200,
  MAX_DESCRIPTION_CHARS: 400,
  MAX_SITE_NAME_CHARS: 100,
  MAX_ICON_BYTES: 64_000,
  MAX_IMAGE_BYTES: 600_000,
  MAX_FACTS: 3,
  MAX_FACT_CHARS: 100,
} as const;

export const LINK_PREVIEW_QUERY = {
  URL: "url",
  WORKSPACE: "workspaceId",
} as const;

const LINK_PREVIEW_PICTURE_TYPE = {
  PNG: "image/png",
  JPEG: "image/jpeg",
  WEBP: "image/webp",
  GIF: "image/gif",
  ICO: "image/x-icon",
} as const;

export const LINK_PREVIEW_REFUSAL = {
  ADDRESS: "address",
  UNREAD: "unread",
} as const;

export const linkPreviewUrlSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(LINK_PREVIEW_BOUNDS.MAX_URL_CHARS),
);

const linkPreviewPictureSchema = EffectSchema.Struct({
  type: itemKind(EffectSchema.Literals(Object.values(LINK_PREVIEW_PICTURE_TYPE))),
  base64: EffectSchema.String,
});

export type LinkPreviewPicture = typeof linkPreviewPictureSchema.Type;

const linkPreviewSchema = EffectSchema.Struct({
  url: linkPreviewUrlSchema,
  title: EffectSchema.optionalKey(EffectSchema.String),
  description: EffectSchema.optionalKey(EffectSchema.String),
  siteName: EffectSchema.optionalKey(EffectSchema.String),
  icon: optionalReadingUnknown(linkPreviewPictureSchema),
  image: optionalReadingUnknown(linkPreviewPictureSchema),
  facts: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  at: EffectSchema.optionalKey(EffectSchema.Number),
  connected: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type LinkPreview = typeof linkPreviewSchema.Type;

export const linkPreviewAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ preview: linkPreviewSchema }),
  EffectSchema.Struct({
    refused: literalsReadingUnknown(
      Object.values(LINK_PREVIEW_REFUSAL),
      LINK_PREVIEW_REFUSAL.UNREAD,
    ),
  }),
]);

export type LinkPreviewAnswer = typeof linkPreviewAnswerSchema.Type;
