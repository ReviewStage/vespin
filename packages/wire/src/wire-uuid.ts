import { Schema as EffectSchema, SchemaTransformation } from "effect";
import { isLowercaseUuid } from "./uuid.js";

export const WIRE_UUID_LENGTH = 36;

export function isWireUuid(value: string): boolean {
  return isLowercaseUuid(value);
}

const trimmedUuidText = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(WIRE_UUID_LENGTH),
);

export const wireUuidSchema = trimmedUuidText
  .pipe(EffectSchema.decodeTo(EffectSchema.String, SchemaTransformation.toLowerCase()))
  .check(EffectSchema.makeFilter(isWireUuid));

export const chosenIdSchema = wireUuidSchema;
