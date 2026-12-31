import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
import {
  NO_REPOSITORY_DRAFT,
  REPOSITORY_CHOICE_WORDS,
  repositoryNames,
  type ShownGitHubAccount,
  shownRepositoryAccounts,
  type WorkspaceRepositoryAccount,
  workspaceRepositories,
} from "@repo/features/github-repository-choice";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { githubAccountPictureUrl } from "@repo/features/tasks-model";
import { loadingWords, readFailedWords, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  ANNOUNCE,
  OneLine,
  SETTINGS_ROW_MARK_WIDTH,
  SearchField,
  SettingsLine,
  SettingsRowMark,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type ReactNode, useId, useState } from "react";
import { TILE_SIZE, type TileSize, WorkspaceTile } from "../desktop/workspace-tile.js";
import { repositoryListsQuery, useLiveRead } from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { ReadFailed } from "./marks.js";
import { TOKEN_REPOSITORIES_READ, type TokenRepositories } from "./workspace-token-repositories.js";

const WORDS = {
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords(TERM.REPOSITORY.many),
  TOKEN_READING: loadingWords("token repositories"),
  TOKEN_NOT_READ: readFailedWords("the token repositories"),
} as const;

const NOTHING_READ: GitHubRepositoriesAnswer = {
  installed: false,
  repositories: [],
  installationUrl: "",
};

const ACCOUNT_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [],
};

function AccountTile({ login, size }: { login: string; size: TileSize }): React.JSX.Element {
  const pictures = useRepositoryPictures();

  return (
    <WorkspaceTile
      workspace={{
        id: `github:${login}`,
        name: login,
        ...(pictures ? { pictureUrl: githubAccountPictureUrl(login) } : undefined),
      }}
      size={size}
    />
  );
}

export function AccountMark({ login }: { login: string }): React.JSX.Element {
  return (
    <SettingsRowMark>
      <AccountTile login={login} size={TILE_SIZE.NESTED} />
    </SettingsRowMark>
  );
}

function AccountRepositories({
  account,
  line,
}: {
  account: WorkspaceRepositoryAccount;
  line: string | undefined;
}): React.JSX.Element {
  const { login, repositories } = account;
  const headId = useId();

  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-ui-12 px-settings-row-inline py-ui-4 text-body">
      <div className="flex items-center">
        <AccountTile login={login} size={TILE_SIZE.ROW} />
      </div>
      <div id={headId} className="flex min-h-ui-24 min-w-0 items-center py-row-inset font-label">
        <ReplayPrivate>
          <OneLine>{login}</OneLine>
        </ReplayPrivate>
      </div>
      {repositories.length > 0 ? (
        <ul
          aria-labelledby={headId}
          className="col-start-2 m-0 flex min-w-0 list-none flex-col p-0"
        >
          {repositories.map(({ fullName }) => (
            <li key={fullName} className="flex min-w-0 items-center py-row-inset">
              <ReplayPrivate>
                <OneLine>{repositoryNames(fullName).name}</OneLine>
              </ReplayPrivate>
            </li>
          ))}
        </ul>
      ) : null}
      {line === undefined ? null : (
        <div className="col-start-2 py-row-inset text-muted-foreground">{line}</div>
      )}
    </div>
  );
}

export function WorkspaceRepositoryList({
  workspace,
  connections,
  tokens,
  actions,
}: {
  workspace: Workspace;
  connections: readonly ShownGitHubAccount[];
  tokens: TokenRepositories;
  actions: ReactNode;
}): React.JSX.Element {
  const [query, setQuery] = useState("");
  const { held, retry } = useLiveRead(repositoryListsQuery(workspace.id));
  const connected = connections.length > 0;
  const answer = heldValue(held);
  const failed = connected && held.standing === HELD_STANDING.NEVER_FAILED;
  const reading = connected && answer === undefined && !failed;
  useAnnounceShown(ANNOUNCE.POLITE, reading ? WORDS.READING : "");

  const { accounts } = workspaceRepositories({
    workspaceId: workspace.id,
    manages: managesWorkspace(workspace),
    accounts: connections,
    answer: answer ?? NOTHING_READ,
    tokenListed: tokens.listed,
    draft: NO_REPOSITORY_DRAFT,
  });

  const shown = shownRepositoryAccounts(accounts, { editing: false, query });

  const lineOf = ({ connected: onApp, repositories }: WorkspaceRepositoryAccount) => {
    if (reading && onApp) return WORDS.READING;

    return failed || repositories.length > 0 ? undefined : REPOSITORY_CHOICE_WORDS.NONE;
  };

  return (
    <>
      <div className="sticky top-0 z-3 -my-ui-8 flex items-center gap-control-gap bg-sticky-ground py-ui-8">
        <div className="min-w-0 flex-1">
          <SearchField
            label={REPOSITORY_CHOICE_WORDS.SEARCH}
            placeholder={REPOSITORY_CHOICE_WORDS.SEARCH}
            value={query}
            onChange={setQuery}
            onClear={() => setQuery("")}
          />
        </div>
        {actions}
      </div>
      <SettingsSection>
        {shown.map((account) => (
          <AccountRepositories key={account.login} account={account} line={lineOf(account)} />
        ))}
        {shown.length === 0 && accounts.length > 0 ? (
          <SettingsLine>{REPOSITORY_CHOICE_WORDS.NO_MATCH}</SettingsLine>
        ) : null}
        {failed ? (
          <ReadFailed
            line={WORDS.NOT_READ}
            surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
            error={held}
            onRetry={retry}
          />
        ) : null}
        {tokens.read === TOKEN_REPOSITORIES_READ.READING ? (
          <SettingsRowsSkeleton label={WORDS.TOKEN_READING} rows={[ACCOUNT_SKELETON]} />
        ) : tokens.read === TOKEN_REPOSITORIES_READ.FAILED ? (
          <ReadFailed
            line={WORDS.TOKEN_NOT_READ}
            surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
            error={tokens.error}
            onRetry={tokens.retry}
          />
        ) : null}
      </SettingsSection>
    </>
  );
}
