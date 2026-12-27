import { signedInAccountId } from "@repo/credentials/snapshot";
import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
import {
  GITHUB_ACCESS,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import {
  removeRepositoryQuestion,
  repositoryNames,
  type TokenRepositoryOwner,
  tokenRepositoryOwners,
} from "@repo/features/github-repository-choice";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, noMatchWords, readFailedWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, type HeldRead, heldValue, standingHolds } from "@repo/host/held-read";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type MenuRow,
  type RepositoryPictures,
  repositoryMenuRow,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import { confirmFailure } from "../failure-report.js";
import {
  githubTokenQuery,
  repositoryListsQuery,
  tokenRepositoriesQuery,
  useLiveRead,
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
  readonly retrying: boolean;
  readonly change: (repository: string, added: boolean) => Promise<string | undefined>;
  readonly remove: (repository: string) => void;
}

function tokenRepositoriesReadOf(
  held: HeldRead<readonly WorkspaceTokenRepository[]>,
): TokenRepositoriesRead {
  if (standingHolds(held.standing)) return TOKEN_REPOSITORIES_READ.READY;

  return held.standing === HELD_STANDING.NEVER_FAILED
    ? TOKEN_REPOSITORIES_READ.FAILED
    : TOKEN_REPOSITORIES_READ.READING;
}

const NONE_LISTED: readonly WorkspaceTokenRepository[] = [];

export function useTokenRepositories(workspaceId: string): TokenRepositories {
  const { mutateAsync: changeTokenRepositories } = useMutation(
    actMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET),
  );

  const { mutate: removeTokenRepository } = useMutation(
    pressMutation(ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET),
  );

  const { held, retry, retrying } = useLiveRead(tokenRepositoriesQuery(workspaceId));

  const change = useCallback(
    (repository: string, added: boolean) =>
      changeTokenRepositories({ workspaceId, repositories: [repository], added }).then(
        () => undefined,
        (refused: Error) => refused.message,
      ),
    [changeTokenRepositories, workspaceId],
  );

  const remove = useCallback(
    (repository: string) =>
      removeTokenRepository({
        workspaceId,
        repositories: [repository],
        added: false,
      }),
    [removeTokenRepository, workspaceId],
  );

  return {
    read: tokenRepositoriesReadOf(held),
    error: held,
    listed: heldValue(held) ?? NONE_LISTED,
    retry,
    retrying,
    change,
    remove,
  };
}

type Candidates =
  | { readonly kind: "reading" }
  | { readonly kind: "failed" }
  | { readonly kind: "read"; readonly rows: readonly MenuRow[] };

function candidatesOf(
  held: HeldRead<GitHubRepositoriesAnswer>,
  listed: readonly { readonly fullName: string }[],
  pictures: RepositoryPictures,
): Candidates {
  const list = heldValue(held);

  if (list === undefined) {
    return held.standing === HELD_STANDING.NEVER_FAILED ? { kind: "failed" } : { kind: "reading" };
  }

  const added = new Set(listed.map((one) => one.fullName.toLowerCase()));
  const { addable, repositories } = list;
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
  const { held, retry } = useLiveRead(repositoryListsQuery(workspaceId));

  const read = () => {
    if (held.standing === HELD_STANDING.NEVER_FAILED) void retry();
  };

  const candidates = candidatesOf(held, repositories.listed, pictures);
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

function TokenOwnerRow({
  owner,
  onRemove,
}: {
  owner: TokenRepositoryOwner;
  onRemove: (repository: string) => void;
}): React.JSX.Element {
  const [asked, setAsked] = useState<WorkspaceTokenRepository>();

  const standing =
    asked !== undefined &&
    owner.repositories.some((one) => one.fullName === asked.fullName && one.removable);

  const removal = useConfirmDialog(
    neverBusyAct(() => {
      if (asked !== undefined) onRemove(asked.fullName);
    }),
    confirmFailure(FAILURE_SURFACE.WORKSPACE_REPOSITORY_REMOVE),
    { subject: standing },
  );

  const actions = owner.repositories
    .filter((repository) => repository.removable)
    .map((repository) => ({
      label: `${WORDS.REMOVE} ${repositoryNames(repository.fullName).name}`,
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
          ...removeRepositoryQuestion(asked?.fullName ?? ""),
          titleReplayMasked: true,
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
      {tokenRepositoryOwners(repositories.listed).map((owner) => (
        <TokenOwnerRow
          key={owner.login.toLowerCase()}
          owner={owner}
          onRemove={repositories.remove}
        />
      ))}
    </>
  );
}
