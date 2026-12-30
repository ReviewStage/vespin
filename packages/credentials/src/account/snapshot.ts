import { SOCIAL_PROVIDER, type SocialProvider } from "@repo/features/sign-in-provider";
import { SIGN_IN_FAILURE } from "@repo/features/words";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const ACCOUNT_PROVIDER = SOCIAL_PROVIDER;

export type AccountProvider = SocialProvider;

export function isAccountProvider(value: UnparsedWireValue): value is AccountProvider {
  return value === ACCOUNT_PROVIDER.GOOGLE || value === ACCOUNT_PROVIDER.GITHUB;
}

export const ACCOUNT_STATUS = {
  SIGNED_OUT: "signed-out",
  SIGNING_IN: "signing-in",
  SIGNED_IN: "signed-in",
} as const;

export const accountSnapshotSchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal(ACCOUNT_STATUS.SIGNED_OUT),
    unopened: Schema.optionalKey(Schema.Literal(true)),
  }),
  Schema.Struct({ status: Schema.Literal(ACCOUNT_STATUS.SIGNING_IN) }),
  Schema.Struct({
    status: Schema.Literal(ACCOUNT_STATUS.SIGNED_IN),
    id: Schema.optionalKey(Schema.String),
    email: Schema.String,
    name: Schema.optionalKey(Schema.String),
    pictureUrl: Schema.optionalKey(Schema.String),
    provider: Schema.Literals(Object.values(ACCOUNT_PROVIDER)),
    impersonated: Schema.optionalKey(Schema.Literal(true)),
  }),
]);

export type AccountSnapshot = typeof accountSnapshotSchema.Type;

export function signedInAccountId(account: AccountSnapshot | undefined): string | undefined {
  return account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.id : undefined;
}

export const signInAnswerSchema = Schema.Union([
  Schema.Struct({ account: accountSnapshotSchema }),
  Schema.Struct({ failure: Schema.Literals(Object.values(SIGN_IN_FAILURE)) }),
]);
