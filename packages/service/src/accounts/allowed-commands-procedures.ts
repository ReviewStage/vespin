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
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { DateTime, Effect } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { settleSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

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
  const signedIn = hosted.account.use(accountMiddleware(seams.resolveUserId));

  const listed = (userId: string) =>
    Effect.map(hostedStoreOrUnavailable(listAllowedCommands(userId)), answerOf);

  const changed = (userId: string) =>
    Effect.andThen(settleSetupAsks(userId, SETTINGS_SEARCH_ROW.ALWAYS_ALLOWED), listed(userId));

  return {
    allowedCommands: signedIn.allowedCommands.effect(function* ({ context }) {
      return yield* listed(context.userId);
    }),

    addAllowedCommand: signedIn.addAllowedCommand.effect(function* ({ context, input }) {
      const at = yield* DateTime.nowAsDate;

      const added = yield* hostedStoreOrUnavailable(
        addAllowedCommand({ userId: context.userId, prefix: input.prefix, agentId: null, at }),
      );

      if (added === ALLOWED_COMMAND_ADDED.FULL) {
        return yield* Effect.fail(HOSTED_REFUSAL.ALLOWED_COMMANDS_FULL);
      }

      return yield* changed(context.userId);
    }),

    editAllowedCommand: signedIn.editAllowedCommand.effect(function* ({ context, input }) {
      const at = yield* DateTime.nowAsDate;

      yield* hostedStoreOrUnavailable(
        editAllowedCommand({ userId: context.userId, id: input.id, prefix: input.prefix, at }),
      );

      return yield* changed(context.userId);
    }),

    removeAllowedCommand: signedIn.removeAllowedCommand.effect(function* ({ context, input }) {
      yield* hostedStoreOrUnavailable(
        removeAllowedCommand(context.userId, input.query[ALLOWED_COMMAND_QUERY.ID]),
      );

      return yield* changed(context.userId);
    }),
  };
}
