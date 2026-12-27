import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import {
  CONNECT_AGENT,
  type ConnectAgent,
  connectAgentOf,
  type WriteVia,
  writeViaApp,
} from "@repo/features/write-via";
import { MARK_PROVIDER, ProviderMark } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { EntityGlyph } from "./entities/entity-glyph.js";
import { HarnessMark } from "./harness-mark.js";
import { ViaMark } from "./tasks/via-mark.js";

const APP_MARK: Readonly<Record<ConnectAgent, React.JSX.Element>> = {
  [CONNECT_AGENT.CLAUDE_CODE]: <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />,
  [CONNECT_AGENT.CODEX]: <HarnessMark provider={MODEL_PROVIDER.OPENAI} />,
  [CONNECT_AGENT.CURSOR]: <HarnessMark provider={MODEL_PROVIDER.CURSOR} />,
  [CONNECT_AGENT.VS_CODE]: <ProviderMark provider={MARK_PROVIDER.VS_CODE} />,
  [CONNECT_AGENT.CLAUDE]: <ProviderMark provider={MARK_PROVIDER.CLAUDE} />,
  [CONNECT_AGENT.CHATGPT]: <HarnessMark provider={MODEL_PROVIDER.OPENAI} />,
  [CONNECT_AGENT.OTHER]: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
};

export function appMark(name: string | null | undefined): React.JSX.Element {
  return APP_MARK[connectAgentOf(name) ?? CONNECT_AGENT.OTHER];
}

export function viaMarkOf(via: WriteVia | undefined): React.JSX.Element | undefined {
  return via === undefined ? undefined : <WriteViaMark via={via} />;
}

function WriteViaMark({ via }: { via: WriteVia }): React.JSX.Element {
  const cli = via.clientId === FIRST_PARTY_OAUTH_CLIENT_ID.CLI;

  return (
    <ViaMark
      app={writeViaApp(via)}
      mark={cli ? <GLYPH.TERMINAL /> : appMark(via.name)}
      masked={!cli && via.name !== undefined}
    />
  );
}
