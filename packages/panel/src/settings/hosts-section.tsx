import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ThisMacHostSetAnswerView } from "@repo/features/agent-view";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import type { HostLine } from "@repo/features/host-live";
import { HOST_UNINSTALL_COMMAND, hostInstallCommand } from "@repo/features/host-wire";
import type { MachineLine } from "@repo/features/machine-live";
import { isThisMac, type ListedMachine, machineName, THIS_MAC } from "@repo/features/machine-name";
import {
  type HostStanding,
  MACHINE_SETTINGS_WORDS,
  MACHINE_STANDING_WORDS,
  MACHINES_WORDS,
  removeMachineQuestion,
} from "@repo/features/machines-settings-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  ACT_UNREACHED_WORDS,
  loadingWords,
  readFailedWords,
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
import { useRefusalToast } from "./instant-writes.js";
import {
  CommandMachineRow,
  DefaultMachineRow,
  MachineAgentRows,
  MachineRemoveRow,
  MachineRunsAgentsRow,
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

const WORDS = {
  NONE: MACHINES_WORDS.NONE,
  INSTALL_LABEL: "Run this on a Mac or Linux server",
  APPROVE: "Open the link it prints, and approve its code",
  LOGGED_IN: "A Mac runs your agents only while its user is logged in.",
  INSTALL_FIELD: "Install command",
  WAITING: "Waiting for a machine to connect",
  CONNECTED: "is connected.",
} as const;

const HOSTS_SKELETON: readonly SettingsRowSkeletonLayout[] = [
  { described: true, controls: [], end: [SETTINGS_SKELETON_CONTROL.MORE] },
];

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const UNREACHED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: ACT_UNREACHED_WORDS,
};

const REMOVE_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: MACHINES_WORDS.REMOVE_FAILED,
};

const ANOTHER_ACCOUNTS_WORDS = `This Mac's host belongs to another ${PRODUCT_NAME} account. Remove it from that account, or run vespin-host uninstall --keep-agents.`;

const ANOTHER_ACCOUNTS: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: ANOTHER_ACCOUNTS_WORDS,
};

const TURN_OFF_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: "Could not turn off this Mac. Try again.",
};

function machineOf(host: HostLine): ListedMachine {
  return { deviceId: host.id, name: host.name, machineId: host.machineId, model: host.model };
}

function standingOf(host: HostLine, book: PresenceBook, joined: boolean): HostStanding | undefined {
  const standing =
    presenceStanding(book, host.id) ??
    (joined ? DEVICE_STANDING.SETTING_UP : DEVICE_STANDING.OFFLINE);

  return standing === DEVICE_STANDING.UNKNOWN || standing === DEVICE_STANDING.CHECKING
    ? undefined
    : standing;
}

function StandingLine({
  host,
  book,
  joined,
  runsAgents,
  agentsPaused,
  facts,
}: {
  host: HostLine;
  book: PresenceBook;
  joined: boolean;
  runsAgents: boolean;
  agentsPaused: boolean;
  facts: MachineAgentFacts | undefined;
}): React.JSX.Element {
  return (
    <MachineStandingLine
      standing={standingOf(host, book, joined)}
      platform={host.platform}
      runsAgents={runsAgents}
      agentsPaused={agentsPaused}
      facts={facts}
    />
  );
}

const THIS_MAC_WORDS = {
  TURN_ON_FAILED: "Could not turn on this Mac. Try again.",
  NEEDS_APPROVAL: `macOS won't run agents on this Mac until you allow ${PRODUCT_NAME} in System Settings › General › Login Items.`,
  OPEN_LOGIN_ITEMS: "Open Login Items",
  WONT_START: "Won't start",
  WONT_START_DETAIL: `Agents can't run here, because the host quits as soon as it starts. Updating ${PRODUCT_NAME} may fix it.`,
  STILL_LISTED: `This Mac is off, but ${PRODUCT_NAME} couldn't remove it from your machines. Remove it from the list below.`,
  FOLDER_LEFT: "This Mac is off, but an agent's folder couldn't be deleted.",
} as const;

const THIS_MAC_REMOVE = {
  title: `Remove ${THIS_MAC}?`,
  body: `It stops taking agents now, any agent running here stops, and ${PRODUCT_NAME} removes its host from this Mac. Their tasks and transcripts stay in ${PRODUCT_NAME}.`,
  verb: "Remove machine",
  running: "Removing",
} as const;

function turnOnFailedWords(answer: ThisMacHostSetAnswerView | undefined): string {
  if (answer === undefined || !("failure" in answer)) return THIS_MAC_WORDS.TURN_ON_FAILED;

  if (answer.anotherAccount === true) return ANOTHER_ACCOUNTS_WORDS;

  return answer.outsideApplications === undefined
    ? THIS_MAC_WORDS.TURN_ON_FAILED
    : `Move ${answer.outsideApplications.appName} to your Applications folder and open it from there, then turn on this Mac.`;
}

type DeleteFoldersWordsResult = { readonly label: string; readonly detail: string };

const KEPT_VMS_WORDS =
  "Left unchecked, its VMs are stopped and kept, and a paused one stays paused, keeping its memory on disk.";

const KEPT_DEVICE_VMS_WORDS =
  "Its VMs are deleted either way, and work in them that wasn't pushed goes with them.";

function keptDeviceFoldersWords(count: number): DeleteFoldersWordsResult {
  return {
    label: `Delete its agents' ${count === 1 ? "folder" : `${count} folders`} in ~/.vespin/agents`,
    detail: KEPT_DEVICE_VMS_WORDS,
  };
}

function deleteFoldersWords(count: number): DeleteFoldersWordsResult {
  if (count === 0) {
    return {
      label: "Delete any VMs it ran agents in",
      detail: `Work in them that wasn't pushed goes with them. ${KEPT_VMS_WORDS}`,
    };
  }

  return {
    label: `Delete its agents' ${count === 1 ? "folder" : `${count} folders`} in ~/.vespin/agents and any VMs it ran agents in`,
    detail: `Work in them that wasn't pushed goes with them. ${KEPT_VMS_WORDS}`,
  };
}

function HostRow({
  host,
  label,
  book,
  joined,
  agentsPaused,
  facts,
  chevron,
}: {
  host: HostLine;
  label: string;
  book: PresenceBook;
  facts: MachineAgentFacts | undefined;
  chevron: React.ReactNode;
  joined: boolean;
  agentsPaused: boolean;
}): React.JSX.Element {
  return (
    <MenuRow
      thing={label}
      actions={[]}
      row={{
        leading: <MachineMark platform={host.platform} standing={standingOf(host, book, joined)} />,
        label: <ReplayMask>{label}</ReplayMask>,
        description: (
          <StandingLine
            host={host}
            book={book}
            joined={joined}
            runsAgents
            agentsPaused={agentsPaused}
            facts={facts}
          />
        ),
        landed: joined,
        end: chevron,
      }}
    />
  );
}

function ThisMacRow({
  host,
  machine,
  book,
  on,
  needsApproval,
  setupFailed,
  wontStart,
  agentsPaused,
  facts,
  chevron,
}: {
  agentsPaused: boolean;
  facts: MachineAgentFacts | undefined;
  chevron: React.ReactNode;
  host: HostLine | undefined;
  machine: MachineLine | undefined;
  book: PresenceBook;
  on: boolean;
  needsApproval: boolean;
  setupFailed: boolean;
  wontStart: boolean;
}): React.JSX.Element {
  const { mutate: openLoginItems } = useMutation(pressMutation(ACT_KIND.LOGIN_ITEMS_OPEN_SETTINGS));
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
    <StandingLine
      host={host}
      book={book}
      joined={true}
      runsAgents
      agentsPaused={agentsPaused}
      facts={facts}
    />
  );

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
          end: chevron,
        }}
      />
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
      label={MACHINE_SETTINGS_WORDS.RUNS_AGENTS_SWITCH}
      labelReplayUnmasked
      checked={on}
      onChange={onChange}
    />
  );
}

interface RemoveAsked {
  readonly accountId: string | undefined;
  readonly host: HostLine;
  readonly label: string;
  readonly offline: boolean;
}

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

function AddHostSection({
  installScriptUrl,
  joined,
}: {
  installScriptUrl: string;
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

function machineRowsId(machineId: string): string {
  return `settings-machine-${machineId}`;
}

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

export function HostsSection({ signedIn }: { signedIn: boolean }): React.JSX.Element | null {
  const { mutateAsync: sendHostsRemove, ...hostRemoving } = useMutation(
    actMutation(ACT_KIND.HOSTS_REMOVE),
  );

  useSecond();
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const read = useQuery(hostsQuery(signedIn ? accountId : undefined));
  const retry = useMutation(hostsRetryMutation());
  const hosts = read.data?.hosts;
  const installScriptUrl = read.data?.installScriptUrl;
  const book = useDevicePresence(signedIn);
  const landing = useSettingsMachineLanding();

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
  useEffect(() => closeConnect, [closeConnect]);

  const [asked, setAsked] = useState<RemoveAsked | undefined>(undefined);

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
    const offline =
      host.away === true || standingOf(host, book, joinedNow(host)) === DEVICE_STANDING.OFFLINE;

    setAsked({ accountId, host, label, offline });
    removing.ask();
  };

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
        showToast({
          words: turnOnFailedWords(answer),
          replayUnmasked: true,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.THIS_MAC_SET, cause: answer },
        });
      });
  };

  const [deleteFolders, setDeleteFolders] = useState(true);
  const agentFolders = thisMac?.agentFolders ?? 0;

  const listedMac =
    thisMac === undefined
      ? undefined
      : hosts?.find((host) =>
          thisMac.deviceId === undefined
            ? isThisMac(machineOf(host), thisMac)
            : host.id === thisMac.deviceId,
        );

  const keptMac = thisMac?.enrolled === true ? undefined : listedMac;

  const foldersWords =
    keptMac === undefined ? deleteFoldersWords(agentFolders) : keptDeviceFoldersWords(agentFolders);

  const stillListedSaid = () =>
    showToast({
      words: THIS_MAC_WORDS.STILL_LISTED,
      replayUnmasked: true,
      tone: STATUS_TONE.ATTENTION,
    });

  const keptRemoved = (kept: HostLine | undefined, answer: ThisMacHostSetAnswerView) =>
    kept === undefined || "failure" in answer
      ? Promise.resolve()
      : sendHostsRemove({ id: kept.id }).then(
          (removed) => ("failure" in removed ? stillListedSaid() : undefined),
          stillListedSaid,
        );

  const turningOffAct = useConfirmAct(offWriting, {
    send: () => {
      const kept = keptMac;

      return turnThisMacOff({
        on: false,
        deleteFolders,
      }).then((answer) => keptRemoved(kept, answer));
    },
    answered: (answer) => {
      if ("failure" in answer) {
        return answer.anotherAccount === true ? ANOTHER_ACCOUNTS : TURN_OFF_REFUSED;
      }

      if (answer.stillListed === true) stillListedSaid();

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
    { subject: thisMac?.enrolled === true || keptMac !== undefined, surfaceOpen: true },
    turningOffAct,
    confirmFailure(FAILURE_SURFACE.THIS_MAC_SET),
  );

  const askRemoveThisMac = () => {
    setDeleteFolders(true);
    turningOff.ask();
  };

  const switchThisMac = (next: boolean) => (next ? turnThisMacOn() : askRemoveThisMac());

  const listed = hosts?.map(machineOf) ?? [];
  const machineSettings = useMachineSettings(signedIn);

  const machineRemove = useMachineRemove();
  const naming = thisMac?.enrolled === true ? thisMac : undefined;

  const loaded = signedIn && hosts !== undefined && installScriptUrl !== undefined;
  const others = hosts?.filter((host) => host !== listedMac) ?? [];
  const lastJoined = others.findLast(joinedNow);
  const machines = machineSettings.machines ?? [];

  const thisMacMachine =
    thisMac === undefined
      ? undefined
      : machines.find((machine) =>
          thisMac.deviceId === undefined
            ? isThisMac(machineListedOf(machine), thisMac)
            : machine.id === thisMac.deviceId,
        );

  const hostIds = new Set(hosts?.map((host) => host.id) ?? []);

  const commandOnly = machines.filter(
    (machine) =>
      machine.settings !== undefined && machine !== thisMacMachine && !hostIds.has(machine.id),
  );

  const named = [...listed, ...commandOnly.map(machineListedOf)];

  const empty =
    others.length === 0 &&
    thisMac === undefined &&
    commandOnly.length === 0 &&
    !machineSettings.failed;

  const machineOfId = (id: string | undefined) =>
    id === undefined ? undefined : machines.find((each) => each.id === id);

  const agentRows = (id: string | undefined) => {
    const machine = machineOfId(id);

    return machine === undefined ? null : (
      <MachineAgentRows machine={machine} apps={machineSettings.appsOf(machine.id)} />
    );
  };

  const runsAgentsRow = (id: string | undefined) => {
    const machine = machineOfId(id);

    return machine === undefined ? null : <MachineRunsAgentsRow machine={machine} />;
  };

  const pausedOf = (id: string | undefined) => machineOfId(id)?.agentsPaused === true;

  const agentFacts = (id: string | undefined) => {
    const machine = machineOfId(id);

    return machine === undefined
      ? undefined
      : machineAgentFacts(machine, machineSettings.appsOf(machine.id));
  };

  const thisMacId = thisMac?.deviceId ?? listedMac?.id ?? thisMacMachine?.id;

  const thisMacHosts =
    thisMac?.enrolled === true && !turningOn.isPending && thisMacMachine?.host === true;

  const drawnIds = [
    thisMacId,
    ...others.map((host) => host.id),
    ...commandOnly.map((machine) => machine.id),
  ];

  useMachineLanding(landing, loaded && drawnIds.includes(landing?.machineId));

  const openedFor = (id: string | undefined) =>
    id !== undefined && landing?.machineId === id ? landing.ask : undefined;

  const list = (
    <SettingsSection
      {...settingsSectionHead(SECTION.HOSTS)}
      empty={signedIn && loaded && empty ? WORDS.NONE : undefined}
    >
      {!signedIn ? (
        <SettingsLine>{SIGNED_OUT_WORDS}</SettingsLine>
      ) : loaded && empty ? null : loaded ? (
        <>
          {thisMac === undefined ? null : (
            <div id={thisMacId === undefined ? undefined : machineRowsId(thisMacId)}>
              <SettingsRowsFold
                label={MACHINES_WORDS.settingsOf(THIS_MAC)}
                opened={openedFor(thisMacId)}
                rows={
                  <>
                    {thisMacHosts ? (
                      runsAgentsRow(thisMacMachine?.id)
                    ) : (
                      <ThisMacAgentsRow on={thisMacOn} onChange={switchThisMac} />
                    )}
                    {agentRows(thisMacMachine?.id)}
                    {thisMac.enrolled === true || keptMac !== undefined ? (
                      <MachineRemoveRow onRemove={askRemoveThisMac} locked={turningOff.busy} />
                    ) : null}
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
                    agentsPaused={thisMacHosts && pausedOf(thisMacMachine?.id)}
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
                  label={MACHINES_WORDS.settingsOf(label)}
                  opened={openedFor(host.id)}
                  rows={
                    <>
                      {runsAgentsRow(host.id)}
                      {agentRows(host.id)}
                      <MachineRemoveRow
                        onRemove={() => askRemove(host, label)}
                        locked={removing.busy}
                      />
                    </>
                  }
                  head={(chevron) => (
                    <HostRow
                      host={host}
                      label={label}
                      book={book}
                      joined={joinedNow(host)}
                      agentsPaused={pausedOf(host.id)}
                      facts={agentFacts(host.id)}
                      chevron={chevron}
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
                  label={MACHINES_WORDS.settingsOf(label)}
                  opened={openedFor(machine.id)}
                  rows={
                    <>
                      {agentRows(machine.id)}
                      <MachineRemoveRow
                        onRemove={() => machineRemove.ask(machine, label)}
                        locked={machineRemove.busy}
                      />
                    </>
                  }
                  head={(chevron) => (
                    <CommandMachineRow
                      machine={machine}
                      label={label}
                      facts={agentFacts(machine.id)}
                      chevron={chevron}
                    />
                  )}
                />
              </div>
            );
          })}
          {machineSettings.failed ? (
            <ReadFailed
              title={readFailedWords("each machine's settings")}
              surface={FAILURE_SURFACE.MACHINES_READ}
              error={machineSettings.error}
              onRetry={machineSettings.retry}
            />
          ) : null}
        </>
      ) : read.isError ? (
        <ReadFailed
          title={readFailedWords("your machines")}
          surface={FAILURE_SURFACE.HOSTS_READ}
          error={read.error}
          onRetry={() => retry.mutate()}
        />
      ) : (
        <SettingsRowsSkeleton label={loadingWords("your machines")} rows={HOSTS_SKELETON} />
      )}
    </SettingsSection>
  );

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
        question={{ ...THIS_MAC_REMOVE, loss: CONFIRM_LOSS.IRREVERSIBLE, replayUnmasked: true }}
      >
        {keptMac !== undefined && agentFolders === 0 ? (
          <Text tone={TEXT_TONE.MUTED}>{KEPT_DEVICE_VMS_WORDS}</Text>
        ) : (
          <Checkbox
            checked={deleteFolders}
            onChange={setDeleteFolders}
            detail={foldersWords.detail}
          >
            {foldersWords.label}
          </Checkbox>
        )}
      </ConfirmDialog>
      {connecting === undefined || !signedIn ? null : (
        <HostConnectDialog key={connecting} code={connecting} onClose={closeConnect} />
      )}
    </>
  );
}
