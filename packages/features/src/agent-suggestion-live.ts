import { Schema as EffectSchema, Option } from "effect";
import { refuses } from "./contract/base.js";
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
import { HOSTED_API_ERROR } from "./service-wire.js";

export const AGENT_SUGGESTION_BOUNDS = { MAX_CHARS: 400 } as const;

export const AGENT_SUGGESTION_READ = liveRead({
  name: LIVE_READ.AGENT_SUGGESTION,
  path: HOSTED_SERVICE_PATH.LIVE_AGENT_SUGGESTION,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    suggestion: liveRows({
      row: EffectSchema.Struct({ turnId: EffectSchema.String, text: EffectSchema.String }),
      key: "turnId",
      order: [["turnId", ORDER.ASC]],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type AgentSuggestionLiveAnswer = LiveReadAnswer<typeof AGENT_SUGGESTION_READ>;

export type AgentSuggestion = LiveRowOf<typeof AGENT_SUGGESTION_READ.parts.suggestion>;

const readRows = EffectSchema.decodeUnknownOption(AGENT_SUGGESTION_READ.rows.fields.suggestion);

export function agentSuggestionOfLive(
  rows: readonly unknown[],
): AgentSuggestion | null | undefined {
  const read = readRows(rows);

  if (Option.isNone(read)) return undefined;

  return read.value[0] ?? null;
}
