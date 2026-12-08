import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { machineCommand } from "@repo/database/schemas/machine-command";
import { TOPIC } from "@repo/database/sync/notification";
import { machineCommandSync } from "@repo/database/sync/tables";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import { machineCommandKindsRead } from "@repo/features/machine-command-wire";
import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";

interface CommandsParams {
  readonly userId: string;
  readonly kinds: string;
  readonly device: string;
}

function commandsStatement({ userId, kinds, device }: CommandsParams, narrowed?: SQL) {
  return liveRowsStatement(
    MACHINE_COMMANDS_READ.parts.commands,
    {
      ordered: false,
      columns: {
        id: machineCommand.id,
        kind: machineCommand.kind,
        // SAFETY: a shell command, the one kind a Mac reads, always holds its text, which the column alone does not say; it is selected as the column, so the statement names it as it always did.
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
            eq(machineCommand.userId, userId),
            device === ""
              ? isNull(machineCommand.deviceId)
              : or(isNull(machineCommand.deviceId), eq(machineCommand.deviceId, device)),
            inArray(machineCommand.kind, machineCommandKindsRead(kinds)),
            isNull(machineCommand.claimedAt),
            narrowed,
          ),
        ),
  );
}

export const machineCommandsRead = bindLiveRead(MACHINE_COMMANDS_READ, {
  reads: [machineCommandSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params) => ({ commands: commandsStatement(params) }),
  delta: {
    whole: [],
    anyTopic: [],
    own: { commands: machineCommandSync },
    statements: (params, moved) => ({
      commands: commandsStatement(
        params,
        liveKeysIn(machineCommand.id, moved.keys(machineCommandSync, machineCommand.id)),
      ),
    }),
  },
  look: WATCHED_LOOK,
});
