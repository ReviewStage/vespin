import type { HostedServiceOptions } from "./account-call.js";
import { hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import { TERMINAL_RENAMES } from "./terminal-view.js";

export class HostedTerminalClient {
  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  list(agentId: string) {
    return hostedCall(this.#hosted.agents.terminals, { id: agentId }, { as: TERMINAL_RENAMES });
  }

  kill(agentId: string, terminalId: string) {
    return hostedCall(
      this.#hosted.agents.endTerminal,
      { id: agentId, terminal: terminalId },
      { as: TERMINAL_RENAMES },
    );
  }

  output(agentId: string, terminalId: string, at: number | undefined) {
    return hostedCall(
      this.#hosted.agents.runActionOutput,
      { id: agentId, action: terminalId, ...(at === undefined ? undefined : { at: String(at) }) },
      { as: TERMINAL_RENAMES },
    );
  }

  resume(agentId: string) {
    return hostedCall(this.#hosted.agents.sandboxResume, { id: agentId }, { as: TERMINAL_RENAMES });
  }
}
