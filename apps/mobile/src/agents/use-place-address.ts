import { type LinkDestination, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { selectWorkspaces } from "@repo/host/app-state-reads";

import { useCallback } from "react";
import { useAppState } from "../host/use-app-state.js";

export function usePlaceAddress(
  workspaceId: string | undefined,
): (place: LinkDestination) => string | undefined {
  const workspaces = useAppState(selectWorkspaces);
  const step = workspaces === undefined ? undefined : linkWorkspaceStep(workspaceId, workspaces);

  const address = useCallback(
    (place: LinkDestination) => (step === undefined ? undefined : linkOf(place, step)),
    [step],
  );

  return address;
}
