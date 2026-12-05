import {
  GITHUB_HELD_WORDS,
  githubHeldElsewhere,
  githubHeldWords,
} from "@repo/features/github-held-elsewhere";
import { githubHoldsWords, repositoryOwners } from "@repo/features/github-holds-words";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { readFailedWords, readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  type ConnectionLine,
  ConnectionRow,
  EmptyState,
  GLYPH,
  INTEGRATION_MARK_ASSET,
  ListSection,
  LoadingRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useWorkspaceRepositories, type WorkspaceRepositories } from "../tasks/use-start.js";
import { useWrite } from "../use-write.js";

export const GITHUB_WORDS = {
  NAME: "GitHub",
  INSTALL: "Install on GitHub",
  ADD: "Add repositories",
  ADD_OUT: "Add repositories…",
  OPENING: "Opening GitHub",
  READING: readingWords("the repositories"),
  READ_FAILED: readFailedWords("the repositories"),
} as const;

export const GITHUB_MARK = INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.GITHUB];

export interface GitHubConnection {
  readonly repositories: WorkspaceRepositories;
  readonly install: () => void;
  readonly opening: boolean;
  readonly refusal: string | undefined;
  readonly opened: boolean;
}

export function useGitHubConnection(workspaceId: string): GitHubConnection {
  const acts = useHostActs();
  const write = useWrite();
  const repositories = useWorkspaceRepositories(workspaceId);
  const [opening, setOpening] = useState(false);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [opened, setOpened] = useState(false);

  const install = () => {
    if (opening) return;
    setOpening(true);
    setRefusal(undefined);
    void write(() => acts[ACT_KIND.WORKSPACE_GITHUB_CONNECT]({ workspaceId }), {
      inPlace: setRefusal,
    })
      .then((went) => {
        if (!went) return;
        setOpened(true);
        repositories.retry();
      })
      .finally(() => setOpening(false));
  };

  return { repositories, install, opening, refusal, opened };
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

function GitHubPageRow({ workspaceId }: { readonly workspaceId: string }) {
  const router = useRouter();
  const { listed, read, failed } = useWorkspaceRepositories(workspaceId);

  const lines: readonly ConnectionLine[] = read
    ? githubLines(listed, undefined)
    : failed
      ? [{ text: GITHUB_WORDS.READ_FAILED, problem: true }]
      : [];

  return (
    <ListSection>
      <ConnectionRow
        name={GITHUB_WORDS.NAME}
        mark={GITHUB_MARK}
        lines={lines}
        onOpen={() => router.push(SETTINGS_ROUTE.GITHUB)}
      />
    </ListSection>
  );
}

export function GitHubSection({
  workspaceId,
  opensPage = false,
  footer,
}: {
  readonly workspaceId: string;
  readonly opensPage?: boolean | undefined;
  readonly footer?: string | undefined;
}) {
  if (opensPage) return <GitHubPageRow workspaceId={workspaceId} />;

  return <GitHubSetupSection workspaceId={workspaceId} footer={footer} />;
}

function HeldElsewhereSections({ workspaceId }: { readonly workspaceId: string }) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return githubHeldElsewhere(workspaces, workspaceId).map((held) => {
    const { title, line } = githubHeldWords(held);

    return (
      <ListSection key={held.workspaceId}>
        <ConnectionRow name={title} mark={GITHUB_MARK} lines={[{ text: line }]} />
      </ListSection>
    );
  });
}

function GitHubSetupSection({
  workspaceId,
  footer,
}: {
  readonly workspaceId: string;
  readonly footer: string | undefined;
}) {
  const { repositories, install, opening, refusal, opened } = useGitHubConnection(workspaceId);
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
      {opened && !reached ? (
        <ListSection footer={GITHUB_HELD_WORDS.STUCK}>{null}</ListSection>
      ) : null}
    </>
  );
}
