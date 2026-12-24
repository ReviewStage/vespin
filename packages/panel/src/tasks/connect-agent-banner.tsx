import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { type CatalogModel, MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import { heldValue } from "@repo/host/held-read";
import { agentKeyLink } from "@repo/settings/settings-views";
import {
  BANNER_LOOK,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  HarnessMark,
  LIST_VARIANT,
  List,
  ListRow,
  NoticeCard,
  PlugIcon,
} from "@repo/ui";
import { useProviderKeys } from "../account-choices.js";
import { useOpenSettings } from "../open-settings.js";
import {
  ConnectionSource,
  connectionSources,
  useCopyConnections,
} from "../settings/carry-over-connections.js";
import type { ConnectFailure } from "./agent-model.js";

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
  workspaceId?: string,
): ConnectAgent {
  const copy = CONNECT_AGENT_COPY[look];
  const openSettings = useOpenSettings();
  const anyPaid = models.some((model) => model.credentialMissing !== true);

  const offered = anyPaid
    ? [unpaid.provider]
    : [...MODEL_PROVIDERS.filter((provider) => provider !== unpaid.provider), unpaid.provider];

  const connect = (provider: ModelProvider | undefined) => {
    const link = agentKeyLink(provider);
    openSettings(workspaceId === undefined ? link : { ...link, workspaceId });
  };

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
  workspaceId,
  models,
  unpaid,
  look = NOTICE_LOOK.INSET,
}: {
  workspaceId: string | undefined;
  models: readonly CatalogModel[];
  unpaid: ConnectFailure;
  look?: NoticeLook | undefined;
}): React.JSX.Element {
  const agent = useConnectAgent(models, unpaid, look, workspaceId);
  const { title, line } = agent;
  const anyPaid = models.some((model) => model.credentialMissing !== true);
  const keys = useProviderKeys(anyPaid ? undefined : workspaceId);
  const sources = anyPaid ? [] : connectionSources(heldValue(keys.held));

  const source =
    sources.find((workspace) => workspace.providers.includes(unpaid.provider)) ?? sources[0];

  const copying = useCopyConnections(workspaceId);

  if (source !== undefined) {
    return (
      <Card look={CARD_LOOK.OUTLINE} padding={CARD_PADDING.FLUSH} shadow={CARD_SHADOW.NONE}>
        <ConnectionSource
          source={source}
          {...copying}
          onConnect={() => agent.connect(unpaid.provider)}
        />
      </Card>
    );
  }

  const actions = (size: ButtonSize) => (
    <>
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
