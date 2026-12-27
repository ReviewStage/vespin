import type { HostedServiceOptions } from "./account-call.js";
import type {
  CustomMcpAddParams,
  CustomMcpListParams,
  CustomMcpRemoveParams,
  CustomMcpSignInParams,
  CustomMcpUpdateParams,
} from "./custom-mcp-view.js";
import { hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";

export class HostedCustomMcpClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  list(params: CustomMcpListParams) {
    return hostedCall(this.#hosted.customMcpServers.list, params);
  }

  add(params: CustomMcpAddParams) {
    return hostedCall(this.#hosted.customMcpServers.add, params);
  }

  update(params: CustomMcpUpdateParams) {
    return hostedCall(this.#hosted.customMcpServers.update, params);
  }

  remove(params: CustomMcpRemoveParams) {
    return hostedCall(this.#hosted.customMcpServers.delete, params);
  }

  signIn(params: CustomMcpSignInParams) {
    return hostedCall(this.#hosted.customMcpServers.signIn, params);
  }
}
