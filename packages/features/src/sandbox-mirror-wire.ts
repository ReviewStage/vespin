import { isGithubRepositoryName } from "@repo/wire";
import { Schema as EffectSchema } from "effect";

export const MIRROR_BOUNDS = {
  FILE_BYTES: 10 * 1024 * 1024,
  REQUEST_PATHS: 100,
} as const;

export const MIRROR_HASH = { ALGORITHM: "sha256", ENCODING: "hex" } as const;

export const MIRROR_FILE_MODE = {
  REGULAR: "100644",
  EXECUTABLE: "100755",
} as const;

export type MirrorFileMode = (typeof MIRROR_FILE_MODE)[keyof typeof MIRROR_FILE_MODE];

export const MIRROR_FRAME = {
  HEADER: "header",
  MANIFEST: "manifest",
  FILE: "file",
  DELETE: "delete",
  SKIPPED: "skipped",
  REQUEST: "request",
  WORKSPACE: "workspace",
} as const;

const COMMIT_ID_PATTERN = /^[0-9a-f]{40}$/u;

const path = EffectSchema.NonEmptyString;

const size = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0));

const repository = EffectSchema.optionalKey(
  EffectSchema.String.check(EffectSchema.makeFilter(isGithubRepositoryName)),
);

export const mirrorFrameSchema = EffectSchema.Union([
  EffectSchema.Struct({
    type: EffectSchema.Literal(MIRROR_FRAME.HEADER),
    repository,
    base: EffectSchema.String.check(EffectSchema.isPattern(COMMIT_ID_PATTERN)),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(MIRROR_FRAME.MANIFEST),
    repository,
    files: EffectSchema.Array(EffectSchema.Struct({ path, size, hash: EffectSchema.String })),
  }),
  EffectSchema.Struct({
    type: EffectSchema.Literal(MIRROR_FRAME.FILE),
    repository,
    path,
    mode: EffectSchema.Literals(Object.values(MIRROR_FILE_MODE)),
    bytes: EffectSchema.Uint8ArrayFromBase64,
  }),
  EffectSchema.Struct({ type: EffectSchema.Literal(MIRROR_FRAME.DELETE), repository, path }),
  EffectSchema.Struct({ type: EffectSchema.Literal(MIRROR_FRAME.SKIPPED), repository, path, size }),
  EffectSchema.Struct({ type: EffectSchema.Literal(MIRROR_FRAME.WORKSPACE) }),
]);

export type MirrorFrame = typeof mirrorFrameSchema.Type;

const mirrorRequestSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(MIRROR_FRAME.REQUEST),
  repository,
  paths: EffectSchema.Array(path).check(EffectSchema.isMaxLength(MIRROR_BOUNDS.REQUEST_PATHS)),
});

export type MirrorRequest = typeof mirrorRequestSchema.Type;
