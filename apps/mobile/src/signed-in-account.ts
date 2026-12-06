import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";

export function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}
