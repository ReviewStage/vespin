import type { HostedDeviceAgentClient, HostedMachineCommandClient } from "@repo/features";
import type { DeviceArch, DeviceMachine, DevicePlatform } from "@repo/features/device-agent-wire";
import type {
  MachineCommandMode,
  MachineDeviceSettings,
  MachineUsage,
} from "@repo/features/machine-command-wire";
import type { KeepAwake } from "@repo/settings";
import { Context, type Effect, type Option, type Path, type Scope, type Stream } from "effect";
import type * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import type { ChildProcessSpawner } from "effect/process";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import type { ComputerUseHelperSeam } from "./computer-use-helper.js";
import type {
  AGENT_ACTS,
  MACHINE_COMMAND_ACTS,
  MACHINE_COMMAND_FOLLOWS,
} from "./contract/index.js";
import type { Environment, Reporter, ThisMacHost } from "./effect/seams.js";
import type { HeldKeptStore } from "./held-kept.js";
import type { HostActTable } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import type { RunMode } from "./run-mode.js";
import type { ThisMachineDevice } from "./this-machine-device.js";
import type { WindowFocus } from "./window-focus.js";

export type MachineCommandClient = Pick<
  HostedMachineCommandClient,
  | "liveRead"
  | "claim"
  | "listening"
  | "settle"
  | "postRecording"
  | "join"
  | "saveDeviceSettings"
  | "saveDeviceAppLooks"
  | "postAsk"
  | "lapseAsk"
  | "closeAsk"
  | "answerAsk"
>;

export interface MachineCommandsDevice extends ThisMachineDevice {
  readonly machine: Effect.Effect<
    {
      readonly name: string;
      readonly platform: DevicePlatform;
      readonly arch: DeviceArch;
    } & DeviceMachine
  >;
  readonly usage: Effect.Effect<
    MachineUsage | undefined,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  readonly settings: Effect.Effect<MachineDeviceSettings>;
  readonly applySettings: (settings: MachineDeviceSettings) => Effect.Effect<boolean>;
}

export interface MacComputerUse {
  readonly helper: ComputerUseHelperSeam;
  readonly enabled: Effect.Effect<boolean>;
  readonly allowedApps: Effect.Effect<readonly string[]>;
  readonly allowApp: (app: string) => Effect.Effect<boolean>;
}

export interface MachineCommandsDependencies {
  kernel: Pick<HostKernel, "emit" | "now"> & { runMode: Pick<RunMode, "sendsNetwork"> };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  mode: Effect.Effect<MachineCommandMode>;
  changed: Effect.Effect<Stream.Stream<unknown>, never, Scope.Scope>;
  allowAlways: Effect.Effect<boolean>;
  client: MachineCommandClient;
  computer?: MacComputerUse;
  turnEnded?: (agentId: string) => Effect.Effect<void>;
  agentName?: (agentId: string) => string | undefined;
  device?: MachineCommandsDevice;
  focus: WindowFocus;
  held?: HeldKeptStore | undefined;
}

export interface MachineCommandsComposer extends Composer {
  readonly acts: HostActTable<typeof MACHINE_COMMAND_ACTS> &
    HostActTable<typeof MACHINE_COMMAND_FOLLOWS>;
}

export interface ThisMacHostDependencies {
  kernel: Pick<HostKernel, "hostedServiceBaseUrl" | "createId" | "emit"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  accountId: () => string | undefined;
  keepAwake: Effect.Effect<KeepAwake>;
  settingsTold: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
  deviceIdFor?: (userId: string) => Effect.Effect<string>;
  hostListed: (
    deviceId: string,
  ) => Effect.Effect<Option.Option<boolean>, never, HttpClient.HttpClient>;
  client: Pick<HostedDeviceAgentClient, "enrollOwn">;
}

export type ThisMacHostServices =
  | Reporter
  | ThisMacHost
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient;

export type ThisMacHostActs = Pick<typeof AGENT_ACTS, "HOSTS_THIS_MAC_SET">;

export interface ThisMacHostComposer extends Composer {
  readonly acts: HostActTable<ThisMacHostActs>;
}

export type MachineCommandsServices =
  | Environment
  | Reporter
  | ChildProcessSpawner.ChildProcessSpawner
  | HttpClient.HttpClient
  | Scope.Scope;

export interface DeviceConcernsSeam {
  readonly machineCommands: (
    dependencies: MachineCommandsDependencies,
  ) => Effect.Effect<MachineCommandsComposer, never, MachineCommandsServices>;
  readonly thisMacHost: (
    dependencies: ThisMacHostDependencies,
  ) => Effect.Effect<ThisMacHostComposer, never, ThisMacHostServices>;
}

export class DeviceConcerns extends Context.Service<DeviceConcerns, DeviceConcernsSeam>()(
  "@repo/host/DeviceConcerns",
) {}
