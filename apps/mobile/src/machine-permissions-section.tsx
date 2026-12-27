import type { MachineChangeParams } from "@repo/features/agent-view";
import {
  MACHINE_COMMAND_MODE_LIST,
  type MachineCommandMode,
} from "@repo/features/machine-command-wire";
import { machineChangeRefused } from "@repo/features/machine-permissions";
import { MACHINE_SETTINGS_WORDS } from "@repo/features/machines-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import { MACHINE_COMMAND_MODE_OPTIONS } from "@repo/settings";
import {
  footerToneOf,
  ListSection,
  MenuPickRow,
  PUSH_ROW_GOES,
  PushRow,
  rejectionWords,
  ToggleRow,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useHostActs } from "./host/host-provider.js";
import { SETTINGS_ROUTE } from "./settings-button.js";
import { refusalOf, useLatestWrites, useWrite } from "./use-write.js";
import type { YourMachine } from "./your-machines.js";

const ROW = {
  RUNS_AGENTS: "runs-agents",
  COMMANDS: "commands",
  COMPUTER_USE: "computer-use",
} as const;

type Row = (typeof ROW)[keyof typeof ROW];

const NO_ROUNDS: ReadonlyMap<Row, number> = new Map();

const MODE_PICKS = MACHINE_COMMAND_MODE_OPTIONS.map(({ value, label }) => ({ id: value, label }));

function modeOf(id: string): MachineCommandMode | undefined {
  return MACHINE_COMMAND_MODE_LIST.find((mode) => mode === id);
}

export function MachinePermissionsSection({ machine }: { readonly machine: YourMachine }) {
  const router = useRouter();
  const acts = useHostActs();
  const write = useWrite();
  const writes = useLatestWrites<string>(rejectionWords);
  const [rounds, setRounds] = useState<ReadonlyMap<Row, number>>(NO_ROUNDS);
  const { id, runsAgents, permissions } = machine;

  if (runsAgents === undefined && permissions === undefined) return null;

  const refusal = writes.said.join(" ") || undefined;

  const change = (row: Row, asked: Omit<MachineChangeParams, "id">) =>
    void writes
      .run(row, undefined, () =>
        refusalOf(
          write,
          () => acts[ACT_KIND.MACHINES_CHANGE]({ id, ...asked }),
          machineChangeRefused,
        ),
      )
      .then((landed) => {
        if (!landed) setRounds((was) => new Map(was).set(row, (was.get(row) ?? 0) + 1));
      });

  return (
    <ListSection footer={refusal} footerTone={footerToneOf(refusal)}>
      {runsAgents === undefined ? null : (
        <ToggleRow
          key={`${ROW.RUNS_AGENTS}-${rounds.get(ROW.RUNS_AGENTS) ?? 0}`}
          label={MACHINE_SETTINGS_WORDS.RUNS_AGENTS_SWITCH}
          on={runsAgents}
          onChange={(on) => change(ROW.RUNS_AGENTS, { runsAgents: on })}
          testId="machine-runs-agents"
        />
      )}
      {permissions === undefined ? null : (
        <MenuPickRow
          key={`${ROW.COMMANDS}-${rounds.get(ROW.COMMANDS) ?? 0}`}
          label={MACHINE_SETTINGS_WORDS.COMMANDS}
          options={MODE_PICKS}
          picked={permissions.commandMode}
          onPick={(picked) => {
            const commandMode = modeOf(picked);

            if (commandMode !== undefined) change(ROW.COMMANDS, { commandMode });
          }}
        />
      )}
      {permissions?.computerUse === undefined ? null : (
        <ToggleRow
          key={`${ROW.COMPUTER_USE}-${rounds.get(ROW.COMPUTER_USE) ?? 0}`}
          label={MACHINE_SETTINGS_WORDS.APPS}
          on={permissions.computerUse}
          onChange={(on) => change(ROW.COMPUTER_USE, { computerUse: on })}
          testId="machine-computer-use"
        />
      )}
      {permissions === undefined || permissions.allowedApps.length === 0 ? null : (
        <PushRow
          label={MACHINE_SETTINGS_WORDS.ALLOWED_APPS}
          detail={String(permissions.allowedApps.length)}
          goes={PUSH_ROW_GOES.PAGE}
          onPress={() =>
            router.push({ pathname: SETTINGS_ROUTE.MACHINE_APPS, params: { machine: id } })
          }
          testId="machine-allowed-apps"
        />
      )}
    </ListSection>
  );
}
