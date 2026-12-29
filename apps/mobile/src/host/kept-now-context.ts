import type { KeptNowRead } from "@repo/host/kept-now";
import { createContext, useContext } from "react";

export const KeptNowContext = createContext<KeptNowRead | undefined>(undefined);

export function useKeptNow(): KeptNowRead {
  const keptNow = useContext(KeptNowContext);

  if (keptNow === undefined)
    throw new Error("A screen read kept rows outside the host's provider.");

  return keptNow;
}
