import { readingUnknownAs } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { type PageLine, pageLineSchema, pageShowerSchema } from "./page-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

const PAGES = liveRows({
  row: EffectSchema.Struct({
    id: pageLineSchema.fields.id,
    title: pageLineSchema.fields.title,
    version: pageLineSchema.fields.version,
    at: pageLineSchema.fields.at,
    shownBy: readingUnknownAs(EffectSchema.NullOr(pageShowerSchema), null),
  }),
  key: "id",
  order: [
    ["at", ORDER.DESC],
    ["id", ORDER.ASC],
  ],
});

export const TASK_PAGES_READ = liveRead({
  name: "taskPages",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_PAGES,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { pages: PAGES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export const AGENT_PAGES_READ = liveRead({
  name: "agentPages",
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_PAGES,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { pages: PAGES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export function pagesOfLiveRows(rows: typeof TASK_PAGES_READ.rows.Type): readonly PageLine[] {
  return orderedLiveRows(PAGES, rows.pages).map(
    ({ shownBy, ...line }: LiveRowOf<typeof PAGES>): PageLine =>
      shownBy === null ? line : { ...line, shownBy },
  );
}
