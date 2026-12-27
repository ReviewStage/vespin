import { readFailed } from "@repo/features/read-failed";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_MEMBER_TOKEN_WORDS,
  type SlackMemberTokenRead,
  slackMemberConnected,
  slackMemberLine,
  slackMemberThroughAgents,
} from "@repo/features/slack-member-token-view";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, SettingsRow } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { rejectionWords, useAsyncAction } from "@repo/ui/use-async-action";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { refusedShown } from "../failure-report.js";
import { replayMaskedError } from "./marks.js";
import { SLACK_MARK, useSignedInAccountId } from "./slack-config-token.js";

const WORDS = {
  RETRY: "Retry",
  OPENING: "Opening Slack",
  DISCONNECTING: "Disconnecting",
} as const;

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

export function SlackMemberTokenRow({
  workspaceId,
  label,
  place,
}: {
  workspaceId: string;
  label: string;
  place: string;
}): React.JSX.Element {
  const { connected, throughAgents, line, failed, opening, connect, reread } =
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

      if ("failure" in answer) throw new Error(SLACK_MEMBER_TOKEN_WORDS.DISCONNECT_FAILED);
    });

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={<ReplayPrivate>{label}</ReplayPrivate>}
      description={
        <>
          <ReplayPrivate>{place}</ReplayPrivate>
          {` · ${line ?? ""}`}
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
              {SLACK_MEMBER_TOKEN_WORDS.CONNECT}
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
            {SLACK_MEMBER_TOKEN_WORDS.DISCONNECT}
          </Button>
        );
      }}
    </SettingsRow>
  );
}
