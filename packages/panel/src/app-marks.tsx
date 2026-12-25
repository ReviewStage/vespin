import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import {
  CONNECT_AGENT,
  CONNECT_APP_NAME,
  type ConnectAgent,
  connectAgentOf,
  type WriteVia,
  writeViaApp,
} from "@repo/features/write-via";
import { HarnessMark, MARK_PROVIDER, ProviderMark, ViaMark } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { EntityGlyph } from "./entities/entity-glyph.js";

export interface ConnectApp {
  readonly name: string;
  readonly mark?: React.JSX.Element;
}

export const CONNECT_APP: Readonly<Record<ConnectAgent, ConnectApp>> = {
  [CONNECT_AGENT.CLAUDE_CODE]: {
    name: CONNECT_APP_NAME[CONNECT_AGENT.CLAUDE_CODE],
    mark: <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />,
  },
  [CONNECT_AGENT.CODEX]: {
    name: CONNECT_APP_NAME[CONNECT_AGENT.CODEX],
    mark: <HarnessMark provider={MODEL_PROVIDER.OPENAI} />,
  },
  [CONNECT_AGENT.CURSOR]: {
    name: CONNECT_APP_NAME[CONNECT_AGENT.CURSOR],
    mark: <HarnessMark provider={MODEL_PROVIDER.CURSOR} />,
  },
  [CONNECT_AGENT.VS_CODE]: {
    name: CONNECT_APP_NAME[CONNECT_AGENT.VS_CODE],
    mark: <ProviderMark provider={MARK_PROVIDER.VS_CODE} />,
  },
  [CONNECT_AGENT.CLAUDE]: {
    name: CONNECT_APP_NAME[CONNECT_AGENT.CLAUDE],
    mark: <ProviderMark provider={MARK_PROVIDER.CLAUDE} />,
  },
  [CONNECT_AGENT.CHATGPT]: {
    name: CONNECT_APP_NAME[CONNECT_AGENT.CHATGPT],
    mark: <HarnessMark provider={MODEL_PROVIDER.OPENAI} />,
  },
  [CONNECT_AGENT.OTHER]: { name: CONNECT_APP_NAME[CONNECT_AGENT.OTHER] },
};

export function appMark(name: string | null | undefined): React.JSX.Element {
  const agent = connectAgentOf(name);

  return (
    (agent === undefined ? undefined : CONNECT_APP[agent].mark) ?? (
      <EntityGlyph kind={ENTITY_KIND.AGENT} />
    )
  );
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
