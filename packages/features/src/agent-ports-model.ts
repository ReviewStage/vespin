import type { AgentPortsAnswerView, AgentSharedPortAnswerView } from "./port-forward-acts.js";

export const AGENT_PORTS_WORDS = {
  PORTS: "Ports",
  SHARING: "Sharing",
  WAITING: "Waiting for a port to listen",
  READING: "Looking for ports",
  NOT_READ: "Couldn't read the ports",
  LINK_NOT_READ: "Couldn't read the shared link",
  STOPPED: "Sandbox not running",
  SHARE: "Share",
  OPEN_LINK: "Open link",
  COPY_LINK: "Copy link",
  STOP_SHARING: "Stop sharing",
  NOT_SHARED: "Couldn't share this port.",
  NOT_UNSHARED: "Couldn't stop sharing this port.",
} as const;

export const PORTS_LOOK_EVERY_MS = 3_000;

interface ListedPort {
  readonly port: number;
  readonly label: string | undefined;
}

export interface SharedPort {
  readonly port: number;
  readonly url: string;
}

export interface HostedPorts {
  readonly ports: readonly ListedPort[];
  readonly shared: SharedPort | undefined;
  readonly linkRead: boolean;
  readonly linkFailed: boolean;
  readonly shareable: boolean;
  readonly none: string;
}

export function hostedPorts(
  listed: AgentPortsAnswerView | undefined,
  linked: AgentSharedPortAnswerView | undefined,
): HostedPorts {
  const read = listed === undefined || "failure" in listed ? undefined : listed;
  const labels = new Map((read?.labels ?? []).map(({ port, label }) => [port, label]));

  return {
    ports: (read?.ports ?? []).map((port) => ({ port, label: labels.get(port) })),
    shared: linked === undefined || "failure" in linked ? undefined : (linked.shared ?? undefined),
    linkRead: linked !== undefined && !("failure" in linked),
    linkFailed: linked !== undefined && "failure" in linked,
    shareable: linked !== undefined && !("failure" in linked) && linked.shareable !== false,
    none:
      listed === undefined
        ? AGENT_PORTS_WORDS.READING
        : read === undefined
          ? AGENT_PORTS_WORDS.NOT_READ
          : read.running
            ? AGENT_PORTS_WORDS.WAITING
            : AGENT_PORTS_WORDS.STOPPED,
  };
}

export const PORT_ACT = {
  SHARE: "share",
  OPEN_LINK: "open-link",
  COPY_LINK: "copy-link",
  STOP_SHARING: "stop-sharing",
} as const;

export type PortAct = (typeof PORT_ACT)[keyof typeof PORT_ACT];

export interface PortRow extends ListedPort {
  readonly url: string | undefined;
  readonly acts: readonly PortAct[];
}

const SHARED_ACTS: readonly PortAct[] = [
  PORT_ACT.OPEN_LINK,
  PORT_ACT.COPY_LINK,
  PORT_ACT.STOP_SHARING,
];

export function portRows(
  view: Pick<HostedPorts, "ports" | "shared" | "linkRead" | "shareable">,
): readonly PortRow[] {
  const { shared } = view;
  const shareable = shared === undefined && view.linkRead && view.shareable;

  const rows = view.ports.map(({ port, label }): PortRow => {
    if (shared?.port === port) return { port, label, url: shared.url, acts: SHARED_ACTS };

    return { port, label, url: undefined, acts: shareable ? [PORT_ACT.SHARE] : [] };
  });

  if (shared === undefined || view.ports.some(({ port }) => port === shared.port)) return rows;

  return [...rows, { port: shared.port, label: undefined, url: shared.url, acts: SHARED_ACTS }];
}

export function portsChipShown({
  manager,
  open,
  view,
}: {
  manager: boolean;
  open: boolean;
  view: Pick<HostedPorts, "ports" | "shared">;
}): boolean {
  return !manager || open || view.ports.length > 0 || view.shared !== undefined;
}
