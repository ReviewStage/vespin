import { signedInAccountId } from "@repo/credentials/snapshot";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, GAP, Stack } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { githubTokenQuery, repositoryListsQuery } from "../live-reads.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AppInstall, type GitHubReached, GitHubSetup } from "./setup-github.js";

const WORDS = {
  TOKEN_INSTEAD: "Use a personal access token instead",
  APP_INSTEAD: "Install the GitHub App instead",
} as const;

function useInstalled(workspaceId: string): boolean | undefined {
  const listing = useQuery(repositoryListsQuery(workspaceId));

  return listing.data === undefined ? undefined : listing.data.installed === true;
}

function useVerifiedToken(): boolean {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const held = useQuery(githubTokenQuery(accountId));
  const token = held.data?.token;

  return (
    !held.isError &&
    token != null &&
    token.sending !== true &&
    token.status === GITHUB_TOKEN_STATUS.VERIFIED
  );
}

function InstallChoice({
  workspaceId,
  known,
  onReached,
}: {
  workspaceId: string;
  known: boolean;
  onReached: (reached: GitHubReached) => void;
}): React.JSX.Element {
  const save = useGitHubTokenSave();
  const [token, setToken] = useState(false);

  useEffect(() => {
    onReached({ access: undefined, known });
  }, [known, onReached]);

  return (
    <Stack gap={token ? GAP.FIELD : GAP.CONTROL}>
      {token ? <GitHubTokenPaste onSave={save} /> : <AppInstall workspaceId={workspaceId} />}
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        size={BUTTON_SIZE.GATE}
        onClick={() => setToken((was) => !was)}
      >
        {token ? WORDS.APP_INSTEAD : WORDS.TOKEN_INSTEAD}
      </Button>
    </Stack>
  );
}

export function GitHubInstallStep({
  workspaceId,
  onReached,
}: {
  workspaceId: string;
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
      onReached={onReached}
    />
  );
}
