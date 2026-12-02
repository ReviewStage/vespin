import {
  ACCOUNT_PROVIDER,
  accountSnapshotSchema,
  signInAnswerSchema,
} from "@repo/credentials/snapshot";
import { supportAccessAnswerSchema } from "@repo/features/account-wire";
import {
  pictureHeaderViewSchema,
  pictureSourceParamsSchema,
  pictureSourceViewSchema,
} from "@repo/features/picture-source-wire";
import { ACT } from "@repo/sync";
import { Schema as EffectSchema } from "effect";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";

const providerParamsSchema = EffectSchema.Struct({
  provider: EffectSchema.Literals(Object.values(ACCOUNT_PROVIDER)),
});

const supportAccessParamsSchema = EffectSchema.Struct({ grant: EffectSchema.Boolean });

export const ACCOUNT_ACTS = declaredActs({
  ACCOUNT_BEGIN_SIGN_IN: hostAct({
    input: providerParamsSchema,
    output: signInAnswerSchema,
    refusal: "Could not start signing in on this system.",
    panelOnly: false,
    door: ACT.REMOTE_WORK,
  }),
  ACCOUNT_SIGN_IN_AGAIN: hostAct({
    input: providerParamsSchema,
    output: EffectSchema.Boolean,
    refusal: "Sign-in didn't finish.",
    panelOnly: false,
    door: ACT.REMOTE_WORK,
  }),
  ACCOUNT_CANCEL_SIGN_IN: hostAct({
    input: EffectSchema.Undefined,
    output: EffectSchema.Void,
    refusal: "Could not cancel that sign-in on this system.",
    panelOnly: false,
    door: ACT.LOCAL_WRITE,
    unanswered: undefined,
  }),
  ACCOUNT_SIGN_OUT: hostAct({
    input: EffectSchema.Undefined,
    output: accountSnapshotSchema,
    refusal: "Could not sign out on this system.",
    panelOnly: false,
    door: ACT.LOCAL_WRITE,
    byHand: true,
  }),
  ACCOUNT_DELETE: hostAct({
    input: EffectSchema.Undefined,
    output: accountSnapshotSchema,
    refusal: "Could not delete that account on this system.",
    panelOnly: false,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  ACCOUNT_SUPPORT_ACCESS: hostAct({
    input: supportAccessParamsSchema,
    output: supportAccessAnswerSchema,
    refusal: "Couldn't change support access.",
    panelOnly: false,
    door: ACT.REMOTE_WORK,
  }),
  ACCOUNT_PICTURE_SOURCE: hostAct({
    input: pictureSourceParamsSchema,
    output: EffectSchema.toType(pictureSourceViewSchema),
    refusal: "Could not read where that picture stands on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  ACCOUNT_PICTURE_HEADER: hostAct({
    input: EffectSchema.Undefined,
    output: EffectSchema.toType(pictureHeaderViewSchema),
    refusal: "Could not read where pictures stand on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
});

export const accountActsContract = contractOf(ACCOUNT_ACTS);
