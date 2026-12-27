import type {
  GeminiPlanRefusal,
  ProviderKeyKind,
  ProviderKeyProvider,
  ProviderKeyRejection,
} from "@repo/features/provider-key-wire";
import { Effect } from "effect";
import {
  type ProviderLoginRejection,
  recordServerEvent,
  SERVER_EVENT,
} from "../events/server-events.js";

export interface KeyRejection {
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
  readonly rejection: ProviderKeyRejection | ProviderLoginRejection;
  readonly reason?: GeminiPlanRefusal | undefined;
  readonly upstreamStatus?: number | undefined;
}

export const providerKeyRejected = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  { provider, kind, rejection, reason, upstreamStatus }: KeyRejection,
) {
  const counted = {
    provider,
    kind,
    rejection,
    ...(reason === undefined ? undefined : { reason }),
    ...(upstreamStatus === undefined ? undefined : { upstream_status: upstreamStatus }),
  };

  yield* Effect.logWarning("a provider key was rejected", counted);
  yield* recordServerEvent(SERVER_EVENT.PROVIDER_KEY_REJECT, { userId }, counted);
});
