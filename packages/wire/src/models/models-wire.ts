import { Schema as EffectSchema } from "effect";
import {
  DEVICE_KIND,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  DEVICE_SETUP_FAILURE_MAX_CHARS,
} from "../agents/device.js";
import { choiceTextSchema } from "../agents/model-choice.js";
import { MODEL_PROVIDER, modelProviderSchema } from "../agents/model-provider.js";
import { countedNumber } from "../counted-number.js";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
} from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";

const contextWindowsSchema = EffectSchema.Struct({
  standardTokens: countedNumber,
  longTokens: countedNumber,
  longInputPriceFactor: EffectSchema.optionalKey(countedNumber),
  longOutputPriceFactor: EffectSchema.optionalKey(countedNumber),
});

export type ContextWindows = typeof contextWindowsSchema.Type;

const catalogModelSchema = EffectSchema.Struct({
  id: choiceTextSchema,
  name: EffectSchema.String,
  provider: itemKind(EffectSchema.Literals(Object.values(MODEL_PROVIDER))),
  efforts: EffectSchema.Array(choiceTextSchema).check(EffectSchema.isMinLength(1)),
  defaultEffort: EffectSchema.optionalKey(choiceTextSchema),
  contextWindows: EffectSchema.optionalKey(contextWindowsSchema),
  fastNotEnabled: EffectSchema.optionalKey(EffectSchema.Boolean),
  credentialMissing: EffectSchema.optionalKey(EffectSchema.Boolean),
  featured: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type CatalogModel = typeof catalogModelSchema.Type;

const macOfferSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  name: EffectSchema.String,
  providers: arrayReadingKnown(modelProviderSchema),
  kind: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_KIND))),
  platform: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_PLATFORM))),
  seenAt: EffectSchema.optionalKey(countedNumber),
  setup: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(DEVICE_SETUP), DEVICE_SETUP.PREPARING),
  ),
  setupFailure: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(DEVICE_SETUP_FAILURE_MAX_CHARS)),
  ),
  machineId: EffectSchema.optionalKey(EffectSchema.String),
  model: EffectSchema.optionalKey(EffectSchema.String),
  paused: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  owner: EffectSchema.optionalKey(
    EffectSchema.Struct({ userId: EffectSchema.String, name: EffectSchema.String }),
  ),
});

export type MacOffer = typeof macOfferSchema.Type;

const teammateMacSchema = EffectSchema.Struct({
  ...macOfferSchema.fields,
  workspaceIds: arrayReadingKnown(EffectSchema.String),
});

export type TeammateMac = typeof teammateMacSchema.Type;

export const modelsAnswerSchema = EffectSchema.Struct({
  models: arrayReadingKnown(catalogModelSchema),
  macs: EffectSchema.optionalKey(EffectSchema.Array(macOfferSchema)),
  teammateMacs: EffectSchema.optionalKey(arrayReadingKnown(teammateMacSchema)),
});

export type ModelsAnswer = typeof modelsAnswerSchema.Type;
