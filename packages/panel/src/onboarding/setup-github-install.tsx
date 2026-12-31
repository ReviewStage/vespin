import { signedInAccountId } from "@repo/credentials/snapshot";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { heldValue } from "@repo/host/held-read";
import { githubTokenQuery, useRead } from "@repo/host/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { repositoryListsQuery } from "../live-reads.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AppInstall, type GitHubReached, GitHubSetup } from "./setup-github.js";

function useInstalled(workspaceId: string): boolean | undefined {
  const listing = useQuery(repositoryListsQuery(workspaceId));

  return listing.data === undefined ? undefined : listing.data.installed === true;
}

function useVerifiedToken(): boolean {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const token = heldValue(useRead(githubTokenQuery(accountId)))?.token;

  return token != null && token.sending !== true && token.status === GITHUB_TOKEN_STATUS.VERIFIED;
}

function InstallChoice({
  workspaceId,
  known,
  tokenOpen,
  onTokenOpen,
  onReached,
}: {
  workspaceId: string;
  known: boolean;
  tokenOpen: boolean;
  onTokenOpen: (open: boolean) => void;
  onReached: (reached: GitHubReached) => void;
}): React.JSX.Element {
  const save = useGitHubTokenSave();

  useEffect(() => {
    onReached({ access: undefined, known });
  }, [known, onReached]);

  useEffect(() => () => onTokenOpen(false), [onTokenOpen]);

  if (tokenOpen) return <GitHubTokenPaste onSave={save} />;

  return <AppInstall workspaceId={workspaceId} onTokenInstead={() => onTokenOpen(true)} />;
}

export function GitHubInstallStep({
  workspaceId,
  tokenOpen,
  onTokenOpen,
  onReached,
}: {
  workspaceId: string;
  tokenOpen: boolean;
  onTokenOpen: (open: boolean) => void;
  onReached: (reached: GitHubReached) => void;
}): React.JSX.Element {
  const installed = useInstalled(workspaceId);
  const verifiedToken = useVerifiedToken();

  if (installed === true || verifiedToken) {
    return <GitHubSetup workspaceId={workspaceId} onReached={onReached} />;
  }

  return (
    <InstallChoice
      workspaceId={workspaceId}
      known={installed !== undefined}
      tokenOpen={tokenOpen}
      onTokenOpen={onTokenOpen}
      onReached={onReached}
    />
  );
}
