import { signedInAccountId } from "@repo/credentials/snapshot";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { ACT_KIND } from "@repo/host/acts";
import { GAP, Stack, TextButton } from "@repo/ui";
import { type Mutation, useMutationState, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ActVariables } from "../act.js";
import { githubTokenQuery, repositoryListsQuery } from "../live-reads.js";
import { GitHubTokenPaste, useGitHubTokenSave } from "../settings/github-dialog.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AppInstall, type GitHubReached } from "./setup-github.js";

type ConnectSent = ActVariables<typeof ACT_KIND.WORKSPACE_GITHUB_CONNECT>;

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

function useInstallOpened(workspaceId: string): boolean {
  const [shownAt] = useState(() => Date.now());

  const opened = useMutationState<boolean, Mutation<unknown, Error, ConnectSent>>({
    filters: { mutationKey: [ACT_KIND.WORKSPACE_GITHUB_CONNECT], status: "success" },
    select: ({ state }) =>
      state.submittedAt >= shownAt && state.variables?.workspaceId === workspaceId,
  });

  return opened.includes(true);
}

function useInstalledHere(
  workspaceId: string,
  installed: boolean | undefined,
  onInstalled: () => void,
): void {
  const opened = useInstallOpened(workspaceId);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (done || !opened || installed !== true) return;
    setDone(true);
    onInstalled();
  }, [done, opened, installed, onInstalled]);
}

function useStillShown(): React.RefObject<boolean> {
  const shown = useRef(true);

  useEffect(() => {
    shown.current = true;

    return () => {
      shown.current = false;
    };
  }, []);

  return shown;
}

function TokenPaste({ onSaved }: { onSaved: () => void }): React.JSX.Element {
  const save = useGitHubTokenSave();
  const shown = useStillShown();

  const saveToken = (pasted: string) =>
    save(pasted).then((refused) => {
      if (refused === undefined && shown.current) onSaved();

      return refused;
    });

  return <GitHubTokenPaste onSave={saveToken} />;
}

export function GitHubInstallStep({
  workspaceId,
  onReached,
  onConnected,
}: {
  workspaceId: string;
  onReached: (reached: GitHubReached) => void;
  onConnected: () => void;
}): React.JSX.Element {
  const installed = useInstalled(workspaceId);
  const heldToken = useVerifiedToken();
  const [token, setToken] = useState(false);

  const known = installed !== undefined;

  const access =
    installed === true ? GITHUB_ACCESS.APP : heldToken ? GITHUB_ACCESS.TOKEN : undefined;

  useEffect(() => {
    onReached({ access, known });
  }, [access, known, onReached]);

  useInstalledHere(workspaceId, installed, () => {
    onReached({ access: GITHUB_ACCESS.APP, known: true });
    onConnected();
  });

  const tokenSaved = () => {
    onReached({ access: GITHUB_ACCESS.TOKEN, known: true });
    onConnected();
  };

  return (
    <Stack gap={GAP.FIELD}>
      {token ? <TokenPaste onSaved={tokenSaved} /> : <AppInstall workspaceId={workspaceId} />}
      <span className="flex justify-center">
        <TextButton onClick={() => setToken((was) => !was)}>
          {token ? WORDS.APP_INSTEAD : WORDS.TOKEN_INSTEAD}
        </TextButton>
      </span>
    </Stack>
  );
}
