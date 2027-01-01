import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppThisMacHost } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { thisMacHostQuery, useRead } from "@repo/host/react";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

export function useThisMac(): AppThisMacHost | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  return heldValue(useRead(thisMacHostQuery(accountId)));
}
