import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useOnOwnTab } from "../tab-route.js";
import { type LaterShownRow, laterOpens } from "./use-later.js";

export function useLaterRowOpen(): (row: LaterShownRow) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return useCallback(
    (row) => {
      const route = laterOpens(row.subject);

      if (route !== undefined) router.push(onOwnTab(route));
    },
    [router, onOwnTab],
  );
}
