import { Option, Schema } from "effect";
import { DEVICE_PLATFORM, type DevicePlatform } from "./device-agent-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import {
  MACHINE_COMMAND_MODE,
  type MachineCommandMode,
  machineCommandModeSchema,
} from "./machine-command-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";

export const MACHINES_READ = liveRead({
  name: LIVE_READ.MACHINES,
  path: HOSTED_SERVICE_PATH.LIVE_MACHINES,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    machines: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        platform: Schema.String,
        machineId: Schema.NullOr(Schema.String),
        model: Schema.NullOr(Schema.String),
        host: Schema.Boolean,
        listening: Schema.Boolean,
        commandMode: Schema.NullOr(Schema.String),
        computerUse: Schema.NullOr(Schema.Boolean),
        alwaysAllowedApps: Schema.NullOr(Schema.Array(Schema.String)),
        isDefault: Schema.Boolean,
        agentsPaused: Schema.Boolean,
      }),
      key: "id",
      order: [
        ["name", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
});

export type MachinesLiveAnswer = LiveReadAnswer<typeof MACHINES_READ>;

export type MachineLiveRow = LiveRowOf<typeof MACHINES_READ.parts.machines>;

interface MachineSettingsLine {
  readonly commandMode: MachineCommandMode;
  readonly computerUse?: boolean;
  readonly alwaysAllowedApps: readonly string[];
}

export interface MachineLine {
  readonly id: string;
  readonly name: string;
  readonly platform?: DevicePlatform;
  readonly machineId?: string;
  readonly model?: string;
  readonly host: boolean;
  readonly listening: boolean;
  readonly isDefault: boolean;
  readonly agentsPaused?: true;
  readonly settings?: MachineSettingsLine;
}

const readPlatform = Schema.decodeUnknownOption(Schema.Literals(Object.values(DEVICE_PLATFORM)));
const readMode = Schema.decodeUnknownOption(machineCommandModeSchema);

function settingsOf(row: MachineLiveRow): MachineSettingsLine | undefined {
  const mode = readMode(row.commandMode);

  if (Option.isNone(mode)) return undefined;

  return {
    commandMode: mode.value,
    ...(row.computerUse === null ? undefined : { computerUse: row.computerUse }),
    alwaysAllowedApps: row.alwaysAllowedApps ?? [],
  };
}

export function machinesOfLiveRows(rows: readonly MachineLiveRow[]): readonly MachineLine[] {
  return orderedLiveRows(MACHINES_READ.parts.machines, rows).map((row) => {
    const platform = readPlatform(row.platform);
    const settings = settingsOf(row);

    return {
      id: row.id,
      name: row.name,
      ...(Option.isSome(platform) ? { platform: platform.value } : undefined),
      ...(row.machineId === null ? undefined : { machineId: row.machineId }),
      ...(row.model === null ? undefined : { model: row.model }),
      host: row.host,
      listening: row.listening,
      isDefault: row.isDefault,
      ...(row.agentsPaused ? { agentsPaused: true as const } : undefined),
      ...(settings === undefined ? undefined : { settings }),
    };
  });
}

export function commandMachines(machines: readonly MachineLine[]): readonly MachineLine[] {
  return machines.filter((machine) => machine.settings !== undefined);
}

export function machineLetsAgents(machine: MachineLine): boolean {
  const settings = machine.settings;

  if (settings === undefined) return false;

  return settings.commandMode !== MACHINE_COMMAND_MODE.NEVER || settings.computerUse !== false;
}
