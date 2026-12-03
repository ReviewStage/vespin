import { LIVE_READ } from "@repo/features/live-wire";
import { ACT } from "@repo/sync";
import { Schema as EffectSchema } from "effect";
import { machineCommandAnswerSchema } from "../machine-command-ask.js";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

const computerPermissionsSchema = EffectSchema.Struct({
  screenRecording: EffectSchema.Boolean,
  accessibility: EffectSchema.Boolean,
});

const computerUseStatusSchema = EffectSchema.Struct({
  permissions: computerPermissionsSchema,
});

export type ComputerUseStatus = typeof computerUseStatusSchema.Type;

const macAppSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  bundleId: EffectSchema.optionalKey(EffectSchema.String),
  running: EffectSchema.Boolean,
  allowed: EffectSchema.Boolean,
  iconPng: EffectSchema.optionalKey(EffectSchema.String),
});

export type MacApp = typeof macAppSchema.Type;

const macAppsSchema = EffectSchema.Struct({ apps: EffectSchema.Array(macAppSchema) });

export const MACHINE_COMMAND_ACTS = declaredActs({
  MACHINE_COMMAND_ANSWER: hostAct({
    input: machineCommandAnswerSchema,
    output: EffectSchema.Void,
    refusal: "Could not answer for that command on this Mac.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  COMPUTER_USE_STATUS: hostAct({
    input: EffectSchema.Struct({}),
    output: computerUseStatusSchema,
    refusal: "Could not read computer use on this Mac.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  COMPUTER_USE_APPS: hostAct({
    input: EffectSchema.Struct({}),
    output: macAppsSchema,
    refusal: "Could not list the apps on this Mac.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  COMPUTER_USE_APP_ICON: hostAct({
    input: EffectSchema.Struct({ app: EffectSchema.String }),
    output: EffectSchema.Struct({ iconPng: EffectSchema.optionalKey(EffectSchema.String) }),
    refusal: "Could not draw that app's icon.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  COMPUTER_USE_ASK_PERMISSIONS: hostAct({
    input: EffectSchema.Struct({}),
    output: computerPermissionsSchema,
    refusal: "Could not ask macOS for computer use's permissions.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
});

/** Computer use on this Mac as Settings holds it, by the account signed in, which its kept copy is filed under. */
const computerUseFollowSchema = EffectSchema.Struct({ userId: EffectSchema.NonEmptyString });

export const MACHINE_COMMAND_FOLLOWS = liveFollows({
  COMPUTER_USE_STATUS_FOLLOW: liveFollow({
    slice: LIVE_READ.COMPUTER_USE_STATUS,
    hold: HOLD.WINDOW,
    key: computerUseFollowSchema,
    refusal: "Could not follow computer use on this Mac.",
    panelOnly: true,
    retry: {
      name: "COMPUTER_USE_STATUS_RETRY",
      refusal: "Could not read computer use on this Mac again.",
    },
  }),
});

export const machineCommandActsContract = {
  ...contractOf(MACHINE_COMMAND_ACTS),
  ...followsContractOf(MACHINE_COMMAND_FOLLOWS),
};
