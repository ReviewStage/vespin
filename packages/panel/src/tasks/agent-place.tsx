import {
  AGENT_MACHINE,
  type AgentSummary,
  DEVICE_STANDING,
  type DeviceStanding,
} from "@repo/features/agent-wire";
import { machineName } from "@repo/features/machine-name";
import { sandboxMemoryGb } from "@repo/features/sandbox-size";
import { ROW_SEARCH } from "@repo/features/search-score";
import { offersSandboxReset, RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import {
  ChipName,
  ChipPopover,
  type ChipPopoverFact,
  type ChipPopoverMenu,
  ChipPopoverMenuPanel,
  GAP,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  Inline,
  type MenuPanel,
  type MenuRow,
  POPOVER_WIDTH,
  STATUS_TONE,
  StaticChip,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  useSecond,
  VisuallyHidden,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode, RefObject } from "react";
import { actorName } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useInDemo } from "../demo-invite.js";
import { presenceStanding, useDevicePresence } from "../device-presence.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { MachineValue, type ReachableMachines, useReachableMachines } from "./agent-machines.js";
import {
  SANDBOX_RESET_ROW,
  type SandboxResetDoor,
  useAgentSandboxReset,
} from "./agent-sandbox-reset.js";
import { DeviceGlyph, DeviceStandingGlyph } from "./runs-on.js";
import {
  SANDBOX_STATE_WORDS,
  SandboxStateGlyph,
  SandboxStateWords,
  useSandboxState,
} from "./sandbox-place.js";

const RUNS_ON = "Machine: ";

const STANDING_WORDS = {
  [DEVICE_STANDING.OFFLINE]: RUNS_ON_WORDS.OFFLINE,
  [DEVICE_STANDING.UNKNOWN]: RUNS_ON_WORDS.UNKNOWN,
  [DEVICE_STANDING.SETTING_UP]: RUNS_ON_WORDS.SETTING_UP,
  [DEVICE_STANDING.SETUP_INTERRUPTED]: RUNS_ON_WORDS.SETUP_INTERRUPTED,
  [DEVICE_STANDING.FAILED]: RUNS_ON_WORDS.FAILED,
} as const;

function macWords(name: string, standing: DeviceStanding | undefined): string {
  if (standing === undefined || standing === DEVICE_STANDING.ONLINE) return name;

  if (standing === DEVICE_STANDING.CHECKING) return name;

  return `${name} · ${STANDING_WORDS[standing]}`;
}

const DEVICE_NOTE = "This agent runs on this machine. Set when it was started.";

const PLACE_WORDS = {
  TITLE: "Where this agent works",
  STATUS: "Status",
  CPU: "CPU",
  MEMORY: "Memory",
  RUNS_IN: "Agent runs in",
} as const;

const RUNS_IN_ROW = "runs-in";

function placeMenu(
  runsIn: MenuRow,
  reachable: ReachableMachines | undefined,
  onReset?: () => void,
): ChipPopoverMenu {
  const own = onReset === undefined ? [runsIn] : [runsIn, SANDBOX_RESET_ROW];

  const onPick = (id: string) => {
    if (id === SANDBOX_RESET_ROW.id) onReset?.();
    else reachable?.onPick(id);
  };

  if (reachable === undefined) {
    return {
      rows: own,
      search: ROW_SEARCH,
      noMatch: RUNS_ON_WORDS.NO_MATCH,
      onPick: onReset === undefined ? undefined : onPick,
    };
  }

  return {
    rows: [...own, ...reachable.rows],
    search: ROW_SEARCH,
    noMatch: RUNS_ON_WORDS.NO_MATCH,
    onPick,
    lastLine: reachable.lastLine,
    width: POPOVER_WIDTH.WIDE,
  };
}

function cloudFacts(
  state: ReturnType<typeof useSandboxState>,
  vcpus: number | undefined,
): readonly ChipPopoverFact[] {
  const status: ChipPopoverFact = {
    label: PLACE_WORDS.STATUS,
    icon: <GLYPH.SANDBOX_STATE aria-hidden="true" />,
    value: <SandboxStateWords state={state} />,
  };

  if (vcpus === undefined) return [status];

  return [
    status,
    { label: PLACE_WORDS.CPU, icon: <GLYPH.CPU aria-hidden="true" />, value: `${vcpus} vCPUs` },
    {
      label: PLACE_WORDS.MEMORY,
      icon: <GLYPH.RAM aria-hidden="true" />,
      value: `${sandboxMemoryGb(vcpus)} GB`,
    },
  ];
}

function runsInRow(icon: ReactNode, end: ReactNode): MenuRow {
  return { id: RUNS_IN_ROW, label: PLACE_WORDS.RUNS_IN, icon, end };
}

type PlacedAgent = Pick<
  AgentSummary,
  "id" | "archivedAt" | "mac" | "machine" | "sandbox" | "sandboxVcpus" | "startedBy"
>;

type UseCloudPlaceResult = {
  state: ReturnType<typeof useSandboxState>;
  facts: readonly ChipPopoverFact[];
  menu: ChipPopoverMenu;
};

function useCloudPlace(
  agent: PlacedAgent,
  folds: boolean,
  onReset: () => void,
): UseCloudPlaceResult {
  const state = useSandboxState(agent.sandbox);

  const runsIn = runsInRow(
    <SandboxStateGlyph state={state} />,
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {RUNS_ON_WORDS.CLOUD}
    </Text>,
  );

  const reachable = useReachableMachines(agent.id, folds);
  const inDemo = useInDemo();
  const resets = offersSandboxReset(agent) && !inDemo;

  return {
    state,
    facts: cloudFacts(state, agent.sandboxVcpus),
    menu: placeMenu(runsIn, reachable, resets ? onReset : undefined),
  };
}

function CloudChip({ agent, narrow }: { agent: PlacedAgent; narrow: boolean }): React.JSX.Element {
  const { ask, dialog } = useAgentSandboxReset(agent.id);
  const { state, facts, menu } = useCloudPlace(agent, true, ask);

  return (
    <>
      <ChipPopover
        label={RUNS_ON_WORDS.LABEL}
        glyph={<SandboxStateGlyph state={state} />}
        words={RUNS_ON_WORDS.CLOUD}
        said={SANDBOX_STATE_WORDS[state]}
        iconOnly={narrow}
        title={PLACE_WORDS.TITLE}
        facts={facts}
        menu={menu}
      />
      {dialog}
    </>
  );
}

export function AgentPlace({
  agent,
  narrow = false,
}: {
  agent: PlacedAgent;
  narrow?: boolean;
}): React.JSX.Element | null {
  if (agent.machine !== AGENT_MACHINE.DEVICE) {
    return <CloudChip agent={agent} narrow={narrow} />;
  }

  if (agent.mac === undefined) return null;

  return <MacChip agentId={agent.id} mac={agent.mac} owner={agent.startedBy} narrow={narrow} />;
}

function PlaceChip({
  glyph,
  face,
  words,
  sub,
  note,
  quiet = true,
  reachable,
  narrow,
}: {
  glyph: ReactNode;
  face?: ReactNode;
  words: string;
  sub: ReactNode;
  note: string;
  quiet?: boolean;
  reachable: ReachableMachines | undefined;
  narrow: boolean;
}): React.JSX.Element {
  const runsIn = runsInRow(glyph, <MachineValue name={words} face={face} />);

  const card = (
    <HoverCard>
      <HoverCardHead glyph={glyph} name={words} sub={sub} />
      <HoverCardNote>{note}</HoverCardNote>
    </HoverCard>
  );

  const chipGlyph =
    face === undefined ? (
      glyph
    ) : (
      <>
        {glyph}
        {face}
      </>
    );

  if (reachable !== undefined) {
    return (
      <ChipPopover
        label={RUNS_ON_WORDS.LABEL}
        glyph={chipGlyph}
        words={words}
        wordsReplayMasked
        iconOnly={narrow}
        title={PLACE_WORDS.TITLE}
        facts={[]}
        menu={placeMenu(runsIn, reachable)}
      />
    );
  }

  return (
    <Tooltip label={`${RUNS_ON}${words}`} card={card}>
      <StaticChip tone={quiet ? undefined : STATUS_TONE.ATTENTION} iconOnly={narrow}>
        {chipGlyph}
        <VisuallyHidden>{RUNS_ON}</VisuallyHidden>
        <ChipName>
          <ReplayPrivate>{words}</ReplayPrivate>
        </ChipName>
      </StaticChip>
    </Tooltip>
  );
}

type UseMacPlaceResult = {
  glyph: ReactNode;
  words: string;
  quiet: boolean;
  online: boolean;
  teammate: ReturnType<typeof usePerson> | undefined;
};

function useMacPlace(
  mac: NonNullable<AgentSummary["mac"]>,
  owner: AgentSummary["startedBy"],
): UseMacPlaceResult {
  const presence = useDevicePresence(true);
  const { readerId } = useMemberDirectory();
  const ownerActor = usePerson(owner);
  const thisMac = useThisMac();
  useSecond();
  const standing = presenceStanding(presence, mac.deviceId);

  const quiet =
    standing === undefined ||
    standing === DEVICE_STANDING.ONLINE ||
    standing === DEVICE_STANDING.CHECKING;

  const name = machineName({ deviceId: mac.deviceId, name: mac.name }, [], thisMac);

  const glyph =
    standing === undefined ? (
      <DeviceGlyph device={undefined} />
    ) : (
      <DeviceStandingGlyph device={undefined} standing={standing} hinted={false} />
    );

  const teammate = owner !== undefined && readerId !== undefined && owner.userId !== readerId;

  return {
    glyph,
    words: macWords(name, standing),
    quiet,
    online: standing === DEVICE_STANDING.ONLINE,
    teammate: teammate ? ownerActor : undefined,
  };
}

function ownerFace(teammate: UseMacPlaceResult["teammate"]): ReactNode {
  return teammate === undefined ? undefined : (
    <ActorMark actor={teammate} size={ACTOR_SIZE.INLINE} />
  );
}

function MacChip({
  agentId,
  mac,
  owner,
  narrow,
}: {
  agentId: string;
  mac: NonNullable<AgentSummary["mac"]>;
  owner: AgentSummary["startedBy"];
  narrow: boolean;
}): React.JSX.Element {
  const { glyph, words, quiet, online, teammate } = useMacPlace(mac, owner);
  const reachable = useReachableMachines(agentId);

  return (
    <PlaceChip
      glyph={glyph}
      face={ownerFace(teammate)}
      words={words}
      sub={
        teammate !== undefined ? (
          <Inline gap={GAP.ICON} wrap={false}>
            <ActorMark actor={teammate} size={ACTOR_SIZE.MARK} />
            <ReplayPrivate>{actorName(teammate)}</ReplayPrivate>
          </Inline>
        ) : online ? (
          RUNS_ON_WORDS.ONLINE
        ) : undefined
      }
      note={DEVICE_NOTE}
      quiet={quiet}
      reachable={reachable}
      narrow={narrow}
    />
  );
}

function CloudMenuPanel({
  agent,
  onBack,
  onClose,
  onReset,
}: {
  agent: PlacedAgent;
  onBack: () => void;
  onClose: () => void;
  onReset: () => void;
}): React.JSX.Element {
  const { facts, menu } = useCloudPlace(agent, false, onReset);

  return (
    <ChipPopoverMenuPanel
      title={PLACE_WORDS.TITLE}
      facts={facts}
      menu={menu}
      onBack={onBack}
      onClose={onClose}
    />
  );
}

function MacMenuPanel({
  agentId,
  mac,
  owner,
  onBack,
  onClose,
}: {
  agentId: string;
  mac: NonNullable<AgentSummary["mac"]>;
  owner: AgentSummary["startedBy"];
  onBack: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const { glyph, words, teammate } = useMacPlace(mac, owner);
  const reachable = useReachableMachines(agentId, false);
  const runsIn = runsInRow(glyph, <MachineValue name={words} face={ownerFace(teammate)} />);

  return (
    <ChipPopoverMenuPanel
      title={PLACE_WORDS.TITLE}
      facts={[]}
      menu={placeMenu(runsIn, reachable)}
      onBack={onBack}
      onClose={onClose}
    />
  );
}

function CloudGlyph({ sandbox }: { sandbox: AgentSummary["sandbox"] }): React.JSX.Element {
  return <SandboxStateGlyph state={useSandboxState(sandbox)} />;
}

function MacGlyph({
  mac,
  owner,
}: {
  mac: NonNullable<AgentSummary["mac"]>;
  owner: AgentSummary["startedBy"];
}): ReactNode {
  return useMacPlace(mac, owner).glyph;
}

export function placeMenuPanel(
  agent: PlacedAgent,
  resetDoor: RefObject<SandboxResetDoor | null>,
): MenuPanel | undefined {
  const { mac, startedBy: owner } = agent;

  if (agent.machine !== AGENT_MACHINE.DEVICE) {
    return {
      label: RUNS_ON_WORDS.LABEL,
      icon: <CloudGlyph sandbox={agent.sandbox} />,
      panel: ({ back, close }) => (
        <CloudMenuPanel
          agent={agent}
          onBack={back}
          onClose={close}
          onReset={() => resetDoor.current?.ask()}
        />
      ),
    };
  }

  if (mac === undefined) return undefined;

  return {
    label: RUNS_ON_WORDS.LABEL,
    icon: <MacGlyph mac={mac} owner={owner} />,
    panel: ({ back, close }) => (
      <MacMenuPanel agentId={agent.id} mac={mac} owner={owner} onBack={back} onClose={close} />
    ),
  };
}
