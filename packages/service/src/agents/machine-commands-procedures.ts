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
  markMachineListening,
  settleMachineCommand,
} from "@repo/database/models/machine-command-store";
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
import { storeMachineCommandRecording } from "../storage/queue-bytes.js";
import { claimedMachineCommand, machineCommandsFor } from "./machine-command.js";

export interface MachineCommandsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function machineCommandsProcedures(seams: MachineCommandsProcedureSeams) {
  const machineCommands = hosted.machineCommands.use(bearerOnlyMiddleware(seams.resolveUserId));

  return {
    waiting: machineCommands.waiting.effect(function* ({ context, input }) {
      const kinds = machineCommandKindsRead(input.kinds);
      const commands = yield* hostedStoreOrUnavailable(machineCommandsFor(context.db, kinds));

      return { commands };
    }),
    settle: machineCommands.settle.effect(function* ({ context, input }) {
      const settled = yield* hostedStoreOrUnavailable(
        settleMachineCommand(context.db, input.id, input.result),
      );

      if (!settled) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { settled: true } as const;
    }),
    recording: machineCommands.recording.effect(function* ({ context, input }) {
      const bytes = Base64.decode(input.mp4);

      if (
        Result.isFailure(bytes) ||
        bytes.success.byteLength > COMPUTER_RECORDING_BOUNDS.MAX_BYTES ||
        mp4Dimensions(bytes.success) === undefined
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const kept = yield* hostedStoreOrUnavailable(
        storeMachineCommandRecording(context.db, input.id, bytes.success),
      );

      if (!kept) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { kept: true } as const;
    }),
    claim: machineCommands.claim.effect(function* ({ context, input }) {
      const claimed = yield* hostedStoreOrUnavailable(
        claimedMachineCommand(context.db, input.id, input.deviceId),
      );

      if (Option.isNone(claimed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { command: claimed.value };
    }),
    listening: machineCommands.listening.effect(function* ({ context, input }) {
      yield* hostedStoreOrUnavailable(
        markMachineListening(context.db, input.deviceId, input.usage),
      );

      return { listening: true } as const;
    }),
    join: machineCommands.join.effect(function* ({ context, input }) {
      const joined = yield* hostedStoreOrUnavailable(joinCommandDevice(context.db, input));

      if (Option.isNone(joined)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { settings: joined.value };
    }),
    saveDeviceSettings: machineCommands.saveDeviceSettings.effect(function* ({ context, input }) {
      const saved = yield* hostedStoreOrUnavailable(
        saveCommandDeviceSettings(context.db, input.deviceId, input.settings),
      );

      if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      yield* settleMachineCommandsAsks(context.userId, input.deviceId, input.settings.commandMode);

      return { saved: true } as const;
    }),
    saveDeviceAppLooks: machineCommands.saveDeviceAppLooks.effect(function* ({ context, input }) {
      const saved = yield* hostedStoreOrUnavailable(
        saveDeviceAppLooks(context.db, input.deviceId, input.looks),
      );

      if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { saved: true } as const;
    }),
    ask: machineCommands.ask.effect(function* ({ context, input }) {
      const { stands, answer } = yield* hostedStoreOrUnavailable(postMachineAsk(context.db, input));

      if (!stands) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return answer === undefined ? {} : { answer };
    }),
    lapseAsk: machineCommands.lapseAsk.effect(function* ({ context, input }) {
      const answer = yield* hostedStoreOrUnavailable(lapseMachineAsk(context.db, input.id));

      return answer === undefined ? {} : { answer };
    }),
    closeAsk: machineCommands.closeAsk.effect(function* ({ context, input }) {
      yield* hostedStoreOrUnavailable(closeMachineAsk(context.db, input.id));

      return { closed: true } as const;
    }),
  };
}
