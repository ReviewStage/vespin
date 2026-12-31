import type { AgentTranscriptKey } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { OWN_TRANSCRIPT } from "../app-state.js";
import { liveReadQuery } from "./live-read-query.js";
import { shownOf } from "./pool-rows.js";

export function poolTurnsQuery(transcript: AgentTranscriptKey | undefined, shows?: number) {
  const call = transcript?.callId ?? OWN_TRANSCRIPT;

  return liveReadQuery(
    LIVE_READ.POOL_TURNS,
    transcript === undefined
      ? undefined
      : {
          ids: [transcript.agentId, call],
          follow: {
            kind: ACT_KIND.POOL_TURNS_FOLLOW,
            retry: ACT_KIND.POOL_TURNS_RETRY,
            key: {
              agentId: transcript.agentId,
              ...(call !== OWN_TRANSCRIPT && { call }),
              ...shownOf(shows),
            },
          },
        },
  );
}
