import { notOnHostYetWords } from "@repo/features/agent-failure-words";
import {
  AGENT_PORTS_WORDS,
  hostedPorts,
  PORTS_LOOK_EVERY_MS,
  portsChipShown,
  type SharedPort,
} from "@repo/features/agent-ports-model";
import { turnUnderWay } from "@repo/features/agent-status";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentSummary,
} from "@repo/features/agent-wire";
import {
  type AgentSharedPortAnswerView,
  PORT_FORWARD_STATE,
  type PortForwardingAnswer,
} from "@repo/features/port-forward-acts";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HOST_CAPABILITY } from "@repo/settings";
import {
  AnchoredPopover,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  ButtonLink,
  CHIP_LOOK,
  Chip,
  ChipName,
  IconButton,
  type MenuPanelDoors,
  MenuSection,
  POPOVER_ALIGN,
  POPOVER_PANEL_LOOK,
  POPOVER_SIDE,
  POPOVER_WIDTH,
  PopoverPanel,
  PortTable,
  PortTableCell,
  type PortTableColumn,
  PortTableRow,
  STATUS_TONE,
  StatusGlyph,
  Tooltip,
} from "@repo/ui";
import { ArrowUpRight, GLYPH, LaptopIcon, LinkIcon, PlugIcon } from "@repo/ui/icons";
import {
  hashKey,
  type QueryClient,
  QueryObserver,
  queryOptions,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { askAct, pressAct, toastActFailure, toastFailure } from "../act.js";
import { appPlatform } from "../app-platform.js";
import { useCopyToast } from "../copy-feedback.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { QUERY_ROOT } from "../query-keys.js";
import { showToast, useToast } from "../toast.js";
import { selectCapability, selectPortForwarding, useAppStateSlice } from "../use-app-state.js";
import { linkPressOf } from "./use-open-link.js";

const OFF: PortForwardingAnswer = { on: false, running: false, ports: [] };

const PLACE = {
  MAC: "mac",
  TEAM: "team",
} as const;

type Place = (typeof PLACE)[keyof typeof PLACE];

const WORDS = {
  ...AGENT_PORTS_WORDS,
  PORT: "Port",
  THIS_MAC: "This Mac",
  TEAM_LINK: "Team link",
  OPEN: "Open",
  FORWARDING_TO: "Forwarding to",
  WAITING: "Nothing is running yet. Ports show here once the agent starts a server.",
  READING: loadingWords("the ports"),
  NOT_READ: readFailedWords("the ports"),
  STOPPED: "Nothing running right now. Ports appear when an agent starts a server.",
  FORWARDING: "Forwarding to this Mac",
  CREATING: "Creating the link",
  STOPPING: "Stopping",
  LINK_COPIED: "Team link copied",
  COPY_AGAIN: "Copy the team link again",
  CREATE_LINK: "Create a link your teammates can open, and copy it",
  NOT_LISTENING: "That port isn't listening in the sandbox anymore.",
  FROM_SANDBOX: "In the agent's sandbox",
} as const;

const MAC_COLUMN: PortTableColumn = {
  key: PLACE.MAC,
  icon: <LaptopIcon />,
  label: WORDS.THIS_MAC,
};

const TEAM_COLUMN: PortTableColumn = {
  key: PLACE.TEAM,
  icon: <LinkIcon />,
  label: WORDS.TEAM_LINK,
};

interface PlugPort {
  readonly port: number;
  readonly localPort: number | undefined;
  readonly label: string | undefined;
  readonly unavailable: boolean;
}

interface PlugPorts {
  readonly ports: readonly PlugPort[];
  readonly read: boolean;
  readonly shared: SharedPort | undefined;
  readonly shareable: boolean;
  readonly none: string;
  readonly share: (port: number) => Promise<string | undefined>;
  readonly unshare: () => Promise<void>;
}

type PlugAgent = Pick<AgentSummary, "id" | "machine" | "status" | "stoppable" | "kind">;

type ForwardAgent = PlugAgent & Pick<AgentSummary, "portsUnavailable" | "mac">;

function localAddress(localPort: number): string {
  return `localhost:${localPort}`;
}

function served(address: string, label: string | undefined): string {
  return label === undefined ? address : `${address} (${label})`;
}

function localHref(localPort: number): string {
  return `http://${localAddress(localPort)}`;
}

function openWeb(href: string): void {
  appPlatform().openWeb(href);
}

function localOf(
  answer: PortForwardingAnswer,
  port: number,
): Pick<PlugPort, "localPort" | "unavailable"> {
  const each = answer.ports.find((candidate) => candidate.port === port);
  const unavailable = each?.state === PORT_FORWARD_STATE.UNAVAILABLE;
  const listens = each !== undefined && !unavailable && each.state !== PORT_FORWARD_STATE.OFF;

  return { localPort: listens ? each.localPort : undefined, unavailable };
}

function notOpened(port: number, unavailable: boolean): void {
  showToast({
    words: unavailable ? `Port ${port} is in use on this Mac.` : WORDS.NOT_LISTENING,
    tone: STATUS_TONE.ATTENTION,
  });
}

async function forwardAndOpen(agentId: string, port: number): Promise<void> {
  const answer = await askAct(ACT_KIND.PORT_FORWARD_SET, { agentId, port, on: true }).catch(
    (cause: unknown) => ({ cause }),
  );

  if ("cause" in answer) {
    toastActFailure({
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.PORT_FORWARD_SET,
      cause: answer.cause,
      about: failureAboutOf({ agentId }),
    });

    return;
  }

  const { localPort, unavailable } = localOf(answer, port);

  if (localPort === undefined) notOpened(port, unavailable);
  else openWeb(localHref(localPort));
}

type UseForwardingResult = {
  cloud: boolean;
  offered: boolean;
  answer: PortForwardingAnswer;
};

function useForwarding(agent: Pick<AgentSummary, "id" | "machine">): UseForwardingResult {
  const capable = useAppStateSlice(selectCapability(HOST_CAPABILITY.PORT_FORWARDS)) === true;
  const forwarding = useAppStateSlice(selectPortForwarding);
  const cloud = agent.machine !== AGENT_MACHINE.DEVICE;

  return {
    cloud,
    offered: capable && cloud,
    answer: forwarding?.agentId === agent.id ? forwarding : OFF,
  };
}

function forwardedPorts(agentId: string, answer: PortForwardingAnswer): PlugPorts {
  const share = async (port: number | null) => {
    const asked = await askAct(ACT_KIND.PORT_SHARE_SET, { agentId, port }).catch(
      (cause: unknown) => ({ cause }),
    );

    if (!("cause" in asked)) return asked.shared?.url;
    toastFailure({
      words: port === null ? WORDS.NOT_UNSHARED : WORDS.NOT_SHARED,
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.PORT_SHARE_SET,
      cause: asked.cause,
      about: failureAboutOf({ agentId }),
    });

    return undefined;
  };

  return {
    ports: answer.ports.map(({ port, label }) => ({ port, label, ...localOf(answer, port) })),
    read: true,
    shared: answer.shared,
    shareable: answer.shareable !== false,
    none: answer.running ? WORDS.WAITING : WORDS.STOPPED,
    share: (port) => share(port),
    unshare: async () => void (await share(null)),
  };
}

function agentPortsQuery(agentId: string, reading: boolean, drawn = reading) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_PORTS, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_PORTS, { agentId }),
    enabled: drawn || reading,
    refetchInterval: reading ? PORTS_LOOK_EVERY_MS : false,
    retry: false,
  });
}

function agentSharedPortQuery(agentId: string, drawn: boolean, reading: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_SHARED_PORT, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_PORT_SHARED, { agentId }),
    enabled: drawn,
    refetchInterval: reading ? PORTS_LOOK_EVERY_MS : false,
    retry: false,
  });
}

async function shareAsked(
  queryClient: QueryClient,
  agentId: string,
  port: number,
): Promise<string | undefined> {
  const { queryKey } = agentSharedPortQuery(agentId, false, false);

  const answer = await askAct(ACT_KIND.AGENTS_PORT_SHARE, { agentId, port }).catch(
    (cause: unknown) => ({ cause }),
  );

  if (!("url" in answer)) {
    toastFailure({
      words: WORDS.NOT_SHARED,
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.AGENTS_PORT_SHARE,
      cause: answer,
      about: failureAboutOf({ agentId }),
    });

    return undefined;
  }

  const linked: AgentSharedPortAnswerView = {
    shared: { port, url: answer.url },
    shareable: true,
  };

  queryClient.setQueryData(queryKey, linked);

  return answer.url;
}

async function unshareAsked(queryClient: QueryClient, agentId: string): Promise<void> {
  const { queryKey } = agentSharedPortQuery(agentId, false, false);

  const answer = await askAct(ACT_KIND.AGENTS_PORT_UNSHARE, { agentId }).catch(
    (cause: unknown) => ({ cause }),
  );

  if ("shared" in answer) queryClient.setQueryData(queryKey, answer);
  else {
    toastFailure({
      words: WORDS.NOT_UNSHARED,
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.AGENTS_PORT_UNSHARE,
      cause: answer,
      about: failureAboutOf({ agentId }),
    });
  }
}

function useSharedPort(
  agentId: string,
  drawn: boolean,
  reading: boolean,
): AgentSharedPortAnswerView | undefined {
  const queryClient = useQueryClient();
  const query = agentSharedPortQuery(agentId, drawn, reading);
  const hash = hashKey(query.queryKey);

  useEffect(() => {
    const observer = new QueryObserver(queryClient, {
      ...agentSharedPortQuery(agentId, drawn, reading),
      notifyOnChangeProps: [],
    });

    return observer.subscribe(() => undefined);
  }, [queryClient, agentId, drawn, reading]);

  const subscribe = useCallback(
    (heard: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.query.queryHash === hash) heard();
      }),
    [queryClient, hash],
  );

  const now = () => queryClient.getQueryData(query.queryKey);

  return useSyncExternalStore(subscribe, now, now);
}

function useHostedPorts(
  agentId: string,
  asked: boolean,
  reading: boolean,
  drawn: boolean,
): PlugPorts {
  const queryClient = useQueryClient();
  const listed = useQuery(agentPortsQuery(agentId, asked && reading, asked && drawn)).data;
  const linked = useSharedPort(agentId, asked, asked && reading);

  const hosted = hostedPorts(listed, linked);
  const read = listed === undefined || "failure" in listed ? undefined : listed;

  return {
    ports: hosted.ports.map(({ port, label }) => ({
      port,
      localPort: undefined,
      label,
      unavailable: false,
    })),
    read: read !== undefined,
    shared: hosted.shared,
    shareable: hosted.shareable,
    none:
      listed === undefined
        ? WORDS.READING
        : read === undefined
          ? WORDS.NOT_READ
          : read.running
            ? WORDS.WAITING
            : WORDS.STOPPED,
    share: (port) => shareAsked(queryClient, agentId, port),
    unshare: () => unshareAsked(queryClient, agentId),
  };
}

type UsePlugPortsResult = {
  cloud: boolean;
  offered: boolean;
  forwarded: boolean;
  view: PlugPorts;
};

function usePlugPorts(agent: PlugAgent, open: boolean, drawn: boolean): UsePlugPortsResult {
  const { cloud, offered, answer } = useForwarding(agent);
  const forwarded = offered && answer.on;
  const manager = agent.kind === AGENT_KIND.MANAGER;
  const reading = open || ((offered || manager) && turnUnderWay(agent));
  const hosted = useHostedPorts(agent.id, cloud && !forwarded, reading, manager && drawn);

  return { cloud, offered, forwarded, view: forwarded ? forwardedPorts(agent.id, answer) : hosted };
}

export function useForwardToast(agent: PlugAgent): void {
  const { offered, view } = usePlugPorts(agent, false, false);
  const toast = useToast();
  const seen = useRef<ReadonlySet<number> | undefined>(undefined);
  useEffect(() => {
    if (!offered || !view.read) return;
    const listed = new Set(view.ports.map(({ port }) => port));
    const had = seen.current;
    seen.current = listed;
    const started = had === undefined ? undefined : view.ports.find(({ port }) => !had.has(port));

    if (started === undefined) return;
    toast({
      tone: STATUS_TONE.COMPLETE,
      glyph: () => <PlugIcon aria-hidden="true" />,
      words:
        started.label === undefined
          ? `Port ${started.port} is listening`
          : `${started.label} is running on ${started.port}`,
      detail: WORDS.FROM_SANDBOX,
      action: {
        label: WORDS.OPEN,
        onPress: () => void forwardAndOpen(agent.id, started.port),
      },
    });
  }, [offered, view, toast, agent.id]);
}

interface Pending {
  readonly port: number;
  readonly place: Place;
}

type PortPresses = readonly [readonly Pending[], Dispatch<SetStateAction<readonly Pending[]>>];

function Lit({
  on,
  label,
  children,
}: {
  on: boolean;
  label: string;
  children: React.ReactNode;
}): React.ReactNode {
  return on ? (
    <StatusGlyph tone={STATUS_TONE.COMPLETE} label={label} hinted={false}>
      {children}
    </StatusGlyph>
  ) : (
    children
  );
}

function openHint(port: PlugPort): string {
  if (port.unavailable) return `Port ${port.port} and the ports near it are in use on this Mac`;

  if (port.localPort === undefined) return `Forward ${port.port} to this Mac and open it`;

  return port.localPort === port.port
    ? `Open ${localAddress(port.localPort)}`
    : `Open ${localAddress(port.localPort)}, since ${port.port} is in use on this Mac`;
}

function shareHint(port: number, shared: SharedPort | undefined): string {
  if (shared === undefined) return WORDS.CREATE_LINK;

  if (shared.port === port) return WORDS.COPY_AGAIN;

  return `Share ${port} instead of ${shared.port}. The link moves, and is copied.`;
}

const PORTS_BODY = "agent-forward-ports max-w-popover-wide p-menu-inset";

function portRows({ ports, shared }: PlugPorts): readonly PlugPort[] {
  if (shared === undefined || ports.some(({ port }) => port === shared.port)) return ports;

  return [
    ...ports,
    { port: shared.port, localPort: undefined, label: undefined, unavailable: false },
  ];
}

function PortsBody({
  agentId,
  offered,
  view,
  presses: [pending, setPending],
}: {
  agentId: string;
  offered: boolean;
  view: PlugPorts;
  presses: PortPresses;
}): React.JSX.Element {
  const copy = useCopyToast();
  const { shared } = view;
  const rows = portRows(view);

  const isPending = (port: number, place: Place) =>
    pending.some((each) => each.port === port && each.place === place);

  const pressing = async (port: number, place: Place, act: () => Promise<void>) => {
    setPending((was) => [...was, { port, place }]);
    await act();
    setPending((was) => was.filter((each) => each.port !== port || each.place !== place));
  };

  const forwardPort = (port: number) =>
    void pressing(port, PLACE.MAC, () => forwardAndOpen(agentId, port));

  const sharePort = (port: number) => {
    if (shared?.port === port) return copy(shared.url, WORDS.LINK_COPIED);
    void pressing(port, PLACE.TEAM, async () => {
      const url = await view.share(port);

      if (url !== undefined) copy(url, WORDS.LINK_COPIED);
    });
  };

  const stopForwarding = (port: number) =>
    void pressing(port, PLACE.MAC, () =>
      pressAct(ACT_KIND.PORT_FORWARD_SET, { agentId, port, on: false }),
    );

  const stopSharing = (port: number) => void pressing(port, PLACE.TEAM, view.unshare);

  const macCell = (port: PlugPort) => {
    const { localPort } = port;
    const on = localPort !== undefined;
    const stoppable = on || port.unavailable;
    const busy = isPending(port.port, PLACE.MAC);

    const glyph = (
      <Lit on={on} label={WORDS.THIS_MAC}>
        <ArrowUpRight />
      </Lit>
    );

    return (
      <PortTableCell
        key={PLACE.MAC}
        stop={
          stoppable ? (
            <Tooltip label={`Stop forwarding ${port.port} to this Mac`}>
              <IconButton
                label={`Stop forwarding ${port.port} to this Mac`}
                icon={<GLYPH.CLOSE />}
                size={BUTTON_SIZE.COMPACT}
                keepFocus
                {...(busy ? { busy: true, busyLabel: WORDS.STOPPING } : {})}
                onClick={() => stopForwarding(port.port)}
              />
            </Tooltip>
          ) : undefined
        }
      >
        <Tooltip label={busy ? WORDS.FORWARDING : openHint(port)}>
          {localPort === undefined ? (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              size={BUTTON_SIZE.COMPACT}
              keepFocus
              icon={glyph}
              {...(busy ? { busy: true, busyLabel: WORDS.FORWARDING } : {})}
              onClick={() => forwardPort(port.port)}
            >
              {WORDS.OPEN}
            </Button>
          ) : (
            <ButtonLink
              variant={BUTTON_VARIANT.OUTLINE}
              size={BUTTON_SIZE.COMPACT}
              icon={glyph}
              href={localHref(localPort)}
              onClick={linkPressOf(openWeb, localHref(localPort))}
            >
              {WORDS.OPEN}
            </ButtonLink>
          )}
        </Tooltip>
      </PortTableCell>
    );
  };

  const teamCell = (port: PlugPort) => {
    const on = shared?.port === port.port;
    const busy = isPending(port.port, PLACE.TEAM);

    return (
      <PortTableCell
        key={PLACE.TEAM}
        stop={
          on ? (
            <Tooltip label={`Stop sharing ${port.port}. The link stops working.`}>
              <IconButton
                label={`Stop sharing ${port.port}`}
                icon={<GLYPH.CLOSE />}
                size={BUTTON_SIZE.COMPACT}
                keepFocus
                {...(busy ? { busy: true, busyLabel: WORDS.STOPPING } : {})}
                onClick={() => stopSharing(port.port)}
              />
            </Tooltip>
          ) : undefined
        }
      >
        <Tooltip label={busy ? WORDS.CREATING : shareHint(port.port, shared)}>
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={BUTTON_SIZE.COMPACT}
            keepFocus
            icon={
              <Lit on={on} label={WORDS.TEAM_LINK}>
                <LinkIcon />
              </Lit>
            }
            {...(busy ? { busy: true, busyLabel: WORDS.CREATING } : {})}
            onClick={() => sharePort(port.port)}
          >
            {WORDS.SHARE}
          </Button>
        </Tooltip>
      </PortTableCell>
    );
  };

  return (
    <PortTable
      label={WORDS.PORTS}
      portLabel={WORDS.PORT}
      columns={[...(offered ? [MAC_COLUMN] : []), ...(view.shareable ? [TEAM_COLUMN] : [])]}
      empty={rows.length === 0 ? view.none : undefined}
    >
      {rows.map((port) => (
        <PortTableRow key={port.port} port={port.port} detail={port.label}>
          {offered ? macCell(port) : null}
          {view.shareable ? teamCell(port) : null}
        </PortTableRow>
      ))}
    </PortTable>
  );
}

function CloudForwardChip({ agent }: { agent: PlugAgent }): React.JSX.Element | null {
  const presses = useState<readonly Pending[]>([]);
  const [open, setOpen] = useState(false);
  const { cloud, offered, forwarded, view } = usePlugPorts(agent, open, true);
  const [kept, setKept] = useState(false);
  const shown = portsChipShown({ manager: agent.kind === AGENT_KIND.MANAGER, open, view });

  if (shown && !kept) setKept(true);
  const popoverId = useId();
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  if (!cloud) return null;

  if (!shown && !kept) return null;

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const { shared } = view;

  const rows = portRows(view);
  const first = view.ports.find((each) => each.localPort !== undefined);
  const lit = forwarded || shared !== undefined;

  const words =
    forwarded && first?.localPort !== undefined
      ? `${WORDS.FORWARDING_TO} ${served(localAddress(first.localPort), first.label)}`
      : shared !== undefined
        ? `${WORDS.SHARING} ${served(String(shared.port), rows.find((each) => each.port === shared.port)?.label)}`
        : WORDS.PORTS;

  const chip = (
    <Chip
      ref={trigger}
      look={CHIP_LOOK.TOOLBAR}
      iconOnly
      aria-label={words === WORDS.PORTS ? words : `${WORDS.PORTS}: ${words}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? popoverId : undefined}
      onClick={() => setOpen(!open)}
    >
      {lit ? (
        <StatusGlyph tone={STATUS_TONE.COMPLETE} label={words}>
          <PlugIcon aria-hidden="true" />
        </StatusGlyph>
      ) : (
        <PlugIcon aria-hidden="true" />
      )}
      <ChipName>{words}</ChipName>
    </Chip>
  );

  return (
    <span className="agent-forward relative inline-flex min-w-0" ref={root}>
      {lit ? chip : <Tooltip label={words}>{chip}</Tooltip>}
      <AnchoredPopover
        open={open}
        align={POPOVER_ALIGN.START}
        side={POPOVER_SIDE.ABOVE}
        width={POPOVER_WIDTH.FIT}
      >
        <PopoverPanel
          open={open}
          id={popoverId}
          look={POPOVER_PANEL_LOOK.MENU}
          title={WORDS.PORTS}
          replayUnmasked
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        >
          <div className={PORTS_BODY}>
            <MenuSection heading={WORDS.PORTS}>
              <PortsBody agentId={agent.id} offered={offered} view={view} presses={presses} />
            </MenuSection>
          </div>
        </PopoverPanel>
      </AnchoredPopover>
    </span>
  );
}

function PortsUnavailableChip({ words }: { words: string }): React.JSX.Element {
  return (
    <Tooltip label={`${WORDS.PORTS}: ${words}`}>
      <Chip look={CHIP_LOOK.TOOLBAR} iconOnly aria-disabled aria-label={`${WORDS.PORTS}: ${words}`}>
        <PlugIcon aria-hidden="true" />
        <ChipName>{words}</ChipName>
      </Chip>
    </Tooltip>
  );
}

export function ForwardChip({
  agent,
  own,
}: {
  agent: ForwardAgent;
  own: boolean;
}): React.JSX.Element | null {
  if (agent.portsUnavailable === true) {
    if (agent.kind === AGENT_KIND.MANAGER) return null;

    return <PortsUnavailableChip words={notOnHostYetWords(own ? agent.mac?.name : undefined)} />;
  }

  return <CloudForwardChip agent={agent} />;
}

function PortsMenuPanel({
  agent,
  presses,
  onBack,
}: {
  agent: PlugAgent;
  presses: PortPresses;
  onBack: () => void;
}): React.JSX.Element {
  const { offered, view } = usePlugPorts(agent, true, true);

  return (
    <PopoverPanel
      open
      id={useId()}
      look={POPOVER_PANEL_LOOK.MENU}
      title={WORDS.PORTS}
      replayUnmasked
      onDismiss={onBack}
      onLeave={() => undefined}
    >
      <div className={PORTS_BODY}>
        <PortsBody agentId={agent.id} offered={offered} view={view} presses={presses} />
      </div>
    </PopoverPanel>
  );
}

const NO_PORTS_AGENT: PlugAgent = {
  id: "",
  machine: AGENT_MACHINE.DEVICE,
  status: AGENT_STATUS.COMPLETED,
  stoppable: false,
};

export function usePortsMenuEntry(
  agent: ForwardAgent | undefined,
  own: boolean,
): MenuEntry | undefined {
  const [pending, setPending] = useState<readonly Pending[]>([]);
  const unavailable = agent?.portsUnavailable === true;
  const read = agent === undefined || unavailable ? NO_PORTS_AGENT : agent;
  const { cloud, view } = usePlugPorts(read, false, true);
  const manager = agent?.kind === AGENT_KIND.MANAGER;
  const shown = cloud && portsChipShown({ manager, open: false, view });
  const macName = own ? agent?.mac?.name : undefined;

  return useMemo(() => {
    const row = { label: WORDS.PORTS, icon: <PlugIcon /> };

    if (unavailable && !manager) {
      return {
        ...row,
        detail: notOnHostYetWords(macName),
        detailMasked: true,
        disabled: true,
        onSelect: () => undefined,
      };
    }

    if (!shown) return undefined;

    return {
      ...row,
      panel: ({ back }: MenuPanelDoors) => (
        <PortsMenuPanel agent={read} presses={[pending, setPending]} onBack={back} />
      ),
    };
  }, [unavailable, manager, macName, shown, read, pending]);
}
