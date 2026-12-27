import {
  GITHUB_HELD_WORDS,
  type GitHubHeldElsewhere,
  githubApprovalLine,
  githubHeldElsewhere,
  githubHeldWords,
} from "@repo/features/github-held-elsewhere";
import { githubHoldsWords, repositoryOwners } from "@repo/features/github-holds-words";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { ACT_UNREACHED_WORDS, loadingWords, readFailedWords } from "@repo/features/words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  ActionRow,
  type ConnectionLine,
  ConnectionRow,
  EmptyState,
  footerToneOf,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  LoadingRow,
  useAsyncAction,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useWorkspaceRepositories, type WorkspaceRepositories } from "../tasks/use-start.js";
import { refusalOf, useWrite } from "../use-write.js";

export const GITHUB_WORDS = {
  NAME: "GitHub",
  INSTALL: "Install on GitHub",
  ADD: "Add repositories",
  CONNECT: "Connect",
  MANAGE: "Manage on GitHub",
  REPOSITORIES: "Repositories",
  EDIT: "Edit repositories",
  OPENING: "Opening GitHub",
  READING: loadingWords("the repositories"),
  READ_FAILED: readFailedWords("the repositories"),
} as const;

export const GITHUB_MARK = INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.GITHUB];

export interface GitHubConnection {
  readonly repositories: WorkspaceRepositories;
  readonly install: () => void;
  readonly opening: boolean;
  readonly refusal: string | undefined;
}

export function useGitHubConnection(workspaceId: string): GitHubConnection {
  const acts = useHostActs();
  const write = useWrite();
  const repositories = useWorkspaceRepositories(workspaceId);
  const [opening, setOpening] = useState(false);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);

  const install = () => {
    if (opening) return;
    setOpening(true);
    setRefusal(undefined);
    void write(() => acts[ACT_KIND.WORKSPACE_GITHUB_CONNECT]({ workspaceId }), {
      inPlace: setRefusal,
    })
      .then((went) => {
        if (!went) return;
        repositories.retry();
      })
      .finally(() => setOpening(false));
  };

  return { repositories, install, opening, refusal };
}

export function githubLines(
  listed: readonly string[],
  refusal: string | undefined,
): readonly ConnectionLine[] {
  const holds = githubHoldsWords(repositoryOwners(listed), listed.length);

  return [
    ...(holds === undefined ? [] : [{ text: holds }]),
    ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
  ];
}

export function GitHubPageRow({ workspace }: { readonly workspace: Workspace }) {
  const router = useRouter();
  const approval = githubApprovalLine(workspace);

  return (
    <ConnectionRow
      name={GITHUB_WORDS.NAME}
      mark={GITHUB_MARK}
      lines={approval === undefined ? [] : [{ text: approval }]}
      onOpen={() => router.push(SETTINGS_ROUTE.GITHUB)}
    />
  );
}

function HeldElsewhereSection({
  workspaceId,
  held,
}: {
  readonly workspaceId: string;
  readonly held: GitHubHeldElsewhere;
}) {
  const acts = useHostActs();
  const write = useWrite();
  const move = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const { title, line } = githubHeldWords(held);

  return (
    <ListSection footer={move.refusal} footerTone={footerToneOf(move.refusal)}>
      <ConnectionRow
        name={title}
        mark={GITHUB_MARK}
        lines={[{ text: held.canMove ? GITHUB_HELD_WORDS.MOVE_LINE : line }]}
      />
      {held.canMove ? (
        <ActionRow
          label={
            move.running ? GITHUB_HELD_WORDS.MOVING : `${GITHUB_HELD_WORDS.MOVE_PREFIX}${held.name}`
          }
          disabled={move.running}
          onPress={() =>
            void move.run(() =>
              refusalOf(write, () =>
                acts[ACT_KIND.WORKSPACE_GITHUB_MOVE]({
                  workspaceId,
                  sourceWorkspaceId: held.workspaceId,
                }),
              ),
            )
          }
        />
      ) : null}
    </ListSection>
  );
}

export function HeldElsewhereSections({ workspaceId }: { readonly workspaceId: string }) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return githubHeldElsewhere(workspaces, workspaceId).map((held) => (
    <HeldElsewhereSection key={held.workspaceId} workspaceId={workspaceId} held={held} />
  ));
}

export function GitHubSection({
  workspaceId,
  footer,
}: {
  readonly workspaceId: string;
  readonly footer?: string | undefined;
}) {
  const { repositories, install, opening, refusal } = useGitHubConnection(workspaceId);
  const { listed, read, failed, retry } = repositories;

  if (!read) {
    return (
      <>
        <HeldElsewhereSections workspaceId={workspaceId} />
        <ListSection title={GITHUB_WORDS.NAME} footer={footer}>
          {failed ? (
            <EmptyState
              title={GITHUB_WORDS.READ_FAILED}
              symbol={GLYPH.FAILED}
              readFailed
              retry={retry}
            />
          ) : (
            <LoadingRow words={GITHUB_WORDS.READING} />
          )}
        </ListSection>
      </>
    );
  }

  const reached = listed.length > 0;

  return (
    <>
      <HeldElsewhereSections workspaceId={workspaceId} />
      <ListSection title={GITHUB_WORDS.NAME} footer={footer}>
        <ConnectionRow
          name={GITHUB_WORDS.NAME}
          mark={GITHUB_MARK}
          lines={githubLines(listed, refusal)}
          act={{
            label: opening
              ? GITHUB_WORDS.OPENING
              : reached
                ? GITHUB_WORDS.ADD
                : GITHUB_WORDS.INSTALL,
            disabled: opening,
            onPress: install,
          }}
        />
      </ListSection>
    </>
  );
}
