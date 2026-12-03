import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";

export const PUSH_ENVIRONMENT = {
  SANDBOX: "sandbox",
  PRODUCTION: "production",
} as const;

export type PushEnvironment = (typeof PUSH_ENVIRONMENT)[keyof typeof PUSH_ENVIRONMENT];

export const pushEnvironmentSchema = EffectSchema.Literals(Object.values(PUSH_ENVIRONMENT));

const PUSH_DEVICE_BOUNDS = {
  MIN_TOKEN_CHARS: 32,
  MAX_TOKEN_CHARS: 512,
  MAX_BUNDLE_ID_CHARS: 255,
} as const;

const DEVICE_TOKEN_PATTERN = /^[0-9a-fA-F]+$/;

const BUNDLE_ID_PATTERN = /^[A-Za-z0-9.-]+$/;

export const pushDeviceTokenSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(PUSH_DEVICE_BOUNDS.MIN_TOKEN_CHARS),
  EffectSchema.isMaxLength(PUSH_DEVICE_BOUNDS.MAX_TOKEN_CHARS),
  EffectSchema.isPattern(DEVICE_TOKEN_PATTERN),
);

const pushDeviceBundleIdSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(PUSH_DEVICE_BOUNDS.MAX_BUNDLE_ID_CHARS),
  EffectSchema.isPattern(BUNDLE_ID_PATTERN),
);

export const pushDeviceRegisterRequestSchema = EffectSchema.Struct({
  token: pushDeviceTokenSchema,
  environment: pushEnvironmentSchema,
  bundleId: pushDeviceBundleIdSchema,
});

export const pushDeviceUnregisterRequestSchema = EffectSchema.Struct({
  token: pushDeviceTokenSchema,
  environment: pushEnvironmentSchema,
});

export const PUSH_NOTIFY = {
  AWAY: "away",
  ALWAYS: "always",
  NEVER: "never",
} as const;

export type PushNotify = (typeof PUSH_NOTIFY)[keyof typeof PUSH_NOTIFY];

export const pushNotifySchema = EffectSchema.Literals(Object.values(PUSH_NOTIFY));

export const pushDeviceStatusRequestSchema = pushDeviceUnregisterRequestSchema;

export const pushDeviceNotifyRequestSchema = EffectSchema.Struct({
  token: pushDeviceTokenSchema,
  environment: pushEnvironmentSchema,
  notify: pushNotifySchema,
});

export const PUSH_FAILURE_REASON_MAX_CHARS = 120;

export const PUSH_FAILURE_REASON = {
  NO_ANSWER: "NoAnswer",
  UNCONFIGURED: "Unconfigured",
  OTHER_APP: "OtherApp",
} as const;

export const pushDeviceStatusAnswerSchema = EffectSchema.Struct({
  notify: literalsReadingUnknown(Object.values(PUSH_NOTIFY), PUSH_NOTIFY.AWAY),
  lastDeliveredAt: EffectSchema.NullOr(EffectSchema.Number),
  failingSince: EffectSchema.NullOr(EffectSchema.Number),
  failureReason: EffectSchema.NullOr(EffectSchema.String),
});

export type PushDeviceStatusAnswer = typeof pushDeviceStatusAnswerSchema.Type;

export const pushDeviceDoneAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
});

export type PushDeviceDoneAnswer = typeof pushDeviceDoneAnswerSchema.Type;
