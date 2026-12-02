import { Schema } from "effect";

export const COMPACTED_PART = "data-compacted";

export const CompactedNoticeSchema = Schema.Struct({
  tokensBefore: Schema.NullOr(Schema.Number),
});

export type CompactedNotice = typeof CompactedNoticeSchema.Type;
