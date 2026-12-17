import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import { type CatalogModel, MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import {
  BANNER_LOOK,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonSize,
  ChevronDownIcon,
  HarnessMark,
  LIST_VARIANT,
  List,
  ListRow,
  Menu,
  NoticeCard,
  PlugIcon,
  useMenu,
} from "@repo/ui";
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

const CONNECT_MENU = {
  LABEL: CONNECT_AN_AGENT,
  detail: (provider: ModelProvider) =>
    HARNESS_SPEC[harnessOfProvider(provider)].plan === undefined
      ? `${harnessNameOf(provider)} API key`
      : `${harnessNameOf(provider)} plan or API key`,
} as const;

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

export function ConnectAgentMenu({
  connect,
  size,
}: {
  connect: ConnectAgent;
  size: ButtonSize;
}): React.JSX.Element {
  const several = connect.offered.length > 1;
  const menu = useMenu(several);

  if (!several) return <>{connect.actions(size)}</>;

  return (
    <>
      <Button
        size={size}
        variant={BUTTON_VARIANT.OUTLINE}
        trailing={<ChevronDownIcon />}
        {...menu.trigger()}
      >
        {CONNECT_MENU.LABEL}
      </Button>
      {menu.drawn === undefined ? null : (
        <Menu
          label={CONNECT_MENU.LABEL}
          menu={menu.drawn}
          replayUnmasked
          groups={[
            connect.offered.map((provider) => ({
              label: harnessNameOf(provider),
              icon: <HarnessMark provider={provider} />,
              detail: CONNECT_MENU.detail(provider),
              onSelect: () => connect.connect(provider),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
  );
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

  const actions = (size: ButtonSize) =>
    agent.offered.length > 1 ? (
      <Button size={size} variant={BUTTON_VARIANT.OUTLINE} onClick={() => agent.connect(undefined)}>
        Connect agent
      </Button>
    ) : (
      agent.actions(size)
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
