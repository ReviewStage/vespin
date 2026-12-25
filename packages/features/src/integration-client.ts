import { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedServiceOptions } from "./account-call.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import { INTEGRATION_CALL_FAILURE, INTEGRATION_RENAMES } from "./integration-view.js";
import {
  INTEGRATION_QUERY,
  type IntegrationAccountTarget,
  type IntegrationProvider,
  integrationAccountInput,
} from "./integration-wire.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

const LIVE_RENAMES = {
  [HOSTED_API_ERROR.UNAVAILABLE]: INTEGRATION_CALL_FAILURE.UNAVAILABLE,
} as const;

const READING = { as: INTEGRATION_RENAMES } as const;

export class HostedIntegrationsClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll, LIVE_RENAMES);
  }

  settle(workspaceId?: string): Effect.Effect<void, never, HttpClient.HttpClient> {
    return Effect.asVoid(
      hostedCall(
        this.#hosted.integrations.settle,
        workspaceId === undefined ? undefined : { [INTEGRATION_QUERY.WORKSPACE]: workspaceId },
        READING,
      ),
    );
  }

  github() {
    return hostedCall(this.#hosted.integrations.github, undefined, READING);
  }

  connect(provider: IntegrationProvider, target?: IntegrationAccountTarget) {
    return hostedCall(
      this.#hosted.integrations.connect,
      integrationAccountInput(provider, target),
      READING,
    );
  }

  tools(provider: IntegrationProvider, target?: IntegrationAccountTarget) {
    return hostedCall(
      this.#hosted.integrations.tools,
      {
        provider,
        ...(target?.connection !== undefined
          ? { [INTEGRATION_QUERY.CONNECTION]: target.connection }
          : undefined),
        ...(target?.workspaceId !== undefined
          ? { [INTEGRATION_QUERY.WORKSPACE]: target.workspaceId }
          : undefined),
      },
      READING,
    );
  }

  cancel(provider: IntegrationProvider, target?: IntegrationAccountTarget) {
    return hostedCall(
      this.#hosted.integrations.cancel,
      integrationAccountInput(provider, target),
      READING,
    );
  }

  disconnect(provider: IntegrationProvider, target?: IntegrationAccountTarget) {
    return hostedCall(
      this.#hosted.integrations.disconnect,
      integrationAccountInput(provider, target),
      READING,
    );
  }

  rename(provider: IntegrationProvider, connection: string, label: string, workspaceId?: string) {
    return hostedCall(
      this.#hosted.integrations.rename,
      { ...integrationAccountInput(provider, { connection, workspaceId }), body: { label } },
      READING,
    );
  }
}
