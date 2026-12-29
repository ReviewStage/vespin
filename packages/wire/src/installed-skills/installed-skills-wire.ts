import { Schema as EffectSchema } from "effect";
import { commitShaSchema } from "../commit-sha.js";
import { countedNumber } from "../counted-number.js";
import {
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
} from "../lenient-read.js";
import { wireUuidSchema } from "../wire-uuid.js";
import {
  INSTALLED_SKILL_BOUNDS,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  installedSkillLinkSchema,
  installedSkillScopeSchema,
  installedSkillSourceSchema,
  macSkillOriginSchema,
} from "./installed-skill-wire.js";
import { SKILL_FILE_BOUNDS, skillFormSchema } from "./skill-form.js";

export const INSTALLED_SKILL_LIST_QUERY = {
  WORKSPACE_ID: "workspaceId",
} as const;

export const INSTALLED_SKILL_PASTE_MAX_CHARS = SKILL_FILE_BOUNDS.MAX_FILE_BYTES * 2;

export const installedSkillRefusedDataSchema = EffectSchema.Struct({
  skillName: EffectSchema.optionalKey(EffectSchema.String),
  skillRefusal: EffectSchema.optionalKey(
    EffectSchema.Literals(Object.values(INSTALLED_SKILL_REFUSAL)),
  ),
});

export const SKILL_PASTE_KIND = {
  SOURCE: "source",
  TEXT: "text",
  UNSUPPORTED: "unsupported",
} as const;

const pasteText = EffectSchema.String.check(
  EffectSchema.isMaxLength(INSTALLED_SKILL_PASTE_MAX_CHARS),
);

export const installedSkillPreviewRequestSchema = EffectSchema.Struct({
  text: pasteText,
  workspaceId: EffectSchema.NonEmptyString,
});

const installedSkillCandidateSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  description: EffectSchema.optionalKey(EffectSchema.String),
  path: EffectSchema.String,
  bytes: countedNumber,
  selected: EffectSchema.Boolean,
  fileCount: countedNumber,
  problems: EffectSchema.Tuple([]),
});

export type InstalledSkillCandidate = typeof installedSkillCandidateSchema.Type;

const previewSourceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_PASTE_KIND.SOURCE),
  owner: EffectSchema.String,
  repo: EffectSchema.String,
  ref: EffectSchema.String,
  sha: EffectSchema.String,
  skills: EffectSchema.Array(installedSkillCandidateSchema),
  missing: EffectSchema.Tuple([]),
});

const previewTextSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_PASTE_KIND.TEXT),
  name: EffectSchema.optionalKey(EffectSchema.String),
  description: EffectSchema.optionalKey(EffectSchema.String),
  bytes: countedNumber,
  problems: EffectSchema.Tuple([]),
});

const UNSUPPORTED_REASON = "other-host";

const previewUnsupportedSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_PASTE_KIND.UNSUPPORTED),
  reason: itemKind(EffectSchema.Literal(UNSUPPORTED_REASON)),
});

const previewKindsSchema = EffectSchema.Union([
  previewSourceSchema,
  previewTextSchema,
  previewUnsupportedSchema,
]);

export type InstalledSkillPreview = typeof previewKindsSchema.Type;

export const UNSUPPORTED_PREVIEW = {
  kind: SKILL_PASTE_KIND.UNSUPPORTED,
  reason: UNSUPPORTED_REASON,
} as const satisfies InstalledSkillPreview;

export const installedSkillPreviewSchema = readingUnknownAs(
  previewKindsSchema,
  UNSUPPORTED_PREVIEW,
);

export const SKILL_DRAFT_KIND = {
  DRAFT: "draft",
  CHOOSE: "choose",
  UNSUPPORTED: "unsupported",
} as const;

export const installedSkillDraftRequestSchema = EffectSchema.Struct({
  text: pasteText,
  workspaceId: EffectSchema.NonEmptyString,
  skill: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type InstalledSkillDraftRequest = typeof installedSkillDraftRequestSchema.Type;

const draftFormSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_DRAFT_KIND.DRAFT),
  form: skillFormSchema,
  leftOut: countedNumber,
});

const draftChoiceSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  description: EffectSchema.optionalKey(EffectSchema.String),
  path: EffectSchema.String,
});

export type InstalledSkillDraftChoice = typeof draftChoiceSchema.Type;

const draftChooseSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_DRAFT_KIND.CHOOSE),
  owner: EffectSchema.String,
  repo: EffectSchema.String,
  skills: EffectSchema.Array(draftChoiceSchema),
});

const draftUnsupportedSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_DRAFT_KIND.UNSUPPORTED),
});

const draftKindsSchema = EffectSchema.Union([
  draftFormSchema,
  draftChooseSchema,
  draftUnsupportedSchema,
]);

export type InstalledSkillDraft = typeof draftKindsSchema.Type;

export const UNSUPPORTED_DRAFT = {
  kind: SKILL_DRAFT_KIND.UNSUPPORTED,
} as const satisfies InstalledSkillDraft;

export const installedSkillDraftSchema = readingUnknownAs(draftKindsSchema, UNSUPPORTED_DRAFT);

export const installedSkillCreateRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  form: skillFormSchema,
});

export type InstalledSkillCreateRequest = typeof installedSkillCreateRequestSchema.Type;

export const installedSkillUpdateBodySchema = EffectSchema.Struct({
  form: skillFormSchema,
});

const [installedSkillGithubSourceSchema, installedSkillTextSourceSchema] =
  installedSkillSourceSchema.members;

export const installedSkillSourceReadSchema = readingUnknownAs(
  EffectSchema.Union([
    EffectSchema.Struct({
      ...installedSkillGithubSourceSchema.fields,
      link: optionalReadingUnknown(installedSkillLinkSchema),
    }),
    EffectSchema.Struct({
      ...installedSkillTextSourceSchema.fields,
      mac: optionalReadingUnknown(
        EffectSchema.Struct({
          ...macSkillOriginSchema.fields,
          app: itemKind(macSkillOriginSchema.fields.app),
        }),
      ),
    }),
  ]),
  { type: INSTALLED_SKILL_SOURCE.TEXT },
);

export const installedSkillScopeReadSchema = literalsReadingUnknown(
  Object.values(INSTALLED_SKILL_SCOPE),
  INSTALLED_SKILL_SCOPE.PERSONAL,
);

export const installedSkillSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  scope: installedSkillScopeReadSchema,
  name: EffectSchema.String,
  description: EffectSchema.String,
  userInvocable: EffectSchema.Boolean,
  source: installedSkillSourceReadSchema,
  enabled: EffectSchema.Literal(true),
  workspaceId: EffectSchema.optionalKey(EffectSchema.String),
  installedBy: EffectSchema.NullOr(EffectSchema.String),
  manageable: EffectSchema.Boolean,
  createdAt: EffectSchema.Number,
  updatedAt: EffectSchema.Number,
  pending: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type InstalledSkillSummary = typeof installedSkillSummarySchema.Type;

export const installedSkillListAnswerSchema = EffectSchema.Struct({
  skills: EffectSchema.Array(installedSkillSummarySchema),
});

const installedSkillFileEntrySchema = EffectSchema.Struct({
  path: EffectSchema.String,
  bytes: countedNumber,
});

export const installedSkillContentSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  skillFile: EffectSchema.String,
  files: EffectSchema.Array(installedSkillFileEntrySchema),
});

export type InstalledSkillContent = typeof installedSkillContentSchema.Type;

export const installedSkillInstallRequestSchema = EffectSchema.Struct({
  text: pasteText,
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  skills: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.NonEmptyString)),
  sha: EffectSchema.optionalKey(commitShaSchema),
  name: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  description: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

const repositoryFullNameSchema = EffectSchema.String.check(
  EffectSchema.isPattern(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u),
);

export const installedSkillDiscoverRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  repository: repositoryFullNameSchema,
});

export const installedSkillDiscoverAnswerSchema = EffectSchema.Struct({
  repository: EffectSchema.String,
  branch: EffectSchema.String,
  sha: EffectSchema.String,
  skills: EffectSchema.Array(
    EffectSchema.Struct({
      name: EffectSchema.String,
      description: EffectSchema.String,
      path: EffectSchema.String,
    }),
  ),
});

export const installedSkillLinkRequestSchema = EffectSchema.Struct({
  ...installedSkillDiscoverRequestSchema.fields,
  paths: EffectSchema.Array(
    EffectSchema.String.check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(INSTALLED_SKILL_BOUNDS.MAX_IMPORT_PATH_CHARS),
    ),
  ).check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(INSTALLED_SKILL_BOUNDS.MAX_LINKED_AT_ONCE),
  ),
});

export type InstalledSkillDiscoverRequest = typeof installedSkillDiscoverRequestSchema.Type;

export type InstalledSkillLinkRequest = typeof installedSkillLinkRequestSchema.Type;

const importedPathSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(INSTALLED_SKILL_BOUNDS.MAX_IMPORT_PATH_CHARS),
  EffectSchema.isPattern(/^(?!\/)(?![\s\S]*(?:^|\/)\.\.?(?:\/|$))[^\\]+$/u),
  EffectSchema.makeFilter((path) => !path.includes(String.fromCharCode(0))),
);

const importedFileSchema = EffectSchema.Struct({
  path: importedPathSchema,
  base64: EffectSchema.String.check(EffectSchema.isPattern(/^[A-Za-z0-9+/]*={0,2}$/u)),
});

export const installedSkillImportRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  mac: macSkillOriginSchema,
  files: EffectSchema.Array(importedFileSchema).check(EffectSchema.isMinLength(1)),
});

export type InstalledSkillImportRequest = typeof installedSkillImportRequestSchema.Type;

const txid = EffectSchema.optionalKey(EffectSchema.String);

export const installedSkillInstallAnswerSchema = EffectSchema.Struct({
  skills: EffectSchema.Array(installedSkillSummarySchema),
  txid,
});

export const installedSkillWrittenAnswerSchema = EffectSchema.Struct({
  skill: installedSkillSummarySchema,
  txid,
});

export const installedSkillRemovedAnswerSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  txid,
});
