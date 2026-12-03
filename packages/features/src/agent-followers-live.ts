import { Schema as EffectSchema } from "effect";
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

const OWNER = liveRows({
  row: EffectSchema.Struct({ userId: EffectSchema.String, startedAt: countedNumber }),
  key: "userId",
  order: [["userId", ORDER.ASC]],
});

const FOLLOWERS = liveRows({
  row: EffectSchema.Struct({
    userId: EffectSchema.String,
    machines: EffectSchema.Boolean,
    followedAt: countedNumber,
  }),
  key: "userId",
  order: [
    ["followedAt", ORDER.ASC],
    ["userId", ORDER.ASC],
  ],
});

export const AGENT_FOLLOWERS_READ = liveRead({
  name: LIVE_READ.AGENT_FOLLOWERS,
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_FOLLOWERS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { owner: OWNER, followers: FOLLOWERS },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type AgentFollowersLiveAnswer = LiveReadAnswer<typeof AGENT_FOLLOWERS_READ>;
