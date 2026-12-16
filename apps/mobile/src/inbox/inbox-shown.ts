import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";

export function useInboxShown(): boolean {
  const { data: inbox } = useQuery({
    ...appStateQuery,
    select: (state) => selectAppSettingsView(state)?.inbox,
  });

  return inbox !== false;
}
