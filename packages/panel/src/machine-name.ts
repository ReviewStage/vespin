import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppThisMacHost } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { thisMacHostQuery } from "./live-reads.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

export function useThisMac(): AppThisMacHost | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  return useQuery(thisMacHostQuery(accountId)).data;
}
