import { signedInAccountId } from "@repo/credentials/snapshot";
import { GITHUB_APPROVAL_WORDS, githubApprovalPending } from "@repo/features/github-held-elsewhere";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { orListParts } from "@repo/features/words";
import { EVERY_WORKSPACE } from "@repo/host/app-state";
import { SETTINGS_SECTION, SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { INLINE_REF_FIT, InlineRefFitScope } from "@repo/ui";
import { memberActor } from "@repo/ui/actor-model";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { ActorRef } from "../actor-ref.js";
import { githubTokenQuery, repositoryListsQuery } from "../live-reads.js";
import { useOpenSettings } from "../open-settings.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import {
  ANY_OWNER,
  otherOwnersWords,
  type RepositoryChooser,
  useOwnersToAsk,
} from "./repository-chip.js";

const GITHUB_STATE = {
  NOT_CONNECTED: {
    label: "Connect GitHub",
    detail: "Connect GitHub to choose which repositories its agents work in.",
    ask: "connect GitHub",
  },
  REQUESTED: {
    label: GITHUB_APPROVAL_WORDS.REQUESTED,
    detail: GITHUB_APPROVAL_WORDS.CONNECT,
    ask: "connect GitHub once it's approved",
  },
  LAPSED: {
    label: "Reconnect GitHub",
    detail: "Its GitHub was removed or suspended. Reconnect it to choose repositories again.",
    ask: "reconnect GitHub",
  },
  NONE_REACHED: {
    label: "Choose repositories",
    detail: "GitHub is connected but reaches no repository. Choose which its agents work in.",
    ask: "choose its repositories",
  },
} as const;

type GitHubState = (typeof GITHUB_STATE)[keyof typeof GITHUB_STATE];

function gitHubState(installed: boolean, requested: boolean, connected: boolean): GitHubState {
  if (installed) return GITHUB_STATE.NONE_REACHED;

  if (requested) return GITHUB_STATE.REQUESTED;

  return connected ? GITHUB_STATE.LAPSED : GITHUB_STATE.NOT_CONNECTED;
}

export function RepositoryMendDetail({ mend }: { mend: RepositoryMend }): React.JSX.Element {
  if (mend.manages) return <ReplayUnmask>{mend.state.detail}</ReplayUnmask>;

  return <MemberDetail workspaceId={mend.workspaceId} ask={mend.state.ask} />;
}

function MemberDetail({
  workspaceId,
  ask,
}: {
  workspaceId: string;
  ask: GitHubState["ask"];
}): React.JSX.Element {
  const { named, rest } = useOwnersToAsk(workspaceId);

  const items: readonly React.ReactNode[] = [
    ...named.map((member) => (
      <ActorRef key={member.userId} actor={memberActor(member, undefined)} sentence />
    )),
    ...(rest > 0 ? [otherOwnersWords(rest)] : []),
  ];

  const whom =
    items.length === 0
      ? ANY_OWNER
      : orListParts(items.length).map((part) => ("words" in part ? part.words : items[part.item]));

  return (
    <InlineRefFitScope fit={INLINE_REF_FIT.FLOW}>
      Ask <ReplayMask>{whom}</ReplayMask> to {ask}, or add one with your own GitHub token.
    </InlineRefFitScope>
  );
}

export interface RepositoryMend {
  readonly state: GitHubState;
  readonly manages: boolean;
  readonly workspaceId: string;
  readonly open: () => void;
}

export function useRepositoryMend(chooser: RepositoryChooser): RepositoryMend | undefined {
  const openSettings = useOpenSettings();
  const listed = useQuery(repositoryListsQuery(chooser.scope ?? EVERY_WORKSPACE)).data;
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const token = useQuery(githubTokenQuery(accountId)).data?.token;
  const { scope } = chooser;
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === scope);

  if (scope === undefined || listed === undefined || listed.repositories.length > 0)
    return undefined;

  const state = gitHubState(
    listed.installed,
    workspace !== undefined && githubApprovalPending(workspace),
    chooser.connected === true,
  );

  const destination: SettingsLink =
    chooser.manages || (token !== undefined && token !== null)
      ? {
          page: SETTINGS_VIEW.WORKSPACE,
          sub: INTEGRATION_PROVIDER.GITHUB,
          workspaceId: scope,
        }
      : { page: SETTINGS_VIEW.ACCOUNT, section: SETTINGS_SECTION.GITHUB_TOKEN };

  return {
    state,
    manages: chooser.manages,
    workspaceId: scope,
    open: () => openSettings(destination),
  };
}
