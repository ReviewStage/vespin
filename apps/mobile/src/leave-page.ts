import { emptySecretsAndRelease, fieldsStand } from "@repo/ui-native";
import { useCallback, useEffect, useRef } from "react";

export function useLeavePage(): (leave: () => void) => void {
  const standing = useRef(true);

  useEffect(() => {
    standing.current = true;

    return () => {
      standing.current = false;
    };
  }, []);

  return useCallback((leave) => {
    if (!fieldsStand()) {
      leave();

      return;
    }

    void emptySecretsAndRelease().then(() => {
      if (standing.current) leave();
    });
  }, []);
}
