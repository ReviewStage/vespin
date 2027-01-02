import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { useHostActs, useTransportLiveRead, workspaceVariablesQuery } from "@repo/host/react";
import { BUZZ } from "@repo/ui-native";
import { useWrite } from "./use-write.js";
import type { SectionRead, VariablesRead, VariableWrites } from "./variables-section.js";

export function heldSectionRead<Answer>(
  read: HeldRead<Answer>,
  retry: () => void,
): SectionRead<Answer> {
  return { data: heldValue(read), failed: read.standing === HELD_STANDING.NEVER_FAILED, retry };
}

interface WorkspaceVariables {
  readonly read: VariablesRead;
  readonly live: boolean;
}

export function useWorkspaceVariables(workspaceId: string): WorkspaceVariables {
  const { held, retry } = useTransportLiveRead(workspaceVariablesQuery(workspaceId));
  const read = heldSectionRead(held, () => void retry());

  return {
    read: { ...read, data: read.data === undefined ? undefined : { variables: read.data } },
    live: held.standing === HELD_STANDING.LIVE,
  };
}

export function useWorkspaceVariableWrites(workspaceId: string): VariableWrites {
  const acts = useHostActs();
  const write = useWrite();
  const saying = { retry: true, went: BUZZ.SUCCESS } as const;

  return {
    save: ({ name, value, secret }) =>
      void write(
        () =>
          acts[ACT_KIND.WORKSPACE_ENVIRONMENT_SAVE]({
            workspaceId,
            secret,
            variables: [{ name, value }],
          }),
        saying,
      ),
    remove: (name) =>
      void write(() => acts[ACT_KIND.WORKSPACE_ENVIRONMENT_DELETE]({ workspaceId, name }), saying),
  };
}
