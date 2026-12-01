/**
 * gemini-plan-credential.ts -- a Google AI plan's sign-in as the account's `gemini_plan` row seals it: the files `agy`'s own login wrote, kept whole for `agy` alone to read again.
 *
 * The login (`gemini-plan-login.ts`) seals what `agy` wrote in its
 * sandbox, and a plan launch opens it to write the same files into the
 * member's own sandbox (`agents/coder-host/gemini-sessions.ts`). The
 * service never reads inside them: it calls Google with nothing of theirs,
 * and refreshes nothing; `agy` does both itself. Nothing here logs,
 * traces, or answers the files.
 */

import {
  type KeyRing,
  openProviderKey,
  type SealedProviderKey,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Option, Redacted, Result, Schema } from "effect";

/** `agy`'s sign-in as its login left it: the OAuth token file, and the auth state beside it where it wrote one. */
export interface GeminiPlanFiles {
  readonly token: Redacted.Redacted<string>;
  readonly authState: Redacted.Redacted<string> | undefined;
}

/** What the row seals, as JSON: `agy`'s files as it wrote them, and the `agy` that wrote them. */
const SealedPlanJson = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.Literal(1),
    agyVersion: Schema.String,
    token: Schema.String,
    authState: Schema.optionalKey(Schema.String),
  }),
);

const encodePlan = Schema.encodeSync(SealedPlanJson);

const decodePlan = Schema.decodeUnknownOption(SealedPlanJson);

/** Whose row a plan's seal is bound to: the account's, of Google's plan kind. */
function ownerOf(userId: string) {
  return {
    userId,
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
  };
}

/** The account's plan sealed for its `gemini_plan` row from `agy`'s files, as the `agy` named wrote them. */
export function sealGeminiPlan(
  ring: KeyRing,
  userId: string,
  files: { readonly token: string; readonly authState: string | undefined },
  agyVersion: string,
): SealedProviderKey {
  const json = encodePlan({
    version: 1,
    agyVersion,
    token: files.token,
    ...(files.authState === undefined ? undefined : { authState: files.authState }),
  });

  return sealProviderKey(ring, ownerOf(userId), Redacted.make(json));
}

/** The account's plan its row seals, opened to `agy`'s files; none where the seal does not open for this account or holds no plan this build reads. */
export function openGeminiPlan(
  ring: KeyRing,
  userId: string,
  sealed: SealedProviderKey,
): Option.Option<GeminiPlanFiles> {
  const opened = openProviderKey(ring, ownerOf(userId), sealed);

  if (Result.isFailure(opened)) return Option.none();

  return Option.map(decodePlan(Redacted.value(opened.success)), (plan) => ({
    token: Redacted.make(plan.token),
    authState: plan.authState === undefined ? undefined : Redacted.make(plan.authState),
  }));
}
