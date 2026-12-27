import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { useLeavePage } from "./leave-page.js";
import type { KeptWords } from "./use-kept-words.js";

export function useCloseSheet(kept?: Pick<KeptWords, "asking">): () => void {
  const router = useRouter();
  const closing = useRef(false);
  const leavePage = useLeavePage();
  const asking = kept?.asking ?? false;

  useEffect(() => {
    if (asking) closing.current = false;
  }, [asking]);

  return useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    leavePage(() => router.back());
  }, [router, leavePage]);
}
