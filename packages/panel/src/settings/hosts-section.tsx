import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import type { HostLine } from "@repo/features/host-live";
import { HOST_UNINSTALL_COMMAND, hostInstallCommand } from "@repo/features/host-wire";
import type { MachineLine } from "@repo/features/machine-live";
import { isThisMac, type ListedMachine, machineName, THIS_MAC } from "@repo/features/machine-name";
import {
  type HostStanding,
  MACHINE_STANDING_WORDS,
  MACHINES_WORDS,
  removeMachineQuestion,
} from "@repo/features/machines-settings-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  ACT_UNREACHED_WORDS,
  readFailedWords,
  readingWords,
  SIGNED_OUT_WORDS,
} from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  ANNOUNCE,
  BUTTON_VARIANT,
  Button,
  Checkbox,
  CONFIRM_LOSS,
  COPY_FIELD_PROMPT,
  COPY_FIELD_WIDTH,
  ConfirmDialog,
  CopyField,
  type DialogConfirm,
  ExternalIcon,
  OutsideSteps,
  Reveal,
  RunAgentsIcon,
  SETTINGS_ROW_INDENT,
  SETTINGS_ROW_STATE,
  SETTINGS_SKELETON_CONTROL,
  SettingsBlock,
  SettingsLine,
  SettingsRow,
  SettingsRowActSlot,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsFold,
  SettingsRowsSkeleton,
  SettingsSection,
  STATUS_TONE,
  STEP_STATE,
  Step,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useAnnounce,
  useConfirmDialog,
  useSecond,
} from "@repo/ui";
import { LANDED, land } from "@repo/ui/landed";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { type PresenceBook, presenceStanding, useDevicePresence } from "../device-presence.js";
import { confirmFailure } from "../failure-report.js";
import { focusSeek } from "../focus-seek.js";
import { hostsQuery, hostsRetryMutation } from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { type MachineLanding, useSettingsMachineLanding } from "../places/routed-exits.js";
import { showToast } from "../toast.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { HostConnectDialog, useHostConnect } from "./host-connect-dialog.js";
import { useInstantAccountWrites, useRefusalToast } from "./instant-writes.js";
import {
  CommandMachineRow,
  DefaultMachineRow,
  MachineAgentRows,
  machineAgentFacts,
  machineListedOf,
  useMachineRemove,
  useMachineSettings,
} from "./machine-settings-section.js";
import { type MachineAgentFacts, MachineMark, MachineStandingLine } from "./machine-standing.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

/**
 * hosts-section.tsx -- Settings › Hosts: the member's own machines that run their local agents, Linux servers and Macs alike, and Add a host, which shows the install command and names each host it adds as it joins.
 *
 * The page is drawn as its siblings that connect something are, the MCP
 * page above all: a titled list of what is connected, and a titled step that
 * connects one more, its command in the copy field every command on these
 * pages stands in. An account with no host yet is led to add one, so the
 * step stands first until a host does.
 *
 * A machine is any device of the member's enrolled with a secret of its own
 * (`@repo/features/host-wire`): a Linux server or a Mac that ran the install
 * command, or a Mac its desktop enrolled. The list names each as every list
 * of machines does (`machine-name.ts`), This Mac among them, leads with its
 * platform's glyph as Runs on does (`DeviceGlyph`), and says what it is by
 * its platform (`DEVICE_PLATFORM_NAME`) after Online, Offline, or Updating…
 * while its update runs, held against the window's own clock as a Mac's
 * label is, and no standing while it cannot be told yet. A host that joined
 * while the page stands reads Setting up… rather than Offline until its
 * first beat, since it has not gone anywhere. Nothing else: a host restarts
 * and sets itself up again by itself, and one below the service's floor is
 * refused and reads offline. Remove, in the row's ⋯ as an integration's
 * Disconnect is, refuses that machine at once, after asking; the host
 * removes itself from the machine as it hears so, at once or, for one that
 * reads offline, once it is online again, and for that one the question
 * also shows the command that removes it by hand, in case it never is. A
 * host removed on its machine by `vespin-host uninstall` leaves the list by
 * itself. Adding takes a Linux server and a Mac alike, through one command.
 *
 * In the desktop app, This Mac always stands first, drawn as every machine
 * is, with Run agents on this Mac first among its own settings under it: a
 * switch that reads whether this Mac's host stands
 * (`AppThisMacHost.enrolled`), which turning on enrolls and turning off
 * removes, after asking, since that takes the host and its agents' folders
 * off this Mac. While on, its row says the host's standing, and setting up
 * until the service lists it. A Mac removed from anywhere else reads off,
 * since nothing enrolls it again unasked. A Mac whose host is another
 * account's says so where turning it on or off is refused. A browser tab has no This
 * Mac, so it draws none.
 *
 * Above the list stands the member's default machine, where agents' calls go
 * that name none (`DefaultMachineRow`), and under each machine stands what
 * agents may do on it, a host or a Mac that only runs the app alike
 * (`machine-settings-section.tsx`).
 *
 * The list is the host's (`LIVE_READ.HOSTS`): followed live while the page
 * stands and a while after, so a host joining, leaving, renamed, or moving
 * through an update draws as the service carries it, with no read of the
 * page's own, and a removal draws the host gone the moment it is asked.
 *
 * Add a host shows the install command, public and the same for every
 * member, which pairs a box with a code the member approves. A host the
 * list holds that its first read for the account did not is one that just
 * joined: its row lights once as it lands, and the step says it is
 * connected, as Connect an agent says of an agent. A host so named is
 * approved, since the service lists no box before its approve. A pairing's
 * link opened in this window stands its dialog over the page
 * (`host-connect-dialog.tsx`), and once Connect makes the host the list
 * carries it.
 */

const WORDS = {
  NONE: MACHINES_WORDS.NONE,
  INSTALL_LABEL: "Run this on a Mac or Linux server",
  APPROVE: "Open the link it prints, and approve its code",
  LOGGED_IN: "A Mac runs your agents only while its user is logged in.",
  INSTALL_FIELD: "Install command",
  WAITING: "Waiting for a machine to connect",
  CONNECTED: "is connected.",
} as const;

/** The row that stands while the machines are read: a machine with its ⋯. */
const HOSTS_SKELETON: readonly SettingsRowSkeletonLayout[] = [
  { described: true, controls: [], end: [SETTINGS_SKELETON_CONTROL.MORE] },
];

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

/** A call that got no answer, said in the dialog that asked. */
const UNREACHED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: ACT_UNREACHED_WORDS,
};

/** A remove the service answered with a refusal, said in the dialog that asked. */
const REMOVE_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: MACHINES_WORDS.REMOVE_FAILED,
};

/** Turning This Mac on or off where its host is another account's, which only that account, or an uninstall on this Mac, removes. */
const ANOTHER_ACCOUNTS_WORDS = `This Mac's host belongs to another ${PRODUCT_NAME} account. Remove it from that account, or run vespin-host uninstall --keep-agents.`;

const ANOTHER_ACCOUNTS: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: ANOTHER_ACCOUNTS_WORDS,
};

/** Turning This Mac off, refused by the service, said in the dialog that asked. */
const TURN_OFF_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: "Could not turn off this Mac. Try again.",
};

/** A host as the list of machines names it (`machineName`). */
function machineOf(host: HostLine): ListedMachine {
  return { deviceId: host.id, name: host.name, machineId: host.machineId, model: host.model };
}

/**
 * Where a host stands, as every surface reads the host
 * (`presenceStanding`): setting up for a host that just joined and is not
 * read yet, offline for one the read does not name, though it is the
 * account's own, and none while its standing cannot be told.
 */
function standingOf(host: HostLine, book: PresenceBook, joined: boolean): HostStanding | undefined {
  const standing =
    presenceStanding(book, host.id) ??
    (joined ? DEVICE_STANDING.SETTING_UP : DEVICE_STANDING.OFFLINE);

  return standing === DEVICE_STANDING.UNKNOWN || standing === DEVICE_STANDING.CHECKING
    ? undefined
    : standing;
}

/** A host's line under its name: a standing that asks something of the member first, then what it is and what it lets agents do (`MachineStandingLine`). */
function StandingLine({
  host,
  book,
  joined,
  runsAgents,
  facts,
}: {
  host: HostLine;
  book: PresenceBook;
  /** Whether the host joined while the page stands. */
  joined: boolean;
  /** Whether it says it can run agents, which every standing host can. */
  runsAgents: boolean;
  /** What it lets agents do (`machineAgentFacts`). */
  facts: MachineAgentFacts | undefined;
}): React.JSX.Element {
  return (
    <MachineStandingLine
      standing={standingOf(host, book, joined)}
      platform={host.platform}
      runsAgents={runsAgents}
      facts={facts}
    />
  );
}

/** What This Mac's switch is called, and what it says while off. */
const THIS_MAC_WORDS = {
  SWITCH: "Run agents on this Mac",
  ON: "Agents run here only when you pick This Mac as you start them.",
  OFF: "Turn on to run agents here when you pick This Mac as you start them. Agents already started stay where they are.",
  TURN_ON_FAILED: "Could not turn on this Mac. Try again.",
  NEEDS_APPROVAL: `macOS won't run agents on this Mac until you allow ${PRODUCT_NAME} in System Settings › General › Login Items.`,
  OPEN_LOGIN_ITEMS: "Open Login Items",
  WONT_START: "Won't start",
  WONT_START_DETAIL: `Agents can't run here, because the host quits as soon as it starts. Updating ${PRODUCT_NAME} may fix it.`,
  STILL_LISTED: `This Mac is off, but ${PRODUCT_NAME} couldn't remove it from your machines. Remove it from the list below.`,
  FOLDER_LEFT: "This Mac is off, but an agent's folder couldn't be deleted.",
} as const;

/** What turning This Mac off asks first: it takes the host off this Mac, and its agents' folders where the member leaves that checked. */
const THIS_MAC_OFF = {
  title: "Turn off agents on this Mac?",
  body: `This Mac stops running your agents, and any agent running here stops. Their tasks and transcripts stay in ${PRODUCT_NAME}.`,
  verb: "Turn off",
  running: "Turning off",
} as const;

type DeleteFoldersWordsResult = { readonly label: string; readonly detail: string };

/** The choice turning This Mac off offers where its host made agents' folders: delete them, or keep them in `~/.vespin/agents`. */
function deleteFoldersWords(count: number): DeleteFoldersWordsResult {
  return {
    label: `Delete its agents' ${count === 1 ? "folder" : `${count} folders`} in ~/.vespin/agents`,
    detail: "Work in them that wasn't pushed goes with them.",
  };
}

/** One machine's row: its mark, what it is called, whether it is online and what it is, and its ⋯ holding Remove. */
function HostRow({
  host,
  label,
  book,
  joined,
  facts,
  chevron,
  onRemove,
  locked,
}: {
  host: HostLine;
  /** What the list calls the machine (`machineName`). */
  label: string;
  book: PresenceBook;
  /** What it lets agents do (`machineAgentFacts`). */
  facts: MachineAgentFacts | undefined;
  /** The chevron of its settings' fold, before its ⋯. */
  chevron: React.ReactNode;
  /** Whether the host joined while the page stands, which lights its row once. */
  joined: boolean;
  /** Asks the section's Remove question of this machine. */
  onRemove: () => void;
  /** Whether a removal is out, which every Remove waits out. */
  locked: boolean;
}): React.JSX.Element {
  return (
    <MenuRow
      thing={label}
      actions={[
        {
          label: MACHINES_WORDS.REMOVE,
          danger: true,
          disabled: locked,
          onSelect: onRemove,
        },
      ]}
      row={{
        leading: <MachineMark platform={host.platform} standing={standingOf(host, book, joined)} />,
        label: <ReplayMask>{label}</ReplayMask>,
        description: (
          <StandingLine host={host} book={book} joined={joined} runsAgents facts={facts} />
        ),
        landed: joined,
        control: chevron,
      }}
    />
  );
}

/**
 * This Mac's row in the desktop app, drawn as every machine's row is: its
 * mark, This Mac, and its line, with its settings folded under it. While its
 * host stands the line says so (Can run agents), or what its host says
 * instead: setting up until the service lists it, failed while the app
 * cannot start its host, won't start while its host dies each time launchd
 * starts it. While off it says only what the machine lets cloud agents do,
 * since commands and computer use reach it either way. It has no ⋯, since
 * This Mac is never removed from here, so it keeps that room after its
 * chevron, which then stands where every other row's does.
 */
function ThisMacRow({
  host,
  machine,
  book,
  on,
  needsApproval,
  setupFailed,
  wontStart,
  facts,
  chevron,
}: {
  /** What it lets agents do (`machineAgentFacts`). */
  facts: MachineAgentFacts | undefined;
  /** The chevron of its settings' fold, before the room of the ⋯ it lacks. */
  chevron: React.ReactNode;
  /** This Mac as the service lists it among hosts; none before it does. */
  host: HostLine | undefined;
  /** This Mac as the machines read holds it; none where its app never joined. */
  machine: MachineLine | undefined;
  book: PresenceBook;
  on: boolean;
  /** Whether macOS holds its host until the member allows the app in Login Items. */
  needsApproval: boolean;
  /** Whether the app could not start its host, and is trying again. */
  setupFailed: boolean;
  /** Whether its host dies each time launchd starts it. */
  wontStart: boolean;
}): React.JSX.Element {
  const { mutate: openLoginItems } = useMutation(pressMutation(ACT_KIND.LOGIN_ITEMS_OPEN_SETTINGS));
  // Note that a reader is told at once where this Mac's host could not be started, as the row turns to Failed or Won't start.
  useAnnounce(
    ANNOUNCE.ALERT,
    !on
      ? ""
      : setupFailed
        ? `${THIS_MAC} ${MACHINE_STANDING_WORDS[DEVICE_STANDING.FAILED]}`
        : wontStart
          ? `${THIS_MAC} ${THIS_MAC_WORDS.WONT_START}`
          : "",
  );

  // Note that off, This Mac still takes cloud agents' commands while its app listens, so its dot says that.
  const listening =
    machine === undefined
      ? undefined
      : machine.listening
        ? DEVICE_STANDING.ONLINE
        : DEVICE_STANDING.OFFLINE;

  const description = !on ? (
    <MachineStandingLine standing={undefined} platform={DEVICE_PLATFORM.DARWIN} facts={facts} />
  ) : setupFailed ? (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
      {MACHINE_STANDING_WORDS[DEVICE_STANDING.FAILED]}
    </SettingsRowStateLine>
  ) : wontStart ? (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
      {THIS_MAC_WORDS.WONT_START}
    </SettingsRowStateLine>
  ) : host === undefined ? (
    <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN}>
      {MACHINE_STANDING_WORDS[DEVICE_STANDING.SETTING_UP]}
    </SettingsRowStateLine>
  ) : (
    <StandingLine host={host} book={book} joined={true} runsAgents facts={facts} />
  );

  // Note that the dot on the glyph says online or offline only once the host stands, or off, whether the app listens; the line says setting up and failed.
  const standing = !on
    ? listening
    : !setupFailed && host !== undefined
      ? standingOf(host, book, true)
      : undefined;

  return (
    <>
      <MenuRow
        thing={THIS_MAC}
        actions={[]}
        row={{
          leading: <MachineMark platform={DEVICE_PLATFORM.DARWIN} standing={standing} />,
          label: <ReplayUnmask>{THIS_MAC}</ReplayUnmask>,
          description,
          control: chevron,
          end: <SettingsRowActSlot />,
        }}
      />
      {/* Note that a host that dies as it starts says nothing itself, so the row says why agents can't run here. */}
      <Reveal shown={on && wontStart && !setupFailed}>
        <SettingsRow
          label={null}
          description={
            <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
              {THIS_MAC_WORDS.WONT_START_DETAIL}
            </SettingsRowStateLine>
          }
        />
      </Reveal>
      {/* Note that macOS holds a registered agent until the member allows it, and only System Settings can, so the line opens it there. */}
      <Reveal shown={on && needsApproval}>
        <SettingsRow
          label={null}
          description={
            <SettingsRowStateLine state={SETTINGS_ROW_STATE.ATTENTION}>
              {THIS_MAC_WORDS.NEEDS_APPROVAL}
            </SettingsRowStateLine>
          }
        >
          {() => (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              icon={<ExternalIcon />}
              onClick={() => openLoginItems()}
            >
              {THIS_MAC_WORDS.OPEN_LOGIN_ITEMS}
            </Button>
          )}
        </SettingsRow>
      </Reveal>
    </>
  );
}

/**
 * Run agents on this Mac, first among This Mac's own settings: a switch that
 * reads whether this Mac's host stands, which turning on enrolls and starts
 * and turning off removes, after asking. Its line says what it does in either
 * state, since agents run here only where their start picks This Mac.
 */
function ThisMacAgentsRow({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
}): React.JSX.Element {
  return (
    <SwitchRow
      indent={SETTINGS_ROW_INDENT.MARK}
      leading={
        <SettingsRowMark>
          <RunAgentsIcon />
        </SettingsRowMark>
      }
      label={THIS_MAC_WORDS.SWITCH}
      labelReplayUnmasked
      detail={on ? THIS_MAC_WORDS.ON : THIS_MAC_WORDS.OFF}
      checked={on}
      onChange={onChange}
    />
  );
}

/** The machine Remove was asked of, by the account it was asked under, what the list called it then, and whether it read offline. */
interface RemoveAsked {
  readonly accountId: string | undefined;
  readonly host: HostLine;
  readonly label: string;
  readonly offline: boolean;
}

/** Remove's question over the machine it was asked of, which removes itself from the machine once it hears so, and for one that reads offline the command that removes it by hand. */
function RemoveHostDialog({
  asked,
  confirm,
}: {
  asked: RemoveAsked | undefined;
  confirm: DialogConfirm;
}): React.JSX.Element {
  return (
    <ConfirmDialog
      open
      confirm={confirm}
      question={{
        ...removeMachineQuestion(asked?.label ?? ""),
        loss: CONFIRM_LOSS.IRREVERSIBLE,
        replayUnmasked: true,
        titleReplayMasked: true,
      }}
    >
      {asked?.offline === true ? (
        <>
          <Text tone={TEXT_TONE.MUTED}>{MACHINES_WORDS.REMOVED_OFFLINE}</Text>
          <CopyField
            label={MACHINES_WORDS.UNINSTALL_FIELD}
            value={HOST_UNINSTALL_COMMAND}
            what="command"
            copy={copyThroughShell}
            width={COPY_FIELD_WIDTH.FULL}
            prompt={COPY_FIELD_PROMPT.SHELL}
          />
        </>
      ) : null}
    </ConfirmDialog>
  );
}

/**
 * Add a host: the install command, then the link it prints, as steps, and
 * under them the wait for a host to join, until one has: then the host that
 * joined, which a reader is told of as it does.
 */
function AddHostSection({
  installScriptUrl,
  joined,
}: {
  installScriptUrl: string;
  /** What the list calls the host that joined last while the page stands; none before one has. */
  joined: string | undefined;
}): React.JSX.Element {
  useAnnounce(ANNOUNCE.POLITE, joined === undefined ? "" : `${joined} ${WORDS.CONNECTED}`);

  return (
    <SettingsSection {...settingsSectionHead(SECTION.ADD_HOSTS)}>
      <SettingsBlock>
        <OutsideSteps waiting={joined === undefined ? WORDS.WAITING : undefined}>
          <Step number={1} title={WORDS.INSTALL_LABEL} state={STEP_STATE.CURRENT}>
            <CopyField
              label={WORDS.INSTALL_FIELD}
              value={hostInstallCommand(installScriptUrl)}
              what="command"
              copy={copyThroughShell}
              width={COPY_FIELD_WIDTH.FULL}
              prompt={COPY_FIELD_PROMPT.SHELL}
            />
          </Step>
          <Step number={2} title={WORDS.APPROVE} state={STEP_STATE.CURRENT}>
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {WORDS.LOGGED_IN}
            </Text>
          </Step>
        </OutsideSteps>
      </SettingsBlock>
      {joined === undefined ? null : (
        <SettingsLine>
          <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN}>
            <ReplayMask>{joined}</ReplayMask> {WORDS.CONNECTED}
          </SettingsRowStateLine>
        </SettingsLine>
      )}
    </SettingsSection>
  );
}

/** The id a machine's rows wear on Machines, which a landing finds them by. */
function machineRowsId(machineId: string): string {
  return `settings-machine-${machineId}`;
}

/**
 * Takes the view to the machine Machines was opened at and lights its rows,
 * once each time it is asked for (`MachineLanding.ask`), as soon as the list
 * draws it; a machine the list holds not is given up on quietly, the page
 * standing as it opened. Its fold opens on the same ask (`SettingsRowsFold`'s
 * `opened`).
 */
function useMachineLanding(landing: MachineLanding | undefined, drawn: boolean): void {
  const landed = useRef<number | undefined>(undefined);
  const machineId = landing?.machineId;
  const ask = landing?.ask;

  useEffect(() => {
    if (!drawn || machineId === undefined || landed.current === ask) return undefined;
    landed.current = ask;

    return focusSeek({
      find: () => document.getElementById(machineRowsId(machineId)),
      act: (rows) => {
        rows.scrollIntoView({ block: "start" });
        land(rows, LANDED.WITHIN);
      },
    });
  }, [drawn, machineId, ask]);
}

/** The Hosts page: the member's machines as the host holds them, or why they cannot be drawn, and Add a host, first while there is none. */
export function HostsSection({ signedIn }: { signedIn: boolean }): React.JSX.Element | null {
  const { mutateAsync: sendHostsRemove, ...hostRemoving } = useMutation(
    actMutation(ACT_KIND.HOSTS_REMOVE),
  );

  // Note that the clock only redraws the rows as a beat ages, since each standing is read off the book's own monotonic clock.
  useSecond();
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const read = useQuery(hostsQuery(signedIn ? accountId : undefined));
  const retry = useMutation(hostsRetryMutation());
  const hosts = read.data?.hosts;
  const installScriptUrl = read.data?.installScriptUrl;
  // Note that each host's beat is the window's shared presence, read often enough that a host that keeps beating never reads offline.
  const book = useDevicePresence(signedIn);
  const landing = useSettingsMachineLanding();

  // The ids of the hosts the first read for the account listed, so one that joins while the page stands is told apart as just connected.
  const [known, setKnown] = useState<
    { readonly accountId: string | undefined; readonly ids: ReadonlySet<string> } | undefined
  >(undefined);

  if (hosts !== undefined && (known === undefined || known.accountId !== accountId)) {
    setKnown({ accountId, ids: new Set(hosts.map((host) => host.id)) });
  }

  const joinedNow = (host: HostLine) =>
    known !== undefined && known.accountId === accountId && !known.ids.has(host.id);

  const thisMac = useThisMac();
  const [connecting, closeConnect] = useHostConnect();
  // A pairing's question does not outlive the page it was asked over.
  useEffect(() => closeConnect, [closeConnect]);

  // Note that Remove asks over the section rather than its row, because the host draws a removal gone on the list the moment it is asked, so the row is gone before a refusal comes back to be said.
  const [asked, setAsked] = useState<RemoveAsked | undefined>(undefined);

  // Note that a host is the account's, in no workspace, so its removal goes at once where any of the account's workspaces has Instant surfaces on.
  const removeAtOnce = useInstantAccountWrites();
  const removeRefusalToast = useRefusalToast(FAILURE_SURFACE.HOST_REMOVE);

  const removeAnswered = (answer: NonNullable<typeof hostRemoving.data>) =>
    "failure" in answer ? REMOVE_REFUSED : ACCEPTED;

  const removingAct = useConfirmAct(
    hostRemoving,
    {
      send: () =>
        asked === undefined ? Promise.resolve() : sendHostsRemove({ id: asked.host.id }),
      answered: removeAnswered,
      failed: () => UNREACHED,
      refusedFirst: () => (asked === undefined ? REMOVE_REFUSED : undefined),
    },
    {
      on: removeAtOnce,
      answered: (sent) => (sent === undefined ? ACCEPTED : removeAnswered(sent)),
      said: removeRefusalToast,
    },
  );

  const removing = useConfirmDialog(
    { subject: asked !== undefined && asked.accountId === accountId, surfaceOpen: true },
    removingAct,
    confirmFailure(FAILURE_SURFACE.HOST_REMOVE),
  );

  const askRemove = (host: HostLine, label: string) => {
    // Note that a host the sweep marked away hears of its removal only once it is back, whatever its setup says.
    const offline =
      host.away === true || standingOf(host, book, joinedNow(host)) === DEVICE_STANDING.OFFLINE;

    setAsked({ accountId, host, label, offline });
    removing.ask();
  };

  // Note that This Mac reads as turned on while its enroll is out, and as its host stands once it answers.
  const turningOn = useMutation(actMutation(ACT_KIND.HOSTS_THIS_MAC_SET));

  const { mutateAsync: turnThisMacOff, ...offWriting } = useMutation(
    actMutation(ACT_KIND.HOSTS_THIS_MAC_SET),
  );

  const thisMacOn = turningOn.isPending || thisMac?.enrolled === true;

  const turnThisMacOn = () => {
    turningOn
      .mutateAsync({ on: true })
      .catch(() => undefined)
      .then((answer) => {
        if (answer !== undefined && !("failure" in answer)) return;
        const anotherAccounts = answer !== undefined && answer.anotherAccount === true;
        showToast({
          words: anotherAccounts ? ANOTHER_ACCOUNTS_WORDS : THIS_MAC_WORDS.TURN_ON_FAILED,
          replayUnmasked: true,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.THIS_MAC_SET, cause: answer },
        });
      });
  };

  // Note that turning This Mac off asks first, since it takes the host off this Mac, and its agents' folders unless the member keeps them.
  const [deleteFolders, setDeleteFolders] = useState(true);
  const agentFolders = thisMac?.agentFolders ?? 0;

  const turningOffAct = useConfirmAct(offWriting, {
    send: () =>
      turnThisMacOff({
        on: false,
        deleteFolders: deleteFolders || agentFolders === 0,
      }),
    answered: (answer) => {
      if ("failure" in answer) {
        return answer.anotherAccount === true ? ANOTHER_ACCOUNTS : TURN_OFF_REFUSED;
      }

      // Note that the host's state is gone either way, so what of its removal did not land is said beside the turn off rather than refusing it.
      if (answer.stillListed === true) {
        showToast({
          words: THIS_MAC_WORDS.STILL_LISTED,
          replayUnmasked: true,
          tone: STATUS_TONE.ATTENTION,
        });
      }

      if (answer.folderLeft !== undefined) {
        showToast({
          words: THIS_MAC_WORDS.FOLDER_LEFT,
          detail: answer.folderLeft,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.THIS_MAC_SET, cause: answer },
        });
      }

      return ACCEPTED;
    },
    failed: () => UNREACHED,
  });

  const turningOff = useConfirmDialog(
    { subject: thisMac?.enrolled === true, surfaceOpen: true },
    turningOffAct,
    confirmFailure(FAILURE_SURFACE.THIS_MAC_SET),
  );

  const switchThisMac = (next: boolean) => {
    if (next) return turnThisMacOn();
    setDeleteFolders(true);
    turningOff.ask();
  };

  const listed = hosts?.map(machineOf) ?? [];
  const machineSettings = useMachineSettings(signedIn);

  const machineRemove = useMachineRemove();
  // Note that This Mac's host stands on its switch's row only while it is on; one the service still lists while it is off, as an uninstall that could not reach the service leaves it, stands as any host does, by its own name, with its Remove.
  const naming = thisMac?.enrolled === true ? thisMac : undefined;

  // Note that the record's device names This Mac's host where it has one, since an old host of the same machine may still be listed beside it.
  const listedMac =
    naming === undefined
      ? undefined
      : hosts?.find((host) =>
          naming.deviceId === undefined
            ? isThisMac(machineOf(host), naming)
            : host.id === naming.deviceId,
        );

  const loaded = signedIn && hosts !== undefined && installScriptUrl !== undefined;
  const others = hosts?.filter((host) => host !== listedMac) ?? [];
  const lastJoined = others.findLast(joinedNow);
  const machines = machineSettings.machines ?? [];

  // Note that This Mac's settings are its own device's, which its host's record names where it has one, and otherwise the machine it is.
  const thisMacMachine =
    thisMac === undefined
      ? undefined
      : machines.find((machine) =>
          thisMac.deviceId === undefined
            ? isThisMac(machineListedOf(machine), thisMac)
            : machine.id === thisMac.deviceId,
        );

  const hostIds = new Set(hosts?.map((host) => host.id) ?? []);

  // Note that a Mac that only runs the app, and so no host, stands after the hosts, with its own row.
  const commandOnly = machines.filter(
    (machine) =>
      machine.settings !== undefined && machine !== thisMacMachine && !hostIds.has(machine.id),
  );

  const named = [...listed, ...commandOnly.map(machineListedOf)];

  // Note that a list whose machines' settings could not be read is never said to be empty, since a Mac that only runs the app is listed by that read alone; it says why instead.
  const empty =
    others.length === 0 &&
    thisMac === undefined &&
    commandOnly.length === 0 &&
    !machineSettings.failed;

  /** The machine of the id with its own settings, where its app joined. */
  const machineOfId = (id: string | undefined) =>
    id === undefined ? undefined : machines.find((each) => each.id === id);

  /** A machine's own settings for agents, folded under its row, where its app joined. */
  const agentRows = (id: string | undefined) => {
    const machine = machineOfId(id);

    return machine === undefined ? null : (
      <MachineAgentRows machine={machine} apps={machineSettings.appsOf(machine.id)} />
    );
  };

  /** What a machine lets agents do, said under its name, where its app joined. */
  const agentFacts = (id: string | undefined) => {
    const machine = machineOfId(id);

    return machine === undefined
      ? undefined
      : machineAgentFacts(machine, machineSettings.appsOf(machine.id));
  };

  // Note that This Mac is its own device, which its host's record names where it has one, and otherwise the machine it is.
  const thisMacId = thisMac?.deviceId ?? thisMacMachine?.id;

  const drawnIds = [
    thisMacId,
    ...others.map((host) => host.id),
    ...commandOnly.map((machine) => machine.id),
  ];

  useMachineLanding(landing, loaded && drawnIds.includes(landing?.machineId));

  /** The ask that opens a machine's fold: the landing's, where Machines was opened at it. */
  const openedFor = (id: string | undefined) =>
    id !== undefined && landing?.machineId === id ? landing.ask : undefined;

  const list = (
    <SettingsSection {...settingsSectionHead(SECTION.HOSTS)}>
      {!signedIn ? (
        <SettingsLine>{SIGNED_OUT_WORDS}</SettingsLine>
      ) : loaded && empty ? (
        <SettingsLine>{WORDS.NONE}</SettingsLine>
      ) : loaded ? (
        <>
          {thisMac === undefined ? null : (
            <div id={thisMacId === undefined ? undefined : machineRowsId(thisMacId)}>
              <SettingsRowsFold
                room={false}
                label={MACHINES_WORDS.settingsOf(THIS_MAC)}
                opened={openedFor(thisMacId)}
                rows={
                  <>
                    <ThisMacAgentsRow on={thisMacOn} onChange={switchThisMac} />
                    {agentRows(thisMacMachine?.id)}
                  </>
                }
                head={(chevron) => (
                  <ThisMacRow
                    host={listedMac}
                    machine={thisMacMachine}
                    book={book}
                    on={thisMacOn}
                    needsApproval={thisMac.needsApproval === true}
                    setupFailed={thisMac.setupFailed === true}
                    wontStart={thisMac.wontStart === true}
                    facts={agentFacts(thisMacMachine?.id)}
                    chevron={chevron}
                  />
                )}
              />
            </div>
          )}
          {others.map((host) => {
            const label = machineName(machineOf(host), named, naming);

            return (
              <div key={host.id} id={machineRowsId(host.id)}>
                <SettingsRowsFold
                  room={false}
                  label={MACHINES_WORDS.settingsOf(label)}
                  opened={openedFor(host.id)}
                  rows={agentRows(host.id)}
                  head={(chevron) => (
                    <HostRow
                      host={host}
                      label={label}
                      book={book}
                      joined={joinedNow(host)}
                      facts={agentFacts(host.id)}
                      chevron={chevron}
                      onRemove={() => askRemove(host, label)}
                      locked={removing.busy}
                    />
                  )}
                />
              </div>
            );
          })}
          {commandOnly.map((machine) => {
            const label = machineName(machineListedOf(machine), named, naming);

            return (
              <div key={machine.id} id={machineRowsId(machine.id)}>
                <SettingsRowsFold
                  room={false}
                  label={MACHINES_WORDS.settingsOf(label)}
                  opened={openedFor(machine.id)}
                  rows={agentRows(machine.id)}
                  head={(chevron) => (
                    <CommandMachineRow
                      machine={machine}
                      label={label}
                      facts={agentFacts(machine.id)}
                      chevron={chevron}
                      onRemove={() => machineRemove.ask(machine, label)}
                      locked={machineRemove.busy}
                    />
                  )}
                />
              </div>
            );
          })}
          {machineSettings.failed ? (
            <ReadFailed
              line={readFailedWords("each machine's settings")}
              surface={FAILURE_SURFACE.MACHINES_READ}
              error={machineSettings.error}
              onRetry={machineSettings.retry}
            />
          ) : null}
        </>
      ) : read.isError ? (
        <ReadFailed
          line={readFailedWords("your machines")}
          surface={FAILURE_SURFACE.HOSTS_READ}
          error={read.error}
          onRetry={() => retry.mutate()}
        />
      ) : (
        <SettingsRowsSkeleton label={readingWords("your machines")} rows={HOSTS_SKELETON} />
      )}
    </SettingsSection>
  );

  // Note that signed out the add step is not drawn, so the list holds its search anchor instead.
  const add = loaded ? (
    <AddHostSection
      installScriptUrl={installScriptUrl}
      joined={
        lastJoined === undefined ? undefined : machineName(machineOf(lastJoined), named, naming)
      }
    />
  ) : null;

  return (
    <>
      {/* Note that an account with no host yet is led to add one, rather than to an empty list. */}
      {loaded && empty ? (
        <>
          {add}
          {list}
        </>
      ) : (
        <>
          {loaded ? <DefaultMachineRow machines={machines} thisMac={thisMac} /> : null}
          {list}
          {add}
        </>
      )}
      <RemoveHostDialog asked={asked} confirm={removing} />
      {machineRemove.dialog}
      <ConfirmDialog
        open
        confirm={turningOff}
        question={{ ...THIS_MAC_OFF, loss: CONFIRM_LOSS.IRREVERSIBLE, replayUnmasked: true }}
      >
        {agentFolders === 0 ? null : (
          <Checkbox
            checked={deleteFolders}
            onChange={setDeleteFolders}
            label={deleteFoldersWords(agentFolders).label}
            detail={deleteFoldersWords(agentFolders).detail}
          />
        )}
      </ConfirmDialog>
      {connecting === undefined || !signedIn ? null : (
        <HostConnectDialog key={connecting} code={connecting} onClose={closeConnect} />
      )}
    </>
  );
}
