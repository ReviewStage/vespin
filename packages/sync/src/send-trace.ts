import { Context } from "effect";

export interface SendTrace {
  readonly sentryTrace: string;
  readonly baggage?: string | undefined;
}

export const SentSendTrace = Context.Reference<SendTrace | undefined>("@repo/sync/SentSendTrace", {
  defaultValue: () => undefined,
});
