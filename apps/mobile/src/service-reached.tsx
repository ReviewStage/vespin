import { selectLiveMark } from "@repo/host/app-state-reads";
import { ServiceReached } from "@repo/ui-native";

import type { ReactNode } from "react";
import { useAppState } from "./host/use-app-state.js";
import { OFFLINE_MARKS } from "./use-write.js";

export function ServiceReachedByPhone({ children }: { readonly children: ReactNode }) {
  const mark = useAppState(selectLiveMark);

  return <ServiceReached value={!OFFLINE_MARKS.has(mark)}>{children}</ServiceReached>;
}
