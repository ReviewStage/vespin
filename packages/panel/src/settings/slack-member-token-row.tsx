import { PRODUCT_NAME } from "@repo/features/product-name";
import { readFailed } from "@repo/features/read-failed";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { SlackMemberTokenAnswer } from "@repo/features/slack-member-token-wire";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, SettingsRow } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { replayMaskedError } from "./marks.js";
import { SLACK_MARK, useSignedInAccountId } from "./slack-config-token.js";

const WORDS = {
  CONNECTED: `Your replies and reactions from ${PRODUCT_NAME} show in Slack as you.`,
  UNCONNECTED: `Your replies and reactions stay in ${PRODUCT_NAME}. Connect to send them to Slack as you.`,
  THROUGH_AGENTS: `Your replies and reactions from ${PRODUCT_NAME} show in Slack as you, through the Slack sign-in your agents use.`,
  CONNECT: "Connect",
  READ_FAILED: "Couldn't check whether your Slack account is connected.",
  RETRY: "Retry",
  OPENING: "Opening Slack",
  DISCONNECT: "Disconnect",
  DISCONNECTING: "Disconnecting",
  DISCONNECT_FAILED: "Your Slack account could not be disconnected. Try again.",
} as const;

type MemberTokenAnswer = SlackMemberTokenAnswer | { readonly failure: string };

function slackMemberTokenQuery(workspaceId: string, accountId: string | undefined) {
  return {
    queryKey: [ACT_KIND.SLACK_MEMBER_TOKEN_READ, workspaceId, accountId] as const,
    queryFn: (): Promise<MemberTokenAnswer> =>
      askAct(ACT_KIND.SLACK_MEMBER_TOKEN_READ, { workspaceId }),
    refetchOnWindowFocus: "always" as const,
  };
}

function throughAgentsOf(answer: MemberTokenAnswer | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && answer.throughAgents === true;
}

function connectedOf(answer: MemberTokenAnswer | undefined): boolean | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.connected;
}

function descriptionOf(
  connected: boolean | undefined,
  readFailed: boolean,
  throughAgents: boolean,
): string | undefined {
  if (connected === undefined) return readFailed ? WORDS.READ_FAILED : undefined;

  if (throughAgents) return WORDS.THROUGH_AGENTS;

  return connected ? WORDS.CONNECTED : WORDS.UNCONNECTED;
}

export function useSlackMemberConnect(workspaceId: string) {
  const client = useQueryClient();
  const accountId = useSignedInAccountId();
  const query = slackMemberTokenQuery(workspaceId, accountId);
  const read = useQuery(query);
  const connected = connectedOf(read.data);
  const throughAgents = throughAgentsOf(read.data);
  const failed = readFailed(read);

  useEffect(() => {
    const refetchOnFocus = () => {
      void client.invalidateQueries(
        { queryKey: slackMemberTokenQuery(workspaceId, accountId).queryKey },
        { cancelRefetch: false },
      );
    };

    window.addEventListener("focus", refetchOnFocus);

    return () => window.removeEventListener("focus", refetchOnFocus);
  }, [client, workspaceId, accountId]);

  const opening = useAsyncAction(rejectionWords);

  const { mutateAsync: sendConnect } = useMutation(
    actMutation(ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT),
  );

  return {
    connected,
    throughAgents,
    failed,
    opening,
    connect: () => void opening.run(() => sendConnect({ workspaceId })),
    reread: () => client.invalidateQueries({ queryKey: query.queryKey }),
  };
}

export function SlackMemberTokenRow({
  workspaceId,
  label,
  place,
}: {
  workspaceId: string;
  label: string;
  place: string;
}): React.JSX.Element {
  const { connected, throughAgents, failed, opening, connect, reread } =
    useSlackMemberConnect(workspaceId);

  const leaving = useAsyncAction(rejectionWords);

  const { mutateAsync: sendDisconnect } = useMutation({
    mutationKey: [ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT, workspaceId],
    mutationFn: () => askAct(ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT, { workspaceId }),
    onSettled: reread,
  });

  const disconnect = () =>
    void leaving.run(async () => {
      const answer = await sendDisconnect();

      if ("failure" in answer) throw new Error(WORDS.DISCONNECT_FAILED);
    });

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={<ReplayPrivate>{label}</ReplayPrivate>}
      description={
        <>
          <ReplayPrivate>{place}</ReplayPrivate>
          {` · ${descriptionOf(connected, failed, throughAgents) ?? ""}`}
        </>
      }
      error={replayMaskedError(
        refusedShown(
          opening.refusal ?? leaving.refusal,
          FAILURE_SURFACE.WORKSPACE_SLACK_MEMBER_TOKEN,
        ),
      )}
    >
      {() => {
        if (connected === undefined) {
          return failed ? (
            <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => void reread()}>
              {WORDS.RETRY}
            </Button>
          ) : null;
        }

        if (!connected) {
          return (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              busy={opening.running}
              busyLabel={WORDS.OPENING}
              onClick={connect}
            >
              {WORDS.CONNECT}
            </Button>
          );
        }

        if (throughAgents) return null;

        return (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={leaving.running}
            busyLabel={WORDS.DISCONNECTING}
            onClick={disconnect}
          >
            {WORDS.DISCONNECT}
          </Button>
        );
      }}
    </SettingsRow>
  );
}
