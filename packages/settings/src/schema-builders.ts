import { PRODUCT_SETTING_VALUE, type ProductSettingValue } from "@repo/features/analytics";
import type { UnparsedWireValue } from "@repo/wire";
import {
  APP_SETTING_KIND,
  type AppSettingId,
  type AppSettingKind,
  appToggleText,
} from "@repo/wire/app-settings";
import { Predicate, Schema } from "effect";
import {
  type AppSettingReader,
  type AppSettingSchemaEntry,
  SETTING_ROWS,
  SETTING_SECTION,
  type SettingControl,
  type SettingGuardResult,
  type SettingOption,
  type SettingSection,
  type SettingSideEffectId,
  type SettingsPage,
  type SettingsResetScope,
  type SettingsVisibility,
  type SettingTier,
  type StoredSettingValue,
} from "./schema-types.js";

const valid = <Value>(value: Value): SettingGuardResult<Value> => ({ valid: true, value });
const invalid = <Value>(value: Value): SettingGuardResult<Value> => ({ valid: false, value });

export function optional<Value extends UnparsedWireValue>(
  value: UnparsedWireValue,
  guard: (candidate: UnparsedWireValue) => candidate is Value,
): SettingGuardResult<Value | undefined> {
  if (value === undefined) return valid(undefined);

  return guard(value) ? valid(value) : invalid(undefined);
}

function boolean(defaultValue: boolean) {
  const isBoolean = Schema.is(Schema.Boolean);

  return (value: UnparsedWireValue): SettingGuardResult<boolean> =>
    isBoolean(value) ? valid(value) : invalid(defaultValue);
}

const toggleAnalytics = (value: StoredSettingValue): ProductSettingValue =>
  value ? PRODUCT_SETTING_VALUE.ON : PRODUCT_SETTING_VALUE.OFF;

const choiceAnalytics = (value: StoredSettingValue): ProductSettingValue =>
  value === undefined ? PRODUCT_SETTING_VALUE.CLEARED : PRODUCT_SETTING_VALUE.SET;

interface RowSpec<Field extends string, Id extends AppSettingId> {
  field: Field;
  id: Id;
  label: string;
  detail?: string | ((settings: AppSettingReader) => string | undefined);
  page: SettingsPage;
  section?: SettingSection;
  order: number;
  sideEffect: SettingSideEffectId;
  tier?: SettingTier;
  resetScope?: SettingsResetScope;
  visible?: (view: SettingsVisibility) => boolean;
}

interface ToggleSpec<Field extends string, Id extends AppSettingId> extends RowSpec<Field, Id> {
  default: boolean;
}

function detailOf(
  detail: RowSpec<string, AppSettingId>["detail"],
  settings: AppSettingReader,
): { detail: string } | undefined {
  const worded = Predicate.isFunction(detail) ? detail(settings) : detail;

  return worded === undefined ? undefined : { detail: worded };
}

function rowEntry<Field extends string, Id extends AppSettingId>(
  spec: RowSpec<Field, Id>,
  kind: AppSettingKind,
  value: (settings: AppSettingReader) => string,
): Pick<
  AppSettingSchemaEntry<Field, unknown, Id>,
  | "field"
  | "page"
  | "section"
  | "order"
  | "resetScope"
  | "sideEffect"
  | "tier"
  | "rows"
  | "ids"
  | "describe"
  | "visible"
> {
  return {
    field: spec.field,
    page: spec.page,
    section: spec.section ?? SETTING_SECTION.MAIN,
    order: spec.order,
    resetScope: spec.resetScope,
    sideEffect: spec.sideEffect,
    tier: spec.tier,
    rows: SETTING_ROWS.SCHEMA,
    ids: [spec.id],
    describe: (settings) => ({
      id: spec.id,
      label: spec.label,
      ...detailOf(spec.detail, settings),
      kind,
      value: value(settings),
    }),
    visible: spec.visible,
  };
}

function toggleEntry<Field extends string, Id extends AppSettingId>(
  spec: ToggleSpec<Field, Id>,
): Omit<AppSettingSchemaEntry<Field, boolean, Id, boolean>, "guard" | "control"> {
  return {
    ...rowEntry(spec, APP_SETTING_KIND.TOGGLE, (settings) =>
      appToggleText((settings(spec.field) ?? spec.default) === true),
    ),
    default: spec.default,
    analytics: { value: toggleAnalytics },
  };
}

export function toggleSetting<Field extends string, Id extends AppSettingId>(
  spec: ToggleSpec<Field, Id>,
): AppSettingSchemaEntry<Field, boolean, Id, boolean> {
  return { ...toggleEntry(spec), guard: boolean(spec.default) };
}

export function buildToggleSetting<Field extends string, Id extends AppSettingId>(
  spec: ToggleSpec<Field, Id> & { unpackagedDefault: boolean },
): AppSettingSchemaEntry<Field, boolean | undefined, Id, boolean> & {
  readonly unpackagedDefault: boolean;
} {
  const isBoolean = Schema.is(Schema.Boolean);

  return {
    ...toggleEntry(spec),
    guard: (value: UnparsedWireValue) => optional(value, isBoolean),
    unpackagedDefault: spec.unpackagedDefault,
  };
}

export function accountToggleSetting<Field extends string, Id extends AppSettingId>(
  spec: ToggleSpec<Field, Id>,
): AppSettingSchemaEntry<Field, boolean | undefined, Id, boolean> {
  const isBoolean = Schema.is(Schema.Boolean);

  return { ...toggleEntry(spec), guard: (value: UnparsedWireValue) => optional(value, isBoolean) };
}

export function hiddenSetting<
  Field extends string,
  Value extends string,
  Id extends AppSettingId,
>(spec: {
  field: Field;
  id: Id;
  page: SettingsPage;
  order: number;
  sideEffect: SettingSideEffectId;
  guard: (value: UnparsedWireValue) => value is Value;
}): AppSettingSchemaEntry<Field, Value | undefined, Id, undefined> {
  return {
    field: spec.field,
    default: undefined,
    guard: (value: UnparsedWireValue) => optional(value, spec.guard),
    page: spec.page,
    section: SETTING_SECTION.MAIN,
    order: spec.order,
    sideEffect: spec.sideEffect,
    rows: SETTING_ROWS.SCHEMA,
    ids: [spec.id],
    describe: () => undefined,
    visible: () => false,
  };
}

export function choiceSetting<
  Field extends string,
  Value extends string | number,
  Id extends AppSettingId,
  Default extends Value | undefined,
>(
  spec: RowSpec<Field, Id> & {
    values: readonly Value[];
    retired?: readonly Value[];
    token: (value: Value) => string;
    optionLabel?: (value: Value) => string;
    optionHint?: (value: Value) => string;
    optionGroup?: (value: Value) => string | undefined;
    optionTag?: (value: Value) => string | undefined;
    default: Default;
    absent?: string;
    guard: (value: UnparsedWireValue) => SettingGuardResult<Value | undefined>;
    control?: SettingControl<Value | undefined>;
    search?: string;
    switch?: { readonly on: Value; readonly off: Value };
  },
): AppSettingSchemaEntry<Field, Value | undefined, Id, Default> {
  const optionLabel = spec.optionLabel ?? spec.token;

  const byToken: Map<string, Value> = new Map(
    spec.values.map((value) => [spec.token(value), value] as const),
  );

  const storedValue = (read: AppSettingReader): Value | undefined => {
    const value = read(spec.field);

    if (value === undefined) return undefined;

    // SAFETY: The field's own guard is what put this value in the store.
    return value as Value;
  };

  const tokenOf = (value: Value | undefined): string => {
    if (value !== undefined) return spec.token(value);

    if (spec.absent !== undefined) return spec.absent;

    return spec.default === undefined ? "" : spec.token(spec.default);
  };

  const control: SettingControl<Value | undefined> = spec.control ?? {
    value: (stored) => tokenOf(stored),
    search: spec.search,
    ...(spec.switch === undefined
      ? undefined
      : { switch: { on: spec.token(spec.switch.on), off: spec.token(spec.switch.off) } }),
    options: (_view, current): readonly SettingOption[] =>
      spec.values.flatMap((value) => {
        if (spec.retired?.includes(value) && spec.token(value) !== current) return [];
        const group = spec.optionGroup?.(value);
        const tag = spec.optionTag?.(value);

        return [
          {
            value: spec.token(value),
            label: optionLabel(value),
            ...(spec.optionHint === undefined ? undefined : { hint: spec.optionHint(value) }),
            ...(group === undefined ? undefined : { group }),
            ...(tag === undefined ? undefined : { tag }),
          },
        ];
      }),
    stored: (token) => byToken.get(token),
  };

  return {
    ...rowEntry(spec, APP_SETTING_KIND.CHOICE, (settings) => tokenOf(storedValue(settings))),
    default: spec.default,
    guard: spec.guard,
    control,
    analytics: { value: choiceAnalytics },
  };
}

interface BooleanChoiceOption {
  readonly label: string;
  readonly hint?: string | undefined;
}

export function booleanChoiceSetting<Field extends string, Id extends AppSettingId>(
  spec: ToggleSpec<Field, Id> & {
    on: BooleanChoiceOption;
    off: BooleanChoiceOption;
  },
): AppSettingSchemaEntry<Field, boolean, Id, boolean> {
  const tokenOf = (value: boolean | undefined): string => String(value ?? spec.default);

  const optionOf = (value: boolean): SettingOption => {
    const option = value ? spec.on : spec.off;

    return {
      value: tokenOf(value),
      label: option.label,
      ...(option.hint === undefined ? undefined : { hint: option.hint }),
    };
  };

  const byToken: Map<string, boolean> = new Map([
    [tokenOf(true), true],
    [tokenOf(false), false],
  ]);

  return {
    ...rowEntry(spec, APP_SETTING_KIND.CHOICE, (settings) => {
      const stored = settings(spec.field);

      return tokenOf(Predicate.isBoolean(stored) ? stored : undefined);
    }),
    default: spec.default,
    guard: boolean(spec.default),
    control: {
      value: tokenOf,
      options: () => [optionOf(true), optionOf(false)],
      stored: (token) => byToken.get(token),
    },
    analytics: { value: toggleAnalytics },
  };
}
