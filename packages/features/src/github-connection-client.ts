import type { CallCredential } from "./account-call.js";
import { operationsContract } from "./contract/operations.js";
import { hostedCall } from "./hosted-call.js";
import { failureSetOf, type HostedFailed } from "./hosted-failure.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import type { HOSTED_API_ERROR } from "./service-wire.js";

const githubConnectionContract = {
  connect: operationsContract.github.connect,
  connection: operationsContract.github.connection,
  disconnect: operationsContract.github.disconnect,
};

export const GITHUB_CONNECTION_CALL_FAILURE = failureSetOf(githubConnectionContract);

export type GitHubConnectionCallFailure =
  (typeof GITHUB_CONNECTION_CALL_FAILURE)[keyof typeof GITHUB_CONNECTION_CALL_FAILURE];

export type GitHubConnectionCallResult<Answer> =
  | Answer
  | HostedFailed<typeof HOSTED_API_ERROR.NOT_PERMITTED>;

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
