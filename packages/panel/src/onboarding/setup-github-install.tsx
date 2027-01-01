import { signedInAccountId } from "@repo/credentials/snapshot";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { heldValue } from "@repo/host/held-read";
import { githubTokenQuery, repositoryListQuery, useRead } from "@repo/host/react";
import { useEffect } from "react";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AppInstall, type GitHubReached, GitHubSetup } from "./setup-github.js";

function useInstalled(workspaceId: string): boolean | undefined {
  const listed = heldValue(useRead(repositoryListQuery(workspaceId)));

  return listed === undefined ? undefined : listed.installed === true;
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
