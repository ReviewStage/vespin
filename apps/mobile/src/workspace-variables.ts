import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { BUZZ } from "@repo/ui-native";
import { useCallback } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";
import { logRefused } from "./log-refused.js";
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
  const acts = useHostActs();

  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW]({ workspaceId: id }),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_ENVIRONMENT][workspaceId],
      [workspaceId],
    ),
  );

  const read = heldSectionRead(
    held,
    () =>
      void acts[ACT_KIND.WORKSPACE_ENVIRONMENT_RETRY]({ workspaceId }).catch(
        logRefused("Reading the variables again"),
      ),
  );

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
