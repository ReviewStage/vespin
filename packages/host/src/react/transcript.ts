import type { AgentTranscriptKey } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { OWN_TRANSCRIPT } from "../app-state.js";
import { liveReadQuery } from "./live-read-query.js";

export function transcriptQuery(
  transcript: AgentTranscriptKey | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.TRANSCRIPT,
    transcript === undefined
      ? undefined
      : {
          ids: [transcript.agentId, transcript.callId ?? OWN_TRANSCRIPT],
          follow: {
            kind: ACT_KIND.AGENTS_TRANSCRIPT,
            retry: ACT_KIND.AGENTS_TRANSCRIPT_RETRY,
            key: transcript,
          },
          ...(rests && { rests }),
        },
  );
}
