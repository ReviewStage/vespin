import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { DEAN_AVATAR_DATA_URL } from "./dean-avatar";

let held: AccountSnapshot | undefined;

export function shotAccount(): AccountSnapshot {
  held ??= {
    status: ACCOUNT_STATUS.SIGNED_IN,
    name: "Dean Stratakos",
    email: "dean@example.com",
    provider: "github",
    pictureUrl: DEAN_AVATAR_DATA_URL,
  };
  return held;
}
