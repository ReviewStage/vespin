import type { HostedServiceTarget } from "./account-call.js";
import type { AgentPortsForwarding } from "./contract/agent-ports.js";
import { hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import { SANDBOX_TUNNEL, TUNNEL_KIND } from "./sandbox-tunnel-wire.js";

export function portForwardAddress(
  socketOrigin: string,
  ask: { readonly agentId: string; readonly port: number },
): string {
  const query = new URLSearchParams({
    [SANDBOX_TUNNEL.QUERY.AGENT]: ask.agentId,
    [SANDBOX_TUNNEL.QUERY.KIND]: TUNNEL_KIND.PORT_FORWARD,
    [SANDBOX_TUNNEL.QUERY.PORT]: String(ask.port),
  });

  return `${socketOrigin}${SANDBOX_TUNNEL.PATH}?${query}`;
}

export class HostedAgentPortsClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceTarget) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
    });
  }

  list(
    agentId: string,
    forward?: { readonly forwarding: AgentPortsForwarding; readonly forwarder: string },
  ) {
    return hostedCall(this.#hosted.agentPorts.list, { id: agentId, ...forward });
  }

  share(agentId: string, port: number) {
    return hostedCall(this.#hosted.agentPorts.share, { params: { id: agentId }, body: { port } });
  }

  unshare(agentId: string) {
    return hostedCall(this.#hosted.agentPorts.unshare, { id: agentId });
  }

  shared(agentId: string) {
    return hostedCall(this.#hosted.agentPorts.shared, { id: agentId });
  }
}
