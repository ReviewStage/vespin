import { ACT_KIND } from "@repo/host/acts";
import type { WarmView } from "@repo/host/warm-view";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback } from "react";
import { logRefused } from "../log-refused.js";
import { useHostActs } from "./host-provider.js";

export function useViewWarmed(view: WarmView | undefined): void {
  const acts = useHostActs();

  useFocusEffect(
    useCallback(() => {
      if (view === undefined) return undefined;
      const refused = logRefused("Reading a view ahead");
      acts[ACT_KIND.VIEW_WARM]({ view }).catch(refused);

      return () => {
        acts[ACT_KIND.VIEW_WARM]({}).catch(refused);
      };
    }, [acts, view]),
  );
}
