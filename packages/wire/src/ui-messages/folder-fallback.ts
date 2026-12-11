import { Schema } from "effect";

export const FOLDER_FALLBACK_PART = "data-folder-fallback";

export const FolderFallbackNoticeSchema = Schema.Struct({
  ownerId: Schema.String,
  deviceId: Schema.String,
  vmsUnavailable: Schema.NullOr(Schema.String),
});

export type FolderFallbackNotice = typeof FolderFallbackNoticeSchema.Type;
