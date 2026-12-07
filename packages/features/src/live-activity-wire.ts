import { Schema as EffectSchema } from "effect";
import { managerFaceSchema } from "./manager-face.js";
import { modelProviderSchema } from "./models-wire.js";
import { pushDeviceTokenSchema, pushEnvironmentSchema } from "./push-device-wire.js";

export const LIVE_ACTIVITY_ATTRIBUTES_TYPE = "AgentsActivityAttributes";

export const LIVE_ACTIVITY_BOUNDS = {
  MAX_ID_CHARS: 64,
  MAX_AGENTS: 3,
  MAX_TITLE_CHARS: 48,
  MAX_ROWS: 4,
  MAX_MANAGER_AGENTS: 2,
} as const;

const liveActivityAgentSchema = EffectSchema.Struct({
  id: EffectSchema.NonEmptyString.check(
    EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_ID_CHARS),
  ),
  title: EffectSchema.String.check(EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_TITLE_CHARS)),
  startedAt: EffectSchema.Number.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  harness: EffectSchema.optionalKey(modelProviderSchema),
});

export type LiveActivityAgent = typeof liveActivityAgentSchema.Type;

const liveActivityManagerSchema = EffectSchema.Struct({
  id: EffectSchema.NonEmptyString.check(
    EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_ID_CHARS),
  ),
  name: EffectSchema.String.check(EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_TITLE_CHARS)),
  face: managerFaceSchema,
  working: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1)),
  agents: EffectSchema.optionalKey(
    EffectSchema.Array(liveActivityAgentSchema).check(
      EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_MANAGER_AGENTS),
    ),
  ),
  unlisted: EffectSchema.optionalKey(
    EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  ),
});

export type LiveActivityManager = typeof liveActivityManagerSchema.Type;

export const liveActivityContentStateSchema = EffectSchema.Struct({
  running: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  waiting: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  agents: EffectSchema.Array(liveActivityAgentSchema).check(
    EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_AGENTS),
  ),
  managers: EffectSchema.optionalKey(
    EffectSchema.Array(liveActivityManagerSchema).check(
      EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_ROWS),
    ),
  ),
  unmanaged: EffectSchema.optionalKey(
    EffectSchema.Array(liveActivityAgentSchema).check(
      EffectSchema.isMaxLength(LIVE_ACTIVITY_BOUNDS.MAX_AGENTS),
    ),
  ),
});

export type LiveActivityContentState = typeof liveActivityContentStateSchema.Type;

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
