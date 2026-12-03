import { signedInAccountId } from "@repo/credentials/snapshot";
import type { HostDoneAnswerView, MachineChangeParams } from "@repo/features/agent-view";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import {
  MACHINE_COMMAND_MODE_LIST,
  type MachineCommandMode,
} from "@repo/features/machine-command-wire";
import type { MachineLine } from "@repo/features/machine-live";
import { type ListedMachine, machineName, type ThisMac } from "@repo/features/machine-name";
import {
  MACHINE_SETTINGS_WORDS,
  MACHINES_WORDS,
  removeCommandMachineQuestion,
} from "@repo/features/machines-settings-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT, MACHINE_COMMAND_MODE_LABEL } from "@repo/settings";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ComputerUseIcon,
  ConfirmDialog,
  RunAgentsIcon,
  SETTINGS_ROW_INDENT,
  SettingsRow,
  SettingsRowMark,
  SettingsRowsFold,
  SettingsSection,
  TerminalIcon,
  TrashIcon,
  useConfirmDialog,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { machinesQuery, machinesRetryMutation } from "../live-reads.js";
import { useAllowedApps } from "../tasks/mac-apps.js";
import { MachineGlyph } from "../tasks/workspace-machines.js";
import {
  appStateQuery,
  selectAccount,
  selectExperiment,
  useAppStateSlice,
} from "../use-app-state.js";
import { type AllowedApp, AllowedAppList } from "./allowed-app-row.js";
import { useRefusalToast } from "./instant-writes.js";
import { type MachineAgentFacts, MachineMark, MachineStandingLine } from "./machine-standing.js";
import { MenuRow } from "./menu-row.js";
import { rowWrite, type SettingRefusal } from "./row-write.js";
import { SelectRow } from "./select-row.js";
import { SwitchRow } from "./switch-row.js";

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const UNREACHED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: ACT_UNREACHED_WORDS,
};

const REMOVE_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: MACHINES_WORDS.REMOVE_FAILED,
};

const MODE_OPTIONS = MACHINE_COMMAND_MODE_LIST.map((mode) => ({
  value: mode,
  label: MACHINE_COMMAND_MODE_LABEL[mode],
}));

function modeOf(raw: string): MachineCommandMode | undefined {
  return MACHINE_COMMAND_MODE_LIST.find((mode) => mode === raw);
}

function changeRefused(answer: HostDoneAnswerView): string | undefined {
  return "failure" in answer ? MACHINE_SETTINGS_WORDS.CHANGE_FAILED : undefined;
}

function appsOnMachine(
  machine: MachineLine,
  apps: ReadonlyMap<string, AllowedApp> | undefined,
): ReadonlyMap<string, AllowedApp> | undefined {
  const platform = machine.platform ?? DEVICE_PLATFORM.DARWIN;

  return platform === DEVICE_PLATFORM.DARWIN ? apps : undefined;
}

export function machineAgentFacts(
  machine: MachineLine,
  apps: ReadonlyMap<string, AllowedApp> | undefined,
): MachineAgentFacts | undefined {
  const settings = machine.settings;

  if (settings === undefined) return undefined;

  const commands = MACHINE_SETTINGS_WORDS.commandsFact(
    MACHINE_COMMAND_MODE_LABEL[settings.commandMode],
  );

  if (appsOnMachine(machine, apps) === undefined) return { commands };
  const count = settings.alwaysAllowedApps.length;

  return {
    commands,
    apps:
      settings.computerUse === false
        ? MACHINE_SETTINGS_WORDS.APPS_OFF
        : count === 0
          ? MACHINE_SETTINGS_WORDS.APPS_ON
          : MACHINE_SETTINGS_WORDS.appsAllowed(count),
  };
}

export function machineListedOf(machine: MachineLine): ListedMachine {
  return {
    deviceId: machine.id,
    name: machine.name,
    machineId: machine.machineId,
    model: machine.model,
  };
}

interface RemoveAsked {
  readonly accountId: string | undefined;
  readonly machine: MachineLine;
  readonly label: string;
}

export function MachineAgentRows({
  machine,
  apps: appsRead,
}: {
  machine: MachineLine;
  apps: ReadonlyMap<string, AllowedApp> | undefined;
}): React.JSX.Element | null {
  const commands = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));

  const appsSwitch = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));

  const { mutateAsync: sendRemoveApp } = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));
  const settings = machine.settings;
  const apps = appsOnMachine(machine, appsRead);

  if (settings === undefined) return null;
  const { id } = machine;
  const appsOn = settings.computerUse !== false;

  const removeApp = async (bundleId: string): Promise<SettingRefusal | undefined> => {
    const answer = await sendRemoveApp({ id, removeApp: bundleId });
    const words = changeRefused(answer);

    return words === undefined ? undefined : { words, cause: answer };
  };

  return (
    <>
      <SelectRow
        indent={SETTINGS_ROW_INDENT.MARK}
        leading={
          <SettingsRowMark>
            <TerminalIcon />
          </SettingsRowMark>
        }
        label={MACHINE_SETTINGS_WORDS.COMMANDS}
        labelReplayUnmasked
        value={settings.commandMode}
        options={MODE_OPTIONS}
        parse={modeOf}
        write={rowWrite(commands, {
          ask: (commandMode: MachineCommandMode): MachineChangeParams => ({ id, commandMode }),
          refused: changeRefused,
          drawn: (asked) => asked.commandMode ?? settings.commandMode,
        })}
      />
      {apps === undefined ? null : (
        <SettingsRowsFold
          room={false}
          label={MACHINE_SETTINGS_WORDS.ALLOWED_APPS}
          rows={
            appsOn && settings.alwaysAllowedApps.length > 0 ? (
              <AllowedAppList
                indent={SETTINGS_ROW_INDENT.MARK_TWICE}
                apps={settings.alwaysAllowedApps.map(
                  (bundleId) => apps.get(bundleId) ?? { bundleId, name: bundleId },
                )}
                onRemove={removeApp}
              />
            ) : undefined
          }
          head={(chevron) => (
            <SwitchRow
              indent={SETTINGS_ROW_INDENT.MARK}
              leading={
                <SettingsRowMark>
                  <ComputerUseIcon />
                </SettingsRowMark>
              }
              label={MACHINE_SETTINGS_WORDS.APPS}
              labelReplayUnmasked
              checked={appsOn}
              before={chevron}
              write={rowWrite(appsSwitch, {
                ask: (computerUse: boolean): MachineChangeParams => ({ id, computerUse }),
                refused: changeRefused,
                drawn: (asked) => asked.computerUse ?? appsOn,
              })}
            />
          )}
        />
      )}
    </>
  );
}

export function MachineRunsAgentsRow({ machine }: { machine: MachineLine }): React.JSX.Element {
  const switching = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));
  const { id } = machine;
  const runsAgents = machine.agentsPaused !== true;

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
      checked={runsAgents}
      write={rowWrite(switching, {
        ask: (next: boolean): MachineChangeParams => ({ id, runsAgents: next }),
        refused: changeRefused,
        drawn: (asked) => asked.runsAgents ?? runsAgents,
      })}
    />
  );
}

function pickedOf(machines: readonly MachineLine[]) {
  return (raw: string) => machines.find((machine) => machine.id === raw)?.id;
}

export function DefaultMachineRow({
  machines,
  thisMac,
}: {
  machines: readonly MachineLine[];
  thisMac: ThisMac;
}): React.JSX.Element | null {
  const picking = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));
  const offered = machines.filter((machine) => machine.settings !== undefined);
  const chosen = offered.find((machine) => machine.isDefault);

  if (chosen === undefined) return null;
  const listed = offered.map(machineListedOf);

  return (
    <SettingsSection>
      <SelectRow
        label={MACHINE_SETTINGS_WORDS.DEFAULT}
        labelReplayUnmasked
        detail={MACHINE_SETTINGS_WORDS.DEFAULT_DETAIL}
        value={chosen.id}
        options={offered.map((machine) => ({
          value: machine.id,
          label: machineName(machineListedOf(machine), listed, thisMac),
          icon: (
            <MachineGlyph
              machine={{
                online: machine.listening,
                platform: machine.platform ?? DEVICE_PLATFORM.DARWIN,
              }}
            />
          ),
          masked: true,
        }))}
        parse={pickedOf(offered)}
        write={rowWrite(picking, {
          ask: (id: string): MachineChangeParams => ({ id, makeDefault: true }),
          refused: (answer) =>
            "failure" in answer ? MACHINE_SETTINGS_WORDS.DEFAULT_FAILED : undefined,
          drawn: (asked) => asked.id,
        })}
      />
    </SettingsSection>
  );
}

export function CommandMachineRow({
  machine,
  label,
  facts,
  chevron,
}: {
  machine: MachineLine;
  label: string;
  facts: MachineAgentFacts | undefined;
  chevron: React.ReactNode;
}): React.JSX.Element {
  const standing = machine.listening ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE;
  const platform = machine.platform ?? DEVICE_PLATFORM.DARWIN;

  return (
    <MenuRow
      thing={label}
      actions={[]}
      row={{
        leading: <MachineMark platform={platform} standing={standing} />,
        label: <ReplayMask>{label}</ReplayMask>,
        description: <MachineStandingLine standing={standing} platform={platform} facts={facts} />,
        end: chevron,
      }}
    />
  );
}

export function MachineRemoveRow({
  onRemove,
  locked,
}: {
  onRemove: () => void;
  locked: boolean;
}): React.JSX.Element {
  return (
    <SettingsRow
      indent={SETTINGS_ROW_INDENT.MARK}
      leading={
        <SettingsRowMark>
          <TrashIcon />
        </SettingsRowMark>
      }
      label={MACHINES_WORDS.REMOVE_MACHINE}
    >
      {() => (
        <Button variant={BUTTON_VARIANT.DANGER_OUTLINE} disabled={locked} onClick={onRemove}>
          {MACHINES_WORDS.REMOVE}
        </Button>
      )}
    </SettingsRow>
  );
}

export interface MachineSettingsRead {
  readonly machines: readonly MachineLine[] | undefined;
  readonly appsOf: (id: string) => ReadonlyMap<string, AllowedApp> | undefined;
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => void;
}

export function useMachineSettings(signedIn: boolean): MachineSettingsRead {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const read = useQuery(machinesQuery(signedIn ? accountId : undefined));
  const retry = useMutation(machinesRetryMutation());

  const computerUse =
    useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.COMPUTER_USE) }).data === true;

  const allowed = useAllowedApps(signedIn);

  const looks = new Map(
    allowed.machines.map((each) => [
      each.deviceId,
      new Map<string, AllowedApp>(
        (each.looks ?? []).map((look) => [
          look.app,
          { bundleId: look.app, name: look.name, iconPng: look.iconPng },
        ]),
      ),
    ]),
  );

  return {
    machines: read.data,
    appsOf: (id) => (computerUse ? (looks.get(id) ?? new Map()) : undefined),
    failed: read.isError,
    error: read.error,
    retry: () => retry.mutate(),
  };
}

export interface MachineRemove {
  readonly ask: (machine: MachineLine, label: string) => void;
  readonly busy: boolean;
  readonly dialog: React.JSX.Element;
}

export function useMachineRemove(): MachineRemove {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  const { mutateAsync: sendRemove, ...removingWrite } = useMutation(
    actMutation(ACT_KIND.MACHINES_REMOVE),
  );

  const [asked, setAsked] = useState<RemoveAsked | undefined>(undefined);

  const removeRefusalToast = useRefusalToast(FAILURE_SURFACE.MACHINE_REMOVE);

  const removeAnswered = (answer: NonNullable<typeof removingWrite.data>) =>
    "failure" in answer ? REMOVE_REFUSED : ACCEPTED;

  const removingAct = useConfirmAct(
    removingWrite,
    {
      send: () => (asked === undefined ? Promise.resolve() : sendRemove({ id: asked.machine.id })),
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
    confirmFailure(FAILURE_SURFACE.MACHINE_REMOVE),
  );

  return {
    ask: (machine, label) => {
      setAsked({ accountId, machine, label });
      removing.ask();
    },
    busy: removing.busy,
    dialog: (
      <ConfirmDialog
        open
        confirm={removing}
        question={{
          ...removeCommandMachineQuestion(asked?.label ?? ""),
          loss: CONFIRM_LOSS.IRREVERSIBLE,
          replayUnmasked: true,
          titleReplayMasked: true,
        }}
      />
    ),
  };
}
