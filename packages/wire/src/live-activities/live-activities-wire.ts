import { Schema as EffectSchema } from "effect";
import { pushDeviceTokenSchema, pushEnvironmentSchema } from "../push-devices/push-devices-wire.js";

export const liveActivityTokenRequestSchema = EffectSchema.Struct({
  deviceToken: pushDeviceTokenSchema,
  environment: pushEnvironmentSchema,
  token: pushDeviceTokenSchema,
});

export type LiveActivityTokenRequest = typeof liveActivityTokenRequestSchema.Type;

export const liveActivityEndedRequestSchema = EffectSchema.Struct({
  deviceToken: pushDeviceTokenSchema,
  environment: pushEnvironmentSchema,
  activityToken: EffectSchema.optionalKey(pushDeviceTokenSchema),
});
