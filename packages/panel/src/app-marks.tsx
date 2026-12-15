import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { type WriteVia, writeViaApp } from "@repo/features/write-via";
import { HarnessMark, MARK_PROVIDER, ProviderMark, ViaMark } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { EntityGlyph } from "./entities/entity-glyph.js";

export const CONNECT_AGENT = {
  CLAUDE_CODE: "claudeCode",
  CODEX: "codex",
  CURSOR: "cursor",
  VS_CODE: "vsCode",
  CLAUDE: "claude",
  CHATGPT: "chatgpt",
  OTHER: "other",
} as const;

export type ConnectAgent = (typeof CONNECT_AGENT)[keyof typeof CONNECT_AGENT];

export interface ConnectApp {
  readonly name: string;
  readonly mark?: React.JSX.Element;
}

export const CONNECT_APP: Readonly<Record<ConnectAgent, ConnectApp>> = {
  [CONNECT_AGENT.CLAUDE_CODE]: {
    name: "Claude Code",
    mark: <HarnessMark provider={MODEL_PROVIDER.ANTHROPIC} />,
  },
  [CONNECT_AGENT.CODEX]: { name: "Codex", mark: <HarnessMark provider={MODEL_PROVIDER.OPENAI} /> },
  [CONNECT_AGENT.CURSOR]: {
    name: "Cursor",
    mark: <ProviderMark provider={MARK_PROVIDER.CURSOR} />,
  },
  [CONNECT_AGENT.VS_CODE]: {
    name: "VS Code",
    mark: <ProviderMark provider={MARK_PROVIDER.VS_CODE} />,
  },
  [CONNECT_AGENT.CLAUDE]: {
    name: "Claude",
    mark: <ProviderMark provider={MARK_PROVIDER.CLAUDE} />,
  },
  [CONNECT_AGENT.CHATGPT]: { name: "ChatGPT" },
  [CONNECT_AGENT.OTHER]: { name: "Other" },
};

const REGISTERED_AS: ReadonlyMap<string, ConnectAgent> = new Map([
  ["visual studio code", CONNECT_AGENT.VS_CODE],
]);

export function appMark(name: string | null | undefined): React.JSX.Element {
  const known = name?.trim().toLowerCase() ?? "";

  const agent =
    REGISTERED_AS.get(known) ??
    Object.values(CONNECT_AGENT).find((each) => CONNECT_APP[each].name.toLowerCase() === known);

  return (
    (agent === undefined ? undefined : CONNECT_APP[agent].mark) ?? (
      <EntityGlyph kind={ENTITY_KIND.AGENT} />
    )
  );
}

export function viaMarkOf(via: WriteVia | undefined): React.JSX.Element | undefined {
  return via === undefined ? undefined : <WriteViaMark via={via} />;
}

export function WriteViaMark({ via }: { via: WriteVia }): React.JSX.Element {
  const cli = via.clientId === FIRST_PARTY_OAUTH_CLIENT_ID.CLI;

  return (
    <ViaMark
      app={writeViaApp(via)}
      mark={cli ? <GLYPH.TERMINAL /> : appMark(via.name)}
      masked={!cli && via.name !== undefined}
    />
  );
}
