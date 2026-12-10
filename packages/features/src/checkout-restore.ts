import { Schema as EffectSchema } from "effect";

const CHECKOUT_RESTORE_VARIABLE = {
  COMMIT: "APP_SNAPSHOT_COMMIT",
  HEAD: "APP_SNAPSHOT_HEAD",
  BRANCH: "APP_SNAPSHOT_BRANCH",
} as const;

export const CHECKOUT_RESTORE_EXIT = {
  MISSING: 3,
} as const;

const { COMMIT, HEAD, BRANCH } = CHECKOUT_RESTORE_VARIABLE;

export const CHECKOUT_RESTORE_SCRIPT = [
  "set -eu",
  "umask 0002",
  `if ! git cat-file -e "$${COMMIT}^{commit}" 2>/dev/null; then exit ${CHECKOUT_RESTORE_EXIT.MISSING}; fi`,
  `if [ -n "$${BRANCH}" ]; then`,
  `  if [ -n "$${HEAD}" ] && ! git show-ref --verify --quiet "refs/heads/$${BRANCH}"; then git branch --quiet "$${BRANCH}" "$${HEAD}"; fi`,
  `  git symbolic-ref HEAD "refs/heads/$${BRANCH}"`,
  `elif [ -n "$${HEAD}" ] && git symbolic-ref --quiet HEAD >/dev/null; then`,
  `  git update-ref --no-deref HEAD "$${HEAD}"`,
  "fi",
  "git add -A -- .",
  `git read-tree --reset -u "$${COMMIT}"`,
  "git add -A -- .",
  `git read-tree --reset -u "$${COMMIT}"`,
  "if git rev-parse --verify --quiet HEAD >/dev/null 2>&1; then git reset -q; else git rm -r -q --cached -- . >/dev/null 2>&1 || true; fi",
].join("\n");

export const checkoutRestoreSnapshotSchema = EffectSchema.Struct({
  commit: EffectSchema.String,
  head: EffectSchema.NullOr(EffectSchema.String),
  branch: EffectSchema.NullOr(EffectSchema.String),
});

export type CheckoutRestoreSnapshot = typeof checkoutRestoreSnapshotSchema.Type;

export function checkoutRestoreEnv(snapshot: CheckoutRestoreSnapshot) {
  return {
    [COMMIT]: snapshot.commit,
    [HEAD]: snapshot.head ?? "",
    [BRANCH]: snapshot.branch ?? "",
  } satisfies Readonly<Record<string, string>>;
}
