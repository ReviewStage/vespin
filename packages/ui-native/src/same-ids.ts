// same-ids.ts -- a list of ids held as the same array while it names the same ids, so what is made from it moves only as they do.

import { useState } from "react";

/** No ids, held as one value so a list that names none reads the same each time. */
const NO_IDS: readonly string[] = [];

/** `ids` held as the same array while they name the same ids in the same order, in state set while rendering, so what reads them, such as a window over them or a row drawn from them, is made again only where they moved. */
export function useSameIds(ids: readonly string[]): readonly string[] {
  const [held, hold] = useState<readonly string[]>(NO_IDS);
  const same = ids.length === held.length && ids.every((id, at) => id === held[at]);

  if (!same) hold(ids);

  return same ? held : ids;
}
