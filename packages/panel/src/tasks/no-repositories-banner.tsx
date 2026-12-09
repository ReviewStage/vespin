import { signedInAccountId } from "@repo/credentials/snapshot";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { orListParts } from "@repo/features/words";
import { EVERY_WORKSPACE } from "@repo/host/app-state";
import { SETTINGS_SECTION, SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  INLINE_REF_FIT,
  InlineRefFitScope,
  LIST_VARIANT,
  List,
  ListRow,
  MARK_PROVIDER,
  ProviderMark,
} from "@repo/ui";
import { memberActor } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { ActorRef } from "../actor-ref.js";
import { githubTokenQuery, repositoryListsQuery } from "../live-reads.js";
import { useOpenSettings } from "../open-settings.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import {
  ANY_OWNER,
  otherOwnersWords,
  type RepositoryChooser,
  useOwnersToAsk,
} from "./repository-chip.js";

const NO_REPOSITORIES_COPY = {
  TITLE: "Add a repository so your Chief of Staff can work in your code",
  ADD_WITH_TOKEN: "Add with your token",
} as const;

const GITHUB_STATE = {
  NOT_CONNECTED: {
    label: "Connect GitHub",
    detail: "Connect GitHub to choose which repositories its agents work in.",
    ask: "connect GitHub",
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

function gitHubState(installed: boolean, connected: boolean): GitHubState {
  if (installed) return GITHUB_STATE.NONE_REACHED;

  return connected ? GITHUB_STATE.LAPSED : GITHUB_STATE.NOT_CONNECTED;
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
  readonly label: string;
  readonly open: () => void;
}

export function useRepositoryMend(
  chooser: Pick<RepositoryChooser, "scope" | "manages" | "connected">,
): RepositoryMend | undefined {
  const openSettings = useOpenSettings();
  const listed = useQuery(repositoryListsQuery(chooser.scope ?? EVERY_WORKSPACE)).data;
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const token = useQuery(githubTokenQuery(accountId)).data?.token;
  const { scope } = chooser;

  if (scope === undefined || listed === undefined || listed.repositories.length > 0)
    return undefined;
  const state = gitHubState(listed.installed, chooser.connected === true);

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
    label: chooser.manages ? state.label : NO_REPOSITORIES_COPY.ADD_WITH_TOKEN,
    open: () => openSettings(destination),
  };
}

export function NoRepositoriesBanner({
  chooser,
}: {
  chooser: RepositoryChooser;
}): React.JSX.Element | null {
  const mend = useRepositoryMend(chooser);
  const { scope } = chooser;

  if (mend === undefined || scope === undefined) return null;
  const { state, open } = mend;

  return (
    <List label={NO_REPOSITORIES_COPY.TITLE} variant={LIST_VARIANT.CARD} fingerTall>
      <ListRow
        leading={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
        title={NO_REPOSITORIES_COPY.TITLE}
        description={
          chooser.manages ? state.detail : <MemberDetail workspaceId={scope} ask={state.ask} />
        }
        actions={
          <Button
            size={BUTTON_SIZE.COMPACT}
            variant={BUTTON_VARIANT.OUTLINE}
            icon={chooser.manages ? <ProviderMark provider={MARK_PROVIDER.GITHUB} /> : undefined}
            onClick={open}
          >
            {mend.label}
          </Button>
        }
      />
    </List>
  );
}
