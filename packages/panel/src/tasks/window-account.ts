import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { createContext, useContext } from "react";

export function windowAccountOf(
  account: AppStateSnapshot["account"] | undefined,
): string | undefined {
  return account?.status === ACCOUNT_STATUS.SIGNED_IN ? (account.id ?? account.email) : undefined;
}

export const WindowAccountContext = createContext<string | undefined>(undefined);

export function useWindowAccount(): string | undefined {
  return useContext(WindowAccountContext);
}
