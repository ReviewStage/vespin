import { Schema } from "effect";

export const GITHUB_INSTALL_LANDING = {
  PATH: "/github-installed",
  STATUS_PARAM: "status",
} as const;

export const GITHUB_INSTALL_STATUS = {
  INSTALLED: "installed",
  UPDATED: "updated",
  REQUESTED: "requested",
  NOT_FOUND: "not-found",
  UNAVAILABLE: "unavailable",
  CONNECTED: "connected",
  ALREADY_CONNECTED: "already-connected",
  EXPIRED: "expired",
  /** The member who began the install no longer manages the workspace. */
  NOT_PERMITTED: "not-permitted",
} as const;

export type GitHubInstallStatus =
  (typeof GITHUB_INSTALL_STATUS)[keyof typeof GITHUB_INSTALL_STATUS];

const isGitHubInstallStatus = Schema.is(Schema.Literals(Object.values(GITHUB_INSTALL_STATUS)));

export function githubInstallStatusFromWire(value: string | null): GitHubInstallStatus | undefined {
  return isGitHubInstallStatus(value) ? value : undefined;
}

export function githubInstallLandingPath(status: GitHubInstallStatus): string {
  return `${GITHUB_INSTALL_LANDING.PATH}?${GITHUB_INSTALL_LANDING.STATUS_PARAM}=${status}`;
}
