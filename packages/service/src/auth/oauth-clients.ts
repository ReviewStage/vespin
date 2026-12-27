import { IOS_OAUTH_CALLBACK_URL } from "@repo/features/ios-sign-in-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { PRODUCT_NAME } from "@repo/features/product-name";

export interface OAuthClient {
  readonly id: string;
  readonly name: string;
  readonly scopes: readonly string[];
  readonly redirectUris: readonly string[];
  readonly tokenEndpointAuthMethod: string;
  readonly grantTypes: readonly string[];
  readonly responseTypes: readonly string[];
  readonly type: string;
}

const PUBLIC_NATIVE_CLIENT = {
  scopes: ["openid", "profile", "email", "offline_access"],
  tokenEndpointAuthMethod: "none",
  grantTypes: ["authorization_code", "refresh_token"],
  responseTypes: ["code"],
  type: "native",
} as const;

export const DESKTOP_OAUTH_CLIENT = {
  id: FIRST_PARTY_OAUTH_CLIENT_ID.DESKTOP,
  name: `${PRODUCT_NAME} for macOS`,
  redirectUris: ["http://127.0.0.1/callback"],
  ...PUBLIC_NATIVE_CLIENT,
} as const satisfies OAuthClient;

export const CLI_OAUTH_CLIENT = {
  id: FIRST_PARTY_OAUTH_CLIENT_ID.CLI,
  name: `${PRODUCT_NAME} CLI`,
  redirectUris: ["http://127.0.0.1/callback"],
  ...PUBLIC_NATIVE_CLIENT,
} as const satisfies OAuthClient;

export const IOS_OAUTH_CLIENT = {
  id: FIRST_PARTY_OAUTH_CLIENT_ID.IOS,
  name: `${PRODUCT_NAME} for iPhone`,
  redirectUris: [IOS_OAUTH_CALLBACK_URL],
  ...PUBLIC_NATIVE_CLIENT,
} as const satisfies OAuthClient;

export function oauthClientRecord(client: OAuthClient, now: Date) {
  return {
    id: client.id,
    clientId: client.id,
    disabled: false,
    skipConsent: true,
    enableEndSession: false,
    scopes: [...client.scopes],
    createdAt: now,
    updatedAt: now,
    name: client.name,
    redirectUris: [...client.redirectUris],
    tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
    grantTypes: [...client.grantTypes],
    responseTypes: [...client.responseTypes],
    public: true,
    type: client.type,
    requirePKCE: true,
  };
}
