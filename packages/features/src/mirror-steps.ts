import { Schema } from "effect";

export const MIRROR_STEP = {
  TUNNEL: "tunnel",
  HEADER: "header",
  PREFETCH: "prefetch",
  WORKTREE: "worktree",
  LIST: "list",
  MATCH: "match",
} as const;

export type MirrorStep = (typeof MIRROR_STEP)[keyof typeof MIRROR_STEP];

export const MIRROR_FAILURE = {
  UNREACHABLE: "unreachable",
  REFUSED: "refused",
  NOT_RUNNING: "not_running",
  UNAVAILABLE: "unavailable",
  CLOSED: "closed",
  NO_REPOSITORY: "no_repository",
  EXITED: "exited",
  TIMED_OUT: "timed_out",
} as const;

export type MirrorFailure = (typeof MIRROR_FAILURE)[keyof typeof MIRROR_FAILURE];

export const MIRROR_STANDING = {
  WAITING: "waiting",
  CLONING: "cloning",
  PREPARING: "preparing",
  FAILED: "failed",
} as const;

const mirrorStandingSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals([
      MIRROR_STANDING.WAITING,
      MIRROR_STANDING.CLONING,
      MIRROR_STANDING.PREPARING,
    ]),
  }),
  Schema.Struct({
    kind: Schema.Literal(MIRROR_STANDING.FAILED),
    failure: Schema.Literals(Object.values(MIRROR_FAILURE)),
    code: Schema.optionalKey(Schema.Int),
  }),
]);

export type MirrorStanding = typeof mirrorStandingSchema.Type;

export const mirrorStandingsSchema = Schema.Record(Schema.String, mirrorStandingSchema);

export type MirrorStandings = typeof mirrorStandingsSchema.Type;
