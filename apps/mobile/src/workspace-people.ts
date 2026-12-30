import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { useLeavePage } from "./leave-page.js";

export const ROLE_LABEL = "Role";

export function useBackWhenGone(gone: boolean): () => void {
  const router = useRouter();
  const leavePage = useLeavePage();
  const left = useRef(false);

  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;

    leavePage(() => {
      if (router.canGoBack()) router.back();
    });
  }, [router, leavePage]);

  useEffect(() => {
    if (gone) leave();
  }, [gone, leave]);

  return leave;
}
