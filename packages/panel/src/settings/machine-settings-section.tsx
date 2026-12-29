import { signedInAccountId } from "@repo/credentials/snapshot";
import type { MachineChangeParams } from "@repo/features/agent-view";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import {
  type AllowedAppLook,
  MACHINE_COMMAND_MODE_LIST,
  type MachineCommandMode,
} from "@repo/features/machine-command-wire";
import { commandMachines, type MachineLine } from "@repo/features/machine-live";
import { listedMachineOf, machineName, type ThisMac } from "@repo/features/machine-name";
import {
  allowedAppsDrawn,
  machineChangeRefused,
  machinePermissions,
  machineRunsAgents,
} from "@repo/features/machine-permissions";
import {
  MACHINE_SETTINGS_WORDS,
  MACHINES_WORDS,
  removeCommandMachineQuestion,
} from "@repo/features/machines-settings-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { MACHINE_COMMAND_MODE_OPTIONS } from "@repo/settings";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ComputerUseIcon,
  ConfirmDialog,
  RunAgentsIcon,
  SETTINGS_ROW_INDENT,
  SettingsActionRow,
  SettingsRow,
  SettingsRowMark,
  SettingsRowsFold,
  SettingsSection,
  TEXT_TONE,
  TerminalIcon,
  TrashIcon,
  useConfirmDialog,
  usePhoneSettingsRows,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { actMutation } from "../act-mutations.js";
import { useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { machinesQuery, useLiveRead } from "../live-reads.js";
import { useAllowedApps } from "../tasks/mac-apps.js";
import { MachineGlyph } from "../tasks/workspace-machines.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AllowedAppList } from "./allowed-app-row.js";
import { useRefusalToast } from "./instant-writes.js";
import { MachineMark, MachineStandingLine } from "./machine-standing.js";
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

function modeOf(raw: string): MachineCommandMode | undefined {
  return MACHINE_COMMAND_MODE_LIST.find((mode) => mode === raw);
}

const NO_LOOKS: readonly AllowedAppLook[] = [];

interface RemoveAsked {
  readonly accountId: string | undefined;
  readonly machine: MachineLine;
  readonly label: string;
}

export function MachineAgentRows({
  machine,
  looks,
}: {
  machine: MachineLine;
  looks: readonly AllowedAppLook[];
}): React.JSX.Element | null {
  const commands = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));

  const appsSwitch = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));

  const { mutateAsync: sendRemoveApp } = useMutation(actMutation(ACT_KIND.MACHINES_CHANGE));
  const permissions = machinePermissions(machine);

  if (permissions === undefined) return null;
  const { id } = machine;
  const { commandMode: mode, computerUse: appsOn } = permissions;
  const apps = allowedAppsDrawn(permissions.allowedApps, looks);

  const removeApp = async (bundleId: string): Promise<SettingRefusal | undefined> => {
    const answer = await sendRemoveApp({ id, removeApp: bundleId });
    const words = machineChangeRefused(answer);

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
        value={mode}
        options={MACHINE_COMMAND_MODE_OPTIONS}
        parse={modeOf}
        write={rowWrite(commands, {
          ask: (commandMode: MachineCommandMode): MachineChangeParams => ({ id, commandMode }),
          refused: machineChangeRefused,
          drawn: (asked) => asked.commandMode ?? mode,
        })}
      />
      {appsOn === undefined ? null : (
        <SettingsRowsFold
          room={false}
          label={MACHINE_SETTINGS_WORDS.ALLOWED_APPS}
          rows={
            apps.length > 0 ? (
              <AllowedAppList
                indent={SETTINGS_ROW_INDENT.MARK_TWICE}
                apps={apps}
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
              checked={appsOn}
              before={chevron}
              write={rowWrite(appsSwitch, {
                ask: (computerUse: boolean): MachineChangeParams => ({ id, computerUse }),
                refused: machineChangeRefused,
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
  const runsAgents = machineRunsAgents(machine);

  return (
    <SwitchRow
      indent={SETTINGS_ROW_INDENT.MARK}
      leading={
        <SettingsRowMark>
          <RunAgentsIcon />
        </SettingsRowMark>
      }
      label={MACHINE_SETTINGS_WORDS.RUNS_AGENTS_SWITCH}
      checked={runsAgents}
      write={rowWrite(switching, {
        ask: (next: boolean): MachineChangeParams => ({ id, runsAgents: next }),
        refused: machineChangeRefused,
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
  const offered = commandMachines(machines);
  const chosen = offered.find((machine) => machine.isDefault);

  if (chosen === undefined) return null;
  const listed = offered.map(listedMachineOf);

  return (
    <SettingsSection>
      <SelectRow
        label={MACHINE_SETTINGS_WORDS.DEFAULT}
        anchor={SETTINGS_SEARCH_ROW.MACHINE_DEFAULT}
        value={chosen.id}
        options={offered.map((machine) => ({
          value: machine.id,
          label: machineName(listedMachineOf(machine), listed, thisMac),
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
  chevron,
}: {
  machine: MachineLine;
  label: string;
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
        label: <ReplayPrivate>{label}</ReplayPrivate>,
        description: <MachineStandingLine standing={standing} platform={platform} />,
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
  if (usePhoneSettingsRows()) {
    return (
      <SettingsActionRow
        label={MACHINES_WORDS.REMOVE_MACHINE}
        tone={TEXT_TONE.DANGER}
        disabled={locked}
        onPress={onRemove}
      />
    );
  }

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
  readonly looksOf: (id: string) => readonly AllowedAppLook[];
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => void;
}

export function useMachineSettings(signedIn: boolean): MachineSettingsRead {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const { held, retry } = useLiveRead(machinesQuery(signedIn ? accountId : undefined));

  const allowed = useAllowedApps(signedIn);

  return {
    machines: heldValue(held),
    looksOf: (id) => allowed.machines.find((each) => each.deviceId === id)?.looks ?? NO_LOOKS,
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    error: held,
    retry,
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

  const removing = useConfirmDialog(removingAct, confirmFailure(FAILURE_SURFACE.MACHINE_REMOVE), {
    subject: asked !== undefined && asked.accountId === accountId,
  });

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
          titleReplayMasked: true,
        }}
      />
    ),
  };
}
