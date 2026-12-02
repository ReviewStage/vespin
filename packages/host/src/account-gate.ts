import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { FAILURE_FACT, type FailureFacts, GATE_CLOSED_BY } from "@repo/features/failure-facts";
import { Effect } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type { AccountComposer } from "./compose-account.js";
import type { RunMode } from "./run-mode.js";

export interface AccountGateDependencies {
  readonly kernel: { readonly runMode: Pick<RunMode, "sendsNetwork"> };
  readonly account: Pick<AccountComposer, "capabilitiesActive">;
}

export interface GateClosed {
  readonly failure: typeof AGENT_CALL_FAILURE.UNANSWERED;
  readonly cause: FailureFacts;
}

export function closedBy({ kernel, account }: AccountGateDependencies): string | undefined {
  if (!kernel.runMode.sendsNetwork) return GATE_CLOSED_BY.NO_NETWORK;

  return account.capabilitiesActive() ? undefined : GATE_CLOSED_BY.NO_ACCOUNT;
}

export function gateClosed(by: string): GateClosed {
  return {
    failure: AGENT_CALL_FAILURE.UNANSWERED,
    cause: { _tag: FAILURE_FACT.GATE_CLOSED, code: by },
  };
}

export function gateOf(dependencies: AccountGateDependencies): () => boolean {
  return () => closedBy(dependencies) === undefined;
}

export function askedOf(dependencies: AccountGateDependencies, http: HttpClient.HttpClient) {
  return <Answer>(
    call: Effect.Effect<Answer, never, HttpClient.HttpClient>,
  ): Effect.Effect<Answer | GateClosed> => {
    const by = closedBy(dependencies);

    return by === undefined
      ? Effect.provideService(call, HttpClient.HttpClient, http)
      : Effect.succeed(gateClosed(by));
  };
}

export type Asked = ReturnType<typeof askedOf>;
