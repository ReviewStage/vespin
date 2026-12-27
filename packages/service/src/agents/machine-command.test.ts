import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import {
  claimMachineCommands,
  markMachineListening,
  settleMachineCommand,
} from "@repo/database/models/machine-command-store";
import {
  DEVICE_LAYOUT,
  getTestDB,
  openAccount,
  openAgentConversation,
  openWorkspace,
} from "@repo/database/testing";
import {
  MACHINE_COMMAND_BOUNDS,
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
} from "@repo/features/machine-command-wire";
import { unparsedWire } from "@repo/wire";
import { DateTime, Effect } from "effect";
import { expect } from "vitest";
import { answeredUntilDone } from "../testing/host-mac-fake.js";
import { MACHINE_COMMAND_STATUS, runOnMacTool } from "./machine-command.js";

const LIMIT = MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS;

it.layer(getTestDB())("the run_on_mac tool", (it) => {
  it.effect("runs a command at the size limit and refuses a longer one by its size", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const conversationId = yield* openAgentConversation(owner, yield* openWorkspace(owner));
      const target = { userId: owner, conversationId };
      const deviceId = randomUUID();
      yield* registerDevice(owner, { id: deviceId, name: "Laptop", ...DEVICE_LAYOUT });
      yield* saveCommandDeviceSettings(yield* memberDb(owner), deviceId, {
        commandMode: MACHINE_COMMAND_MODE.ALWAYS,
        alwaysAllowedApps: [],
      });
      yield* markMachineListening(yield* memberDb(owner), deviceId);

      const run = (command: string) =>
        runOnMacTool(target, unparsedWire({ command, description: "Print a long line" }));

      expect(yield* run("x".repeat(LIMIT + 1))).toEqual({
        status: MACHINE_COMMAND_STATUS.NOT_RUN,
        reason:
          "Not run: `command` is 100001 characters, and one call takes at most 100000. " +
          "Split it over several calls.",
      });

      const longest = "x".repeat(LIMIT);

      const answering = Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const since = new Date(now.getTime() - 60_000);

        for (const queued of yield* claimMachineCommands(
          yield* memberDb(owner),
          since,
          [MACHINE_COMMAND_KIND.SHELL],
          deviceId,
        )) {
          yield* settleMachineCommand(yield* memberDb(owner), queued.id, {
            exitCode: 0,
            stdout: "command" in queued && queued.command === longest ? "whole" : "cut",
            stderr: "",
            truncated: false,
            timedOut: false,
          });
        }
      });

      expect(yield* answeredUntilDone(run(longest), answering)).toEqual({
        status: MACHINE_COMMAND_STATUS.RAN,
        exitCode: 0,
        stdout: "whole",
        stderr: "",
        truncated: false,
        timedOut: false,
        machine: {
          id: deviceId,
          name: "Laptop",
          owner: { userId: owner, name: expect.any(String) },
        },
      });
    }),
  );
});
