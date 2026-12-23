import { signedInAccountId } from "@repo/credentials/snapshot";
import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
import {
  GITHUB_ACCESS,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, noMatchWords, readFailedWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type MenuRow,
  repositoryMenuRow,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { type UseQueryResult, useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import { confirmFailure } from "../failure-report.js";
import {
  githubTokenQuery,
  repositoryListsQuery,
  repositoryListsRetryMutation,
  repositoryScope,
  tokenRepositoriesQuery,
  tokenRepositoriesRetryMutation,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AddMenuButton } from "./add-menu-button.js";
import { ReadFailed } from "./marks.js";
import { GitHubOwnerRow, repositoryCount } from "./workspace-github-accounts.js";

const WORDS = {
  ADD: "Add repository",
  ADD_SEVERAL: "Add repositories",
  MENU: "Repositories",
  NOT_YOURS: "Added by a teammate",
  REMOVE: "Remove",
  REMOVING: "Removing",
  SEARCH: "Search repositories",
  NO_MATCH: noMatchWords(TERM.REPOSITORY),
  NONE: "No repositories",
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords("the repositories"),
  ROWS_READING: loadingWords("token repositories"),
  ROWS_NOT_READ: readFailedWords("the token repositories"),
} as const;

export const TOKEN_REPOSITORIES_READ = {
  READING: "reading",
  FAILED: "failed",
  READY: "ready",
} as const;

const OWNER_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: true,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

type TokenRepositoriesRead = (typeof TOKEN_REPOSITORIES_READ)[keyof typeof TOKEN_REPOSITORIES_READ];

export interface TokenRepositories {
  readonly read: TokenRepositoriesRead;
  readonly error: unknown;
  readonly listed: readonly WorkspaceTokenRepository[];
  readonly retry: () => void;
  readonly change: (repository: string, added: boolean) => Promise<string | undefined>;
  readonly changeEvery: (repositories: readonly string[], added: boolean) => void;
  readonly remove: (repository: string) => void;
}

function tokenRepositoriesReadOf(
  read: UseQueryResult<readonly WorkspaceTokenRepository[]>,
): TokenRepositoriesRead {
  if (read.data !== undefined) return TOKEN_REPOSITORIES_READ.READY;

  return read.isError ? TOKEN_REPOSITORIES_READ.FAILED : TOKEN_REPOSITORIES_READ.READING;
}

const NONE_LISTED: readonly WorkspaceTokenRepository[] = [];

export function useTokenRepositories(workspaceId: string): TokenRepositories {
  const { mutateAsync: changeTokenRepository } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET),
  );

  const { mutate: changeTokenRepositories } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET),
  );

  const { mutate: removeTokenRepository } = useMutation(
    pressMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET),
  );

  const read = useQuery(tokenRepositoriesQuery(workspaceId));
  const { mutate: retry } = useMutation(tokenRepositoriesRetryMutation());

  const change = useCallback(
    (repository: string, added: boolean) =>
      changeTokenRepository({ workspaceId, repository, added }).then(
        () => undefined,
        (refused: Error) => refused.message,
      ),
    [changeTokenRepository, workspaceId],
  );

  const changeEvery = useCallback(
    (repositories: readonly string[], added: boolean) =>
      changeTokenRepositories({ workspaceId, repositories, added }),
    [changeTokenRepositories, workspaceId],
  );

  const remove = useCallback(
    (repository: string) =>
      removeTokenRepository({
        workspaceId,
        repository,
        added: false,
      }),
    [removeTokenRepository, workspaceId],
  );

  return {
    read: tokenRepositoriesReadOf(read),
    error: read.error,
    listed: read.data ?? NONE_LISTED,
    retry: () => retry({ workspaceId }),
    change,
    changeEvery,
    remove,
  };
}

type Candidates =
  | { readonly kind: "reading" }
  | { readonly kind: "failed" }
  | { readonly kind: "read"; readonly rows: readonly MenuRow[] };

function candidatesOf(
  list: UseQueryResult<GitHubRepositoriesAnswer>,
  listed: readonly { readonly fullName: string }[],
  pictures: boolean,
): Candidates {
  if (list.data === undefined) {
    return list.isError ? { kind: "failed" } : { kind: "reading" };
  }

  const added = new Set(listed.map((one) => one.fullName.toLowerCase()));
  const { addable, repositories } = list.data;
  const offered = addable ?? repositories.filter((one) => one.access === GITHUB_ACCESS.TOKEN);

  const rows = offered
    .filter((one) => !added.has(one.fullName.toLowerCase()))
    .map((one) => repositoryMenuRow(one.fullName, pictures));

  return { kind: "read", rows };
}

export function AddTokenRepository(props: {
  workspaceId: string;
  repositories: TokenRepositories;
  onRefused: (refusal: string | undefined) => void;
}): React.JSX.Element | null {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const token = useQuery(githubTokenQuery(accountId));

  return token.data?.token ? <AddRepositoryMenu {...props} /> : null;
}

function AddRepositoryMenu({
  workspaceId,
  repositories,
  onRefused,
}: {
  workspaceId: string;
  repositories: TokenRepositories;
  onRefused: (refusal: string | undefined) => void;
}): React.JSX.Element {
  const pictures = useRepositoryPictures();
  const list = useQuery(repositoryListsQuery(workspaceId));
  const { mutate: retry } = useMutation(repositoryListsRetryMutation());

  const read = () => {
    if (list.isError) retry(repositoryScope(workspaceId));
  };

  const candidates = candidatesOf(list, repositories.listed, pictures);
  const rows = candidates.kind === "read" ? candidates.rows : [];

  const note =
    candidates.kind === "reading"
      ? WORDS.READING
      : candidates.kind === "failed"
        ? WORDS.NOT_READ
        : rows.length === 0
          ? WORDS.NONE
          : undefined;

  return (
    <AddMenuButton
      label={WORDS.ADD}
      placeholder={WORDS.SEARCH}
      noMatch={WORDS.NO_MATCH}
      rows={rows}
      note={note}
      onOpen={read}
      onPick={(id) => {
        onRefused(undefined);
        repositories.change(id, true).then(onRefused, () => undefined);
      }}
    />
  );
}

interface TokenOwner {
  readonly login: string;
  readonly repositories: readonly WorkspaceTokenRepository[];
}

function nameOf(repository: WorkspaceTokenRepository): string {
  return repository.fullName.slice(repository.fullName.indexOf("/") + 1);
}

function tokenOwners(listed: readonly WorkspaceTokenRepository[]): readonly TokenOwner[] {
  const byOwner = new Map<string, { login: string; repositories: WorkspaceTokenRepository[] }>();

  for (const repository of listed) {
    const login = repository.fullName.slice(0, repository.fullName.indexOf("/"));
    const key = login.toLowerCase();
    const owner = byOwner.get(key);

    if (owner === undefined) byOwner.set(key, { login, repositories: [repository] });
    else owner.repositories.push(repository);
  }

  return [...byOwner.values()].sort((one, other) =>
    one.login.localeCompare(other.login, undefined, { sensitivity: "base" }),
  );
}

function TokenOwnerRow({
  owner,
  onRemove,
}: {
  owner: TokenOwner;
  onRemove: (repository: string) => void;
}): React.JSX.Element {
  const [asked, setAsked] = useState<WorkspaceTokenRepository>();

  const standing =
    asked !== undefined &&
    owner.repositories.some((one) => one.fullName === asked.fullName && one.removable);

  const removal = useConfirmDialog(
    { subject: standing, surfaceOpen: true },
    neverBusyAct(() => {
      if (asked !== undefined) onRemove(asked.fullName);
    }),
    confirmFailure(FAILURE_SURFACE.WORKSPACE_REPOSITORY_REMOVE),
  );

  const actions = owner.repositories
    .filter((repository) => repository.removable)
    .map((repository) => ({
      label: `${WORDS.REMOVE} ${nameOf(repository)}`,
      replayMasked: true,
      icon: <GLYPH.DELETE />,
      danger: true,
      onSelect: () => {
        setAsked(repository);
        removal.ask();
      },
    }));

  return (
    <>
      <GitHubOwnerRow
        login={owner.login}
        line={repositoryCount(owner.repositories.length)}
        repositories={owner.repositories.map(({ fullName }) => ({
          repository: fullName,
          token: true,
        }))}
        actions={actions}
      />
      <ConfirmDialog
        open
        confirm={removal}
        question={{
          title: `Remove ${asked?.fullName ?? ""}?`,
          titleReplayMasked: true,
          body: "Agents in this workspace can't use it until someone adds it again.",
          verb: "Remove repository",
          running: WORDS.REMOVING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
        }}
      />
    </>
  );
}

export function TokenOwnerRows({
  repositories,
}: {
  repositories: TokenRepositories;
}): React.JSX.Element {
  const reading = repositories.read === TOKEN_REPOSITORIES_READ.READING;

  if (reading) {
    return <SettingsRowsSkeleton label={WORDS.ROWS_READING} rows={[OWNER_ROW_SKELETON]} />;
  }

  if (repositories.read === TOKEN_REPOSITORIES_READ.FAILED) {
    return (
      <ReadFailed
        line={WORDS.ROWS_NOT_READ}
        surface={FAILURE_SURFACE.WORKSPACE_REPOSITORIES_READ}
        error={repositories.error}
        onRetry={repositories.retry}
      />
    );
  }

  return (
    <>
      {tokenOwners(repositories.listed).map((owner) => (
        <TokenOwnerRow
          key={owner.login.toLowerCase()}
          owner={owner}
          onRemove={repositories.remove}
        />
      ))}
    </>
  );
}
