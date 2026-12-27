import {
  listedGitHubAccounts,
  type ShownGitHubAccount,
} from "@repo/features/github-repository-choice";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { githubAccountPictureUrl } from "@repo/features/tasks-model";
import { countWords, loadingWords, readFailedWords, TERM } from "@repo/features/words";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { ANNOUNCE, type RepositoryLineEntry, RepositoryLines, SettingsRowMark } from "@repo/ui";
import type { ReactNode } from "react";
import type { MenuAction } from "../desktop/action-menu.js";
import { TILE_SIZE, WorkspaceTile } from "../desktop/workspace-tile.js";
import { repositoryListsQuery, useLiveRead } from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useAnnounceShown } from "../use-announce-shown.js";
import { ReadFailed } from "./marks.js";
import { MenuRow } from "./menu-row.js";

const WORDS = {
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords(TERM.REPOSITORY.many),
} as const;

const NO_LINES: readonly RepositoryLineEntry[] = [];

export function repositoryCount(count: number): string {
  return countWords(count, TERM.REPOSITORY);
}

export function AccountMark({ login }: { login: string }): React.JSX.Element {
  const pictures = useRepositoryPictures();

  return (
    <SettingsRowMark>
      <WorkspaceTile
        workspace={{
          id: `github:${login}`,
          name: login,
          ...(pictures ? { pictureUrl: githubAccountPictureUrl(login) } : undefined),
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
  connections: readonly ShownGitHubAccount[];
}): React.JSX.Element | null {
  if (connections.length === 0) return null;

  return <ListedAccountRows workspaceId={workspaceId} connections={connections} />;
}

function ListedAccountRows({
  workspaceId,
  connections,
}: {
  workspaceId: string;
  connections: readonly ShownGitHubAccount[];
}): React.JSX.Element {
  const { held, retry } = useLiveRead(repositoryListsQuery(workspaceId));
  const answer = heldValue(held);
  const failed = held.standing === HELD_STANDING.NEVER_FAILED;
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
        : listedGitHubAccounts(answer, connections).map((account) => (
            <GitHubOwnerRow
              key={account.key}
              login={account.login}
              line={repositoryCount(account.repositories.length)}
              repositories={account.repositories.map(({ fullName }) => ({ repository: fullName }))}
            />
          ))}
      {failed ? (
        <ReadFailed
          line={WORDS.NOT_READ}
          surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
          error={held}
          onRetry={retry}
        />
      ) : null}
    </>
  );
}
