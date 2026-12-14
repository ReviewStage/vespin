import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { SlackMemberTokenAnswer } from "@repo/features/slack-member-token-wire";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, SettingsRow } from "@repo/ui";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { replayMaskedError } from "./marks.js";
import { SLACK_MARK, useSignedInAccountId } from "./slack-config-token.js";

const WORDS = {
  LABEL: "Reply as yourself",
  CONNECTED: `Your replies and reactions from ${PRODUCT_NAME} show in Slack as you.`,
  UNCONNECTED: `Your replies and reactions show in Slack from the ${PRODUCT_NAME} bot. Connect your Slack account to send them as you.`,
  CONNECT: "Connect",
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

function connectedOf(answer: MemberTokenAnswer | undefined): boolean | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.connected;
}

export function SlackMemberTokenRow({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const client = useQueryClient();
  const query = slackMemberTokenQuery(workspaceId, useSignedInAccountId());
  const connected = connectedOf(useQuery(query).data);
  const opening = useAsyncAction(rejectionWords);
  const leaving = useAsyncAction(rejectionWords);

  const { mutateAsync: sendConnect } = useMutation(
    actMutation(ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT),
  );

  const { mutateAsync: sendDisconnect } = useMutation({
    mutationKey: [ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT, workspaceId],
    mutationFn: () => askAct(ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT, { workspaceId }),
    onSettled: () => client.invalidateQueries({ queryKey: query.queryKey }),
  });

  const connect = () => void opening.run(() => sendConnect({ workspaceId }));

  const disconnect = () =>
    void leaving.run(async () => {
      const answer = await sendDisconnect();

      if ("failure" in answer) throw new Error(WORDS.DISCONNECT_FAILED);
    });

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={WORDS.LABEL}
      description={connected === true ? WORDS.CONNECTED : WORDS.UNCONNECTED}
      error={replayMaskedError(
        refusedShown(
          opening.refusal ?? leaving.refusal,
          FAILURE_SURFACE.WORKSPACE_SLACK_MEMBER_TOKEN,
        ),
      )}
    >
      {() => {
        if (connected === undefined) return null;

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
