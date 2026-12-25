import {
  ALLOWED_COMMAND_ADDED,
  type AllowedCommandRow,
  addAllowedCommand,
  editAllowedCommand,
  listAllowedCommands,
  removeAllowedCommand,
} from "@repo/database/models/account-allowed-commands";
import {
  ALLOWED_COMMAND_QUERY,
  type AllowedCommandsAnswer,
} from "@repo/features/allowed-command-wire";
import { hostedOperations } from "@repo/features/contract";
import { DateTime, Effect } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { settleSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hostedPart } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

const RETIRED_SETUP_KEY = "always-allowed";

export interface AllowedCommandsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function answerOf(rows: readonly AllowedCommandRow[]): AllowedCommandsAnswer {
  return {
    commands: rows.map((row) => ({
      id: row.id,
      prefix: row.prefix,
      agentId: row.agentId,
      addedAt: row.createdAt.getTime(),
    })),
  };
}

export function allowedCommandsProcedures(seams: AllowedCommandsProcedureSeams) {
  const signedIn = hostedPart.use(accountMiddleware(seams.resolveUserId));

  const listed = (userId: string) =>
    Effect.map(hostedStoreOrUnavailable(listAllowedCommands(userId)), answerOf);

  const changed = (userId: string) =>
    Effect.andThen(settleSetupAsks(userId, RETIRED_SETUP_KEY), listed(userId));

  return signedIn.router({
    allowedCommands: handle(hostedOperations["account.allowedCommands"], function* ({ userId }) {
      return yield* listed(userId);
    }),

    addAllowedCommand: handle(
      hostedOperations["account.addAllowedCommand"],
      function* ({ input, userId }) {
        const at = yield* DateTime.nowAsDate;

        const added = yield* hostedStoreOrUnavailable(
          addAllowedCommand({ userId, prefix: input.prefix, agentId: null, at }),
        );

        if (added === ALLOWED_COMMAND_ADDED.FULL) {
          return yield* Effect.fail(HOSTED_REFUSAL.ALLOWED_COMMANDS_FULL);
        }

        return yield* changed(userId);
      },
    ),

    editAllowedCommand: handle(
      hostedOperations["account.editAllowedCommand"],
      function* ({ input, userId }) {
        const at = yield* DateTime.nowAsDate;

        yield* hostedStoreOrUnavailable(
          editAllowedCommand({ userId, id: input.id, prefix: input.prefix, at }),
        );

        return yield* changed(userId);
      },
    ),

    removeAllowedCommand: handle(
      hostedOperations["account.removeAllowedCommand"],
      function* ({ input, userId }) {
        yield* hostedStoreOrUnavailable(
          removeAllowedCommand(userId, input.query[ALLOWED_COMMAND_QUERY.ID]),
        );

        return yield* changed(userId);
      },
    ),
  });
}
