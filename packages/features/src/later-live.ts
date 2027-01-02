import { laterRowFields } from "@repo/wire/later";
import { Schema } from "effect";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";

export const LATER_READ = liveRead({
  name: LIVE_READ.LATER,
  path: HOSTED_SERVICE_PATH.LIVE_LATER,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    items: liveRows({
      row: Schema.Struct(laterRowFields),
      key: "id",
      order: [
        ["savedAt", ORDER.DESC],
        ["id", ORDER.ASC],
      ],
    }),
  },
});

export type LaterLiveAnswer = LiveReadAnswer<typeof LATER_READ>;

export type LaterLiveRow = LiveRowOf<typeof LATER_READ.parts.items>;
