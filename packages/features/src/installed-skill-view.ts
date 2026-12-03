import { Schema as EffectSchema } from "effect";
import { installedSkillsContract } from "./contract/installed-skills.js";
import { failureFactsSchema } from "./failure-facts.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import {
  installedSkillCreateRequestSchema,
  installedSkillDraftRequestSchema,
  installedSkillDraftSchema,
  installedSkillImportRequestSchema,
  installedSkillInstallAnswerSchema,
  installedSkillInstallRequestSchema,
  installedSkillPreviewRequestSchema,
  installedSkillPreviewSchema,
  installedSkillWrittenAnswerSchema,
} from "./installed-skill-route-wire.js";
import { INSTALLED_SKILL_REFUSAL } from "./installed-skill-wire.js";
import { HOSTED_API_ERROR, wireUuidSchema } from "./service-wire.js";
import { skillFormSchema } from "./skill-form.js";

export const INSTALLED_SKILL_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "invalid",
  [HOSTED_API_ERROR.SKILL_NAME_TAKEN]: "name-taken",
} as const;

const { SKILL_FILES_REFUSED: _filesRefused, ...called } = failureSetOf(installedSkillsContract, {
  as: INSTALLED_SKILL_RENAMES,
});

export const INSTALLED_SKILL_CALL_FAILURE = { ...INSTALLED_SKILL_REFUSAL, ...called } as const;

export type InstalledSkillCallFailure =
  (typeof INSTALLED_SKILL_CALL_FAILURE)[keyof typeof INSTALLED_SKILL_CALL_FAILURE];

const pasteFailed = EffectSchema.Struct({
  failure: EffectSchema.Literals(Object.values(INSTALLED_SKILL_CALL_FAILURE)),
  skillName: EffectSchema.optionalKey(EffectSchema.String),
  cause: EffectSchema.optionalKey(failureFactsSchema),
});

export type InstalledSkillFailedView = typeof pasteFailed.Type;

export const installedSkillFollowParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
});

export const installedSkillPreviewParamsSchema = installedSkillPreviewRequestSchema;

export const installedSkillInstallParamsSchema = installedSkillInstallRequestSchema;

export type InstalledSkillInstallParams = typeof installedSkillInstallParamsSchema.Type;

export const installedSkillDraftParamsSchema = installedSkillDraftRequestSchema;

export const installedSkillCreateParamsSchema = installedSkillCreateRequestSchema;

export const installedSkillUpdateParamsSchema = EffectSchema.Struct({
  skillId: wireUuidSchema,
  form: skillFormSchema,
});

export const installedSkillImportParamsSchema = installedSkillImportRequestSchema;

export const installedSkillIdParamsSchema = EffectSchema.Struct({ skillId: wireUuidSchema });

/** A skill read whole as View holds it: the workspace whose Instant surfaces gates keeping it, and the skill. */
export const installedSkillContentFollowParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  skillId: wireUuidSchema,
});

export type InstalledSkillIdParams = typeof installedSkillIdParamsSchema.Type;

export const installedSkillContentViewSchema = answerView(installedSkillsContract.read, {
  as: INSTALLED_SKILL_RENAMES,
});

export type InstalledSkillContentView = typeof installedSkillContentViewSchema.Type;

export const installedSkillPreviewViewSchema = EffectSchema.Union([
  installedSkillPreviewSchema,
  pasteFailed,
]);

export const installedSkillInstallViewSchema = EffectSchema.Union([
  installedSkillInstallAnswerSchema,
  pasteFailed,
]);

export const installedSkillDraftViewSchema = EffectSchema.Union([
  pasteFailed,
  installedSkillDraftSchema,
]);

export type InstalledSkillDraftView = typeof installedSkillDraftViewSchema.Type;

export const installedSkillWrittenViewSchema = EffectSchema.Union([
  installedSkillWrittenAnswerSchema,
  pasteFailed,
]);

export const installedSkillRemovedViewSchema = answerView(installedSkillsContract.remove, {
  as: INSTALLED_SKILL_RENAMES,
});

export type InstalledSkillRemovedView = typeof installedSkillRemovedViewSchema.Type;
