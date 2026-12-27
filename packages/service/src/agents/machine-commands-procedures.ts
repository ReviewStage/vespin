import {
  joinCommandDevice,
  saveCommandDeviceSettings,
  saveDeviceAppLooks,
} from "@repo/database/models/device-store";
import {
  closeMachineAsk,
  lapseMachineAsk,
  postMachineAsk,
} from "@repo/database/models/machine-command-ask-store";
import {
  keepMachineCommandRecording,
  markMachineListening,
  settleMachineCommand,
} from "@repo/database/models/machine-command-store";
import { hostedOperations } from "@repo/features/contract";
import {
  COMPUTER_RECORDING_BOUNDS,
  machineCommandKindsRead,
} from "@repo/features/machine-command-wire";
import { mp4Dimensions } from "@repo/features/video-signature";
import { Effect, Option, Result } from "effect";
import { Base64 } from "effect/encoding";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { settleMachineCommandsAsks } from "../inbox/setup-asks.js";
import { bearerOnlyMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { claimedMachineCommand, machineCommandsFor } from "./machine-command.js";

export interface MachineCommandsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function machineCommandsProcedures(seams: MachineCommandsProcedureSeams) {
  const resource = hosted.machineCommands.use(bearerOnlyMiddleware(seams.resolveUserId));

  return resource.router({
    waiting: handle(hostedOperations["machineCommands.waiting"], function* ({ input, db }) {
      const kinds = machineCommandKindsRead(input.kinds);
      const commands = yield* hostedStoreOrUnavailable(machineCommandsFor(db, kinds));

      return { commands };
    }),
    settle: handle(hostedOperations["machineCommands.settle"], function* ({ input, db }) {
      const settled = yield* hostedStoreOrUnavailable(
        settleMachineCommand(db, input.id, input.result),
      );

      if (!settled) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { settled: true } as const;
    }),
    recording: handle(hostedOperations["machineCommands.recording"], function* ({ input, db }) {
      const bytes = Base64.decode(input.mp4);

      if (
        Result.isFailure(bytes) ||
        bytes.success.byteLength > COMPUTER_RECORDING_BOUNDS.MAX_BYTES ||
        mp4Dimensions(bytes.success) === undefined
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const kept = yield* hostedStoreOrUnavailable(
        keepMachineCommandRecording(db, input.id, bytes.success),
      );

      if (!kept) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { kept: true } as const;
    }),
    claim: handle(hostedOperations["machineCommands.claim"], function* ({ input, db }) {
      const claimed = yield* hostedStoreOrUnavailable(
        claimedMachineCommand(db, input.id, input.deviceId),
      );

      if (Option.isNone(claimed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { command: claimed.value };
    }),
    listening: handle(hostedOperations["machineCommands.listening"], function* ({ input, db }) {
      yield* hostedStoreOrUnavailable(markMachineListening(db, input.deviceId, input.usage));

      return { listening: true } as const;
    }),
    join: handle(hostedOperations["machineCommands.join"], function* ({ input, db }) {
      const joined = yield* hostedStoreOrUnavailable(joinCommandDevice(db, input));

      if (Option.isNone(joined)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { settings: joined.value };
    }),
    saveDeviceSettings: handle(
      hostedOperations["machineCommands.saveDeviceSettings"],
      function* ({ input, db, userId }) {
        const saved = yield* hostedStoreOrUnavailable(
          saveCommandDeviceSettings(db, input.deviceId, input.settings),
        );

        if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        yield* settleMachineCommandsAsks(userId, input.deviceId, input.settings.commandMode);

        return { saved: true } as const;
      },
    ),
    saveDeviceAppLooks: handle(
      hostedOperations["machineCommands.saveDeviceAppLooks"],
      function* ({ input, db }) {
        const saved = yield* hostedStoreOrUnavailable(
          saveDeviceAppLooks(db, input.deviceId, input.looks),
        );

        if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        return { saved: true } as const;
      },
    ),
    ask: handle(hostedOperations["machineCommands.ask"], function* ({ input, db }) {
      const { stands, answer } = yield* hostedStoreOrUnavailable(postMachineAsk(db, input));

      if (!stands) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return answer === undefined ? {} : { answer };
    }),
    lapseAsk: handle(hostedOperations["machineCommands.lapseAsk"], function* ({ input, db }) {
      const answer = yield* hostedStoreOrUnavailable(lapseMachineAsk(db, input.id));

      return answer === undefined ? {} : { answer };
    }),
    closeAsk: handle(hostedOperations["machineCommands.closeAsk"], function* ({ input, db }) {
      yield* hostedStoreOrUnavailable(closeMachineAsk(db, input.id));

      return { closed: true } as const;
    }),
  });
}
