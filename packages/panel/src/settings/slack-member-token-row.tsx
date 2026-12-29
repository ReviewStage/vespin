import { INTEGRATION_NAME, INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { readFailed } from "@repo/features/read-failed";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_MEMBER_TOKEN_WORDS,
  type SlackMemberTokenRead,
  slackMemberConnected,
  slackMemberLine,
  slackMemberThroughAgents,
} from "@repo/features/slack-member-token-view";
import { WORKSPACE_SERVICE_OPENING } from "@repo/features/workspace-services";
import { ACT_KIND } from "@repo/host/acts";
import { AccountWords, BUTTON_VARIANT, Button, RetryButton, SETTINGS_ROW_CONTROLS } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { useConnectSize } from "./integration-provider-page.js";
import { MenuRow } from "./menu-row.js";
import { useSignedInAccountId } from "./slack-config-token.js";

const SLACK_ACCOUNT = `${INTEGRATION_NAME[INTEGRATION_PROVIDER.SLACK]} account`;

function slackMemberTokenQuery(workspaceId: string, accountId: string | undefined) {
  return {
    queryKey: [ACT_KIND.SLACK_MEMBER_TOKEN_READ, workspaceId, accountId] as const,
    queryFn: (): Promise<SlackMemberTokenRead> =>
      askAct(ACT_KIND.SLACK_MEMBER_TOKEN_READ, { workspaceId }),
    refetchOnWindowFocus: "always" as const,
  };
}

export function useSlackMemberConnect(workspaceId: string) {
  const client = useQueryClient();
  const accountId = useSignedInAccountId();
  const query = slackMemberTokenQuery(workspaceId, accountId);
  const read = useQuery(query);
  const connected = slackMemberConnected(read.data);
  const throughAgents = slackMemberThroughAgents(read.data);
  const failed = readFailed(read);
  const line = slackMemberLine(read.data, failed);

  const opening = useAsyncAction(rejectionWords);

  const { mutateAsync: sendConnect } = useMutation(
    actMutation(ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT),
  );

  return {
    connected,
    throughAgents,
    line,
    failed,
    opening,
    connect: () => void opening.run(() => sendConnect({ workspaceId })),
    reread: () => client.invalidateQueries({ queryKey: query.queryKey }),
  };
}

export type SlackMemberConnect = ReturnType<typeof useSlackMemberConnect>;

export function slackRepliesApart(
  { connected, throughAgents, failed }: SlackMemberConnect,
  agentsConnected: boolean,
): boolean {
  return (
    failed || (connected === true && !throughAgents) || (connected === false && agentsConnected)
  );
}

export function SlackMemberTokenRow({
  workspaceId,
  teamName,
  member,
  onlyAccount = false,
}: {
  workspaceId: string;
  teamName: string;
  member: SlackMemberConnect;
  onlyAccount?: boolean;
}): React.JSX.Element {
  const { connected, throughAgents, line, failed, opening, connect, reread } = member;
  const size = useConnectSize();
  const leaving = useAsyncAction(rejectionWords);

  const { mutateAsync: sendDisconnect } = useMutation({
    mutationKey: [ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT, workspaceId],
    mutationFn: () => askAct(ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT, { workspaceId }),
    onSettled: reread,
  });

  const disconnect = () =>
    void leaving.run(async () => {
      const answer = await sendDisconnect();

      if ("failure" in answer) throw new Error(SLACK_MEMBER_TOKEN_WORDS.DISCONNECT_FAILED);
    });

  return (
    <MenuRow
      thing={onlyAccount ? SLACK_ACCOUNT : teamName}
      actions={
        connected === true && !throughAgents
          ? [
              {
                label: SLACK_MEMBER_TOKEN_WORDS.DISCONNECT,
                icon: <GLYPH.DISCONNECT />,
                danger: true,
                disabled: leaving.running,
                onSelect: disconnect,
              },
            ]
          : []
      }
      row={{
        controls: SETTINGS_ROW_CONTROLS.BESIDE,
        label: onlyAccount ? SLACK_ACCOUNT : <ReplayPrivate>{teamName}</ReplayPrivate>,
        adornment:
          onlyAccount && connected === true ? (
            <AccountWords words={teamName}>
              <ReplayPrivate>{teamName}</ReplayPrivate>
            </AccountWords>
          ) : undefined,
        description: onlyAccount && !failed ? undefined : line,
        error: refusedShown(
          opening.refusal ?? leaving.refusal,
          FAILURE_SURFACE.WORKSPACE_SLACK_MEMBER_TOKEN,
        ),
        control: failed ? (
          <RetryButton onRetry={() => void reread()} />
        ) : connected === false ? (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            size={size}
            busy={opening.running}
            busyLabel={WORKSPACE_SERVICE_OPENING[INTEGRATION_PROVIDER.SLACK]}
            onClick={connect}
          >
            {SLACK_MEMBER_TOKEN_WORDS.CONNECT}
          </Button>
        ) : undefined,
      }}
    />
  );
}
