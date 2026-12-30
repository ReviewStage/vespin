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
  TRY_AGAIN_WORDS,
  useMinute,
} from "@repo/ui-native";

import { useRouter } from "expo-router";
import { useMemo } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useAppState } from "../host/use-app-state.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { useWrite } from "../use-write.js";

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

export function GitHubTokenRow({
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

  const held = useAppState(useMemo(() => selectGitHubToken(accountId), [accountId]));
  const name = GITHUB_TOKEN_WORDS.LABEL;

  if (held?.rows === undefined) {
    const retry = () =>
      void acts[ACT_KIND.GITHUB_TOKEN_RETRY]().catch((cause: unknown) =>
        console.error("Failed to refetch the GitHub token.", cause),
      );

    return held?.failed === true ? (
      <ConnectionRow
        name={name}
        lines={[{ text: GITHUB_TOKEN_WORDS.READ_FAILED, problem: true }]}
        act={{ label: TRY_AGAIN_WORDS, onPress: retry }}
      />
    ) : (
      <ConnectionRow name={name} lines={[]} />
    );
  }

  const { token } = held.rows;

  if (token === null) {
    return (
      <ConnectionRow
        name={name}
        lines={[]}
        act={{
          label: GITHUB_TOKEN_WORDS.ADD,
          onPress: () => router.push(SETTINGS_ROUTE.GITHUB_TOKEN),
        }}
      />
    );
  }

  return (
    <ConnectionRow
      name={name}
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
        });
      }}
    />
  );
}
