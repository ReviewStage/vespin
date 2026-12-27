import {
  GITHUB_TOKEN_DISCONNECT_QUESTION,
  GITHUB_TOKEN_WORDS,
  githubTokenLine,
  githubTokenProblemWords,
} from "@repo/features/github-token-words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppGitHubToken } from "@repo/host/app-state";
import { selectGitHubToken } from "@repo/host/app-state-reads";
import {
  ConfirmAsk,
  type ConnectionLine,
  ConnectionRow,
  GLYPH,
  ListSection,
  TRY_AGAIN_WORDS,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useWrite } from "../use-write.js";
import { GITHUB_MARK } from "./github-connection.js";

function tokenLines(
  token: NonNullable<AppGitHubToken["token"]>,
  now: number,
): readonly ConnectionLine[] {
  const problem = token.sending === true ? undefined : githubTokenProblemWords(token.status);

  return [
    { text: githubTokenLine(token, now) },
    ...(problem === undefined ? [] : [{ text: problem, problem: true }]),
  ];
}

export function GitHubTokenSection({
  accountId,
  onDisconnect,
}: {
  readonly accountId: string;
  readonly onDisconnect: () => void;
}) {
  const acts = useHostActs();
  const router = useRouter();
  const now = useMinute();
  useLiveFollow(accountId, () => acts[ACT_KIND.GITHUB_TOKEN_FOLLOW]());

  const { data: held } = useQuery({
    ...appStateQuery,
    select: useMemo(() => selectGitHubToken(accountId), [accountId]),
  });

  const row = { name: GITHUB_TOKEN_WORDS.LABEL, mark: GITHUB_MARK } as const;

  if (held?.rows === undefined) {
    const retry = () =>
      void acts[ACT_KIND.GITHUB_TOKEN_RETRY]().catch((cause: unknown) =>
        console.error("Failed to refetch the GitHub token.", cause),
      );

    return (
      <ListSection>
        {held?.failed === true ? (
          <ConnectionRow
            {...row}
            lines={[{ text: GITHUB_TOKEN_WORDS.READ_FAILED, problem: true }]}
            act={{ label: TRY_AGAIN_WORDS, onPress: retry }}
          />
        ) : (
          <ConnectionRow {...row} lines={[]} />
        )}
      </ListSection>
    );
  }

  const { token } = held.rows;

  return (
    <ListSection>
      {token === null ? (
        <ConnectionRow
          {...row}
          lines={[]}
          act={{
            label: GITHUB_TOKEN_WORDS.ADD,
            onPress: () => router.push(SETTINGS_ROUTE.GITHUB_TOKEN),
          }}
        />
      ) : (
        <ConnectionRow
          {...row}
          lines={tokenLines(token, now)}
          menu={
            token.sending === true
              ? []
              : [
                  {
                    label: GITHUB_TOKEN_WORDS.DISCONNECT,
                    symbol: GLYPH.DISCONNECT,
                    destructive: true,
                    onPress: onDisconnect,
                  },
                ]
          }
        />
      )}
    </ListSection>
  );
}

export function GitHubTokenDisconnectAsk({
  presented,
  onDismiss,
}: {
  readonly presented: boolean;
  readonly onDismiss: () => void;
}) {
  const acts = useHostActs();
  const write = useWrite();

  return (
    <ConfirmAsk
      title={GITHUB_TOKEN_DISCONNECT_QUESTION.title}
      message={GITHUB_TOKEN_DISCONNECT_QUESTION.body}
      act={GITHUB_TOKEN_DISCONNECT_QUESTION.verb}
      destructive
      presented={presented}
      onDismiss={onDismiss}
      onAct={() => {
        onDismiss();
        void write(() => acts[ACT_KIND.GITHUB_TOKEN_REMOVE](), {
          refused: (answer) => ("failure" in answer ? GITHUB_TOKEN_WORDS.REMOVE_FAILED : undefined),
          unanswered: GITHUB_TOKEN_WORDS.REMOVE_FAILED,
          retry: true,
        });
      }}
    />
  );
}
