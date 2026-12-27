import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { type CatalogModel, MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import { heldValue } from "@repo/host/held-read";
import { agentKeyLink } from "@repo/settings/settings-views";
import {
  BANNER_LOOK,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
  NoticeCard,
  PlugIcon,
} from "@repo/ui";
import { useProviderKeys } from "../account-choices.js";
import { HarnessMark } from "../harness-mark.js";
import { useOpenSettings } from "../open-settings.js";
import {
  ConnectionSource,
  connectionSources,
  useCopyConnections,
} from "../settings/carry-over-connections.js";
import type { ConnectFailure } from "./agent-model.js";

const NONE_TITLE = "Connect an agent to start";

const OTHER_DETAIL = "Connect it, or choose another model below.";

export interface ConnectAgent {
  readonly title: string;
  readonly offered: readonly ModelProvider[];
  readonly connect: (provider: ModelProvider | undefined) => void;
  readonly actions: () => React.JSX.Element[];
}

export const CONNECT_AN_AGENT = "Connect an agent";

export function useConnectAgent(
  models: readonly CatalogModel[],
  unpaid: ConnectFailure,
  workspaceId?: string,
): ConnectAgent {
  const openSettings = useOpenSettings();
  const anyPaid = models.some((model) => model.credentialMissing !== true);

  const offered = anyPaid
    ? [unpaid.provider]
    : [...MODEL_PROVIDERS.filter((provider) => provider !== unpaid.provider), unpaid.provider];

  const connect = (provider: ModelProvider | undefined) => {
    const link = agentKeyLink(provider);
    openSettings(workspaceId === undefined ? link : { ...link, workspaceId });
  };

  const actions = () =>
    offered.map((provider) => (
      <Button
        key={provider}
        size={BUTTON_SIZE.CONTROL}
        variant={BUTTON_VARIANT.OUTLINE}
        icon={<HarnessMark provider={provider} />}
        onClick={() => connect(provider)}
      >
        {`Connect ${harnessNameOf(provider)}`}
      </Button>
    ));

  return {
    title: anyPaid ? `Connect ${harnessNameOf(unpaid.provider)} to run this model` : NONE_TITLE,
    offered,
    connect,
    actions,
  };
}

export function ConnectAgentBanner({
  workspaceId,
  models,
  unpaid,
}: {
  workspaceId: string | undefined;
  models: readonly CatalogModel[];
  unpaid: ConnectFailure;
}): React.JSX.Element {
  const agent = useConnectAgent(models, unpaid, workspaceId);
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

  return (
    <NoticeCard
      look={BANNER_LOOK.INSET}
      glyph={<PlugIcon />}
      actions={
        agent.offered.length > 1 ? (
          <Button
            size={BUTTON_SIZE.CONTROL}
            variant={BUTTON_VARIANT.OUTLINE}
            onClick={() => agent.connect(undefined)}
          >
            Connect agent
          </Button>
        ) : (
          agent.actions()
        )
      }
      title={agent.title}
      line={anyPaid ? OTHER_DETAIL : undefined}
    />
  );
}
