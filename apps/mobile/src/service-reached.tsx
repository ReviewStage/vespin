import { selectLiveMark } from "@repo/host/app-state-reads";
import { ServiceReached } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { OFFLINE_MARKS } from "./use-write.js";

export function ServiceReachedByPhone({ children }: { readonly children: ReactNode }) {
  const { data: mark } = useQuery({ ...appStateQuery, select: selectLiveMark });

  return <ServiceReached value={!OFFLINE_MARKS.has(mark)}>{children}</ServiceReached>;
}
