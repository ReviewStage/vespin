import { Schema as EffectSchema } from "effect";

export const SKILL_FILE_BOUNDS = {
  MAX_NAME_CHARS: 64,
  MAX_FILE_BYTES: 64 * 1024,
} as const;

const MAX_PART_CHARS = SKILL_FILE_BOUNDS.MAX_FILE_BYTES;

export const skillFormSchema = EffectSchema.Struct({
  name: EffectSchema.String.check(EffectSchema.isMaxLength(SKILL_FILE_BOUNDS.MAX_NAME_CHARS)),
  description: EffectSchema.String.check(EffectSchema.isMaxLength(MAX_PART_CHARS)),
  instructions: EffectSchema.String.check(
    EffectSchema.isMaxLength(SKILL_FILE_BOUNDS.MAX_FILE_BYTES),
  ),
  frontmatter: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(MAX_PART_CHARS)),
  ),
});

export type SkillForm = typeof skillFormSchema.Type;
