import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  pushDeviceDoneAnswerSchema,
  pushDeviceNotifyRequestSchema,
  pushDeviceRegisterRequestSchema,
  pushDeviceStatusAnswerSchema,
  pushDeviceStatusRequestSchema,
  pushDeviceUnregisterRequestSchema,
} from "../push-device-wire.js";
import { HOSTED_SERVICE_PATH } from "../service-paths.js";
import { HOSTED_API_ERROR } from "../service-wire.js";
import { bodyCap, declaredProcedure, exactInput, refuses } from "./base.js";

const PUSH_DEVICE_BODY_BYTES = 2_048;

export const pushDevicesContract = {
  register: declaredProcedure
    .meta(bodyCap(PUSH_DEVICE_BODY_BYTES))
    .meta(openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PUSH_DEVICES }))
    .input(exactInput(pushDeviceRegisterRequestSchema))
    .output(EffectSchema.flip(pushDeviceDoneAnswerSchema)),
  unregister: declaredProcedure
    .meta(bodyCap(PUSH_DEVICE_BODY_BYTES))
    .meta(
      openapi({
        method: HTTP_METHOD.POST,
        path: HOSTED_SERVICE_PATH.ACCOUNT_PUSH_DEVICES_UNREGISTER,
      }),
    )
    .input(exactInput(pushDeviceUnregisterRequestSchema))
    .output(EffectSchema.flip(pushDeviceDoneAnswerSchema)),
  status: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(PUSH_DEVICE_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PUSH_DEVICES_STATUS }),
    )
    .input(exactInput(pushDeviceStatusRequestSchema))
    .output(EffectSchema.flip(pushDeviceStatusAnswerSchema)),
  notify: declaredProcedure
    .errors(refuses(HOSTED_API_ERROR.NOT_FOUND))
    .meta(bodyCap(PUSH_DEVICE_BODY_BYTES))
    .meta(
      openapi({ method: HTTP_METHOD.POST, path: HOSTED_SERVICE_PATH.ACCOUNT_PUSH_DEVICES_NOTIFY }),
    )
    .input(exactInput(pushDeviceNotifyRequestSchema))
    .output(EffectSchema.flip(pushDeviceDoneAnswerSchema)),
};
