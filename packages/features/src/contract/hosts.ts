import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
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
} from "../host-wire.js";
import { machineAskAnsweredSchema, machineAskAnswerRequestSchema } from "../machine-ask-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const BODY_BYTES = 1_024;

const ANSWER_BODY_BYTES = 16 * 1_024;

export const hostsContract = {
  list: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.HOSTS }))
    .output(EffectSchema.flip(hostsAnswerSchema)),
  presence: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.DEVICE_PRESENCE }))
    .output(EffectSchema.flip(devicePresenceAnswerSchema)),
  allowedApps: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.HOST_ALLOWED_APPS }))
    .output(EffectSchema.flip(machineAllowedAppsAnswerSchema)),
  appIcon: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_APP_ICON }))
    .input(exactInput(macAppIconRequestSchema))
    .output(EffectSchema.flip(macAppIconAnswerSchema)),
  remove: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_REMOVE }))
    .input(exactInput(hostIdRequestSchema))
    .output(EffectSchema.flip(hostDoneAnswerSchema)),
  changeMachine: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_CHANGE }))
    .input(exactInput(machineChangeRequestSchema))
    .output(EffectSchema.flip(hostDoneAnswerSchema)),
  answerMachineAsk: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(ANSWER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_ASK_ANSWER }))
    .input(exactInput(machineAskAnswerRequestSchema))
    .output(EffectSchema.flip(machineAskAnsweredSchema)),
  removeMachine: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.MACHINE_REMOVE }))
    .input(exactInput(hostIdRequestSchema))
    .output(EffectSchema.flip(hostDoneAnswerSchema)),
  readPairing: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.HOST_PAIRING_HELD))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_PAIRING }))
    .input(exactInput(hostPairingCodeRequestSchema))
    .output(EffectSchema.flip(hostPairingAnswerSchema)),
  approvePairing: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.HOST_PAIRING_HELD))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_PAIRING_APPROVE }))
    .input(exactInput(hostPairingCodeRequestSchema))
    .output(EffectSchema.flip(hostPairingApproveAnswerSchema)),
  denyPairing: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.HOST_PAIRING_HELD))
    .meta(bodyCap(BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_PAIRING_DENY }))
    .input(exactInput(hostPairingCodeRequestSchema))
    .output(EffectSchema.flip(hostDoneAnswerSchema)),
};
