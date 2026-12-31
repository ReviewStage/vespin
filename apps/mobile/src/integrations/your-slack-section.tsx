import { readFailed } from "@repo/features/read-failed";
import {
  SLACK_MEMBER_TOKEN_WORDS,
  slackMemberConnected,
  slackMemberLine,
  slackMemberThroughAgents,
} from "@repo/features/slack-member-token-view";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { ConnectionRow, GLYPH, TRY_AGAIN_WORDS, useAsyncAction } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { refusalOf, useWrite } from "../use-write.js";

export function useSlackReplies(workspaceId: string) {
  const acts = useHostActs();
  const write = useWrite();
  const accountId = useAppState(selectAccountId);
  const moving = useAsyncAction(() => ACT_UNREACHED_WORDS);

  const read = useQuery({
    queryKey: [ACT_KIND.SLACK_MEMBER_TOKEN_READ, workspaceId, accountId ?? ""],
    queryFn: () => acts[ACT_KIND.SLACK_MEMBER_TOKEN_READ]({ workspaceId }),
    refetchOnWindowFocus: "always",
  });

  const failed = readFailed(read);
  const reread = () => void read.refetch();

  return {
    connected: slackMemberConnected(read.data),
    throughAgents: slackMemberThroughAgents(read.data),
    line: slackMemberLine(read.data, failed),
    failed,
    moving,
    reread,
    connect: () =>
      void moving
        .run(() =>
          refusalOf(write, () => acts[ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]({ workspaceId })),
        )
        .then(reread),
    disconnect: () =>
      void moving
        .run(() =>
          refusalOf(
            write,
            () => acts[ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT]({ workspaceId }),
            (answer) =>
              "failure" in answer ? SLACK_MEMBER_TOKEN_WORDS.DISCONNECT_FAILED : undefined,
          ),
        )
        .then(reread),
  };
}

export function SlackRepliesRow({
  teamName,
  replies,
}: {
  readonly teamName: string;
  readonly replies: ReturnType<typeof useSlackReplies>;
}) {
  const { connected, throughAgents, line, failed, moving, reread, connect, disconnect } = replies;

  const act = failed
    ? { label: TRY_AGAIN_WORDS, onPress: reread }
    : connected === false
      ? { label: SLACK_MEMBER_TOKEN_WORDS.CONNECT, disabled: moving.running, onPress: connect }
      : undefined;

  return (
    <ConnectionRow
      name={teamName}
      lines={[
        ...(line === undefined ? [] : [{ text: line, problem: failed }]),
        ...(moving.refusal === undefined ? [] : [{ text: moving.refusal, problem: true }]),
      ]}
      act={act}
      menu={
        connected === true && !throughAgents && !moving.running
          ? [
              {
                label: SLACK_MEMBER_TOKEN_WORDS.DISCONNECT,
                symbol: GLYPH.DISCONNECT,
                destructive: true,
                onPress: disconnect,
              },
            ]
          : []
      }
    />
  );
}
