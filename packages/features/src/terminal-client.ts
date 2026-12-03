import type { HostedServiceOptions } from "./account-call.js";
import { hostedCall } from "./hosted-call.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import { TERMINAL_RENAMES } from "./terminal-view.js";
import { TERMINAL_RELAY } from "./terminal-wire.js";

export interface TerminalRelayAsk {
  readonly agentId: string;
  readonly terminalId: string;
  readonly cols: number;
  readonly rows: number;
}

export function terminalRelayAddress(socketOrigin: string, ask: TerminalRelayAsk): string {
  const query = new URLSearchParams({
    [TERMINAL_RELAY.QUERY.AGENT]: ask.agentId,
    [TERMINAL_RELAY.QUERY.TERMINAL]: ask.terminalId,
    [TERMINAL_RELAY.QUERY.COLUMNS]: String(ask.cols),
    [TERMINAL_RELAY.QUERY.ROWS]: String(ask.rows),
  });

  return `${socketOrigin}${TERMINAL_RELAY.PATH}?${query}`;
}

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

  create(agentId: string, title: string | undefined) {
    return hostedCall(
      this.#hosted.agents.openTerminal,
      { params: { id: agentId }, body: title === undefined ? {} : { title } },
      { as: TERMINAL_RENAMES },
    );
  }

  rename(agentId: string, terminalId: string, title: string) {
    return hostedCall(
      this.#hosted.agents.renameTerminal,
      { params: { id: agentId, terminal: terminalId }, body: { title } },
      { as: TERMINAL_RENAMES },
    );
  }

  kill(agentId: string, terminalId: string) {
    return hostedCall(
      this.#hosted.agents.endTerminal,
      { id: agentId, terminal: terminalId },
      { as: TERMINAL_RENAMES },
    );
  }

  resume(agentId: string) {
    return hostedCall(this.#hosted.agents.sandboxResume, { id: agentId }, { as: TERMINAL_RENAMES });
  }
}
