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
import { LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { HOSTED_API_ERROR } from "./service-wire.js";
import { descriptionEditsSchema } from "./task-wire.js";

const NO_ROWS = liveRows({
  row: EffectSchema.Struct({ id: EffectSchema.String }),
  key: "id",
  order: [["id", ORDER.ASC]],
});

export const TASK_RECORD_READ = liveRead({
  name: "taskRecord",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_RECORD,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    description: liveRows({
      row: EffectSchema.Struct({
        taskId: EffectSchema.String,
        savedAt: EffectSchema.Finite,
        body: EffectSchema.optionalKey(EffectSchema.String),
        edits: EffectSchema.optionalKey(EffectSchema.NullOr(descriptionEditsSchema)),
      }),
      key: "taskId",
      order: [["taskId", ORDER.ASC]],
    }),
    pages: liveRows({
      row: EffectSchema.Struct({ pageId: EffectSchema.String, version: EffectSchema.Finite }),
      key: "pageId",
      order: [["pageId", ORDER.ASC]],
    }),
    calls: NO_ROWS,
    code: NO_ROWS,
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type TaskRecordLiveAnswer = LiveReadAnswer<typeof TASK_RECORD_READ>;

export type TaskRecordLiveRows = typeof TASK_RECORD_READ.rows.Type;
