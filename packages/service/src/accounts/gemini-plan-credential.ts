import {
  type KeyRing,
  openProviderKey,
  type SealedProviderKey,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Option, Redacted, Result, Schema } from "effect";

export interface GeminiPlanFiles {
  readonly token: Redacted.Redacted<string>;
  readonly authState: Redacted.Redacted<string> | undefined;
}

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

function ownerOf(userId: string) {
  return {
    userId,
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
  };
}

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
