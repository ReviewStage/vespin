import { selectDeveloperMode } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery } from "./host/app-state-query.js";

export function useDeveloperMode(): boolean {
  return useQuery({ ...appStateQuery, select: selectDeveloperMode }).data === true;
}
