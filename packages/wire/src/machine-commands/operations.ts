import { Schema as EffectSchema } from "effect";
import { machineUsageSchema } from "../agents/machine-standing.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  machineAskClosedAnswerSchema,
  machineAskIdRequestSchema,
  machineAskRequestSchema,
  machineAskStandsSchema,
} from "./machine-ask-wire.js";
import {
  COMPUTER_RECORDING_BOUNDS,
  MACHINE_COMMAND_BOUNDS,
  machineCommandClaimAnswerSchema,
  machineCommandClaimRequestSchema,
  machineCommandListeningAnswerSchema,
  machineCommandRecordingAnswerSchema,
  machineCommandRecordingRequestSchema,
  machineCommandSettledAnswerSchema,
  machineCommandSettleRequestSchema,
  machineCommandsAnswerSchema,
  machineDeviceAppLooksRequestSchema,
  machineDeviceJoinAnswerSchema,
  machineDeviceJoinRequestSchema,
  machineDeviceSettingsAnswerSchema,
  machineDeviceSettingsRequestSchema,
} from "./machine-command-wire.js";
import { MACHINE_COMMAND_PATH } from "./paths.js";

const waitingInput = EffectSchema.Struct({ kinds: EffectSchema.optionalKey(EffectSchema.String) });

const listeningInput = EffectSchema.Struct({
  kinds: EffectSchema.optionalKey(EffectSchema.String),
  deviceId: EffectSchema.optionalKey(wireUuidSchema),
  usage: EffectSchema.optionalKey(machineUsageSchema),
});

const CLAIM_BODY_BYTES = 1_024;

const RECORDING_BODY_BYTES = COMPUTER_RECORDING_BOUNDS.MAX_BASE64_CHARS + 1_024;

const DEVICE_BODY_BYTES = 64 * 1_024;

const APP_LOOKS_BODY_BYTES = MACHINE_COMMAND_BOUNDS.MAX_RESULT_BYTES;

const ASK_BODY_BYTES = 128 * 1_024;

const SINCE = 36;

export const machineCommandOperations = [
  query({
    name: "machineCommands.waiting",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: MACHINE_COMMAND_PATH.ALL,
    input: waitingInput,
    output: machineCommandsAnswerSchema,
  }),
  mutation({
    name: "machineCommands.settle",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.ALL,
    input: exactInput(machineCommandSettleRequestSchema),
    output: machineCommandSettledAnswerSchema,
    bodyCapBytes: MACHINE_COMMAND_BOUNDS.MAX_RESULT_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "machineCommands.recording",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.RECORDING,
    input: exactInput(machineCommandRecordingRequestSchema),
    output: machineCommandRecordingAnswerSchema,
    bodyCapBytes: RECORDING_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.INVALID_REQUEST],
  }),
  mutation({
    name: "machineCommands.claim",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.CLAIM,
    input: exactInput(machineCommandClaimRequestSchema),
    output: machineCommandClaimAnswerSchema,
    bodyCapBytes: CLAIM_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "machineCommands.listening",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.LISTENING,
    input: exactInput(listeningInput),
    output: machineCommandListeningAnswerSchema,
    bodyCapBytes: CLAIM_BODY_BYTES,
  }),
  mutation({
    name: "machineCommands.join",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.DEVICE,
    input: exactInput(machineDeviceJoinRequestSchema),
    output: machineDeviceJoinAnswerSchema,
    bodyCapBytes: DEVICE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "machineCommands.saveDeviceSettings",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.DEVICE_SETTINGS,
    input: exactInput(machineDeviceSettingsRequestSchema),
    output: machineDeviceSettingsAnswerSchema,
    bodyCapBytes: DEVICE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "machineCommands.saveDeviceAppLooks",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.DEVICE_APP_LOOKS,
    input: exactInput(machineDeviceAppLooksRequestSchema),
    output: machineDeviceSettingsAnswerSchema,
    bodyCapBytes: APP_LOOKS_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "machineCommands.ask",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.ASK,
    input: exactInput(machineAskRequestSchema),
    output: machineAskStandsSchema,
    bodyCapBytes: ASK_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "machineCommands.lapseAsk",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.ASK_LAPSE,
    input: exactInput(machineAskIdRequestSchema),
    output: machineAskStandsSchema,
    bodyCapBytes: CLAIM_BODY_BYTES,
  }),
  mutation({
    name: "machineCommands.closeAsk",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: MACHINE_COMMAND_PATH.ASK_CLOSE,
    input: exactInput(machineAskIdRequestSchema),
    output: machineAskClosedAnswerSchema,
    bodyCapBytes: CLAIM_BODY_BYTES,
  }),
] as const;
