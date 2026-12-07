import { useQuery } from "@tanstack/react-query";
import { appStateQuery, selectRefusedAgents } from "../use-app-state.js";

const NONE: readonly string[] = [];

export function useFailedAgents(): readonly string[] {
  return useQuery({ ...appStateQuery, select: selectRefusedAgents }).data ?? NONE;
}
