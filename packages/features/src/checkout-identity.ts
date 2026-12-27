import { Schema } from "effect";

export const checkoutIdentitySchema = Schema.Struct({
  name: Schema.String,
  email: Schema.String,
});

export type CheckoutIdentity = typeof checkoutIdentitySchema.Type;

export const CHECKOUT_IDENTITY_VARIABLE = {
  NAME: "APP_GIT_NAME",
  EMAIL: "APP_GIT_EMAIL",
} as const;

export const CHECKOUT_IDENTITY_EXIT = {
  UNSET: 3,
} as const;

const { NAME, EMAIL } = CHECKOUT_IDENTITY_VARIABLE;

const CONFIG_LOCK_TRIES = 5;

const OWN_CONFIG = [
  'if [ "$(git rev-parse --path-format=absolute --git-dir)" = "$(git rev-parse --path-format=absolute --git-common-dir)" ]; then',
  "  own=--local",
  "else",
  "  tries=0",
  '  until [ "$(git config --bool --get extensions.worktreeConfig)" = true ] || git config extensions.worktreeConfig true; do',
  "    tries=$((tries + 1))",
  `    if [ "$tries" -ge ${CONFIG_LOCK_TRIES} ]; then exit 1; fi`,
  "    sleep 1",
  "  done",
  "  own=--worktree",
  "fi",
];

const SET_HANDED = [
  `git config "$own" user.name "$${NAME}"`,
  `git config "$own" user.email "$${EMAIL}"`,
];

export const CHECKOUT_IDENTITY_SCRIPT = ["set -e", ...OWN_CONFIG, ...SET_HANDED].join("\n");

export const SANDBOX_IDENTITY_SCRIPT = ["set -e", "own=--global", ...SET_HANDED].join("\n");

export const CHECKOUT_IDENTITY_KEPT_SCRIPT = [
  "set -e",
  ...OWN_CONFIG,
  'if [ -n "$(git config "$own" --get user.name)" ] && [ -n "$(git config "$own" --get user.email)" ]; then exit 0; fi',
  `if [ -z "$${EMAIL}" ]; then exit ${CHECKOUT_IDENTITY_EXIT.UNSET}; fi`,
  ...SET_HANDED,
].join("\n");

export function checkoutIdentityEnv(identity: CheckoutIdentity) {
  return {
    [NAME]: identity.name,
    [EMAIL]: identity.email,
  } satisfies Readonly<Record<string, string>>;
}
