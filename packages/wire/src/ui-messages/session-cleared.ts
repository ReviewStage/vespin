import { Schema } from "effect";

export const SESSION_CLEARED_PART = "data-session-cleared";

export const SessionClearedMarkSchema = Schema.Struct({
  at: Schema.Number,
  switched: Schema.optionalKey(Schema.Struct({ from: Schema.String, to: Schema.String })),
});

export type SessionClearedMark = typeof SessionClearedMarkSchema.Type;
