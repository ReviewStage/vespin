import { queryBuilder } from "@repo/database/core/query";
import { machineCommand } from "@repo/database/schemas/machine-command";
import { TOPIC } from "@repo/database/sync/notification";
import { machineCommandSync } from "@repo/database/sync/tables";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import { machineCommandKindsRead } from "@repo/features/machine-command-wire";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { bindLiveRead, columnAs, liveRowsStatement, WATCHED_LOOK } from "../live-read-binding.js";

export const machineCommandsRead = bindLiveRead(MACHINE_COMMANDS_READ, {
  reads: [machineCommandSync],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, kinds, device }) => ({
    commands: liveRowsStatement(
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
            ),
          ),
    ),
  }),
  look: WATCHED_LOOK,
});
