import {
  readPushDeviceStatus,
  registerPushDevice,
  setPushDeviceNotify,
  unregisterPushDevice,
} from "@repo/database/models/push-device-store";
import { presentedClient } from "@repo/features/client-identity";
import { hostedOperations } from "@repo/features/contract";
import type { PushDeviceDoneAnswer } from "@repo/features/push-device-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { refreshLiveActivitiesAfterResponse } from "./live-activities.js";

export interface PushDevicesProcedureSeams {
  resolveUserId: UserIdResolver;
}

const DONE: PushDeviceDoneAnswer = { done: true };

export function pushDevicesProcedures(seams: PushDevicesProcedureSeams) {
  const signedIn = hosted.pushDevices.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    register: handle(
      hostedOperations["pushDevices.register"],
      function* ({ input, userId, request }) {
        const client = presentedClient(request.headers);
        yield* hostedStoreOrUnavailable(
          registerPushDevice(userId, {
            token: input.token.toLowerCase(),
            environment: input.environment,
            bundleId: input.bundleId,
            ...(client === undefined ? undefined : { apiVersion: client.apiVersion }),
          }),
        );

        return DONE;
      },
    ),

    unregister: handle(hostedOperations["pushDevices.unregister"], function* ({ input, userId }) {
      yield* hostedStoreOrUnavailable(
        unregisterPushDevice(userId, {
          token: input.token.toLowerCase(),
          environment: input.environment,
        }),
      );

      return DONE;
    }),

    status: handle(hostedOperations["pushDevices.status"], function* ({ input, userId }) {
      const standing = yield* hostedStoreOrUnavailable(
        readPushDeviceStatus(userId, {
          token: input.token.toLowerCase(),
          environment: input.environment,
        }),
      );

      if (Option.isNone(standing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return standing.value;
    }),

    notify: handle(hostedOperations["pushDevices.notify"], function* ({ input, userId }) {
      const held = yield* hostedStoreOrUnavailable(
        setPushDeviceNotify(
          userId,
          { token: input.token.toLowerCase(), environment: input.environment },
          input.notify,
        ),
      );

      if (!held) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      yield* refreshLiveActivitiesAfterResponse([userId]);

      return DONE;
    }),
  });
}
