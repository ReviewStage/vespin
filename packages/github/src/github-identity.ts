export const IDENTITY_KIND = {
  APP: "app",
  INSTALLATION: "installation",
  MEMBER: "member",
} as const;

export type GitHubIdentityKind = (typeof IDENTITY_KIND)[keyof typeof IDENTITY_KIND];

export type GitHubIdentity =
  | { readonly kind: typeof IDENTITY_KIND.APP }
  | { readonly kind: typeof IDENTITY_KIND.INSTALLATION; readonly installationId: number }
  | { readonly kind: typeof IDENTITY_KIND.MEMBER; readonly digest: string };

export const RATE_SCOPE_KIND = { EVERY_INSTALLATION: "every_installation" } as const;

export type GitHubRateScope =
  | GitHubIdentity
  | { readonly kind: typeof RATE_SCOPE_KIND.EVERY_INSTALLATION };
