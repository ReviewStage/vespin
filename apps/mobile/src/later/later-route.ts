import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useHeldRoute } from "../inbox/use-held-route.js";
import { useOnOwnTab } from "../tab-route.js";
import { type LaterShownRow, laterOpens } from "./use-later.js";

export function useLaterRowOpen(): (row: LaterShownRow) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const heldRoute = useHeldRoute();

  return useCallback(
    (row) => {
      const route = laterOpens(row.subject);

      if (route !== undefined) router.push(onOwnTab(heldRoute(route)));
    },
    [router, onOwnTab, heldRoute],
  );
}
