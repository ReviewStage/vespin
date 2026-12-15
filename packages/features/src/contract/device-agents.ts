import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  DEVICE_AGENT_BOUNDS,
  deviceAgentAnswerRequestSchema,
  deviceAgentBeatAnswerSchema,
  deviceAgentBeatRequestSchema,
  deviceAgentClaimRequestSchema,
  deviceAgentDeviceRequestSchema,
  deviceAgentDoneAnswerSchema,
  deviceAgentLineClaimAnswerSchema,
  deviceAgentLinesAnswerSchema,
  deviceAgentRegisterRequestSchema,
  deviceAgentRequestClaimAnswerSchema,
  deviceAgentRequestsAnswerSchema,
  deviceAgentSettleRequestSchema,
  deviceAgentStepRequestSchema,
} from "../device-agent-wire.js";
import {
  hostEnrollAnswerSchema,
  hostPairingPollAnswerSchema,
  hostPairingStartAnswerSchema,
  hostPairingStartRequestSchema,
  ownDeviceEnrollRequestSchema,
} from "../host-wire.js";
import {
  SANDBOX_REQUEST_BOUNDS,
  sandboxReportAnswerSchema,
  sandboxReportRequestSchema,
  sandboxRequestAnswerRequestSchema,
  sandboxRequestClaimAnswerSchema,
  sandboxRequestClaimRequestSchema,
  sandboxRequestsAnswerSchema,
} from "../sandbox-request-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const SMALL_BODY_BYTES = 4 * 1_024;

const ANSWER_BODY_BYTES =
  Math.ceil((DEVICE_AGENT_BOUNDS.MAX_ANSWER_BYTES * 2 * 4) / 3) + 64 * 1_024;

const REPORT_BODY_BYTES =
  SANDBOX_REQUEST_BOUNDS.MAX_LISTED * (SANDBOX_REQUEST_BOUNDS.NAME_CHARS + 64) + SMALL_BODY_BYTES;

const deviceProcedure = declaredProcedure.errors(
  refuses(
    HOSTED_API_ERROR.HOST_UPGRADE_NEEDED,
    HOSTED_API_ERROR.NOT_FOUND,
    HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
  ),
);

const pairingProcedure = declaredProcedure.errors(
  refuses(
    HOSTED_API_ERROR.HOST_UPGRADE_NEEDED,
    HOSTED_API_ERROR.NOT_FOUND,
    HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
  ),
);

export const deviceAgentsContract = {
  startPairing: pairingProcedure
    .errors(refuses(HOSTED_API_ERROR.QUOTA_EXHAUSTED))
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_PAIRING_START }))
    .input(exactInput(hostPairingStartRequestSchema))
    .output(EffectSchema.flip(hostPairingStartAnswerSchema)),
  pollPairing: pairingProcedure
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.HOST_PAIRING_POLL }))
    .output(EffectSchema.flip(hostPairingPollAnswerSchema)),
  enrollOwn: declaredProcedure
    .errors(
      refuses(
        HOSTED_API_ERROR.HOST_UPGRADE_NEEDED,
        HOSTED_API_ERROR.NOT_FOUND,
        HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
      ),
    )
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_ENROLL_OWN }))
    .input(exactInput(ownDeviceEnrollRequestSchema))
    .output(EffectSchema.flip(hostEnrollAnswerSchema)),
  leave: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_LEAVE }))
    .input(exactInput(deviceAgentDeviceRequestSchema))
    .output(EffectSchema.flip(deviceAgentDoneAnswerSchema)),
  register: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_DEVICES }))
    .input(exactInput(deviceAgentRegisterRequestSchema))
    .output(EffectSchema.flip(deviceAgentDoneAnswerSchema)),
  beat: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_PRESENCE }))
    .input(exactInput(deviceAgentBeatRequestSchema))
    .output(EffectSchema.flip(deviceAgentBeatAnswerSchema)),
  lines: deviceProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_LINES }))
    .input(deviceAgentDeviceRequestSchema)
    .output(EffectSchema.flip(deviceAgentLinesAnswerSchema)),
  claimLine: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_LINE_CLAIM }))
    .input(exactInput(deviceAgentClaimRequestSchema))
    .output(EffectSchema.flip(deviceAgentLineClaimAnswerSchema)),
  lineStep: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_LINE_STEP }))
    .input(exactInput(deviceAgentStepRequestSchema))
    .output(EffectSchema.flip(deviceAgentDoneAnswerSchema)),
  settleLine: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_LINES }))
    .input(exactInput(deviceAgentSettleRequestSchema))
    .output(EffectSchema.flip(deviceAgentDoneAnswerSchema)),
  requests: deviceProcedure
    .meta(openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_REQUESTS }))
    .input(deviceAgentDeviceRequestSchema)
    .output(EffectSchema.flip(deviceAgentRequestsAnswerSchema)),
  claimRequest: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_REQUEST_CLAIM }),
    )
    .input(exactInput(deviceAgentClaimRequestSchema))
    .output(EffectSchema.flip(deviceAgentRequestClaimAnswerSchema)),
  answerRequest: deviceProcedure
    .meta(bodyCap(ANSWER_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_REQUESTS }))
    .input(exactInput(deviceAgentAnswerRequestSchema))
    .output(EffectSchema.flip(deviceAgentDoneAnswerSchema)),
  sandboxRequests: deviceProcedure
    .meta(
      openapi({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_SANDBOX_REQUESTS }),
    )
    .input(deviceAgentDeviceRequestSchema)
    .output(EffectSchema.flip(sandboxRequestsAnswerSchema)),
  claimSandboxRequest: deviceProcedure
    .meta(bodyCap(SMALL_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.DEVICE_AGENT_SANDBOX_REQUEST_CLAIM,
      }),
    )
    .input(exactInput(sandboxRequestClaimRequestSchema))
    .output(EffectSchema.flip(sandboxRequestClaimAnswerSchema)),
  answerSandboxRequest: deviceProcedure
    .meta(bodyCap(SANDBOX_REQUEST_BOUNDS.ANSWER_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.DEVICE_AGENT_SANDBOX_REQUESTS,
      }),
    )
    .input(exactInput(sandboxRequestAnswerRequestSchema))
    .output(EffectSchema.flip(deviceAgentDoneAnswerSchema)),
  reportSandboxes: deviceProcedure
    .meta(bodyCap(REPORT_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.DEVICE_AGENT_SANDBOX_REPORT }),
    )
    .input(exactInput(sandboxReportRequestSchema))
    .output(EffectSchema.flip(sandboxReportAnswerSchema)),
};
