/** session-cleared.ts -- the durable mark left where a native agent's harness was started on a fresh session in the same agent (`/clear`), the messages above it no longer its session's. */
import { Schema } from "effect";

export const SESSION_CLEARED_PART = "data-session-cleared";

export const SessionClearedMarkSchema = Schema.Struct({
  /** When the session was let go, in epoch milliseconds. */
  at: Schema.Number,
  /**
   * The harnesses the agent moved between where its session was let go for
   * a switch to another provider's model (`switch.ts`), by their ids;
   * absent on a `/clear`, and read past by a client from before it, which
   * draws the mark as a `/clear`'s.
   */
  switched: Schema.optionalKey(Schema.Struct({ from: Schema.String, to: Schema.String })),
});

export type SessionClearedMark = typeof SessionClearedMarkSchema.Type;
