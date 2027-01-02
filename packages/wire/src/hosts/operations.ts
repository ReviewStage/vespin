import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import {
  machineAskAnsweredSchema,
  machineAskAnswerRequestSchema,
} from "../machine-commands/machine-ask-wire.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import {
  devicePresenceAnswerSchema,
  hostDoneAnswerSchema,
  hostIdRequestSchema,
  hostPairingAnswerSchema,
  hostPairingApproveAnswerSchema,
  hostPairingCodeRequestSchema,
  hostsAnswerSchema,
  macAppIconAnswerSchema,
  macAppIconRequestSchema,
  machineAllowedAppsAnswerSchema,
  machineChangeRequestSchema,
} from "./host-wire.js";
import { HOST_PATH } from "./paths.js";

const BODY_BYTES = 1_024;

const ANSWER_BODY_BYTES = 16 * 1_024;

const SINCE = 36;

export const hostOperations = [
  query({
    name: "hosts.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: HOST_PATH.ALL,
    output: hostsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "hosts.presence",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: HOST_PATH.PRESENCE,
    output: devicePresenceAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "hosts.allowedApps",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: HOST_PATH.ALLOWED_APPS,
    output: machineAllowedAppsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "hosts.appIcon",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.APP_ICON,
    input: exactInput(macAppIconRequestSchema),
    output: macAppIconAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "hosts.remove",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.REMOVE,
    input: exactInput(hostIdRequestSchema),
    output: hostDoneAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "hosts.changeMachine",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.MACHINE_CHANGE,
    input: exactInput(machineChangeRequestSchema),
    output: hostDoneAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "hosts.answerMachineAsk",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.MACHINE_ASK_ANSWER,
    input: exactInput(machineAskAnswerRequestSchema),
    output: machineAskAnsweredSchema,
    bodyCapBytes: ANSWER_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "hosts.removeMachine",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.MACHINE_REMOVE,
    input: exactInput(hostIdRequestSchema),
    output: hostDoneAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "hosts.readPairing",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.PAIRING,
    input: exactInput(hostPairingCodeRequestSchema),
    output: hostPairingAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.HOST_PAIRING_HELD],
  }),
  mutation({
    name: "hosts.approvePairing",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.PAIRING_APPROVE,
    input: exactInput(hostPairingCodeRequestSchema),
    output: hostPairingApproveAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.HOST_PAIRING_HELD],
  }),
  mutation({
    name: "hosts.denyPairing",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: HOST_PATH.PAIRING_DENY,
    input: exactInput(hostPairingCodeRequestSchema),
    output: hostDoneAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.HOST_PAIRING_HELD],
  }),
] as const;
