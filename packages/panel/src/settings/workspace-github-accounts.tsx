import {
  GITHUB_ACCESS,
  GITHUB_REPOSITORY_SELECTION,
  type GitHubRepositoriesAnswer,
  type GitHubRepository,
} from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { githubAccountPictureUrl } from "@repo/features/tasks-model";
import { countWords, loadingWords, readFailedWords, TERM } from "@repo/features/words";
import type { WorkspaceGithubInstallation } from "@repo/features/workspace-wire";
import { ANNOUNCE, type RepositoryLineEntry, RepositoryLines, SettingsRowMark } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { MenuAction } from "../desktop/action-menu.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import {
  repositoryListsQuery,
  repositoryListsRetryMutation,
  repositoryScope,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";

const WORDS = {
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords(TERM.REPOSITORY.many),
} as const;

const NONE: readonly GitHubRepository[] = [];

const NO_LINES: readonly RepositoryLineEntry[] = [];

export type ShownConnection = Pick<WorkspaceGithubInstallation, "login" | "active"> &
  Partial<Pick<WorkspaceGithubInstallation, "installationId">>;

export function repositoryCount(count: number, all = false): string {
  const counted = countWords(count, TERM.REPOSITORY);

  return all ? `All ${counted}` : counted;
}

function repositoriesByOwner(
  repositories: readonly GitHubRepository[],
): ReadonlyMap<string, readonly GitHubRepository[]> {
  const byOwner = new Map<string, GitHubRepository[]>();

  for (const one of repositories) {
    if (one.access === GITHUB_ACCESS.TOKEN) continue;
    const key = one.owner.toLowerCase();
    const owned = byOwner.get(key);

    if (owned === undefined) byOwner.set(key, [one]);
    else owned.push(one);
  }

  return byOwner;
}

function listedOf(answer: GitHubRepositoriesAnswer, connection: ShownConnection) {
  return answer.installations?.find((one) => one.installationId === connection.installationId);
}

export interface ListedAccount {
  readonly key: string | number;
  readonly login: string;
  readonly repositories: readonly GitHubRepository[];
  readonly all: boolean;
}

export function listedAccounts(
  answer: GitHubRepositoriesAnswer,
  connections: readonly ShownConnection[],
): readonly ListedAccount[] {
  const byOwner = repositoriesByOwner(answer.repositories);

  return connections.map((connection) => {
    const listed = listedOf(answer, connection);
    const login = listed?.login ?? connection.login;

    return {
      key: connection.installationId ?? connection.login,
      login,
      repositories: byOwner.get(login.toLowerCase()) ?? NONE,
      all: listed?.repositorySelection === GITHUB_REPOSITORY_SELECTION.ALL,
    };
  });
}

function AccountMark({ login }: { login: string }): React.JSX.Element {
  return (
    <SettingsRowMark>
      <WorkspaceTile
        workspace={{
          id: `github:${login}`,
          name: login,
          pictureUrl: githubAccountPictureUrl(login),
        }}
        size={TILE_SIZE.NESTED}
      />
    </SettingsRowMark>
  );
}

export function GitHubOwnerRow({
  login,
  line,
  repositories,
  actions = [],
}: {
  login: string;
  line: ReactNode;
  repositories: readonly RepositoryLineEntry[];
  actions?: readonly MenuAction[];
}): React.JSX.Element {
  const pictures = useRepositoryPictures();
  const label = `${login}'s repositories`;

  return (
    <MenuRow
      thing={login}
      actions={actions}
      row={{
        leading: <AccountMark login={login} />,
        label: login,
        description: line,
        ...(repositories.length !== 0 && {
          fold: {
            body: <RepositoryLines label={label} repositories={repositories} pictures={pictures} />,
            label,
            defaultOpen: false,
          },
        }),
      }}
    />
  );
}

export function GitHubAccountRows({
  workspaceId,
  connections,
}: {
  workspaceId: string;
  connections: readonly ShownConnection[];
}): React.JSX.Element | null {
  if (connections.length === 0) return null;

  return <ListedAccountRows workspaceId={workspaceId} connections={connections} />;
}

function ListedAccountRows({
  workspaceId,
  connections,
}: {
  workspaceId: string;
  connections: readonly ShownConnection[];
}): React.JSX.Element {
  const list = useQuery(repositoryListsQuery(workspaceId));
  const retry = useMutation(repositoryListsRetryMutation());
  const answer = list.data;
  const failed = answer === undefined && list.isError;
  const reading = answer === undefined && !failed;
  useAnnounceShown(ANNOUNCE.POLITE, reading ? WORDS.READING : "");

  return (
    <>
      {answer === undefined
        ? connections.map((connection) => (
            <GitHubOwnerRow
              key={connection.installationId ?? connection.login}
              login={connection.login}
              line={reading ? WORDS.READING : undefined}
              repositories={NO_LINES}
            />
          ))
        : listedAccounts(answer, connections).map((account) => (
            <GitHubOwnerRow
              key={account.key}
              login={account.login}
              line={repositoryCount(account.repositories.length, account.all)}
              repositories={account.repositories.map(({ fullName }) => ({ repository: fullName }))}
            />
          ))}
      {failed ? (
        <ReadFailed
          title={WORDS.NOT_READ}
          surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
          error={list.error}
          onRetry={() => retry.mutate(repositoryScope(workspaceId))}
        />
      ) : null}
    </>
  );
}
