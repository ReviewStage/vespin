import { HOST_PAIRING_CALL_FAILURE, type HostPairingFailed } from "./host-pairing-view.js";
import type { HostPairingAnswer } from "./host-wire.js";

export const PAIRING_STANDING = {
  READING: "reading",
  UNREAD: "unread",
  ASKING: "asking",
  CONNECTED: "connected",
  DENIED: "denied",
  REFUSED: "refused",
} as const;

export const PAIRING_ANSWER = {
  CONNECT: "connect",
  DENY: "deny",
} as const;

export type PairingAnswer = (typeof PAIRING_ANSWER)[keyof typeof PAIRING_ANSWER];

export const PAIRING_SENDING = {
  ...PAIRING_ANSWER,
  UNANSWERED: "unanswered",
} as const;

export type PairingSending = (typeof PAIRING_SENDING)[keyof typeof PAIRING_SENDING];

export type PairingStanding =
  | {
      readonly kind: typeof PAIRING_STANDING.READING | typeof PAIRING_STANDING.UNREAD;
    }
  | {
      readonly kind: typeof PAIRING_STANDING.ASKING;
      readonly box: HostPairingAnswer;
      readonly sending?: PairingSending;
    }
  | {
      readonly kind: typeof PAIRING_STANDING.CONNECTED | typeof PAIRING_STANDING.DENIED;
      readonly box: HostPairingAnswer;
    }
  | { readonly kind: typeof PAIRING_STANDING.REFUSED; readonly refusal: HostPairingFailed };

export interface PairingRead {
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly isFetching: boolean;
  readonly data: HostPairingAnswer | HostPairingFailed | undefined;
}

export const PAIRING_UNANSWERED: HostPairingFailed = {
  failure: HOST_PAIRING_CALL_FAILURE.UNANSWERED,
};

export function failedStanding(
  failed: HostPairingFailed,
  unanswered: PairingStanding,
): PairingStanding {
  return failed.failure === HOST_PAIRING_CALL_FAILURE.UNANSWERED
    ? unanswered
    : { kind: PAIRING_STANDING.REFUSED, refusal: failed };
}

export function readStanding(pairing: PairingRead): PairingStanding {
  if (pairing.isPending || (pairing.isError && pairing.isFetching)) {
    return { kind: PAIRING_STANDING.READING };
  }

  if (pairing.isError || pairing.data === undefined) {
    return failedStanding(PAIRING_UNANSWERED, { kind: PAIRING_STANDING.UNREAD });
  }

  return "failure" in pairing.data
    ? failedStanding(pairing.data, { kind: PAIRING_STANDING.UNREAD })
    : { kind: PAIRING_STANDING.ASKING, box: pairing.data };
}
