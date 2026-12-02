import { hostsContract } from "./contract/hosts.js";
import { hostPairingCodeRequestSchema } from "./host-wire.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const HOST_PAIRING_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "not-found",
  [HOSTED_API_ERROR.HOST_PAIRING_HELD]: "held",
} as const;

const HOST_PAIRING_CALLS = {
  readPairing: hostsContract.readPairing,
  approvePairing: hostsContract.approvePairing,
  denyPairing: hostsContract.denyPairing,
};

export const HOST_PAIRING_CALL_FAILURE = failureSetOf(HOST_PAIRING_CALLS, {
  as: HOST_PAIRING_RENAMES,
});

export const hostPairingParamsSchema = hostPairingCodeRequestSchema;

export const hostPairingViewSchema = answerView(hostsContract.readPairing, {
  as: HOST_PAIRING_RENAMES,
});

export type HostPairingView = typeof hostPairingViewSchema.Type;

export type HostPairingFailed = (typeof hostPairingViewSchema.members)[1]["Type"];

export const hostPairingApproveViewSchema = answerView(hostsContract.approvePairing, {
  as: HOST_PAIRING_RENAMES,
});

export type HostPairingApproveView = typeof hostPairingApproveViewSchema.Type;

export const hostPairingDenyViewSchema = answerView(hostsContract.denyPairing, {
  as: HOST_PAIRING_RENAMES,
});

export type HostPairingDenyView = typeof hostPairingDenyViewSchema.Type;
