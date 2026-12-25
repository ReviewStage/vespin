import { Schema } from "effect";

const AgentTokenScope = Schema.Struct({
  taskId: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.Struct({ ownerId: Schema.String, repository: Schema.String })),
});

const AgentSide = Schema.Struct({
  soleReader: Schema.NullOr(Schema.String),
  seesPrivate: Schema.Boolean,
  onPrivateSide: Schema.Boolean,
  privateManagerId: Schema.NullOr(Schema.String),
});

export const Viewer = Schema.TaggedUnion({
  Member: { userId: Schema.String },
  Agent: {
    agentId: Schema.String,
    userId: Schema.String,
    scope: AgentTokenScope,
    side: AgentSide,
  },
  Runner: { conversationId: Schema.String, userId: Schema.String },
  Device: { deviceId: Schema.String, userId: Schema.String },
  Webhook: { source: Schema.String },
  System: { job: Schema.String },
});

export type Viewer = typeof Viewer.Type;

export function viewerUserId(viewer: Viewer): string | undefined {
  return "userId" in viewer ? viewer.userId : undefined;
}
