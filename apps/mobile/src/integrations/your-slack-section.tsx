import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { readFailed } from "@repo/features/read-failed";
import {
  type ConnectedSlack,
  connectedSlacks,
  SLACK_MEMBER_TOKEN_WORDS,
  slackMemberConnected,
  slackMemberLine,
  slackMemberThroughAgents,
} from "@repo/features/slack-member-token-view";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccountId, selectWorkspaces } from "@repo/host/app-state-reads";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  ConnectionRow,
  INTEGRATION_MARK_ASSET,
  ListSection,
  TRY_AGAIN_WORDS,
  useAsyncAction,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollows } from "../host/live-follow.js";
import { refusalOf, useWrite } from "../use-write.js";

export function selectWorkspaceIntegrations(state: AppStateSnapshot) {
  return state[LIVE_READ.WORKSPACE_INTEGRATIONS];
}

export function useConnectedSlacks(): readonly ConnectedSlack[] {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: held } = useQuery({ ...appStateQuery, select: selectWorkspaceIntegrations });

  useLiveFollows(
    workspaces.map((workspace) => workspace.id),
    (workspaceId) => acts[ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW]({ workspaceId }),
    accountId,
  );

  return connectedSlacks(workspaces, (workspaceId) => held?.[workspaceId]?.rows);
}

function YourSlackRow({ workspace, team }: ConnectedSlack) {
  const acts = useHostActs();
  const write = useWrite();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const moving = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const workspaceId = workspace.id;

  const read = useQuery({
    queryKey: [ACT_KIND.SLACK_MEMBER_TOKEN_READ, workspaceId, accountId ?? ""],
    queryFn: () => acts[ACT_KIND.SLACK_MEMBER_TOKEN_READ]({ workspaceId }),
    refetchOnWindowFocus: "always",
  });

  const failed = readFailed(read);
  const connected = slackMemberConnected(read.data);
  const line = slackMemberLine(read.data, failed);

  const connect = () =>
    void moving
      .run(() => refusalOf(write, () => acts[ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]({ workspaceId })))
      .then(() => read.refetch());

  const disconnect = () =>
    void moving
      .run(() =>
        refusalOf(
          write,
          () => acts[ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT]({ workspaceId }),
          (answer) =>
            "failure" in answer ? SLACK_MEMBER_TOKEN_WORDS.DISCONNECT_FAILED : undefined,
        ),
      )
      .then(() => read.refetch());

  const actOf = () => {
    if (connected === undefined) {
      return failed ? { label: TRY_AGAIN_WORDS, onPress: () => void read.refetch() } : undefined;
    }

    if (!connected) return { label: SLACK_MEMBER_TOKEN_WORDS.CONNECT, onPress: connect };

    return slackMemberThroughAgents(read.data)
      ? undefined
      : { label: SLACK_MEMBER_TOKEN_WORDS.DISCONNECT, onPress: disconnect };
  };

  const act = actOf();

  return (
    <ConnectionRow
      name={team.name}
      mark={INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.SLACK]}
      lines={[
        { text: line === undefined ? workspace.name : `${workspace.name} · ${line}` },
        ...(moving.refusal === undefined ? [] : [{ text: moving.refusal, problem: true }]),
      ]}
      act={act === undefined ? undefined : { ...act, disabled: moving.running }}
    />
  );
}

export function YourSlackSection({ connected }: { readonly connected: readonly ConnectedSlack[] }) {
  return (
    <ListSection title={SETTINGS_SECTIONS[SECTION.YOUR_SLACK].head}>
      {connected.map((each) => (
        <YourSlackRow key={each.workspace.id} workspace={each.workspace} team={each.team} />
      ))}
    </ListSection>
  );
}
