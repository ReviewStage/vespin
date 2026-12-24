import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { machineCommand } from "@repo/database/schemas/machine-command";
import { TOPIC } from "@repo/database/sync/notification";
import { machineCommandSync } from "@repo/database/sync/tables";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import { machineCommandKindsRead } from "@repo/features/machine-command-wire";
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

function commandScope({ kinds, device }: CommandsParams): SQL {
  return (
    and(
      device === ""
        ? isNull(machineCommand.deviceId)
        : or(isNull(machineCommand.deviceId), eq(machineCommand.deviceId, device)),
      inArray(machineCommand.kind, machineCommandKindsRead(kinds)),
    ) ?? sql`false`
  );
}

function outOfScope(params: CommandsParams, moved: SyncMoved) {
  return liveStatementOf(
    queryBuilder
      .select({ id: machineCommand.id })
      .from(machineCommand)
      .where(
        and(
          liveKeysIn(machineCommand.id, moved.keys(machineCommandSync, machineCommand.id)),
          not(commandScope(params)),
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
        id: machineCommand.id,
        kind: machineCommand.kind,
        command: columnAs<string>(machineCommand.command),
        timeoutSeconds: machineCommand.timeoutSeconds,
      },
      instants: { queuedAt: machineCommand.queuedAt },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(machineCommand)
        .where(
          and(
            selfScope(viewer, machineCommand.userId),
            commandScope(params),
            isNull(machineCommand.claimedAt),
            narrowed,
          ),
        ),
  );
}

export const machineCommandsRead = bindLiveRead(MACHINE_COMMANDS_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [machineCommandSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params, viewer) => ({ commands: commandsStatement(params, viewer) }),
  delta: {
    whole: [],
    anyTopic: [],
    own: { commands: machineCommandSync },
    withheld: (params, moved) => ({ commands: outOfScope(params, moved) }),
    statements: (params, moved, viewer) => ({
      commands: commandsStatement(
        params,
        viewer,
        liveKeysIn(machineCommand.id, moved.keys(machineCommandSync, machineCommand.id)),
      ),
    }),
  },
  look: WATCHED_LOOK,
});
