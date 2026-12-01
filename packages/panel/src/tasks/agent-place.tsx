import {
  AGENT_MACHINE,
  type AgentSummary,
  DEVICE_STANDING,
  type DeviceStanding,
} from "@repo/features/agent-wire";
import { machineName } from "@repo/features/machine-name";
import { sandboxMemoryGb } from "@repo/features/sandbox-size";
import { RUNS_ON_WORDS } from "@repo/features/task-agents-model";
import {
  ChipName,
  ChipPopover,
  type ChipPopoverFact,
  type ChipPopoverMenu,
  GAP,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  Inline,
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
import { actorName } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { presenceStanding, useDevicePresence } from "../device-presence.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { MachineValue, type ReachableMachines, useReachableMachines } from "./agent-machines.js";
import { DeviceGlyph, DeviceStandingGlyph } from "./runs-on.js";
import {
  SANDBOX_STATE_WORDS,
  SandboxStateGlyph,
  SandboxStateWords,
  useSandboxState,
} from "./sandbox-place.js";

/**
 * agent-place.tsx -- the chip an agent's message box wears saying where the agent runs: its device by name, or the cloud.
 *
 * It is a start's Runs on chip as the agent keeps it (`runs-on.tsx`): the
 * same toolbar chip, the same glyph by the device's platform, and the same
 * name every list of machines gives it (`machine-name.ts`), This Mac among
 * them, so an agent reads alike before and after it starts.
 *
 * An agent in a sandbox says "Cloud" alone beside the cloud glyph, which
 * wears a dot for where its sandbox stands, and a press opens its popover,
 * "Where this agent works": where it runs, and the machines it may also run
 * commands on (`CloudChip`).
 *
 * An agent on a device names its device, and where it may also run
 * commands on other machines, a press opens the same popover, "Where this
 * agent works", over the same rows (`MacChip`). Where it offers
 * none, it ends in no chevron and takes no press (`StaticChip`), and a
 * rest on it, or a tap under a finger, hangs a card saying where the agent
 * runs and whether the device is online. Either way a reader hears "Runs
 * on:" before its words.
 *
 * While a device has not beaten lately, asleep or with the app closed,
 * judged from how long ago the service says it last beat, the label adds
 * that it is offline ("Charles's MacBook Pro · Offline"), as the Runs on
 * chips do, its glyph in the attention tone, since the agent's messages
 * wait for it to come back. The glyph wears the device's standing dot
 * (`runs-on.tsx`'s `DeviceStandingGlyph`). The beat comes from the window's shared presence
 * read (`device-presence.ts`), so a device that keeps beating never reads
 * offline for want of a read; where that read fails and the beat held is
 * old, the label says it cannot check rather than that the device is away.
 * A device the read does not name is a teammate's, which the window cannot
 * speak for, so its label is its name alone. Nothing is drawn for an agent
 * on a device the service no longer names, since it is neither in the cloud
 * nor anywhere that can be named. In a box too narrow for its words, the
 * chip draws its glyph alone in a square and keeps the words for a reader.
 */

/** What a reader hears before the name, which the glyph says to the eye. */
const RUNS_ON = "Machine: ";

/** What a device the label names is said to be, where it is not simply there. */
const STANDING_WORDS = {
  [DEVICE_STANDING.OFFLINE]: RUNS_ON_WORDS.OFFLINE,
  [DEVICE_STANDING.UNKNOWN]: RUNS_ON_WORDS.UNKNOWN,
  [DEVICE_STANDING.SETTING_UP]: RUNS_ON_WORDS.SETTING_UP,
  [DEVICE_STANDING.FAILED]: RUNS_ON_WORDS.FAILED,
} as const;

/** The label's words, by where the device stands. */
function macWords(name: string, standing: DeviceStanding | undefined): string {
  if (standing === undefined || standing === DEVICE_STANDING.ONLINE) return name;

  if (standing === DEVICE_STANDING.CHECKING) return name;

  return `${name} · ${STANDING_WORDS[standing]}`;
}

/** What the card says under its head of an agent on a device. */
const DEVICE_NOTE = "This agent runs on this machine. Set when it was started.";

/** What a place chip's popover says: its title, its facts' labels, and its rows' labels. */
const PLACE_WORDS = {
  TITLE: "Where this agent works",
  STATUS: "Status",
  CPU: "CPU",
  MEMORY: "Memory",
  RUNS_IN: "Agent runs in",
} as const;

/** The Agent runs in row's id, which no place's id is. */
const RUNS_IN_ROW = "runs-in";

/**
 * The place popover's rows: the Agent runs in row, then the machines the
 * agent may also run commands on, where it may reach any
 * (`useReachableMachines`), under their heading and over the line that says
 * what a pick does, the popover standing wide to give the machines' names
 * and uses room.
 */
function placeMenu(runsIn: MenuRow, reachable: ReachableMachines | undefined): ChipPopoverMenu {
  if (reachable === undefined) return { rows: [runsIn], noMatch: RUNS_ON_WORDS.NO_MATCH };

  return {
    rows: [runsIn, ...reachable.rows],
    noMatch: RUNS_ON_WORDS.NO_MATCH,
    onPick: reachable.onPick,
    lastLine: reachable.lastLine,
    width: POPOVER_WIDTH.WIDE,
  };
}

/** A cloud agent's facts: its sandbox's state, and where the service says it, its size. */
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

/** The Agent runs in row: where the agent runs, its glyph wearing its dot and its name at its end. */
function runsInRow(icon: ReactNode, end: ReactNode): MenuRow {
  return { id: RUNS_IN_ROW, label: PLACE_WORDS.RUNS_IN, icon, end };
}

/**
 * A cloud agent's chip: the cloud glyph wearing its sandbox's dot, neutral
 * while off, starting while it boots, and complete while it runs
 * (`sandbox-place.tsx`), beside "Cloud" alone, the state said to a reader
 * and in the popover, never in a hint on the chip. A press opens its
 * popover (`@repo/ui`'s `ChipPopover`), headed "Where this agent works":
 * the sandbox's Status, CPU, and Memory, then Agent runs in, its glyph
 * wearing its dot and its name at the row's end (`runsInRow`), and under
 * it the machines the agent may also run commands on (`placeMenu`).
 */
function CloudChip({
  agentId,
  sandbox,
  vcpus,
  narrow,
}: {
  agentId: string;
  sandbox: AgentSummary["sandbox"];
  /** The vCPUs its sandbox opens with, which the popover names with their memory; none from a service older than it. */
  vcpus: number | undefined;
  narrow: boolean;
}): React.JSX.Element {
  const state = useSandboxState(sandbox);

  const runsIn = runsInRow(
    <SandboxStateGlyph state={state} />,
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      {RUNS_ON_WORDS.CLOUD}
    </Text>,
  );

  const reachable = useReachableMachines(agentId);

  return (
    <ChipPopover
      label={RUNS_ON_WORDS.LABEL}
      glyph={<SandboxStateGlyph state={state} />}
      words={RUNS_ON_WORDS.CLOUD}
      said={SANDBOX_STATE_WORDS[state]}
      iconOnly={narrow}
      title={PLACE_WORDS.TITLE}
      facts={cloudFacts(state, vcpus)}
      menu={placeMenu(runsIn, reachable)}
    />
  );
}

export function AgentPlace({
  agent,
  narrow = false,
}: {
  agent: Pick<AgentSummary, "id" | "mac" | "machine" | "sandbox" | "sandboxVcpus" | "startedBy">;
  /** Whether the box is too narrow for the chip's words, so it draws its glyph alone. */
  narrow?: boolean;
}): React.JSX.Element | null {
  if (agent.machine !== AGENT_MACHINE.DEVICE) {
    return (
      <CloudChip
        agentId={agent.id}
        sandbox={agent.sandbox}
        vcpus={agent.sandboxVcpus}
        narrow={narrow}
      />
    );
  }

  if (agent.mac === undefined) return null;

  return <MacChip agentId={agent.id} mac={agent.mac} owner={agent.startedBy} narrow={narrow} />;
}

/**
 * The chip of an agent on a device: where it may also run commands on
 * other machines (`agent-machines.tsx`), a press opens its popover, headed "Where this agent works" as the Cloud chip's
 * is, with no facts, since the Agent runs in row's dot says whether the
 * device is online; otherwise the static chip and its card, the glyph, the
 * words a reader hears after "Machine:", and the card's head and note.
 * Note that an offline device keeps no attention tone on the popover's
 * chip, since a control takes none; its words still say it is offline.
 */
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
  /** A teammate's face beside the chip's glyph, where the machine is theirs; none on the card, whose head names the machine alone. */
  face?: ReactNode;
  words: string;
  /** The card's line under its head: whose machine it is where it is a teammate's, else whether it is online. */
  sub: ReactNode;
  note: string;
  quiet?: boolean;
  /** The machines the agent may also run commands on, where it may reach any. */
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

  // Note that the face stands beside the glyph as a sibling, so the chip sizes the glyph as it sizes every other.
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
        <ChipName>{words}</ChipName>
      </StaticChip>
    </Tooltip>
  );
}

/** The chip of an agent on a device, held against the window's clock, so a Mac that goes quiet reads offline without another read. */
function MacChip({
  agentId,
  mac,
  owner,
  narrow,
}: {
  agentId: string;
  mac: NonNullable<AgentSummary["mac"]>;
  /** Whose machine it is: the agent's starter, since an agent runs on its starter's own machine. */
  owner: AgentSummary["startedBy"];
  narrow: boolean;
}): React.JSX.Element {
  const presence = useDevicePresence(true);
  const { readerId } = useMemberDirectory();
  const ownerActor = usePerson(owner);
  const thisMac = useThisMac();
  const reachable = useReachableMachines(agentId);
  // Note that the clock only redraws the label as a beat ages, since the standing is read off the book's own monotonic clock.
  useSecond();
  const standing = presenceStanding(presence, mac.deviceId);

  const quiet =
    standing === undefined ||
    standing === DEVICE_STANDING.ONLINE ||
    standing === DEVICE_STANDING.CHECKING;

  const name = machineName({ deviceId: mac.deviceId, name: mac.name }, [], thisMac);

  // Note that the glyph names no platform, because the agent's own record names none.
  const glyph =
    standing === undefined ? (
      <DeviceGlyph device={undefined} />
    ) : (
      <DeviceStandingGlyph device={undefined} standing={standing} hinted={false} />
    );

  // Note that a teammate's machine wears its owner's face beside its glyph, as a machine of theirs does in the machine list; the reader's own needs no saying whose it is.
  const teammate = owner !== undefined && readerId !== undefined && owner.userId !== readerId;

  return (
    <PlaceChip
      glyph={glyph}
      face={teammate ? <ActorMark actor={ownerActor} size={ACTOR_SIZE.INLINE} /> : undefined}
      words={macWords(name, standing)}
      sub={
        teammate ? (
          <Inline gap={GAP.ICON} wrap={false}>
            <ActorMark actor={ownerActor} size={ACTOR_SIZE.MARK} />
            <ReplayWords masked>{actorName(ownerActor)}</ReplayWords>
          </Inline>
        ) : standing === DEVICE_STANDING.ONLINE ? (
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
