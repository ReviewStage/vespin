import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { PUSH_DEVICE_PATH } from "./paths.js";
import {
  pushDeviceDoneAnswerSchema,
  pushDeviceNotifyRequestSchema,
  pushDeviceRegisterRequestSchema,
  pushDeviceStatusAnswerSchema,
  pushDeviceStatusRequestSchema,
  pushDeviceUnregisterRequestSchema,
} from "./push-devices-wire.js";

const PUSH_DEVICE_BODY_BYTES = 2_048;

const SINCE = 36;

export const pushDeviceOperations = [
  mutation({
    name: "pushDevices.register",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: PUSH_DEVICE_PATH.REGISTER,
    input: exactInput(pushDeviceRegisterRequestSchema),
    output: pushDeviceDoneAnswerSchema,
    bodyCapBytes: PUSH_DEVICE_BODY_BYTES,
  }),
  mutation({
    name: "pushDevices.unregister",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: PUSH_DEVICE_PATH.UNREGISTER,
    input: exactInput(pushDeviceUnregisterRequestSchema),
    output: pushDeviceDoneAnswerSchema,
    bodyCapBytes: PUSH_DEVICE_BODY_BYTES,
  }),
  query({
    name: "pushDevices.status",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: PUSH_DEVICE_PATH.STATUS,
    input: exactInput(pushDeviceStatusRequestSchema),
    output: pushDeviceStatusAnswerSchema,
    bodyCapBytes: PUSH_DEVICE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "pushDevices.notify",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: PUSH_DEVICE_PATH.NOTIFY,
    input: exactInput(pushDeviceNotifyRequestSchema),
    output: pushDeviceDoneAnswerSchema,
    bodyCapBytes: PUSH_DEVICE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
