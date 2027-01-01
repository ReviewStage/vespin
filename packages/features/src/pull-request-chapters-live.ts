import { Schema as EffectSchema } from "effect";
import { refuses } from "./contract/base.js";
import { LIVE_MODE, LIVE_PARAM, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

const retiredRead = {
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    chapters: liveRows({
      row: EffectSchema.Struct({
        headSha: EffectSchema.NonEmptyString,
        startedAt: countedNumber,
      }),
      key: "headSha",
      order: [["startedAt", ORDER.DESC]],
    }),
  },
  beside: { generatable: EffectSchema.Boolean },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE),
} as const;

export const PULL_REQUEST_CHAPTERS_READ = liveRead({
  ...retiredRead,
  name: LIVE_READ.PULL_REQUEST_CHAPTERS,
  path: HOSTED_SERVICE_PATH.LIVE_PULL_REQUEST_CHAPTERS,
  params: {
    id: LIVE_PARAM.ID,
    number: LIVE_PARAM.TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
});

export const REPOSITORY_PULL_REQUEST_CHAPTERS_READ = liveRead({
  ...retiredRead,
  name: LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS,
  path: HOSTED_SERVICE_PATH.LIVE_REPOSITORY_PULL_REQUEST_CHAPTERS,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    repository: LIVE_PARAM.TEXT,
    number: LIVE_PARAM.TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
});
