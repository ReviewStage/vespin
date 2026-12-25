import { Schema as EffectSchema, Result } from "effect";
import { Base64 } from "effect/encoding";
import { AGENT_BOUNDS } from "../agents/agent-bounds.js";
import { literalsReadingUnknown } from "../lenient-read.js";
import { AGENT_ATTACHMENT_TYPE } from "../media/attachment-type.js";
import { AUDIO_TYPE } from "../media/audio-signature.js";
import { startsLikePdf } from "../media/media-signature.js";
import { MP4_TYPE, WEBM_TYPE } from "../media/video-signature.js";
import { wireUuidSchema } from "../wire-uuid.js";
import { PICTURE_MEDIA_TYPE, pictureDataUrlSchema } from "./picture-wire.js";

const DESCRIPTION_ATTACHMENT_TYPE = {
  ...AGENT_ATTACHMENT_TYPE,
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
} as const;

export const descriptionAttachmentTypeSchema = EffectSchema.Literals(
  Object.values(DESCRIPTION_ATTACHMENT_TYPE),
);

export const DESCRIPTION_FILE_TYPE = {
  ...PICTURE_MEDIA_TYPE,
  PDF: AGENT_ATTACHMENT_TYPE.PDF,
} as const;

export type DescriptionFileType =
  (typeof DESCRIPTION_FILE_TYPE)[keyof typeof DESCRIPTION_FILE_TYPE];

export const descriptionFileTypeSchema = EffectSchema.Literals(
  Object.values(DESCRIPTION_FILE_TYPE),
);

export interface DescriptionFile {
  readonly contentType: DescriptionFileType;
  readonly bytes: Uint8Array;
}

const PDF_DATA_URL_HEAD = `data:${DESCRIPTION_FILE_TYPE.PDF};base64,`;

export function pdfOfDataUrl(text: string): DescriptionFile | undefined {
  if (!text.startsWith(PDF_DATA_URL_HEAD)) return undefined;
  const bytes = Base64.decode(text.slice(PDF_DATA_URL_HEAD.length));

  if (Result.isFailure(bytes) || !startsLikePdf(bytes.success)) return undefined;

  return { contentType: DESCRIPTION_FILE_TYPE.PDF, bytes: bytes.success };
}

export const descriptionFileDataUrlSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((text: string) => {
    if (EffectSchema.is(pictureDataUrlSchema)(text)) return true;
    const pdf = pdfOfDataUrl(text);

    return pdf !== undefined && pdf.bytes.length <= AGENT_BOUNDS.MAX_PDF_BYTES;
  }),
);

export const descriptionAttachmentRequestSchema = EffectSchema.Struct({
  picture: descriptionFileDataUrlSchema,
});

export const DESCRIPTION_ATTACHMENT_REFUSAL = {
  TOO_MANY: "too-many",
} as const;

export const DESCRIPTION_ATTACHMENT_STATUS = {
  KEPT: 201,
  REFUSED: 200,
} as const;

export const descriptionAttachmentAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ id: wireUuidSchema }),
  EffectSchema.Struct({
    refused: literalsReadingUnknown(
      Object.values(DESCRIPTION_ATTACHMENT_REFUSAL),
      DESCRIPTION_ATTACHMENT_REFUSAL.TOO_MANY,
    ),
  }),
]);
