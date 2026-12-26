import { useCallback, useContext } from "react";
import { isComposingKey } from "../../composing-key.js";
import { CloseKeysContext } from "../../shortcut-keys.js";

export function useClosesCard(): (event: React.KeyboardEvent) => boolean {
  const keys = useContext(CloseKeysContext);

  return useCallback((event) => !isComposingKey(event) && keys?.matches(event) === true, [keys]);
}
