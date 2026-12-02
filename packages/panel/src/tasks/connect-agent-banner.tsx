import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { type CatalogModel, MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_VARIANT,
  Button,
  HarnessMark,
  PlugIcon,
  STATUS_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import type { ConnectFailure } from "./agent-model.js";
import { useRepositoryRemedy } from "./repository-remedy.js";

export const NOTICE_LOOK = {
  INSET: "inset",
  CHAT: "chat",
} as const;

export type NoticeLook = (typeof NOTICE_LOOK)[keyof typeof NOTICE_LOOK];

const PROVIDERS: readonly ModelProvider[] = [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI];

const CONNECT_AGENT_COPY = {
  [NOTICE_LOOK.INSET]: {
    NONE_TITLE: "Connect an agent to start",
    NONE_DETAIL: "Agents run on your Claude or Codex plan, or an API key.",
    OTHER_DETAIL: "Connect it, or choose another model below.",
  },
  [NOTICE_LOOK.CHAT]: {
    NONE_TITLE: "Connect an agent so your Chief of Staff can work",
    NONE_DETAIL: "It runs on your Claude or Codex plan, or an API key.",
    OTHER_DETAIL: "Send waits until it's connected.",
  },
} as const satisfies Record<NoticeLook, Record<string, string>>;

function unpaidTitle(provider: ModelProvider, look: NoticeLook): string {
  const harness = harnessNameOf(provider);

  return look === NOTICE_LOOK.CHAT
    ? `Connect ${harness} so your Chief of Staff can work`
    : `Connect ${harness} to run this model`;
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
  const card = look === NOTICE_LOOK.CHAT;
  const copy = CONNECT_AGENT_COPY[look];
  const remedy = useRepositoryRemedy();
  const anyPaid = models.some((model) => model.credentialMissing !== true);

  const offered = anyPaid
    ? [unpaid.provider]
    : [...PROVIDERS.filter((provider) => provider !== unpaid.provider), unpaid.provider];

  const connect = (provider: ModelProvider) =>
    remedy({ reason: FAILURE_REASON.CONNECT_AGENTS, text: unpaid.text, provider })?.();

  return (
    <Banner
      look={card ? BANNER_LOOK.CARD : BANNER_LOOK.INSET}
      tone={card ? STATUS_TONE.ATTENTION : STATUS_TONE.NEUTRAL}
      glyph={<PlugIcon />}
      actions={offered.map((provider) => (
        <Button
          key={provider}
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<HarnessMark provider={provider} />}
          onClick={() => connect(provider)}
        >
          {`Connect ${harnessNameOf(provider)}`}
        </Button>
      ))}
    >
      <Text variant={card ? TEXT_VARIANT.SECTION : TEXT_VARIANT.BODY}>
        {anyPaid ? unpaidTitle(unpaid.provider, look) : copy.NONE_TITLE}
      </Text>
      <Text tone={TEXT_TONE.MUTED}>{anyPaid ? copy.OTHER_DETAIL : copy.NONE_DETAIL}</Text>
    </Banner>
  );
}
