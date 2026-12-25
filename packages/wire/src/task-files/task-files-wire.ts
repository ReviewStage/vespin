import { Schema as EffectSchema } from "effect";
import { commitShaSchema } from "../commit-sha.js";
import { githubRepositoryFullNameSchema } from "../github-repository.js";
import { arrayReadingKnown, itemKind, literalsReadingUnknown } from "../lenient-read.js";

export const CODE_PATH_MAX_CHARS = 1_024;

export const codeLineSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1));

export const TASK_FILE_BOUNDS = {
  WINDOW_LINES: 500,
  MAX_LINE_CHARS: 400,
  MAX_TEXT_CHARS: 1024 * 1024,
} as const;

export const TASK_FILE_REFUSAL = {
  SECRET: "secret",
  MISSING: "missing",
  NOT_TEXT: "not-text",
  NO_REPOSITORY: "no-repository",
  NOT_REACHABLE: "not-reachable",
  UNAVAILABLE: "unavailable",
} as const;

export type TaskFileRefusal = (typeof TASK_FILE_REFUSAL)[keyof typeof TASK_FILE_REFUSAL];

export const taskFileWindowSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  repository: githubRepositoryFullNameSchema,
  branch: EffectSchema.String,
  commit: EffectSchema.optionalKey(commitShaSchema),
  firstLine: codeLineSchema,
  lineCount: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1)),
  lines: EffectSchema.Array(
    EffectSchema.String.check(EffectSchema.isMaxLength(TASK_FILE_BOUNDS.MAX_LINE_CHARS)),
  ).check(EffectSchema.isMaxLength(TASK_FILE_BOUNDS.WINDOW_LINES)),
});

export const taskFileRefusalSchema = EffectSchema.Struct({
  refusal: literalsReadingUnknown(Object.values(TASK_FILE_REFUSAL), TASK_FILE_REFUSAL.UNAVAILABLE),
  branch: EffectSchema.optionalKey(EffectSchema.String),
});

export const taskFileTextSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  repository: githubRepositoryFullNameSchema,
  branch: EffectSchema.String,
  text: EffectSchema.String.check(EffectSchema.isMaxLength(TASK_FILE_BOUNDS.MAX_TEXT_CHARS)),
});

export const taskFileAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ file: taskFileWindowSchema }),
  EffectSchema.Struct({ text: taskFileTextSchema }),
  taskFileRefusalSchema,
]);

export type TaskFileAnswer = typeof taskFileAnswerSchema.Type;

export const TASK_TREE_ENTRY = {
  FILE: "file",
  FOLDER: "folder",
} as const;

export const TASK_TREE_BOUNDS = {
  MAX_ENTRIES: 5_000,
  MAX_RECURSIVE_ENTRIES: 50_000,
} as const;

export const taskTreeRequestSchema = EffectSchema.Struct({
  path: EffectSchema.String.check(EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS)),
  recursive: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type TaskTreeRequest = typeof taskTreeRequestSchema.Type;

const taskTreeEntrySchema = EffectSchema.Struct({
  name: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
  ),
  kind: literalsReadingUnknown(Object.values(TASK_TREE_ENTRY), TASK_TREE_ENTRY.FILE),
});

export type TaskTreeEntry = typeof taskTreeEntrySchema.Type;

export const taskTreeFolderSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  repository: githubRepositoryFullNameSchema,
  branch: EffectSchema.String,
  entries: EffectSchema.Array(taskTreeEntrySchema).check(
    EffectSchema.isMaxLength(TASK_TREE_BOUNDS.MAX_RECURSIVE_ENTRIES),
  ),
  truncated: EffectSchema.Boolean,
});

export const taskTreeAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ folder: taskTreeFolderSchema }),
  taskFileRefusalSchema,
]);

export type TaskTreeAnswer = typeof taskTreeAnswerSchema.Type;

export const TASK_SKILL_BOUNDS = {
  MAX_SKILLS: 64,
  MAX_NAME_CHARS: 64,
  MAX_DESCRIPTION_CHARS: 1024,
} as const;

export const TASK_SKILL_SOURCE = {
  REPOSITORY: "repository",
  WORKSPACE: "workspace",
  PERSONAL: "personal",
} as const;

export type TaskSkillSource = (typeof TASK_SKILL_SOURCE)[keyof typeof TASK_SKILL_SOURCE];

const taskSkillSchema = EffectSchema.Struct({
  name: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(TASK_SKILL_BOUNDS.MAX_NAME_CHARS),
  ),
  description: EffectSchema.String.check(
    EffectSchema.isMaxLength(TASK_SKILL_BOUNDS.MAX_DESCRIPTION_CHARS),
  ),
  source: itemKind(EffectSchema.Literals(Object.values(TASK_SKILL_SOURCE))),
  path: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isNonEmpty(),
      EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
    ),
  ),
});

export const taskSkillsSchema = EffectSchema.Struct({
  repository: EffectSchema.NullOr(githubRepositoryFullNameSchema),
  branch: EffectSchema.NullOr(EffectSchema.String),
  skills: arrayReadingKnown(taskSkillSchema).check(
    EffectSchema.isMaxLength(TASK_SKILL_BOUNDS.MAX_SKILLS),
  ),
});

type TaskSkills = typeof taskSkillsSchema.Type;

export const TASK_SKILLS_INSTALLED = "1";

export const taskSkillsQueryFields = {
  installed: EffectSchema.optionalKey(EffectSchema.Literal(TASK_SKILLS_INSTALLED)),
};

export type TaskSkill = TaskSkills["skills"][number];

export const taskSkillsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ skills: taskSkillsSchema }),
  taskFileRefusalSchema,
]);

export type TaskSkillsAnswer = typeof taskSkillsAnswerSchema.Type;
