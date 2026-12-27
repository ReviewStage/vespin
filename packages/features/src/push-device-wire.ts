export {
  PUSH_ENVIRONMENT,
  PUSH_NOTIFY,
  type PushDeviceDoneAnswer,
  type PushDeviceStatusAnswer,
  type PushEnvironment,
  type PushNotify,
  pushDeviceNotifyRequestSchema,
  pushDeviceRegisterRequestSchema,
  pushDeviceStatusAnswerSchema,
  pushDeviceStatusRequestSchema,
  pushDeviceUnregisterRequestSchema,
  pushEnvironmentSchema,
  pushNotifySchema,
} from "@repo/wire/push-devices";

export const PUSH_FAILURE_REASON_MAX_CHARS = 120;

export const PUSH_FAILURE_REASON = {
  NO_ANSWER: "NoAnswer",
  UNCONFIGURED: "Unconfigured",
  OTHER_APP: "OtherApp",
} as const;
