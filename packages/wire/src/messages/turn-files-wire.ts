import { Schema } from "effect";

const countSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const TurnFilesSummarySchema = Schema.Struct({
  total: countSchema,
  additions: countSchema,
  deletions: countSchema,
});

export type TurnFilesSummaryView = typeof TurnFilesSummarySchema.Type;
