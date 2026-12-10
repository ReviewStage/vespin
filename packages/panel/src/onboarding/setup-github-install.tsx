import { GAP, Stack, TextButton } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { repositoryListsQuery } from "../live-reads.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import { AppInstall, useHeldToken } from "./setup-github.js";

const WORDS = {
  TOKEN_INSTEAD: "Use a personal access token instead",
  APP_INSTEAD: "Install the GitHub App instead",
} as const;

function useInstalled(workspaceId: string): boolean | undefined {
  const listing = useQuery(repositoryListsQuery(workspaceId));

  return listing.data === undefined ? undefined : listing.data.installed === true;
}

function useInstalledNow(installed: boolean | undefined, onConnected: () => void): void {
  const [first, setFirst] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    if (installed !== undefined) setFirst((was) => was ?? installed);
  }, [installed]);

  useEffect(() => {
    if (first !== false || installed !== true) return;
    setFirst(true);
    onConnected();
  }, [first, installed, onConnected]);
}

export function GitHubInstallStep({
  workspaceId,
  onReached,
  onConnected,
}: {
  workspaceId: string;
  onReached: (reached: boolean) => void;
  onConnected: () => void;
}): React.JSX.Element {
  const installed = useInstalled(workspaceId);
  const heldToken = useHeldToken();
  const save = useGitHubTokenSave();
  const [token, setToken] = useState(false);

  useInstalledNow(installed, onConnected);

  useEffect(() => {
    onReached(installed === true || heldToken);
  }, [installed, heldToken, onReached]);

  const saveToken = (pasted: string) =>
    save(pasted).then((refused) => {
      if (refused === undefined) onConnected();

      return refused;
    });

  return (
    <Stack gap={GAP.FIELD}>
      {token ? <GitHubTokenPaste onSave={saveToken} /> : <AppInstall workspaceId={workspaceId} />}
      <span className="flex justify-center">
        <TextButton onClick={() => setToken((was) => !was)}>
          {token ? WORDS.APP_INSTEAD : WORDS.TOKEN_INSTEAD}
        </TextButton>
      </span>
    </Stack>
  );
}
