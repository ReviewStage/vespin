import { writeViewChoice } from "@repo/database/models/account-view-choices";
import { hostedOperations } from "@repo/features/contract";
import { viewChoicePlaced, viewChoiceStored } from "@repo/features/view-choice-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hostedPart } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

export interface ViewChoicesProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function viewChoicesProcedures(seams: ViewChoicesProcedureSeams) {
  const signedIn = hostedPart.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    writeViewChoice: handle(
      hostedOperations["account.writeViewChoice"],
      function* ({ input, userId }) {
        const { id, key, workspaceId } = input;

        if (!viewChoicePlaced(key, workspaceId)) {
          return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
        }

        const value = input.value === null ? null : viewChoiceStored(key, input.value);

        if (value === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

        const written = yield* hostedStoreOrUnavailable(
          writeViewChoice(userId, { id, key, organizationId: workspaceId, value }),
        );

        if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        return written.value;
      },
    ),
  });
}
