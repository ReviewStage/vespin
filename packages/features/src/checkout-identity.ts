/**
 * checkout-identity.ts -- who a checkout's commits are by, written into the checkout's own git config by the scripts every machine runs.
 *
 * When an identity is set is the service's rule (`@repo/service`'s
 * `coder-host/checkout.ts`): it is read and set as the checkout is made, and
 * the checkout keeps it for its life. These scripts are how a machine applies
 * it. The identity goes into the checkout's own config: a clone's
 * `.git/config`, and a linked worktree's own `config.worktree`, never the
 * config of the clone it shares with every other agent on that repository
 * on the Mac, where one agent's launch would set the identity of all.
 */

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

/** How the kept script ends where it set nothing: the checkout holds no identity and none was handed. */
export const CHECKOUT_IDENTITY_EXIT = {
  UNSET: 3,
} as const;

const { NAME, EMAIL } = CHECKOUT_IDENTITY_VARIABLE;

/** How many times a launch tries to write the shared clone's config while another launch holds its lock, a second apart. */
const CONFIG_LOCK_TRIES = 5;

// Note that a linked worktree's own config needs the clone's `extensions.worktreeConfig`, written only where the clone
// lacks it, since git takes no turn on a config's lock and another agent's launch on the same clone may hold it.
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

/** Sets the identity handed in the checkout's own config, whatever it held: run as the checkout is made. */
export const CHECKOUT_IDENTITY_SCRIPT = ["set -e", ...OWN_CONFIG, ...SET_HANDED].join("\n");

/**
 * Keeps the identity the checkout's own config holds, a name and an email
 * both and neither empty, and sets the one handed only where it holds no
 * whole one: run at every launch over a checkout that may stand from an
 * earlier one. Exits `UNSET` where it holds none and none was handed.
 */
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
