import { Schema } from "effect";
import { composerDraftRowFields } from "./composer-draft-wire.js";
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

export const COMPOSER_DRAFTS_READ = liveRead({
  name: LIVE_READ.COMPOSER_DRAFTS,
  path: HOSTED_SERVICE_PATH.LIVE_COMPOSER_DRAFTS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    drafts: liveRows({
      row: Schema.Struct(composerDraftRowFields),
      key: "id",
      order: [
        ["updatedAt", ORDER.DESC],
        ["id", ORDER.ASC],
      ],
    }),
  },
});

export type ComposerDraftsLiveAnswer = LiveReadAnswer<typeof COMPOSER_DRAFTS_READ>;

export type ComposerDraftLiveRow = LiveRowOf<typeof COMPOSER_DRAFTS_READ.parts.drafts>;
