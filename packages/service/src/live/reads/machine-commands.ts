import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { COMMAND_FAMILY, commandTable } from "@repo/database/schemas/command";
import { TOPIC } from "@repo/database/sync/notification";
import { commandSync } from "@repo/database/sync/tables";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import {
  type MachineCommandKind,
  machineCommandKindsRead,
} from "@repo/features/machine-command-wire";
import type { Viewer } from "@repo/wire";
import { and, eq, inArray, isNull, not, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, columnAs, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

interface CommandsParams {
  readonly userId: string;
  readonly kinds: string;
  readonly device: string;
}

function commandInScope({ kinds, device }: CommandsParams): SQL {
  return (
    and(
      eq(commandTable.family, COMMAND_FAMILY.MACHINE_COMMAND),
      device === ""
        ? isNull(commandTable.deviceId)
        : or(isNull(commandTable.deviceId), eq(commandTable.deviceId, device)),
      inArray(commandTable.kind, machineCommandKindsRead(kinds)),
    ) ?? sql`false`
  );
}

function outOfScope(params: CommandsParams, moved: SyncMoved) {
  return liveStatementOf(
    queryBuilder
      .select({ id: commandTable.id })
      .from(commandTable)
      .where(
        and(
          liveKeysIn(commandTable.id, moved.keys(commandSync, commandTable.id)),
          not(commandInScope(params)),
        ),
      ),
  );
}

function commandsStatement(params: CommandsParams, viewer: Viewer, narrowed?: SQL) {
  return liveRowsStatement(
    MACHINE_COMMANDS_READ.parts.commands,
    {
      ordered: false,
      columns: {
        id: commandTable.id,
        kind: columnAs<MachineCommandKind>(commandTable.kind),
        command: columnAs<string>(commandTable.command),
        timeoutSeconds: columnAs<number>(commandTable.timeoutSeconds),
      },
      instants: { queuedAt: commandTable.createdAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(commandTable)
        .where(
          and(
            selfScope(viewer, commandTable.userId),
            commandInScope(params),
            isNull(commandTable.result),
            narrowed,
          ),
        ),
  );
}

export const machineCommandsRead = bindLiveRead(MACHINE_COMMANDS_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [commandSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params, viewer) => ({ commands: commandsStatement(params, viewer) }),
  delta: {
    whole: [],
    anyTopic: [],
    own: { commands: commandSync },
    withheld: (params, moved) => ({ commands: outOfScope(params, moved) }),
    statements: (params, moved, viewer) => ({
      commands: commandsStatement(
        params,
        viewer,
        liveKeysIn(commandTable.id, moved.keys(commandSync, commandTable.id)),
      ),
    }),
  },
  look: WATCHED_LOOK,
});
