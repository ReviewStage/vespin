/**
 * custom-mcp-credential.ts -- what a member's MCP server's sealed credential holds, sealed and opened again.
 *
 * A header server holds its one header. An OAuth server holds where its
 * sign-in returns the browser, its client (one its authorization server
 * registered for us, or one the member pasted), its grant once a sign-in
 * completes, with when it was issued, and while a sign-in waits on the
 * browser, that sign-in's PKCE verifier and the authorization address its
 * begin step opens. The client and the grant are kept
 * as the MCP SDK wrote them (`custom-mcp-oauth.ts`), which reads them back
 * itself. All of it is sealed under the row's own id
 * (`provider-key-seal.ts`), so it opens for no other row.
 */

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
  /** Where the sign-in returns the browser, as the client was registered with it. */
  redirectUrl: Schema.String,
  /** Whether the member pasted the client, which a sign-in never registers again. */
  pastedClient: Schema.Boolean,
  /** The client as the MCP SDK reads it: `client_id`, and `client_secret` where it has one. */
  client: Schema.optionalKey(Schema.Unknown),
  /** The grant as the MCP SDK wrote it. */
  tokens: Schema.optionalKey(Schema.Unknown),
  /** When the grant was issued, in epoch milliseconds. */
  issuedAt: Schema.optionalKey(Schema.Number),
  codeVerifier: Schema.optionalKey(Schema.String),
  /** The authorization server's address the sign-in under way opens, which the begin step sends its member's browser on to. */
  authorizationUrl: Schema.optionalKey(Schema.String),
});

const CustomMcpCredentialSchema = Schema.Union([HeaderCredentialSchema, OAuthCredentialSchema]);

export type CustomMcpHeaderCredential = typeof HeaderCredentialSchema.Type;

export type CustomMcpOAuthCredential = typeof OAuthCredentialSchema.Type;

export type CustomMcpCredential = typeof CustomMcpCredentialSchema.Type;

const encode = Schema.encodeSync(Schema.fromJsonString(CustomMcpCredentialSchema));

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(CustomMcpCredentialSchema));

/** The credential sealed for its server's row. */
export function sealCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  credential: CustomMcpCredential,
): SealedCustomMcpCredential {
  return sealCustomMcpCredential(ring, owner, Redacted.make(encode(credential)));
}

/** The credential a server's row seals, or none where it does not open for this row or reads as no credential. */
export function openCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  sealed: SealedCustomMcpCredential,
): Option.Option<CustomMcpCredential> {
  const opened = openCustomMcpCredential(ring, owner, sealed);

  return Result.isFailure(opened) ? Option.none() : decode(Redacted.value(opened.success));
}
