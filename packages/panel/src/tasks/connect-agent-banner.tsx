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

/**
 * connect-agent-banner.tsx -- the line over a composer whose agent nothing of the account's pays for: what to connect, and the presses that connect it.
 *
 * A box whose chosen model no plan or API key of the account's pays for,
 * in the cloud or on a Mac that runs no harness of it (`modelsRunOn`),
 * holds Start (`unrunnableChoice`), and this line says so above it, before
 * anything is typed, rather than a line under the box once Start is
 * pressed, in the banner's inset look and its neutral tone, so it reads as
 * the composer's own words rather than a card beside it. In the reader's
 * Chief of Staff's chat, the first thing a new account meets, it is a card
 * of its own heading the chat instead, in the attention tone, its title a
 * section's and its words the Chief of Staff's, so it is not missed
 * (`NOTICE_LOOK.CHAT`, `chief-setup.tsx`). Where nothing is
 * connected at all it offers both harnesses, the chosen model's last, the
 * two drawn alike, neither a primary press over the other; where another
 * harness is connected it offers the chosen model's alone and says another
 * model on the chip runs now. Each press lands on its harness's row in
 * Settings › Agents, as the model menu's Connect does.
 */

/** How the line is drawn: inside a composer's card, or as a card of its own heading the reader's Chief of Staff's chat. */
export const NOTICE_LOOK = {
  INSET: "inset",
  CHAT: "chat",
} as const;

export type NoticeLook = (typeof NOTICE_LOOK)[keyof typeof NOTICE_LOOK];

/** The harnesses the line offers where nothing is connected, in reading order before the chosen one. */
const PROVIDERS: readonly ModelProvider[] = [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI];

/** What the line says, worded once. */
const CONNECT_AGENT_COPY = {
  [NOTICE_LOOK.INSET]: {
    NONE_TITLE: "Connect an agent to start",
    NONE_DETAIL: "Agents run on your Claude or Codex plan, or an API key.",
    OTHER_DETAIL: "Connect it, or choose another model below.",
  },
  [NOTICE_LOOK.CHAT]: {
    NONE_TITLE: "Connect an agent so your Chief of Staff can work",
    NONE_DETAIL: "It runs on your Claude or Codex plan, or an API key.",
    OTHER_DETAIL: "Connect it, or choose another model in its settings.",
  },
} as const satisfies Record<NoticeLook, Record<string, string>>;

/** What the line says where `provider` is unpaid but another harness is connected, as `look` words it. */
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
  /** The catalog as last read, which says whether any harness is connected. */
  models: readonly CatalogModel[];
  /** Why the chosen model cannot run: the harness its provider runs in. */
  unpaid: ConnectFailure;
  /** Whether it is the composer's own line or a card heading the Chief of Staff's chat; the line where none is named. */
  look?: NoticeLook | undefined;
}): React.JSX.Element {
  const card = look === NOTICE_LOOK.CHAT;
  const copy = CONNECT_AGENT_COPY[look];
  const remedy = useRepositoryRemedy();
  const anyPaid = models.some((model) => model.credentialMissing !== true);

  // Note that the chosen model's harness stands last.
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
