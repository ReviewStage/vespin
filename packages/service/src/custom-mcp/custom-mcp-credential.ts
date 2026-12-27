import {
  type CustomMcpCredentialOwner,
  type KeyRing,
  openCustomMcpCredential,
  type SealedCustomMcpCredential,
  sealCustomMcpCredential,
} from "@repo/database/models/provider-key-seal";
import { CUSTOM_MCP_AUTH } from "@repo/features/custom-mcp-wire";
import { Option, Redacted, Result, Schema } from "effect";

const HeaderCredentialSchema = Schema.Struct({
  kind: Schema.Literal(CUSTOM_MCP_AUTH.HEADER),
  header: Schema.String,
  value: Schema.String,
});

const OAuthCredentialSchema = Schema.Struct({
  kind: Schema.Literal(CUSTOM_MCP_AUTH.OAUTH),
  redirectUrl: Schema.String,
  pastedClient: Schema.Boolean,
  client: Schema.optionalKey(Schema.Unknown),
  tokens: Schema.optionalKey(Schema.Unknown),
  issuedAt: Schema.optionalKey(Schema.Number),
  codeVerifier: Schema.optionalKey(Schema.String),
  authorizationUrl: Schema.optionalKey(Schema.String),
});

const CustomMcpCredentialSchema = Schema.Union([HeaderCredentialSchema, OAuthCredentialSchema]);

export type CustomMcpHeaderCredential = typeof HeaderCredentialSchema.Type;

export type CustomMcpOAuthCredential = typeof OAuthCredentialSchema.Type;

export type CustomMcpCredential = typeof CustomMcpCredentialSchema.Type;

const encode = Schema.encodeSync(Schema.fromJsonString(CustomMcpCredentialSchema));

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(CustomMcpCredentialSchema));

export function sealCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  credential: CustomMcpCredential,
): SealedCustomMcpCredential {
  return sealCustomMcpCredential(ring, owner, Redacted.make(encode(credential)));
}

export function openCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  sealed: SealedCustomMcpCredential,
): Option.Option<CustomMcpCredential> {
  const opened = openCustomMcpCredential(ring, owner, sealed);

  return Result.isFailure(opened) ? Option.none() : decode(Redacted.value(opened.success));
}

export function sealedOwnerOf(row: {
  readonly userId: string;
  readonly sealedServerId: string;
}): CustomMcpCredentialOwner {
  return { userId: row.userId, serverId: row.sealedServerId };
}
