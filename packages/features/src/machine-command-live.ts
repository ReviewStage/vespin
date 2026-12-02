import { itemKind } from "@repo/wire";
import { Schema } from "effect";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import {
  MACHINE_COMMAND_KIND,
  type MachineCommand,
  machineCommandOfStored,
} from "./machine-command-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";

export const MACHINE_COMMANDS_READ = liveRead({
  name: "macCommands",
  path: HOSTED_SERVICE_PATH.LIVE_MACHINE_COMMANDS,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    kinds: LIVE_PARAM.OPTIONAL_TEXT,
    device: LIVE_PARAM.OPTIONAL_ID,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    commands: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        kind: itemKind(Schema.Literals(Object.values(MACHINE_COMMAND_KIND))),
        command: Schema.String,
        timeoutSeconds: Schema.Number,
        queuedAt: countedNumber,
      }),
      key: "id",
      order: [
        ["queuedAt", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
});

export type MachineCommandsLiveAnswer = LiveReadAnswer<typeof MACHINE_COMMANDS_READ>;

export function machineCommandsOfLiveRows(
  rows: typeof MACHINE_COMMANDS_READ.rows.Type,
): readonly MachineCommand[] {
  return orderedLiveRows(MACHINE_COMMANDS_READ.parts.commands, rows.commands).flatMap((row) => {
    const command = machineCommandOfStored(row);

    return command === undefined ? [] : [command];
  });
}
