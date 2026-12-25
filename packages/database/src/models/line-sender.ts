import { Schema } from "effect";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";

export const LineSenderSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(MESSAGE_SENDER.MEMBER),
    userId: Schema.String,
    viaClientId: Schema.optional(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SENDER.APP) }),
  Schema.Struct({
    kind: Schema.Literal(MESSAGE_SENDER.AUTOMATION),
    automationId: Schema.optional(Schema.String),
    name: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SENDER.GITHUB), login: Schema.String }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SENDER.SLACK), name: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal(MESSAGE_SENDER.AGENT),
    agentId: Schema.String,
    name: Schema.String,
    model: Schema.String,
  }),
]);
