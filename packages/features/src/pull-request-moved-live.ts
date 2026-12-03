import { Schema as EffectSchema, Option } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

const movedRowSchema = EffectSchema.Struct({
  number: countedNumber,
  headSha: EffectSchema.NullOr(EffectSchema.NonEmptyString),
  movedAt: countedNumber,
  overviewMovedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
});

export const REPOSITORY_PULL_REQUEST_MOVED_READ = liveRead({
  name: LIVE_READ.REPOSITORY_PULL_REQUEST_MOVED,
  path: HOSTED_SERVICE_PATH.LIVE_REPOSITORY_PULL_REQUEST_MOVED,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    repository: LIVE_PARAM.TEXT,
    number: LIVE_PARAM.TEXT,
    repositoryId: LIVE_PARAM.SERVED,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    moved: liveRows({ row: movedRowSchema, key: "number", order: [["movedAt", ORDER.DESC]] }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE),
});

export type RepositoryPullRequestMovedLiveAnswer = LiveReadAnswer<
  typeof REPOSITORY_PULL_REQUEST_MOVED_READ
>;

export interface PullRequestMoved {
  readonly movedAt: number;
  readonly overviewMovedAt: number | null;
  readonly headSha: string | null;
}

const readRows = EffectSchema.decodeUnknownOption(
  REPOSITORY_PULL_REQUEST_MOVED_READ.rows.fields.moved,
);

export function pullRequestMovedOfLive(
  rows: readonly unknown[],
): Option.Option<PullRequestMoved | null> {
  return Option.map(readRows(rows), ([row]) =>
    row === undefined
      ? null
      : {
          movedAt: row.movedAt,
          overviewMovedAt: row.overviewMovedAt ?? null,
          headSha: row.headSha,
        },
  );
}
