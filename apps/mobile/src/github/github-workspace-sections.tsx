import { githubUserAvatarUrl } from "@repo/features/account-picture";
import {
  activeGitHubAccounts,
  GITHUB_HELD_WORDS,
  GITHUB_MOVE_HERE,
  type GitHubHeldElsewhere,
  githubApprovalLine,
  githubConnectedTo,
  githubHeldElsewhere,
  githubMoveQuestion,
} from "@repo/features/github-held-elsewhere";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import {
  listedGitHubAccounts,
  REPOSITORY_CHOICE_WORDS,
  tokenRepositoryOwners,
} from "@repo/features/github-repository-choice";
import { NO_ACCOUNT_WORDS } from "@repo/features/integration-settings-words";
import { ACT_UNREACHED_WORDS, andList, countWords, noneYetWords, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  ConfirmAsk,
  ConnectionRow,
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  MemberRow,
  PUSH_ROW_GOES,
  PushRow,
  useAsyncAction,
} from "@repo/ui-native";

import { useRouter } from "expo-router";
import { useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWorkspaces } from "../host/use-app-state.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { refusalOf, useWrite } from "../use-write.js";
import { GITHUB_WORDS, useGitHubConnection } from "./github-connection.js";
import {
  useGitHubListing,
  useHoldsGitHubToken,
  useTokenRepositories,
} from "./github-repositories.js";

export function GitHubWorkspaceSections({
  workspace,
  move,
}: {
  readonly workspace: Workspace;
  readonly move: GitHubMove;
}) {
  return (
    <>
      <GitHubAppSection workspace={workspace} move={move} />
      <GitHubRepositoriesSection workspace={workspace} />
    </>
  );
}

const TITLE = SETTINGS_SCOPE_HEADING.WORKSPACE;

function GitHubAppSection({
  workspace,
  move,
}: {
  readonly workspace: Workspace;
  readonly move: GitHubMove;
}) {
  const { install, opening, refusal } = useGitHubConnection(workspace.id);
  const workspaces = useWorkspaces();
  const connected = activeGitHubAccounts(workspace).length > 0;
  const approval = githubApprovalLine(workspace);

  if (!managesWorkspace(workspace)) {
    return connected ? null : (
      <ListSection title={TITLE} footer={approval ?? NO_ACCOUNT_WORDS}>
        {null}
      </ListSection>
    );
  }

  const elsewhere = connected ? [] : githubHeldElsewhere(workspaces, workspace.id);

  return (
    <ListSection title={TITLE}>
      <ConnectionRow
        name={GITHUB_WORDS.APP}
        lines={[
          ...(approval === undefined ? [] : [{ text: approval }]),
          ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
        ]}
        act={{
          label: opening
            ? GITHUB_WORDS.OPENING
            : connected
              ? GITHUB_WORDS.MANAGE
              : GITHUB_WORDS.CONNECT,
          disabled: opening,
          onPress: install,
        }}
      />
      {elsewhere.map((held) => {
        const sent = move.sent === held.workspaceId;

        return (
          <ConnectionRow
            key={held.workspaceId}
            name={andList(held.logins)}
            lines={[
              { text: githubConnectedTo(held) },
              ...(sent && move.refusal !== undefined
                ? [{ text: move.refusal, problem: true }]
                : []),
            ]}
            act={
              held.canMove
                ? {
                    label: sent && move.running ? GITHUB_HELD_WORDS.MOVING : GITHUB_MOVE_HERE,
                    disabled: move.running,
                    onPress: () => move.ask(held),
                  }
                : undefined
            }
          />
        );
      })}
    </ListSection>
  );
}

export function useGitHubMove(workspaceId: string) {
  const acts = useHostActs();
  const write = useWrite();
  const moving = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [asked, setAsked] = useState<GitHubHeldElsewhere | undefined>(undefined);
  const [sent, setSent] = useState<string | undefined>(undefined);

  return {
    asked,
    ask: setAsked,
    dismiss: () => setAsked(undefined),
    running: moving.running,
    sent,
    refusal: moving.refusal,
    send: () => {
      if (asked === undefined) return;
      setAsked(undefined);
      setSent(asked.workspaceId);
      void moving.run(() =>
        refusalOf(write, () =>
          acts[ACT_KIND.WORKSPACE_GITHUB_MOVE]({
            workspaceId,
            sourceWorkspaceId: asked.workspaceId,
          }),
        ),
      );
    },
  };
}

type GitHubMove = ReturnType<typeof useGitHubMove>;

export function GitHubMoveAsk({
  workspace,
  move,
}: {
  readonly workspace: Workspace;
  readonly move: GitHubMove;
}) {
  const question =
    move.asked === undefined ? undefined : githubMoveQuestion(move.asked, workspace.name);

  return (
    <ConfirmAsk
      title={question?.title ?? ""}
      message={question?.body}
      act={question?.verb ?? ""}
      presented={move.asked !== undefined}
      onDismiss={move.dismiss}
      onAct={move.send}
    />
  );
}

function GitHubRepositoriesSection({ workspace }: { readonly workspace: Workspace }) {
  const router = useRouter();
  const accounts = activeGitHubAccounts(workspace);
  const connected = accounts.length > 0;
  const listing = useGitHubListing(workspace.id);
  const tokens = useTokenRepositories(workspace.id);
  const holdsToken = useHoldsGitHubToken();

  const edits =
    (connected && managesWorkspace(workspace)) ||
    holdsToken ||
    tokens.listed.some((one) => one.removable);

  const listingFailed = connected && listing.failed;
  const failed = listingFailed || tokens.failed;
  const reading = !failed && ((connected && listing.answer === undefined) || !tokens.read);
  const owned = connected || tokens.failed || tokens.listed.length > 0;

  if (!owned && !edits) return null;

  const open = (access: GitHubAccess, login: string) =>
    router.push({ pathname: SETTINGS_ROUTE.GITHUB_ACCOUNT, params: { access, login } });

  return (
    <ListSection
      title={GITHUB_WORDS.REPOSITORIES}
      footer={owned || reading ? undefined : noneYetWords(TERM.REPOSITORY)}
    >
      {connected && listing.answer !== undefined
        ? listedGitHubAccounts(listing.answer, accounts).map(({ key, login, repositories }) => (
            <MemberRow
              key={`${GITHUB_ACCESS.APP}:${key}`}
              name={login}
              line={countWords(repositories.length, TERM.REPOSITORY)}
              picture={githubUserAvatarUrl({ login })}
              onOpen={() => open(GITHUB_ACCESS.APP, login)}
            />
          ))
        : null}
      {tokenRepositoryOwners(tokens.listed).map(({ login, repositories }) => (
        <MemberRow
          key={`${GITHUB_ACCESS.TOKEN}:${login}`}
          name={login}
          line={`${countWords(repositories.length, TERM.REPOSITORY)} · ${REPOSITORY_CHOICE_WORDS.TOKEN}`}
          picture={githubUserAvatarUrl({ login })}
          onOpen={() => open(GITHUB_ACCESS.TOKEN, login)}
        />
      ))}
      {reading ? <LoadingRow words={REPOSITORY_CHOICE_WORDS.READING} /> : null}
      {failed ? (
        <EmptyState
          title={REPOSITORY_CHOICE_WORDS.NOT_READ}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => {
            if (listingFailed) listing.retry();

            if (tokens.failed) tokens.retry();
          }}
        />
      ) : null}
      {edits ? (
        <PushRow
          label={GITHUB_WORDS.EDIT}
          goes={PUSH_ROW_GOES.PAGE}
          onPress={() => router.push(SETTINGS_ROUTE.GITHUB_REPOSITORIES)}
        />
      ) : null}
    </ListSection>
  );
}
