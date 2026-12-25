import { DeviceConcerns } from "@repo/host/device-concerns";
import { Layer } from "effect";
import { composeMachineCommands } from "./compose-machine-commands.js";
import { composeThisMacHost } from "./compose-this-mac-host.js";

export const deviceConcernsLayer = Layer.succeed(DeviceConcerns, {
  machineCommands: composeMachineCommands,
  thisMacHost: composeThisMacHost,
});
