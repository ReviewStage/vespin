import {
  activeGitHubAccounts,
  GITHUB_CONNECT_ANOTHER,
  GITHUB_HELD_WORDS,
  type GitHubHeldElsewhere,
  githubApprovalLine,
  githubHeldElsewhere,
  githubMoveHere,
  githubMoveQuestion,
} from "@repo/features/github-held-elsewhere";
import {
  NO_REPOSITORY_DRAFT,
  workspaceRepositories,
} from "@repo/features/github-repository-choice";
import { NO_ACCOUNT_WORDS } from "@repo/features/integration-settings-words";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  ConfirmAsk,
  ConnectionRow,
  GLYPH,
  ListSection,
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
import { useGitHubConnection } from "./github-connection.js";
import {
  useGitHubListing,
  useHoldsGitHubToken,
  useTokenRepositories,
} from "./github-repositories.js";
import { GITHUB_WORDS } from "./github-words.js";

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

  const movable = connected
    ? []
    : githubHeldElsewhere(workspaces, workspace.id).filter((held) => held.canMove);

  const label = move.running
    ? GITHUB_HELD_WORDS.MOVING
    : opening
      ? GITHUB_WORDS.OPENING
      : connected
        ? GITHUB_WORDS.MANAGE
        : GITHUB_WORDS.CONNECT;

  const disabled = opening || move.running;

  const moves = movable.map((held) => ({
    ...githubMoveHere(held),
    symbol: GLYPH.MOVE,
    onPress: () => move.ask(held),
  }));

  const another = {
    label: GITHUB_CONNECT_ANOTHER,
    symbol: GLYPH.OPEN_EXTERNALLY,
    onPress: install,
  };

  return (
    <ListSection title={TITLE}>
      <ConnectionRow
        name={GITHUB_WORDS.APP}
        lines={[
          ...(approval === undefined ? [] : [{ text: approval }]),
          ...[refusal, move.refusal].flatMap((text) =>
            text === undefined ? [] : [{ text, problem: true }],
          ),
        ]}
        act={
          movable.length === 0
            ? { label, disabled, onPress: install }
            : { label, disabled, groups: [moves, [another]] }
        }
      />
    </ListSection>
  );
}

export function useGitHubMove(workspaceId: string) {
  const acts = useHostActs();
  const write = useWrite();
  const moving = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [asked, setAsked] = useState<GitHubHeldElsewhere | undefined>(undefined);

  return {
    asked,
    ask: setAsked,
    dismiss: () => setAsked(undefined),
    running: moving.running,
    refusal: moving.refusal,
    send: () => {
      if (asked === undefined) return;
      setAsked(undefined);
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

  if (!connected && !holdsToken && !tokens.failed && tokens.listed.length === 0) return null;

  const { checked } = workspaceRepositories({
    workspaceId: workspace.id,
    manages: managesWorkspace(workspace),
    accounts,
    answer: listing.answer,
    tokenListed: tokens.listed,
    draft: NO_REPOSITORY_DRAFT,
  });

  const read = tokens.read && (!connected || listing.answer !== undefined);

  return (
    <ListSection>
      <PushRow
        label={GITHUB_WORDS.REPOSITORIES}
        detail={read ? String(checked) : undefined}
        goes={PUSH_ROW_GOES.PAGE}
        onPress={() => router.push(SETTINGS_ROUTE.GITHUB_REPOSITORIES)}
      />
    </ListSection>
  );
}
