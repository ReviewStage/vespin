import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  machineAskClosedAnswerSchema,
  machineAskIdRequestSchema,
  machineAskRequestSchema,
  machineAskStandsSchema,
} from "../machine-ask-wire.js";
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
  machineUsageSchema,
} from "../machine-command-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR, wireUuidSchema } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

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

export const machineCommandsContract = {
  waiting: declaredProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.MACHINE_COMMANDS }))
    .input(waitingInput)
    .output(EffectSchema.flip(machineCommandsAnswerSchema)),
  settle: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(MACHINE_COMMAND_BOUNDS.MAX_RESULT_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_COMMANDS }))
    .input(exactInput(machineCommandSettleRequestSchema))
    .output(EffectSchema.flip(machineCommandSettledAnswerSchema)),
  recording: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.INVALID_REQUEST))
    .meta(bodyCap(RECORDING_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_COMMAND_RECORDING }),
    )
    .input(exactInput(machineCommandRecordingRequestSchema))
    .output(EffectSchema.flip(machineCommandRecordingAnswerSchema)),
  claim: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(CLAIM_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_COMMAND_CLAIM }))
    .input(exactInput(machineCommandClaimRequestSchema))
    .output(EffectSchema.flip(machineCommandClaimAnswerSchema)),
  listening: declaredProcedure
    .meta(bodyCap(CLAIM_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_COMMANDS_LISTENING }),
    )
    .input(exactInput(listeningInput))
    .output(EffectSchema.flip(machineCommandListeningAnswerSchema)),
  join: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(DEVICE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_COMMAND_DEVICE }))
    .input(exactInput(machineDeviceJoinRequestSchema))
    .output(EffectSchema.flip(machineDeviceJoinAnswerSchema)),
  saveDeviceSettings: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(DEVICE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.MACHINE_COMMAND_DEVICE_SETTINGS,
      }),
    )
    .input(exactInput(machineDeviceSettingsRequestSchema))
    .output(EffectSchema.flip(machineDeviceSettingsAnswerSchema)),
  saveDeviceAppLooks: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(APP_LOOKS_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.MACHINE_COMMAND_DEVICE_APP_LOOKS,
      }),
    )
    .input(exactInput(machineDeviceAppLooksRequestSchema))
    .output(EffectSchema.flip(machineDeviceSettingsAnswerSchema)),
  ask: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(ASK_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_ASK }))
    .input(exactInput(machineAskRequestSchema))
    .output(EffectSchema.flip(machineAskStandsSchema)),
  lapseAsk: declaredProcedure
    .meta(bodyCap(CLAIM_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_ASK_LAPSE }))
    .input(exactInput(machineAskIdRequestSchema))
    .output(EffectSchema.flip(machineAskStandsSchema)),
  closeAsk: declaredProcedure
    .meta(bodyCap(CLAIM_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_ASK_CLOSE }))
    .input(exactInput(machineAskIdRequestSchema))
    .output(EffectSchema.flip(machineAskClosedAnswerSchema)),
};
