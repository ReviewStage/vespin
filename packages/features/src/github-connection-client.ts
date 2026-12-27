import type { CallCredential } from "./account-call.js";
import { hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";

export interface HostedGitHubConnectionClientOptions {
  credential: CallCredential;
  sessionCredential: CallCredential;
  serviceBaseUrl: string;
  requestTimeoutMs?: number;
}

export class HostedGitHubConnectionClient {
  readonly #hosted: HostedClient;
  readonly #inSession: HostedClient;

  constructor(options: HostedGitHubConnectionClientOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
    this.#inSession = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.sessionCredential,
      requestTimeoutMs: options.requestTimeoutMs,
      inSession: true,
    });
  }

  connect() {
    return hostedCall(this.#hosted.github.connect, undefined);
  }

  status() {
    return hostedCall(this.#hosted.github.connection, undefined);
  }

  disconnect() {
    return hostedCall(this.#inSession.github.disconnect, undefined);
  }
}
