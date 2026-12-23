import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { COMMAND_FAMILY, command } from "@repo/database/schemas/command";
import { TOPIC } from "@repo/database/sync/notification";
import { commandSync } from "@repo/database/sync/tables";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import {
  type MachineCommandKind,
  machineCommandKindsRead,
} from "@repo/features/machine-command-wire";
import { and, eq, inArray, isNull, not, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, columnAs, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";

interface CommandsParams {
  readonly userId: string;
  readonly kinds: string;
  readonly device: string;
}

function commandScope({ kinds, device }: CommandsParams): SQL {
  return (
    and(
      eq(command.family, COMMAND_FAMILY.MACHINE_COMMAND),
      device === ""
        ? isNull(command.deviceId)
        : or(isNull(command.deviceId), eq(command.deviceId, device)),
      inArray(command.kind, machineCommandKindsRead(kinds)),
    ) ?? sql`false`
  );
}

function outOfScope(params: CommandsParams, moved: SyncMoved) {
  return liveStatementOf(
    queryBuilder
      .select({ id: command.id })
      .from(command)
      .where(
        and(liveKeysIn(command.id, moved.keys(commandSync, command.id)), not(commandScope(params))),
      ),
  );
}

function commandsStatement(params: CommandsParams, narrowed?: SQL) {
  return liveRowsStatement(
    MACHINE_COMMANDS_READ.parts.commands,
    {
      ordered: false,
      columns: {
        id: command.id,
        kind: columnAs<MachineCommandKind>(command.kind),
        command: columnAs<string>(command.command),
        timeoutSeconds: columnAs<number>(command.timeoutSeconds),
      },
      instants: { queuedAt: command.createdAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(command)
        .where(
          and(
            eq(command.userId, params.userId),
            commandScope(params),
            isNull(command.claimedAt),
            narrowed,
          ),
        ),
  );
}

export const machineCommandsRead = bindLiveRead(MACHINE_COMMANDS_READ, {
  reads: [commandSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params) => ({ commands: commandsStatement(params) }),
  delta: {
    whole: [],
    anyTopic: [],
    own: { commands: commandSync },
    withheld: (params, moved) => ({ commands: outOfScope(params, moved) }),
    statements: (params, moved) => ({
      commands: commandsStatement(
        params,
        liveKeysIn(command.id, moved.keys(commandSync, command.id)),
      ),
    }),
  },
  look: WATCHED_LOOK,
});
