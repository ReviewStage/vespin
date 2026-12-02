import type { HostedServiceOptions } from "./account-call.js";
import { hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import { MCP_CLIENT_QUERY } from "./mcp-client-wire.js";

export class HostedMcpClientsClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  list() {
    return hostedCall(this.#hosted.mcpClients.list, undefined);
  }

  revoke(clientId: string) {
    return hostedCall(this.#hosted.mcpClients.revoke, {
      query: { [MCP_CLIENT_QUERY.CLIENT_ID]: clientId },
    });
  }
}
