import {
  APP_SETTING_FIELDS,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  type AppSettingValue,
  EXPERIMENT_LIST,
  SETTINGS_RESET_SCOPE,
} from "@repo/settings";
import { settingsUpdateResultSchema } from "@repo/settings/wire";
import { ACT } from "@repo/sync";
import { WireValueSchema } from "@repo/wire";
import { Effect, Schema as EffectSchema, SchemaGetter, SchemaIssue } from "effect";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";

export type SettingUpdatePayload = {
  [Field in AppSettingField]: {
    field: Field;
    value: AppSettingValue<Field>;
  };
}[AppSettingField];

const carried = <A>(): EffectSchema.Codec<A, A> =>
  EffectSchema.declare((_value): _value is A => true);

const settingUpdatePayloadSchema = EffectSchema.Struct({
  field: EffectSchema.Literals(APP_SETTING_FIELDS),
  value: EffectSchema.optional(WireValueSchema),
}).pipe(
  EffectSchema.decodeTo(carried<SettingUpdatePayload>(), {
    decode: SchemaGetter.transformEffect((payload) => {
      const parsed = APP_SETTING_SCHEMA[payload.field].guard(payload.value);

      return parsed.valid
        ? // SAFETY: the field's own guard admitted this value for this field.
          Effect.succeed({ field: payload.field, value: parsed.value } as SettingUpdatePayload)
        : Effect.fail(new SchemaIssue.InvalidValue(undefined, payload));
    }),
    encode: SchemaGetter.transformEffect((payload: SettingUpdatePayload) =>
      Effect.succeed(payload),
    ),
  }),
);

export const SETTINGS_ACTS = declaredActs({
  SETTING_UPDATE: hostAct({
    input: settingUpdatePayloadSchema,
    output: settingsUpdateResultSchema,
    refusal: "Could not save that setting on this system.",
    panelOnly: false,
    door: ACT.LOCAL_WRITE,
    byHand: true,
  }),
  SETTINGS_RESET: hostAct({
    input: EffectSchema.Struct({
      scope: EffectSchema.Literals(Object.values(SETTINGS_RESET_SCOPE)),
      kept: EffectSchema.Array(EffectSchema.Literals(APP_SETTING_FIELDS)),
    }),
    output: settingsUpdateResultSchema,
    refusal: "Could not reset those settings on this system.",
    panelOnly: false,
    door: ACT.LOCAL_WRITE,
    byHand: true,
  }),
  EXPERIMENT_SET: hostAct({
    input: EffectSchema.Struct({
      experiment: EffectSchema.Literals(EXPERIMENT_LIST),
      on: EffectSchema.Boolean,
    }),
    output: settingsUpdateResultSchema,
    refusal: "Could not change that experiment on this system.",
    panelOnly: false,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  SETTINGS_WORKSPACE_SHOW: hostAct({
    input: EffectSchema.Struct({ workspaceId: EffectSchema.NonEmptyString }),
    output: EffectSchema.Void,
    refusal: "Could not switch settings to that workspace on this system.",
    panelOnly: false,
    door: ACT.LOCAL_WRITE,
    unanswered: undefined,
  }),
});

export const settingsActsContract = contractOf(SETTINGS_ACTS);
