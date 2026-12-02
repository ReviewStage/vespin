import { writeViewChoice } from "@repo/database/models/account-view-choices";
import { viewChoicePlaced, viewChoiceStored } from "@repo/features/view-choice-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

export interface ViewChoicesProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function viewChoicesProcedures(seams: ViewChoicesProcedureSeams) {
  const signedIn = hosted.account.use(accountMiddleware(seams.resolveUserId));

  return {
    writeViewChoice: signedIn.writeViewChoice.effect(function* ({ context, input }) {
      const { id, key, workspaceId } = input;

      if (!viewChoicePlaced(key, workspaceId)) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const value = input.value === null ? null : viewChoiceStored(key, input.value);

      if (value === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      const written = yield* hostedStoreOrUnavailable(
        writeViewChoice(context.userId, { id, key, organizationId: workspaceId, value }),
      );

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return written.value;
    }),
  };
}
