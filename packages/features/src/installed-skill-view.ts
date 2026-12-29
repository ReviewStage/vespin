import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { failureFactsSchema } from "./failure-facts.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import {
  installedSkillCreateRequestSchema,
  installedSkillDiscoverRequestSchema,
  installedSkillDraftRequestSchema,
  installedSkillDraftSchema,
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

const { SKILL_FILES_REFUSED: _filesRefused, ...called } = failureSetOf(
  operationsContract.installedSkills,
  {
    as: INSTALLED_SKILL_RENAMES,
  },
);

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

export const installedSkillDiscoverParamsSchema = installedSkillDiscoverRequestSchema;

export const installedSkillLinkParamsSchema = EffectSchema.Struct({
  ...installedSkillDiscoverRequestSchema.fields,
  skills: EffectSchema.Array(
    EffectSchema.Struct({ name: EffectSchema.String, path: EffectSchema.String }),
  ),
});

export type InstalledSkillLinkParams = typeof installedSkillLinkParamsSchema.Type;

export const installedSkillDraftParamsSchema = installedSkillDraftRequestSchema;

export const installedSkillCreateParamsSchema = installedSkillCreateRequestSchema;

export const installedSkillUpdateParamsSchema = EffectSchema.Struct({
  skillId: wireUuidSchema,
  form: skillFormSchema,
});

export const installedSkillIdParamsSchema = EffectSchema.Struct({ skillId: wireUuidSchema });

export const installedSkillContentFollowParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  skillId: wireUuidSchema,
});

export type InstalledSkillIdParams = typeof installedSkillIdParamsSchema.Type;

export const installedSkillContentViewSchema = answerView(operationsContract.installedSkills.read, {
  as: INSTALLED_SKILL_RENAMES,
});

export type InstalledSkillContentView = typeof installedSkillContentViewSchema.Type;

export const installedSkillPreviewViewSchema = EffectSchema.Union([
  installedSkillPreviewSchema,
  pasteFailed,
]);

export type InstalledSkillPreviewView = typeof installedSkillPreviewViewSchema.Type;

export const installedSkillDiscoverViewSchema = answerView(
  operationsContract.installedSkills.discover,
  { as: INSTALLED_SKILL_RENAMES },
);

export type InstalledSkillDiscoverView = typeof installedSkillDiscoverViewSchema.Type;

export const installedSkillInstallViewSchema = EffectSchema.Union([
  installedSkillInstallAnswerSchema,
  pasteFailed,
]);

export type InstalledSkillInstallView = typeof installedSkillInstallViewSchema.Type;

export const installedSkillDraftViewSchema = EffectSchema.Union([
  pasteFailed,
  installedSkillDraftSchema,
]);

export type InstalledSkillDraftView = typeof installedSkillDraftViewSchema.Type;

export const installedSkillWrittenViewSchema = EffectSchema.Union([
  installedSkillWrittenAnswerSchema,
  pasteFailed,
]);

export const installedSkillRemovedViewSchema = answerView(
  operationsContract.installedSkills.remove,
  {
    as: INSTALLED_SKILL_RENAMES,
  },
);

export type InstalledSkillRemovedView = typeof installedSkillRemovedViewSchema.Type;
