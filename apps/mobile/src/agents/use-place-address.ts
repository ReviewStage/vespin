import { type LinkDestination, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { appStateQuery } from "../host/app-state-query.js";

export function usePlaceAddress(
  workspaceId: string | undefined,
): (place: LinkDestination) => string | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;
  const step = workspaces === undefined ? undefined : linkWorkspaceStep(workspaceId, workspaces);

  const address = useCallback(
    (place: LinkDestination) => (step === undefined ? undefined : linkOf(place, step)),
    [step],
  );

  return address;
}
