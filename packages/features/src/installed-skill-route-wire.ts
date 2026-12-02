import {
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
} from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  INSTALLED_SKILL_BOUNDS,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  installedSkillScopeSchema,
  installedSkillSourceSchema,
  macSkillOriginSchema,
} from "./installed-skill-wire.js";
import { commitShaSchema } from "./link-grammar.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";
import { SKILL_FILE_BOUNDS } from "./skill-file.js";
import { skillFormSchema } from "./skill-form.js";

/**
 * installed-skill-route-wire.ts -- what the installed skills routes take and answer: a paste drafted into Create skill's form, a skill created or changed from it, and one listed, read, or removed; and the paste previewed and installed whole, as released clients still ask.
 *
 * A member installs a skill by pasting a GitHub repository, a link to one
 * of its folders, an `npx skills add` line naming one, or a skill's text
 * into one box, or brings one in from their Mac, its folder's files sent
 * whole as the desktop read them. The preview reads a GitHub source at the commit its ref
 * stands at and lists every skill folder there; for text, it says the
 * name and description the text declares. An install sends the paste
 * again with the commit the preview pinned, and the service reads it
 * afresh rather than trusting the preview. A skill is answered as the
 * account sees it: whether it may manage it, and who installed it.
 *
 * Create skill is one form (`skill-form.ts`): a paste is read into it
 * (`draft`), a GitHub source holding several skills answering them to
 * choose one from, and the form is written as a skill's `SKILL.md` alone,
 * created in a scope or written over a skill the account manages. Its other
 * files, a source's scripts among them, are never kept; a draft says how
 * many it left out.
 *
 * Desktops released before this read a preview through a wider schema,
 * so the fields it requires are still answered here, empty where nothing
 * reads them now.
 */

/** The list's query: the workspace whose skills are listed beside the account's own. */
export const INSTALLED_SKILL_LIST_QUERY = {
  WORKSPACE_ID: "workspaceId",
} as const;

/** The longest paste a preview or an install reads: twice the largest `SKILL.md`. */
export const INSTALLED_SKILL_PASTE_MAX_CHARS = SKILL_FILE_BOUNDS.MAX_FILE_BYTES * 2;

/**
 * What a refused install carries beside its slug: the skill it
 * refused, by name, where it read one, and why.
 */
export const installedSkillRefusedDataSchema = EffectSchema.Struct({
  skillName: EffectSchema.optionalKey(EffectSchema.String),
  skillRefusal: EffectSchema.optionalKey(
    EffectSchema.Literals(Object.values(INSTALLED_SKILL_REFUSAL)),
  ),
});

/* ----- The preview ----- */

/** What a preview read a paste as. */
export const SKILL_PASTE_KIND = {
  /** A GitHub repository, or one of its folders. */
  SOURCE: "source",
  /** A skill's own text. */
  TEXT: "text",
  /** Neither: we install from GitHub alone. */
  UNSUPPORTED: "unsupported",
} as const;

const pasteText = EffectSchema.String.check(
  EffectSchema.isMaxLength(INSTALLED_SKILL_PASTE_MAX_CHARS),
);

/** A paste to preview, read in the workspace whose GitHub installation reaches its repository. */
export const installedSkillPreviewRequestSchema = EffectSchema.Struct({
  text: pasteText,
  workspaceId: EffectSchema.NonEmptyString,
});

/** One skill folder a GitHub source holds. */
const installedSkillCandidateSchema = EffectSchema.Struct({
  /** The name its `SKILL.md` declares, or its folder's where it declares none. */
  name: EffectSchema.String,
  description: EffectSchema.optionalKey(EffectSchema.String),
  /** Its folder from the repository's root; empty for a skill at the root. */
  path: EffectSchema.String,
  /** Its files' bytes together. */
  bytes: countedNumber,
  /** Whether the paste named it with `--skill`, or it is the one skill there is. */
  selected: EffectSchema.Boolean,
  /** How many files it holds; kept for desktops released before this, which require it. */
  fileCount: countedNumber,
  /** Always empty, since an install checks each skill; kept for desktops released before this, which require it. */
  problems: EffectSchema.Tuple([]),
});

export type InstalledSkillCandidate = typeof installedSkillCandidateSchema.Type;

const previewSourceSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_PASTE_KIND.SOURCE),
  /** The repository as GitHub spells it, or as pasted where it was read anonymously. */
  owner: EffectSchema.String,
  repo: EffectSchema.String,
  /** The ref read: the one the paste named, else the default branch's name, or `HEAD` where the repository was read anonymously. */
  ref: EffectSchema.String,
  /** The commit the ref stands at now, which an install pins its files to. */
  sha: EffectSchema.String,
  skills: EffectSchema.Array(installedSkillCandidateSchema),
  /** Always empty; kept for desktops released before this, which require it. */
  missing: EffectSchema.Tuple([]),
});

const previewTextSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_PASTE_KIND.TEXT),
  /** What the text's frontmatter declares, which the dialog's fields start from. */
  name: EffectSchema.optionalKey(EffectSchema.String),
  description: EffectSchema.optionalKey(EffectSchema.String),
  /** Kept for desktops released before this, which require them. */
  bytes: countedNumber,
  problems: EffectSchema.Tuple([]),
});

/** Why a released desktop reads an unsupported paste: the one reason it words as GitHub alone. */
const UNSUPPORTED_REASON = "other-host";

const previewUnsupportedSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_PASTE_KIND.UNSUPPORTED),
  /** Kept for desktops released before this, which require it; one this build does not know makes the preview one it does not know. */
  reason: itemKind(EffectSchema.Literal(UNSUPPORTED_REASON)),
});

const previewKindsSchema = EffectSchema.Union([
  previewSourceSchema,
  previewTextSchema,
  previewUnsupportedSchema,
]);

export type InstalledSkillPreview = typeof previewKindsSchema.Type;

/** A paste no preview installs from, as the service answers it. */
export const UNSUPPORTED_PREVIEW = {
  kind: SKILL_PASTE_KIND.UNSUPPORTED,
  reason: UNSUPPORTED_REASON,
} as const satisfies InstalledSkillPreview;

/** What a paste would install: a GitHub source's skills, a skill's text, or nothing, which a preview of a kind this build does not know reads as. */
export const installedSkillPreviewSchema = readingUnknownAs(
  previewKindsSchema,
  UNSUPPORTED_PREVIEW,
);

/* ----- The form ----- */

/** What a draft read a paste as. */
export const SKILL_DRAFT_KIND = {
  /** One skill, its form filled in. */
  DRAFT: "draft",
  /** A GitHub source of several skills, or none, to choose one from. */
  CHOOSE: "choose",
  /** Neither a skill's text nor a GitHub source. */
  UNSUPPORTED: "unsupported",
} as const;

/** A paste read into the form, in the workspace whose GitHub installation reaches its source; `skill` names the one chosen from a source. */
export const installedSkillDraftRequestSchema = EffectSchema.Struct({
  text: pasteText,
  workspaceId: EffectSchema.NonEmptyString,
  skill: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type InstalledSkillDraftRequest = typeof installedSkillDraftRequestSchema.Type;

const draftFormSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(SKILL_DRAFT_KIND.DRAFT),
  form: skillFormSchema,
  /** How many of its files beside `SKILL.md` were left out, which no created skill keeps. */
  leftOut: countedNumber,
});

/** One skill a source holds, to choose. */
const draftChoiceSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  description: EffectSchema.optionalKey(EffectSchema.String),
  /** Its folder from the repository's root; empty for a skill at the root. */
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

/** A paste no draft reads. */
export const UNSUPPORTED_DRAFT = {
  kind: SKILL_DRAFT_KIND.UNSUPPORTED,
} as const satisfies InstalledSkillDraft;

/** What a paste fills the form with: one skill, several to choose from, or nothing, which a draft of a kind this build does not know reads as. */
export const installedSkillDraftSchema = readingUnknownAs(draftKindsSchema, UNSUPPORTED_DRAFT);

/** A skill created from the form, in the workspace and scope asked. */
export const installedSkillCreateRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  form: skillFormSchema,
});

export type InstalledSkillCreateRequest = typeof installedSkillCreateRequestSchema.Type;

/** A skill the account manages written over from the form, its other files dropped. */
export const installedSkillUpdateBodySchema = EffectSchema.Struct({
  form: skillFormSchema,
});

/* ----- A skill ----- */

const [installedSkillGithubSourceSchema, installedSkillTextSourceSchema] =
  installedSkillSourceSchema.members;

/**
 * Where a skill came from as a list reads it: a source of a type this build
 * does not know reads as files handed in from nowhere it names, and a Mac
 * app it does not know as no Mac named.
 */
export const installedSkillSourceReadSchema = readingUnknownAs(
  EffectSchema.Union([
    installedSkillGithubSourceSchema,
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

/** A skill's scope as a list reads it; one this build does not know reads as personal, the narrower. */
export const installedSkillScopeReadSchema = literalsReadingUnknown(
  Object.values(INSTALLED_SKILL_SCOPE),
  INSTALLED_SKILL_SCOPE.PERSONAL,
);

/** One installed skill as the account sees it. */
export const installedSkillSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  scope: installedSkillScopeReadSchema,
  name: EffectSchema.String,
  description: EffectSchema.String,
  userInvocable: EffectSchema.Boolean,
  source: installedSkillSourceReadSchema,
  /** Always true, since every installed skill is on; kept for desktops released before this, which require it. */
  enabled: EffectSchema.Literal(true),
  /** The workspace a workspace skill is; absent for a personal one. */
  workspaceId: EffectSchema.optionalKey(EffectSchema.String),
  /** Who installed it; null once their account is gone. */
  installedBy: EffectSchema.NullOr(EffectSchema.String),
  /** Whether the account may remove it: its own personal skill, or its workspace's as its installer or an owner or admin. */
  manageable: EffectSchema.Boolean,
  createdAt: EffectSchema.Number,
  updatedAt: EffectSchema.Number,
});

export type InstalledSkillSummary = typeof installedSkillSummarySchema.Type;

/** The skills the account sees in a workspace: the workspace's, then its own. */
export const installedSkillListAnswerSchema = EffectSchema.Struct({
  skills: EffectSchema.Array(installedSkillSummarySchema),
});

/** One file of an installed skill as a read lists it: its path from the skill's folder and its size. */
const installedSkillFileEntrySchema = EffectSchema.Struct({
  path: EffectSchema.String,
  bytes: countedNumber,
});

/** One installed skill read whole, for a member to see what it says before they trust it: its `SKILL.md` text and every file, in path order. */
export const installedSkillContentSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  /** Its `SKILL.md`, read as UTF-8. */
  skillFile: EffectSchema.String,
  files: EffectSchema.Array(installedSkillFileEntrySchema),
});

export type InstalledSkillContent = typeof installedSkillContentSchema.Type;

/* ----- Install and remove ----- */

/**
 * An install: the paste, read afresh; whose the skills are; for a source,
 * the skills chosen by name and the commit the preview pinned, which a
 * desktop released before this sends none of; and for text, the name and
 * description to install it by, its frontmatter's where none is sent.
 */
export const installedSkillInstallRequestSchema = EffectSchema.Struct({
  text: pasteText,
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  skills: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.NonEmptyString)),
  sha: EffectSchema.optionalKey(commitShaSchema),
  name: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  description: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

/**
 * A file's path from its skill's folder, as the store keeps one: relative,
 * climbing out of no folder, with no `.` or `..` segment, no backslash, and no NUL.
 */
const importedPathSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(INSTALLED_SKILL_BOUNDS.MAX_IMPORT_PATH_CHARS),
  // Note that the segment check spans any character, a newline among them, so no line break hides a `..` from it.
  EffectSchema.isPattern(/^(?!\/)(?![\s\S]*(?:^|\/)\.\.?(?:\/|$))[^\\]+$/u),
  // Note that a NUL is refused here, since the store's text column can hold none.
  EffectSchema.makeFilter((path) => !path.includes(String.fromCharCode(0))),
);

/** One file of a skill brought in from a Mac: its path from the folder, and its bytes in base64. */
const importedFileSchema = EffectSchema.Struct({
  path: importedPathSchema,
  base64: EffectSchema.String.check(EffectSchema.isPattern(/^[A-Za-z0-9+/]*={0,2}$/u)),
});

/**
 * One skill's folder brought in from a Mac: whose it is, where on the Mac
 * it was read, and every file it holds. Its files are checked as any
 * install's are, and refused past `INSTALLED_SKILL_BOUNDS.MAX_IMPORT_BYTES`
 * together; a name the member already holds is refused as taken.
 */
export const installedSkillImportRequestSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  scope: installedSkillScopeSchema,
  mac: macSkillOriginSchema,
  files: EffectSchema.Array(importedFileSchema).check(EffectSchema.isMinLength(1)),
});

export type InstalledSkillImportRequest = typeof installedSkillImportRequestSchema.Type;

/**
 * The transaction a write committed in, which a reader following the skills
 * waits for (`installed-skill-live.ts`); a service from before it answers
 * none.
 */
const txid = EffectSchema.optionalKey(EffectSchema.String);

/** The skills an install made, in the order asked, and the transaction they were made in. */
export const installedSkillInstallAnswerSchema = EffectSchema.Struct({
  skills: EffectSchema.Array(installedSkillSummarySchema),
  txid,
});

/** A skill created or changed, as the account then sees it, and the transaction it was written in. */
export const installedSkillWrittenAnswerSchema = EffectSchema.Struct({
  skill: installedSkillSummarySchema,
  txid,
});

/** A skill removed, and the transaction it was removed in. */
export const installedSkillRemovedAnswerSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  txid,
});
