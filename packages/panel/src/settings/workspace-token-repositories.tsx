import { signedInAccountId } from "@repo/credentials/snapshot";
import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
import {
  GITHUB_ACCESS,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { loadingWords, noMatchWords, readFailedWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, type HeldRead, heldValue, standingHolds } from "@repo/host/held-read";
import { type MenuRow, type RepositoryPictures, repositoryMenuRow } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { actMutation } from "../act-mutations.js";
import {
  githubTokenQuery,
  repositoryListsQuery,
  tokenRepositoriesQuery,
  useLiveRead,
} from "../live-reads.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AddMenuButton } from "./add-menu-button.js";

const WORDS = {
  ADD: "Add repository",
  ADD_SEVERAL: "Add repositories",
  MENU: "Repositories",
  NOT_YOURS: "Added by a teammate",
  SEARCH: "Search repositories",
  NO_MATCH: noMatchWords(TERM.REPOSITORY),
  NONE: "No repositories",
  READING: loadingWords(TERM.REPOSITORY.many),
  NOT_READ: readFailedWords("the repositories"),
} as const;

export const TOKEN_REPOSITORIES_READ = {
  READING: "reading",
  FAILED: "failed",
  READY: "ready",
} as const;

type TokenRepositoriesRead = (typeof TOKEN_REPOSITORIES_READ)[keyof typeof TOKEN_REPOSITORIES_READ];

export interface TokenRepositories {
  readonly read: TokenRepositoriesRead;
  readonly error: unknown;
  readonly listed: readonly WorkspaceTokenRepository[];
  readonly retry: () => void;
  readonly retrying: boolean;
  readonly change: (repository: string, added: boolean) => Promise<string | undefined>;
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

  const { held, retry, retrying } = useLiveRead(tokenRepositoriesQuery(workspaceId));

  const change = useCallback(
    (repository: string, added: boolean) =>
      changeTokenRepositories({ workspaceId, repositories: [repository], added }).then(
        () => undefined,
        (refused: Error) => refused.message,
      ),
    [changeTokenRepositories, workspaceId],
  );

  return {
    read: tokenRepositoriesReadOf(held),
    error: held,
    listed: heldValue(held) ?? NONE_LISTED,
    retry,
    retrying,
    change,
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
