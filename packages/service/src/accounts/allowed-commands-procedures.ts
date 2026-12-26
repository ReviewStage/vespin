import type { MemberDatabase } from "@repo/database/core/scoped-db";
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

  const listed = (db: MemberDatabase) =>
    Effect.map(hostedStoreOrUnavailable(listAllowedCommands(db)), answerOf);

  const changed = (db: MemberDatabase) =>
    Effect.andThen(settleSetupAsks(db.userId, RETIRED_SETUP_KEY), listed(db));

  return signedIn.router({
    allowedCommands: handle(hostedOperations["account.allowedCommands"], function* ({ db }) {
      return yield* listed(db);
    }),

    addAllowedCommand: handle(
      hostedOperations["account.addAllowedCommand"],
      function* ({ input, db }) {
        const at = yield* DateTime.nowAsDate;

        const added = yield* hostedStoreOrUnavailable(
          addAllowedCommand(db, { prefix: input.prefix, agentId: null, at }),
        );

        if (added === ALLOWED_COMMAND_ADDED.FULL) {
          return yield* Effect.fail(HOSTED_REFUSAL.ALLOWED_COMMANDS_FULL);
        }

        return yield* changed(db);
      },
    ),

    editAllowedCommand: handle(
      hostedOperations["account.editAllowedCommand"],
      function* ({ input, db }) {
        const at = yield* DateTime.nowAsDate;

        yield* hostedStoreOrUnavailable(
          editAllowedCommand(db, { id: input.id, prefix: input.prefix, at }),
        );

        return yield* changed(db);
      },
    ),

    removeAllowedCommand: handle(
      hostedOperations["account.removeAllowedCommand"],
      function* ({ input, db }) {
        yield* hostedStoreOrUnavailable(
          removeAllowedCommand(db, input.query[ALLOWED_COMMAND_QUERY.ID]),
        );

        return yield* changed(db);
      },
    ),
  });
}
