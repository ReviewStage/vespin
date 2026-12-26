import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { changeMachine } from "@repo/database/models/device-store";
import { commandMachinesOf } from "@repo/database/models/machine-command-store";
import {
  type MachineCommandMode,
  machineCommandModeSchema,
} from "@repo/features/machine-command-wire";
import { cleanMachineName, machineName } from "@repo/features/machine-name";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Effect, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { settleMachineCommandsAsks } from "../inbox/setup-asks.js";
import type { SetupConfirm } from "../inbox/setup-confirm.js";

const isCommandMode = Schema.is(machineCommandModeSchema);

export interface CommandsMachine {
  readonly id: string;
  readonly name: string;
  readonly shownName: string;
  readonly commandMode: MachineCommandMode;
}

export function commandsMachinesOf(db: MemberDatabase) {
  return Effect.map(
    hostedStoreOrUnavailable(commandMachinesOf([db.userId])),
    (machines): readonly CommandsMachine[] => {
      const listed = machines.map(({ id, name, model, commandMode }) => ({
        deviceId: id,
        name,
        model: model ?? undefined,
        commandMode,
      }));

      return listed.flatMap((machine) => {
        const { deviceId: id, name, commandMode } = machine;

        return commandMode === null
          ? []
          : [{ id, name, shownName: machineName(machine, listed, undefined), commandMode }];
      });
    },
  );
}

export function machinesNamed(
  machines: readonly CommandsMachine[],
  named: string,
): readonly CommandsMachine[] {
  const byId = machines.filter(({ id }) => id === named);

  if (byId.length > 0) return byId;
  const wanted = cleanMachineName(named).toLowerCase();

  return machines.filter(({ name, shownName }) =>
    [name, shownName].some((each) => cleanMachineName(each).toLowerCase() === wanted),
  );
}

const machineCommandsChanged: SetupConfirm = ({ db }, { subject, change }) => {
  const commandMode = change?.to;

  if (subject === undefined || !isCommandMode(commandMode)) {
    return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return Effect.succeed(
    Effect.gen(function* () {
      const changed = yield* hostedStoreOrUnavailable(changeMachine(db, subject, { commandMode }));

      if (changed === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      yield* settleMachineCommandsAsks(db.userId, subject, commandMode);
    }),
  );
};

export const MACHINE_COMMANDS_CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  [SETTINGS_SEARCH_ROW.MACHINE_COMMANDS, machineCommandsChanged],
]);
