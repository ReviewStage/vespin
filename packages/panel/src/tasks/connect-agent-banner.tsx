import { signedInAccountId } from "@repo/credentials/snapshot";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { type CatalogModel, MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import {
  BANNER_LOOK,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  HarnessMark,
  LIST_VARIANT,
  List,
  ListRow,
  NoticeCard,
  PlugIcon,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { usePreferencesWorkspace } from "../account-choices.js";
import { providerKeysQuery } from "../live-reads.js";
import { addFromLabel, useCopyConnections } from "../settings/carry-over-connections.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import type { ConnectFailure } from "./agent-model.js";
import { useRepositoryRemedy } from "./repository-remedy.js";

export const NOTICE_LOOK = {
  INSET: "inset",
  CHAT: "chat",
} as const;

export type NoticeLook = (typeof NOTICE_LOOK)[keyof typeof NOTICE_LOOK];

const CONNECT_AGENT_COPY = {
  [NOTICE_LOOK.INSET]: {
    NONE_TITLE: "Connect an agent to start",
    OTHER_DETAIL: "Connect it, or choose another model below.",
  },
  [NOTICE_LOOK.CHAT]: {
    NONE_TITLE: "Connect an agent so your Chief of Staff can work",
    OTHER_DETAIL: "Send waits until it's connected.",
  },
} as const satisfies Record<NoticeLook, Record<string, string>>;

function unpaidTitle(provider: ModelProvider, look: NoticeLook): string {
  const harness = harnessNameOf(provider);

  return look === NOTICE_LOOK.CHAT
    ? `Connect ${harness} so your Chief of Staff can work`
    : `Connect ${harness} to run this model`;
}

export interface ConnectAgent {
  readonly title: string;
  readonly line: string | undefined;
  readonly offered: readonly ModelProvider[];
  readonly connect: (provider: ModelProvider | undefined) => void;
  readonly actions: (size: ButtonSize) => React.JSX.Element[];
}

export const CONNECT_AN_AGENT = "Connect an agent";

export function useConnectAgent(
  models: readonly CatalogModel[],
  unpaid: ConnectFailure,
  look: NoticeLook = NOTICE_LOOK.INSET,
): ConnectAgent {
  const copy = CONNECT_AGENT_COPY[look];
  const remedy = useRepositoryRemedy();
  const anyPaid = models.some((model) => model.credentialMissing !== true);

  const offered = anyPaid
    ? [unpaid.provider]
    : [...MODEL_PROVIDERS.filter((provider) => provider !== unpaid.provider), unpaid.provider];

  const connect = (provider: ModelProvider | undefined) =>
    remedy({ reason: FAILURE_REASON.CONNECT_AGENTS, text: unpaid.text, provider })?.();

  const actions = (size: ButtonSize) =>
    offered.map((provider) => (
      <Button
        key={provider}
        size={size}
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<HarnessMark provider={provider} />}
        onClick={() => connect(provider)}
      >
        {`Connect ${harnessNameOf(provider)}`}
      </Button>
    ));

  return {
    title: anyPaid ? unpaidTitle(unpaid.provider, look) : copy.NONE_TITLE,
    line: anyPaid ? copy.OTHER_DETAIL : undefined,
    offered,
    connect,
    actions,
  };
}

export function ConnectAgentBanner({
  models,
  unpaid,
  look = NOTICE_LOOK.INSET,
}: {
  models: readonly CatalogModel[];
  unpaid: ConnectFailure;
  look?: NoticeLook | undefined;
}): React.JSX.Element {
  const agent = useConnectAgent(models, unpaid, look);
  const { title, line } = agent;
  const anyPaid = models.some((model) => model.credentialMissing !== true);
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const workspaceId = usePreferencesWorkspace();
  const keys = useQuery(providerKeysQuery(anyPaid ? undefined : accountId, workspaceId));
  const carryOverSource = anyPaid ? undefined : keys.data?.otherWorkspaces?.[0];
  const { copyingFrom, copy } = useCopyConnections(workspaceId);

  const actions = (size: ButtonSize) => (
    <>
      {carryOverSource === undefined ? null : (
        <Button
          size={size}
          variant={BUTTON_VARIANT.PRIMARY}
          busy={copyingFrom === carryOverSource.workspaceId}
          busyLabel="Adding"
          disabled={copyingFrom !== undefined}
          onClick={() => void copy(carryOverSource.workspaceId)}
        >
          {addFromLabel(carryOverSource)}
        </Button>
      )}
      {agent.offered.length > 1 ? (
        <Button
          size={size}
          variant={BUTTON_VARIANT.OUTLINE}
          onClick={() => agent.connect(undefined)}
        >
          Connect agent
        </Button>
      ) : (
        agent.actions(size)
      )}
    </>
  );

  if (look === NOTICE_LOOK.CHAT) {
    return (
      <List label={title} variant={LIST_VARIANT.CARD} fingerTall>
        <ListRow
          leading={<PlugIcon />}
          title={title}
          description={line}
          actions={actions(BUTTON_SIZE.COMPACT)}
        />
      </List>
    );
  }

  return (
    <NoticeCard
      look={BANNER_LOOK.INSET}
      glyph={<PlugIcon />}
      actions={actions(BUTTON_SIZE.CONTROL)}
      title={title}
      line={line}
    />
  );
}
