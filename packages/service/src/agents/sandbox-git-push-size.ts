import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
import { Data, ErrorReporter } from "effect";

const GIT_PACKET_RESERVE_BYTES = 65_520;

export const PROXY_POST_BUFFER_BYTES = FUNCTION_BODY_LIMIT_BYTES + GIT_PACKET_RESERVE_BYTES;

const PROBE_BODY_BYTES = 4;

export const PUSH_SIZE = {
  WITHIN_LIMIT: "within-limit",
  PROBED_OVER_LIMIT: "probed-over-limit",
  ARRIVED_OVER_LIMIT: "arrived-over-limit",
} as const;

export type PushSize = (typeof PUSH_SIZE)[keyof typeof PUSH_SIZE];

export function receivePackSize(headers: Headers): PushSize {
  const declared = headers.get("content-length");

  if (declared === null) return PUSH_SIZE.ARRIVED_OVER_LIMIT;
  const bytes = Number(declared);

  if (bytes === PROBE_BODY_BYTES) return PUSH_SIZE.PROBED_OVER_LIMIT;

  return bytes > FUNCTION_BODY_LIMIT_BYTES ? PUSH_SIZE.ARRIVED_OVER_LIMIT : PUSH_SIZE.WITHIN_LIMIT;
}

export interface OversizedPushIds {
  readonly agentId: string;
  readonly conversationId: string;
  readonly userId: string;
  readonly repository: string;
}

export class SandboxPushOverBodyLimit extends Data.TaggedError("SandboxPushOverBodyLimit")<{
  readonly ids: OversizedPushIds;
}> {
  override get message(): string {
    return `a sandbox git push is over the ${FUNCTION_BODY_LIMIT_BYTES}-byte function body limit`;
  }

  override readonly [ErrorReporter.severity] = "Warn" as const;

  override get [ErrorReporter.attributes]() {
    return {
      agentId: this.ids.agentId,
      conversationId: this.ids.conversationId,
      userId: this.ids.userId,
      repository: this.ids.repository,
      reason: this._tag,
      limitBytes: FUNCTION_BODY_LIMIT_BYTES,
    };
  }
}
